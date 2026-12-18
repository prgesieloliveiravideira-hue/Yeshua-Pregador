import type {
  AppUiTheme,
  BibleVersion,
  QuickNote,
  ScheduleEvent,
  Sermon,
  SlideBackgroundAsset,
  SlideTheme,
} from '../types';
import type { HighlightEntry } from '../components/BibleView';
import {
  buildSermonBackupBundle,
  compareRevisionDates,
  parseSermonBackupBundle,
  sanitizeId,
  type SermonBackupBundle,
} from './sermonSync';
import { MAX_STORED_BACKGROUNDS } from './backgroundLibrary';

export const DRIVE_APP_FOLDER_NAME = 'YESHUA - Mensagens e Backup';
export const DRIVE_BACKUP_FILE_NAME = 'yeshua-sync-data.json';
const DRIVE_FILES_ENDPOINT = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_ENDPOINT = 'https://www.googleapis.com/upload/drive/v3/files';

export class DriveAuthExpiredError extends Error {
  constructor(message = 'A sessão do Google Drive expirou. Clique em Reconectar Google Drive.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  sizeBytes?: number;
  role?: string;
}

export interface DriveWorkspaceInspection {
  folderId: string | null;
  folderName: string;
  backupFile: DriveFileMeta | null;
  audioFiles: DriveFileMeta[];
  checkedAt: string;
}

export type FetchLike = typeof fetch;

function buildDriveHeaders(accessToken: string, extra?: Record<string, string>): HeadersInit {
  return {
    Authorization: `Bearer ${accessToken}`,
    ...(extra || {}),
  };
}

async function parseDriveErrorResponse(res: Response): Promise<Error> {
  if (res.status === 401) {
    return new DriveAuthExpiredError();
  }
  let detail = `Erro ${res.status} ao comunicar com o Google Drive.`;
  try {
    const body = (await res.json()) as {
      error?: { message?: string; status?: string };
    };
    if (body?.error?.message) {
      detail = `Google Drive: ${body.error.message}`;
    }
  } catch {}
  return new Error(detail);
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function mapDriveFileItem(raw: Record<string, unknown>): DriveFileMeta {
  const appProps =
    raw.appProperties && typeof raw.appProperties === 'object'
      ? (raw.appProperties as Record<string, unknown>)
      : {};
  const parsedSize = Number(raw.size);
  return {
    id: String(raw.id || ''),
    name: String(raw.name || ''),
    mimeType: String(raw.mimeType || ''),
    modifiedTime: typeof raw.modifiedTime === 'string' ? raw.modifiedTime : undefined,
    sizeBytes: Number.isFinite(parsedSize) && parsedSize >= 0 ? parsedSize : undefined,
    role: typeof appProps.yeshuaRole === 'string' ? appProps.yeshuaRole : undefined,
  };
}

export async function findYeshuaDriveFolder(
  accessToken: string,
  fetchImpl: FetchLike = fetch
): Promise<DriveFileMeta | null> {
  const query = [
    "mimeType = 'application/vnd.google-apps.folder'",
    'trashed = false',
    `(appProperties has { key='yeshuaRole' and value='root-folder' } or name = '${escapeDriveQueryValue(
      DRIVE_APP_FOLDER_NAME
    )}')`,
  ].join(' and ');

  const params = new URLSearchParams({
    q: query,
    fields: 'files(id,name,mimeType,modifiedTime,appProperties)',
    orderBy: 'modifiedTime desc',
    pageSize: '5',
    spaces: 'drive',
  });

  const res = await fetchImpl(`${DRIVE_FILES_ENDPOINT}?${params.toString()}`, {
    headers: buildDriveHeaders(accessToken),
  });
  if (!res.ok) {
    throw await parseDriveErrorResponse(res);
  }
  const data = (await res.json()) as { files?: Record<string, unknown>[] };
  const first = Array.isArray(data.files) ? data.files[0] : undefined;
  return first ? mapDriveFileItem(first) : null;
}

export async function ensureYeshuaDriveFolder(
  accessToken: string,
  fetchImpl: FetchLike = fetch
): Promise<DriveFileMeta> {
  const existing = await findYeshuaDriveFolder(accessToken, fetchImpl);
  if (existing && existing.id) {
    return existing;
  }

  const res = await fetchImpl(`${DRIVE_FILES_ENDPOINT}?fields=id,name,mimeType,modifiedTime,appProperties`, {
    method: 'POST',
    headers: buildDriveHeaders(accessToken, {
      'Content-Type': 'application/json',
    }),
    body: JSON.stringify({
      name: DRIVE_APP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
      appProperties: {
        yeshuaApp: 'true',
        yeshuaRole: 'root-folder',
      },
    }),
  });
  if (!res.ok) {
    throw await parseDriveErrorResponse(res);
  }
  const created = (await res.json()) as Record<string, unknown>;
  return mapDriveFileItem(created);
}

export async function inspectYeshuaDriveState(
  accessToken: string,
  fetchImpl: FetchLike = fetch
): Promise<DriveWorkspaceInspection> {
  const folder = await findYeshuaDriveFolder(accessToken, fetchImpl);
  if (!folder?.id) {
    return {
      folderId: null,
      folderName: DRIVE_APP_FOLDER_NAME,
      backupFile: null,
      audioFiles: [],
      checkedAt: new Date().toISOString(),
    };
  }

  const query = `'${escapeDriveQueryValue(folder.id)}' in parents and trashed = false`;
  const params = new URLSearchParams({
    q: query,
    fields: 'files(id,name,mimeType,modifiedTime,size,appProperties)',
    orderBy: 'modifiedTime desc',
    pageSize: '100',
    spaces: 'drive',
  });

  const res = await fetchImpl(`${DRIVE_FILES_ENDPOINT}?${params.toString()}`, {
    headers: buildDriveHeaders(accessToken),
  });
  if (!res.ok) {
    throw await parseDriveErrorResponse(res);
  }
  const data = (await res.json()) as { files?: Record<string, unknown>[] };
  const files = (Array.isArray(data.files) ? data.files : []).map(mapDriveFileItem);

  const backupFile =
    files.find((f) => f.role === 'sync-bundle' || f.name === DRIVE_BACKUP_FILE_NAME) || null;
  const audioFiles = files.filter(
    (f) =>
      f.role === 'audio-mp3' ||
      f.mimeType === 'audio/mpeg' ||
      f.mimeType === 'audio/mp3' ||
      f.name.toLowerCase().endsWith('.mp3')
  );

  return {
    folderId: folder.id,
    folderName: folder.name || DRIVE_APP_FOLDER_NAME,
    backupFile,
    audioFiles,
    checkedAt: new Date().toISOString(),
  };
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  content: Blob | string,
  contentType: string
): { body: Blob; contentTypeHeader: string } {
  const boundary = `yeshua_drive_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const metaPart =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${contentType}\r\n\r\n`;
  const closePart = `\r\n--${boundary}--`;
  const body = new Blob([metaPart, content, closePart], {
    type: `multipart/related; boundary=${boundary}`,
  });
  return {
    body,
    contentTypeHeader: `multipart/related; boundary=${boundary}`,
  };
}

export async function saveBackupBundleToDrive(
  accessToken: string,
  params: {
    bundle: SermonBackupBundle;
    folderId?: string | null;
    existingFileId?: string | null;
  },
  fetchImpl: FetchLike = fetch
): Promise<{ folderId: string; file: DriveFileMeta }> {
  const folderId = params.folderId || (await ensureYeshuaDriveFolder(accessToken, fetchImpl)).id;
  const serialized = JSON.stringify(params.bundle, null, 2);

  const isUpdate = Boolean(params.existingFileId);
  const metadata: Record<string, unknown> = isUpdate
    ? {
        name: DRIVE_BACKUP_FILE_NAME,
        mimeType: 'application/json',
        appProperties: {
          yeshuaApp: 'true',
          yeshuaRole: 'sync-bundle',
        },
      }
    : {
        name: DRIVE_BACKUP_FILE_NAME,
        parents: [folderId],
        mimeType: 'application/json',
        appProperties: {
          yeshuaApp: 'true',
          yeshuaRole: 'sync-bundle',
        },
      };

  const { body, contentTypeHeader } = buildMultipartBody(
    metadata,
    serialized,
    'application/json; charset=UTF-8'
  );

  const targetUrl = isUpdate
    ? `${DRIVE_UPLOAD_ENDPOINT}/${encodeURIComponent(params.existingFileId!)}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,appProperties`
    : `${DRIVE_UPLOAD_ENDPOINT}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,appProperties`;

  const res = await fetchImpl(targetUrl, {
    method: isUpdate ? 'PATCH' : 'POST',
    headers: buildDriveHeaders(accessToken, {
      'Content-Type': contentTypeHeader,
    }),
    body,
  });

  if (!res.ok) {
    throw await parseDriveErrorResponse(res);
  }
  const json = (await res.json()) as Record<string, unknown>;
  return {
    folderId,
    file: mapDriveFileItem(json),
  };
}

export async function downloadDriveBackupBundle(
  accessToken: string,
  fileId: string,
  fetchImpl: FetchLike = fetch
): Promise<ReturnType<typeof parseSermonBackupBundle>> {
  const res = await fetchImpl(
    `${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: buildDriveHeaders(accessToken),
    }
  );
  if (!res.ok) {
    throw await parseDriveErrorResponse(res);
  }
  const text = await res.text();
  return parseSermonBackupBundle(text);
}

export async function uploadMp3ToDrive(
  accessToken: string,
  params: {
    file: Blob;
    fileName: string;
    folderId?: string | null;
    sermonId?: string;
  },
  fetchImpl: FetchLike = fetch
): Promise<{ folderId: string; file: DriveFileMeta }> {
  const folderId = params.folderId || (await ensureYeshuaDriveFolder(accessToken, fetchImpl)).id;
  const safeName = (params.fileName || 'audio-mensagem.mp3').replace(/[\\/]/g, '_').slice(0, 160);

  const { body, contentTypeHeader } = buildMultipartBody(
    {
      name: safeName,
      parents: [folderId],
      mimeType: 'audio/mpeg',
      appProperties: {
        yeshuaApp: 'true',
        yeshuaRole: 'audio-mp3',
        ...(params.sermonId ? { sermonId: sanitizeId(params.sermonId, 'sermon') } : {}),
      },
    },
    params.file,
    'audio/mpeg'
  );

  const res = await fetchImpl(
    `${DRIVE_UPLOAD_ENDPOINT}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,appProperties`,
    {
      method: 'POST',
      headers: buildDriveHeaders(accessToken, {
        'Content-Type': contentTypeHeader,
      }),
      body,
    }
  );
  if (!res.ok) {
    throw await parseDriveErrorResponse(res);
  }
  const json = (await res.json()) as Record<string, unknown>;
  return {
    folderId,
    file: mapDriveFileItem(json),
  };
}

export async function downloadDriveAudioBlob(
  accessToken: string,
  fileId: string,
  fetchImpl: FetchLike = fetch
): Promise<Blob> {
  const res = await fetchImpl(
    `${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: buildDriveHeaders(accessToken),
    }
  );
  if (!res.ok) {
    throw await parseDriveErrorResponse(res);
  }
  return res.blob();
}

export async function deleteDriveFile(
  accessToken: string,
  fileId: string,
  fetchImpl: FetchLike = fetch
): Promise<void> {
  const res = await fetchImpl(`${DRIVE_FILES_ENDPOINT}/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: buildDriveHeaders(accessToken),
  });
  if (!res.ok && res.status !== 404) {
    throw await parseDriveErrorResponse(res);
  }
}

export interface LocalWorkspaceStateSlice {
  sermons: Sermon[];
  folders: string[];
  preachingThemes: string[];
  quickNotes: QuickNote[];
  events: ScheduleEvent[];
  backgroundAssets: SlideBackgroundAsset[];
  savedHighlights: HighlightEntry[];
  preacherName: string;
  bibleVersion: BibleVersion;
  slideTheme: SlideTheme;
}

export function buildDriveBundleFromState(
  state: LocalWorkspaceStateSlice & { uiTheme?: AppUiTheme }
): SermonBackupBundle {
  return buildSermonBackupBundle({
    sermons: state.sermons,
    folders: state.folders,
    preachingThemes: state.preachingThemes,
    quickNotes: state.quickNotes,
    events: state.events,
    backgroundAssets: state.backgroundAssets,
    savedHighlights: state.savedHighlights,
    preacherName: state.preacherName,
    bibleVersion: state.bibleVersion,
    slideTheme: state.slideTheme,
  });
}

export function mergeDriveBundleWithLocalState(
  local: LocalWorkspaceStateSlice,
  incoming: NonNullable<ReturnType<typeof parseSermonBackupBundle>>,
  defaultSermonIds: Set<string>
): {
  merged: LocalWorkspaceStateSlice;
  addedSermons: number;
  updatedSermons: number;
} {
  const existingMap = new Map<string, Sermon>();
  for (const s of local.sermons) {
    existingMap.set(sanitizeId(s.id, 'sermon'), s);
  }

  let addedSermons = 0;
  let updatedSermons = 0;

  for (const inc of incoming.sermons) {
    const cleanId = sanitizeId(inc.id, 'sermon');
    const current = existingMap.get(cleanId);
    if (!current) {
      existingMap.set(cleanId, inc);
      addedSermons += 1;
    } else {
      const incDate = String(inc.updatedAt || '');
      const curDate = String(current.updatedAt || '');
      const currentIsUntouchedDefault =
        defaultSermonIds.has(current.id) && !current.audioTrack && !inc.audioTrack
          ? false
          : false;
      void currentIsUntouchedDefault;
      const shouldTakeIncoming =
        compareRevisionDates(inc.updatedAt, current.updatedAt) > 0 ||
        (!current.audioTrack?.driveFileId && Boolean(inc.audioTrack?.driveFileId));
      if (shouldTakeIncoming) {
        const mergedAudioTrack =
          inc.audioTrack || current.audioTrack
            ? {
                ...(current.audioTrack || {}),
                ...(inc.audioTrack || {}),
                url: inc.audioTrack?.url || current.audioTrack?.url || '',
                fileName: inc.audioTrack?.fileName || current.audioTrack?.fileName || 'audio.mp3',
                defaultVolume:
                  inc.audioTrack?.defaultVolume ?? current.audioTrack?.defaultVolume ?? 0.7,
                loop: inc.audioTrack?.loop ?? current.audioTrack?.loop ?? true,
                ...(inc.audioTrack?.driveFileId || current.audioTrack?.driveFileId
                  ? { driveFileId: inc.audioTrack?.driveFileId || current.audioTrack?.driveFileId }
                  : {}),
              }
            : undefined;
        existingMap.set(cleanId, {
          ...inc,
          ...(mergedAudioTrack ? { audioTrack: mergedAudioTrack } : {}),
        });
        updatedSermons += 1;
      } else if (inc.audioTrack?.driveFileId && current.audioTrack && !current.audioTrack.driveFileId) {
        existingMap.set(cleanId, {
          ...current,
          audioTrack: {
            ...current.audioTrack,
            driveFileId: inc.audioTrack.driveFileId,
          },
        });
      }
    }
  }

  const nextSermons = Array.from(existingMap.values());
  const nextFolders = Array.from(new Set([...local.folders, ...incoming.folders]));
  const nextThemes = Array.from(new Set([...local.preachingThemes, ...incoming.preachingThemes]));

  const noteMap = new Map(local.quickNotes.map((n) => [n.id, n]));
  for (const n of incoming.quickNotes) {
    const prev = noteMap.get(n.id);
    if (!prev || String(n.updatedAt || '') > String(prev.updatedAt || '')) {
      noteMap.set(n.id, n);
    }
  }
  const nextNotes = Array.from(noteMap.values());

  const eventMap = new Map(local.events.map((ev) => [ev.id, ev]));
  for (const ev of incoming.events) {
    if (!eventMap.has(ev.id)) {
      eventMap.set(ev.id, ev);
    }
  }
  const nextEvents = Array.from(eventMap.values());

  const bgMap = new Map(local.backgroundAssets.map((bg) => [bg.id, bg]));
  for (const bg of incoming.backgroundAssets) {
    const prev = bgMap.get(bg.id);
    if (!prev || String(bg.updatedAt || '') > String(prev.updatedAt || '')) {
      bgMap.set(bg.id, bg);
    }
  }
  const nextBackgrounds = Array.from(bgMap.values()).slice(0, MAX_STORED_BACKGROUNDS);

  const highlightMap = new Map(local.savedHighlights.map((h) => [h.key, h]));
  for (const h of incoming.savedHighlights) {
    if (!highlightMap.has(h.key)) {
      highlightMap.set(h.key, h);
    }
  }
  const nextHighlights = Array.from(highlightMap.values());

  return {
    merged: {
      sermons: nextSermons,
      folders: nextFolders,
      preachingThemes: nextThemes,
      quickNotes: nextNotes,
      events: nextEvents,
      backgroundAssets: nextBackgrounds,
      savedHighlights: nextHighlights,
      preacherName: local.preacherName.trim() ? local.preacherName : incoming.preacherName || '',
      bibleVersion: local.bibleVersion || incoming.bibleVersion || 'NVI',
      slideTheme: local.slideTheme || incoming.slideTheme || 'noir',
    },
    addedSermons,
    updatedSermons,
  };
}
