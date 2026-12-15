import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DRIVE_APP_FOLDER_NAME,
  DRIVE_BACKUP_FILE_NAME,
  DriveAuthExpiredError,
  buildDriveBundleFromState,
  deleteDriveFile,
  downloadDriveBackupBundle,
  inspectYeshuaDriveState,
  mergeDriveBundleWithLocalState,
  saveBackupBundleToDrive,
  uploadMp3ToDrive,
} from './googleDriveSync.ts';
import { DEFAULT_SERMONS } from '../data/defaultSermons.ts';

describe('googleDriveSync API v3 client & multi-device merge', () => {
  it('inspects Drive folder & lists backup JSON + MP3 files without fake data', async () => {
    const calls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('mimeType+%3D+%27application%2Fvnd.google-apps.folder%27')) {
        return new Response(
          JSON.stringify({
            files: [
              {
                id: 'folder-yeshua-1',
                name: DRIVE_APP_FOLDER_NAME,
                mimeType: 'application/vnd.google-apps.folder',
                modifiedTime: '2026-12-15T10:00:00Z',
                appProperties: { yeshuaRole: 'root-folder' },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          files: [
            {
              id: 'backup-file-1',
              name: DRIVE_BACKUP_FILE_NAME,
              mimeType: 'application/json',
              size: '4096',
              modifiedTime: '2026-12-15T10:05:00Z',
              appProperties: { yeshuaRole: 'sync-bundle' },
            },
            {
              id: 'mp3-file-1',
              name: 'adoracao-final.mp3',
              mimeType: 'audio/mpeg',
              size: '2500000',
              modifiedTime: '2026-12-15T10:03:00Z',
              appProperties: { yeshuaRole: 'audio-mp3' },
            },
          ],
        }),
        { status: 200 }
      );
    };

    const inspection = await inspectYeshuaDriveState('tok-123', mockFetch);
    assert.equal(calls.length, 2);
    assert.equal(inspection.folderId, 'folder-yeshua-1');
    assert.equal(inspection.backupFile?.id, 'backup-file-1');
    assert.equal(inspection.audioFiles.length, 1);
    assert.equal(inspection.audioFiles[0].name, 'adoracao-final.mp3');
  });

  it('throws DriveAuthExpiredError on 401 responses', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ error: { message: 'Invalid Credentials' } }), { status: 401 });

    await assert.rejects(
      () => inspectYeshuaDriveState('expired-token', mockFetch),
      DriveAuthExpiredError
    );
  });

  it('creates folder, saves backup bundle via multipart PATCH/POST, uploads MP3, and deletes files', async () => {
    const requests: Array<{ url: string; method: string }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method || 'GET';
      requests.push({ url, method });

      if (method === 'GET' && url.includes('vnd.google-apps.folder')) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (method === 'POST' && url.includes('/drive/v3/files?fields=')) {
        return new Response(
          JSON.stringify({
            id: 'new-folder-99',
            name: DRIVE_APP_FOLDER_NAME,
            mimeType: 'application/vnd.google-apps.folder',
          }),
          { status: 200 }
        );
      }
      if (method === 'POST' && url.includes('/upload/drive/v3/files')) {
        return new Response(
          JSON.stringify({
            id: 'uploaded-file-1',
            name: DRIVE_BACKUP_FILE_NAME,
            mimeType: 'application/json',
            size: '1234',
          }),
          { status: 200 }
        );
      }
      if (method === 'PATCH' && url.includes('/upload/drive/v3/files/uploaded-file-1')) {
        return new Response(
          JSON.stringify({
            id: 'uploaded-file-1',
            name: DRIVE_BACKUP_FILE_NAME,
            mimeType: 'application/json',
            size: '1500',
          }),
          { status: 200 }
        );
      }
      if (method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      return new Response('{}', { status: 200 });
    };

    const bundle = buildDriveBundleFromState({
      sermons: DEFAULT_SERMONS,
      folders: ['Pregação'],
      preachingThemes: ['Culto'],
      quickNotes: [],
      events: [],
      backgroundAssets: [],
      savedHighlights: [],
      preacherName: 'Pr. Gesiel',
      bibleVersion: 'NVI',
      slideTheme: 'noir',
    });

    const created = await saveBackupBundleToDrive('tok', { bundle }, mockFetch);
    assert.equal(created.folderId, 'new-folder-99');
    assert.equal(created.file.id, 'uploaded-file-1');

    const updated = await saveBackupBundleToDrive(
      'tok',
      { bundle, folderId: created.folderId, existingFileId: created.file.id },
      mockFetch
    );
    assert.equal(updated.file.id, 'uploaded-file-1');

    const mp3 = await uploadMp3ToDrive(
      'tok',
      {
        file: new Blob(['fake-mp3'], { type: 'audio/mpeg' }),
        fileName: 'hino.mp3',
        folderId: created.folderId,
        sermonId: DEFAULT_SERMONS[0].id,
      },
      mockFetch
    );
    assert.equal(mp3.file.id, 'uploaded-file-1');

    await deleteDriveFile('tok', 'mp3-to-remove', mockFetch);
    assert.equal(
      requests.some((r) => r.method === 'DELETE' && r.url.includes('mp3-to-remove')),
      true
    );
  });

  it('downloads and merges Drive backup without losing newer local or Drive sermons/audio', async () => {
    const incomingSermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-tablet-1',
      title: 'Palavra Criada no Tablet',
      updatedAt: '2026-12-16',
      audioTrack: {
        url: '/api/audio/aud-1.mp3',
        fileName: 'oracao.mp3',
        defaultVolume: 0.65,
        loop: true,
        driveFileId: 'drive-mp3-xyz',
      },
    };
    const driveJson = JSON.stringify(
      buildDriveBundleFromState({
        sermons: [incomingSermon],
        folders: ['Pregação', 'Conferência'],
        preachingThemes: ['Culto', 'Avivamento'],
        quickNotes: [{ id: 'qn-1', title: 'Nota Drive', content: 'Texto', updatedAt: '2026-12-16' }],
        events: [],
        backgroundAssets: [],
        savedHighlights: [],
        preacherName: 'Pr. Gesiel',
        bibleVersion: 'NVI',
        slideTheme: 'noir',
      })
    );

    const mockFetch: typeof fetch = async () => new Response(driveJson, { status: 200 });
    const parsed = await downloadDriveBackupBundle('tok', 'backup-1', mockFetch);
    assert.ok(parsed);

    const { merged, addedSermons } = mergeDriveBundleWithLocalState(
      {
        sermons: [DEFAULT_SERMONS[0]],
        folders: ['Pregação'],
        preachingThemes: ['Culto'],
        quickNotes: [],
        events: [],
        backgroundAssets: [],
        savedHighlights: [],
        preacherName: '',
        bibleVersion: 'NVI',
        slideTheme: 'noir',
      },
      parsed,
      new Set(DEFAULT_SERMONS.map((s) => s.id))
    );

    assert.equal(addedSermons, 1);
    assert.equal(merged.sermons.length, 2);
    assert.equal(merged.sermons[1].audioTrack?.driveFileId, 'drive-mp3-xyz');
    assert.equal(merged.folders.includes('Conferência'), true);
    assert.equal(merged.quickNotes.length, 1);
    assert.equal(merged.preacherName, 'Pr. Gesiel');
  });
});
