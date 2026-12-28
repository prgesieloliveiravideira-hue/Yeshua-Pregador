import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_MP3_TRACKS_PER_SERMON,
  addSermonAudioTrack,
  adjustAudioVolume,
  buildAudioFieldsUpdate,
  buildAudioStateFromTrack,
  clampAudioVolume,
  evaluateAudioTrackSwitch,
  findAudioTrackIndex,
  formatAudioVolumePercent,
  getSermonAudioTracks,
  isValidMp3FileMeta,
  removeSermonAudioTrackAt,
  resolveAudioPlaybackUrl,
  sanitizeProjectionAudioState,
  sanitizeSermonAudioTrack,
  sanitizeSermonAudioTracksList,
  updateSermonAudioTrackAt,
} from './audioSync';

describe('audioSync MP3 track & Telão playback helpers', () => {
  it('clamps and adjusts volume cleanly between 0.0 and 1.0', () => {
    assert.equal(clampAudioVolume(0.754), 0.75);
    assert.equal(clampAudioVolume(-0.4), 0);
    assert.equal(clampAudioVolume(1.8), 1);
    assert.equal(clampAudioVolume(Number.NaN, 0.7), 0.7);

    assert.equal(adjustAudioVolume(0.7, 0.1), 0.8);
    assert.equal(adjustAudioVolume(0.95, 0.1), 1);
    assert.equal(adjustAudioVolume(0.05, -0.1), 0);
    assert.equal(formatAudioVolumePercent(0.65), '65%');
  });

  it('validates MP3 file extensions and MIME types', () => {
    assert.equal(isValidMp3FileMeta('adoracao-final.mp3', ''), true);
    assert.equal(isValidMp3FileMeta('louvor.MP3', 'application/octet-stream'), true);
    assert.equal(isValidMp3FileMeta('faixa', 'audio/mpeg'), true);
    assert.equal(isValidMp3FileMeta('faixa', 'audio/mp3'), true);
    assert.equal(isValidMp3FileMeta('documento.pdf', 'application/pdf'), false);
    assert.equal(isValidMp3FileMeta('imagem.png', 'image/png'), false);
  });

  it('sanitizes SermonAudioTrack and ProjectionAudioState rejecting unsafe/blob URLs', () => {
    assert.equal(
      sanitizeSermonAudioTrack({
        url: 'blob:http://localhost:3000/123',
        fileName: 'local.mp3',
        defaultVolume: 0.7,
        loop: true,
      }),
      undefined
    );

    const track = sanitizeSermonAudioTrack({
      url: '/api/audio/aud-1700000-abc123.mp3',
      fileName: '  Fundo Instrumental Oração.mp3  ',
      defaultVolume: 1.4,
      loop: true,
    });
    assert.deepEqual(track, {
      url: '/api/audio/aud-1700000-abc123.mp3',
      fileName: 'Fundo Instrumental Oração.mp3',
      defaultVolume: 1,
      loop: true,
    });

    const state = sanitizeProjectionAudioState({
      url: 'https://cdn.example.org/worship.mp3',
      fileName: 'worship.mp3',
      isPlaying: true,
      volume: 0.45,
      loop: false,
      commandSeq: 3.9,
    });
    assert.deepEqual(state, {
      url: 'https://cdn.example.org/worship.mp3',
      fileName: 'worship.mp3',
      isPlaying: true,
      volume: 0.45,
      loop: false,
      commandSeq: 3,
    });
  });

  it('preserves live play/volume state for same track and resets play when sermon track changes', () => {
    const trackA = {
      url: '/api/audio/aud-a.mp3',
      fileName: 'a.mp3',
      defaultVolume: 0.6,
      loop: true,
    };
    const trackB = {
      url: '/api/audio/aud-b.mp3',
      fileName: 'b.mp3',
      defaultVolume: 0.8,
      loop: false,
    };

    const initial = buildAudioStateFromTrack(trackA, null);
    assert.deepEqual(initial, {
      url: '/api/audio/aud-a.mp3',
      fileName: 'a.mp3',
      isPlaying: false,
      volume: 0.6,
      loop: true,
      commandSeq: 1,
    });

    const playingA = { ...initial!, isPlaying: true, volume: 0.4, commandSeq: 2 };
    const sameTrackUpdated = buildAudioStateFromTrack(
      { ...trackA, fileName: 'A Renomeado.mp3' },
      playingA
    );
    assert.equal(sameTrackUpdated?.isPlaying, true);
    assert.equal(sameTrackUpdated?.volume, 0.4);
    assert.equal(sameTrackUpdated?.fileName, 'A Renomeado.mp3');

    const switched = buildAudioStateFromTrack(trackB, playingA);
    assert.deepEqual(switched, {
      url: '/api/audio/aud-b.mp3',
      fileName: 'b.mp3',
      isPlaying: false,
      volume: 0.8,
      loop: false,
      commandSeq: 3,
    });

    assert.equal(buildAudioStateFromTrack(undefined, playingA), null);
  });

  it('resolves relative /api/audio URLs to public origin for standalone/cross-origin Telão', () => {
    assert.equal(
      resolveAudioPlaybackUrl(
        '/api/audio/aud-123.mp3',
        'https://ais-dev-abc123.us-east1.run.app',
        true
      ),
      'https://ais-pre-abc123.us-east1.run.app/api/audio/aud-123.mp3'
    );
    assert.equal(
      resolveAudioPlaybackUrl(
        '/api/audio/aud-123.mp3',
        'http://localhost:3000',
        false
      ),
      'http://localhost:3000/api/audio/aud-123.mp3'
    );
  });

  it('enforces MAX_MP3_TRACKS_PER_SERMON = 3, deduplicates URLs, rejects blob URLs, and falls back to legacy audioTrack', () => {
    assert.equal(MAX_MP3_TRACKS_PER_SERMON, 3);

    const legacy = {
      url: '/api/audio/aud-legacy.mp3',
      fileName: 'legacy.mp3',
      defaultVolume: 0.7,
      loop: true,
    };
    assert.deepEqual(getSermonAudioTracks({ audioTrack: legacy }), [legacy]);

    const t1 = { url: '/api/audio/aud-1.mp3', fileName: 'mp3-1.mp3', defaultVolume: 0.7, loop: true };
    const t2 = { url: '/api/audio/aud-2.mp3', fileName: 'mp3-2.mp3', defaultVolume: 0.6, loop: false };
    const t3 = { url: '/api/audio/aud-3.mp3', fileName: 'mp3-3.mp3', defaultVolume: 0.8, loop: true };
    const t4 = { url: '/api/audio/aud-4.mp3', fileName: 'mp3-4.mp3', defaultVolume: 0.5, loop: true };
    const blob = { url: 'blob:http://localhost:3000/x', fileName: 'blob.mp3', defaultVolume: 0.5, loop: true };

    const sanitizedList = sanitizeSermonAudioTracksList([blob, t1, t1, t2, t3, t4], legacy);
    assert.equal(sanitizedList.length, 3);
    assert.deepEqual(
      sanitizedList.map((t) => t.fileName),
      ['mp3-1.mp3', 'mp3-2.mp3', 'mp3-3.mp3']
    );

    const step1 = addSermonAudioTrack({}, t1);
    assert.equal(step1.added, true);
    const step2 = addSermonAudioTrack(buildAudioFieldsUpdate(step1.tracks), t2);
    assert.equal(step2.added, true);
    const step3 = addSermonAudioTrack(buildAudioFieldsUpdate(step2.tracks), t3);
    assert.equal(step3.added, true);
    const step4 = addSermonAudioTrack(buildAudioFieldsUpdate(step3.tracks), t4);
    assert.equal(step4.added, false);
    assert.equal(step4.reason, 'limit_reached');
    assert.equal(step4.tracks.length, 3);

    const updated = updateSermonAudioTrackAt(buildAudioFieldsUpdate(step3.tracks), 1, {
      defaultVolume: 0.35,
      loop: true,
    });
    assert.equal(updated[1].defaultVolume, 0.35);
    assert.equal(updated[1].loop, true);

    assert.equal(findAudioTrackIndex(updated, '/api/audio/aud-3.mp3', null), 2);
    assert.equal(findAudioTrackIndex(updated, '/api/audio/aud-2.mp3', 1), 1);

    const removed = removeSermonAudioTrackAt(buildAudioFieldsUpdate(updated), 0);
    assert.equal(removed.length, 2);
    const fields = buildAudioFieldsUpdate(removed);
    assert.equal(fields.audioTrack?.url, '/api/audio/aud-2.mp3');
    assert.equal(fields.audioTracks?.length, 2);

    const emptyFields = buildAudioFieldsUpdate([]);
    assert.equal(emptyFields.audioTrack, undefined);
    assert.equal(emptyFields.audioTracks, undefined);
  });

  it('evaluates exclusive MP3 switch lock and prompts Trocar MP3 ? when another option is playing', () => {
    const t1 = { url: '/api/audio/aud-1.mp3', fileName: 'Abertura.mp3', defaultVolume: 0.7, loop: true };
    const t2 = { url: '/api/audio/aud-2.mp3', fileName: 'Ministração.mp3', defaultVolume: 0.6, loop: true };

    const whenStopped = evaluateAudioTrackSwitch({
      isCurrentlyPlaying: false,
      currentTrackIndex: 0,
      currentUrl: t1.url,
      currentFileName: t1.fileName,
      targetIndex: 1,
      targetTrack: t2,
    });
    assert.equal(whenStopped.action, 'play-immediately');

    const sameSlotPlaying = evaluateAudioTrackSwitch({
      isCurrentlyPlaying: true,
      currentTrackIndex: 0,
      currentUrl: t1.url,
      currentFileName: t1.fileName,
      targetIndex: 0,
      targetTrack: t1,
    });
    assert.equal(sameSlotPlaying.action, 'pause-current');

    const differentSlotPlaying = evaluateAudioTrackSwitch({
      isCurrentlyPlaying: true,
      currentTrackIndex: 0,
      currentUrl: t1.url,
      currentFileName: t1.fileName,
      targetIndex: 1,
      targetTrack: t2,
    });
    assert.equal(differentSlotPlaying.action, 'confirm-switch');
    if (differentSlotPlaying.action === 'confirm-switch') {
      assert.equal(differentSlotPlaying.promptTitle, 'Trocar MP3 ?');
      assert.equal(differentSlotPlaying.currentIndex, 0);
      assert.equal(differentSlotPlaying.currentFileName, 'Abertura.mp3');
      assert.equal(differentSlotPlaying.targetIndex, 1);
      assert.equal(differentSlotPlaying.targetFileName, 'Ministração.mp3');
    }
  });
});
