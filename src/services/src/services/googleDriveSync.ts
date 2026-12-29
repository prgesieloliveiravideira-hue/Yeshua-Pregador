import {
  SermonRecord,
  getAllSermons,
  getPendingSermons,
  getSyncMeta,
  saveSermonLocal,
  setSyncMeta,
} from './localDb';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_NAME = 'Yeshua-Pregador';
const META_LAST_SYNC = 'lastSyncTime';
const META_FOLDER_ID = 'driveFolderId';
const TOKEN_KEY = 'yeshua_drive_access_token';
const TOKEN_EXP_KEY = 'yeshua_drive_token_exp';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string;

function loadGoogleIdentityScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if ((window as any).google?.accounts?.oauth2) {
      resolve();
      return;
    }
    const existing = document.getElementById('google-identity-services');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Falha ao carregar Google OAuth.')));
      return;
    }
    const script = document.createElement('script');
    script.id = 'google-identity-services';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Falha ao carregar script do Google.'));
    document.head.appendChild(script);
  });
}

export function getSavedAccessToken(): string | null {
  const token = localStorage.getItem(TOKEN_KEY);
  const exp = Number(localStorage.getItem(TOKEN_EXP_KEY) || '0');
  if (!token || Date.now() >= exp) return null;
  return token;
}

export function isDriveConnected(): boolean {
  return Boolean(getSavedAccessToken());
}

export function disconnectGoogleDrive(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_EXP_KEY);
}

export async function connectGoogleDrive(): Promise<string> {
  if (!GOOGLE_CLIENT_ID) {
    throw new Error('VITE_GOOGLE_CLIENT_ID não está configurado.');
  }

  await loadGoogleIdentityScript();

  return new Promise((resolve, reject) => {
    const tokenClient = (window as any).google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: DRIVE_SCOPE,
      callback: (response: any) => {
        if (response?.error) {
          reject(new Error(response.error_description || response.error));
          return;
        }
        const expiresInMs = (Number(response.expires_in) || 3500) * 1000;
        localStorage.setItem(TOKEN_KEY, response.access_token);
        localStorage.setItem(TOKEN_EXP_KEY, String(Date.now() + expiresInMs - 60_000));
        resolve(response.access_token);
      },
    });
    tokenClient.requestAccessToken({ prompt: 'consent' });
  });
}

async function driveFetch(url: string, token: string, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Erro na API do Google Drive (${res.status}): ${text}`);
  }
  return res;
}

async function getOrCreateFolderId(token: string): Promise<string> {
  const cached = await getSyncMeta(META_FOLDER_ID);
  if (cached) return cached;

  const q = encodeURIComponent(
    `name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1`,
    token
  );
  const data = await searchRes.json();

  if (data.files?.length > 0) {
    const id = data.files[0].id as string;
    await setSyncMeta(META_FOLDER_ID, id);
    return id;
  }

  const createRes = await driveFetch('https://www.googleapis.com/drive/v3/files', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const created = await createRes.json();
  await setSyncMeta(META_FOLDER_ID, created.id);
  return created.id as string;
}

function buildFileName(id: string): string {
  return `sermao_${id}.json`;
}

async function uploadSermonToDrive(
  sermon: SermonRecord,
  folderId: string,
  token: string
): Promise<string> {
  const metadata: Record<string, unknown> = {
    name: buildFileName(sermon.id),
    mimeType: 'application/json',
  };
  if (!sermon.driveFileId) {
    metadata.parents = [folderId];
  }

  const payload = JSON.stringify({
    id: sermon.id,
    title: sermon.title,
    content: sermon.content,
    updatedAt: sermon.updatedAt,
    deleted: sermon.deleted,
  });

  const boundary = '-------yeshua_boundary_314159';
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${payload}\r\n` +
    `--${boundary}--`;

  const url = sermon.driveFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${sermon.driveFileId}?uploadType=multipart&fields=id`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id';

  const method = sermon.driveFileId ? 'PATCH' : 'POST';

  const res = await driveFetch(url, token, {
    method,
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  const result = await res.json();
  return result.id as string;
}

function formatConflictDate(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(now.getDate())}/${pad(now.getMonth() + 1)} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export interface SyncResult {
  uploaded: number;
  downloaded: number;
  conflictsResolved: number;
}

export async function syncWithGoogleDrive(): Promise<SyncResult> {
  const token = getSavedAccessToken();
  if (!token) {
    throw new Error('Google Drive não conectado.');
  }

  const folderId = await getOrCreateFolderId(token);
  const lastSyncIso = await getSyncMeta(META_LAST_SYNC);

  let uploaded = 0;
  let downloaded = 0;
  let conflictsResolved = 0;

  // 1) Enviar apenas sermões locais pendentes (1 arquivo por sermão)
  const pending = await getPendingSermons();
  for (const sermon of pending) {
    const driveFileId = await uploadSermonToDrive(sermon, folderId, token);
    await saveSermonLocal({
      ...sermon,
      driveFileId,
      syncStatus: 'synced',
    });
    uploaded++;
  }

  // 2) Baixar do Drive apenas arquivos modificados desde o último sync (incremental)
  const qParts = [
    `'${folderId}' in parents`,
    `mimeType='application/json'`,
    `trashed=false`,
  ];
  if (lastSyncIso) {
    qParts.push(`modifiedTime > '${lastSyncIso}'`);
  }
  const q = encodeURIComponent(qParts.join(' and '));

  const listRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&pageSize=100`,
    token
  );
  const listData = await listRes.json();
  const remoteFiles: Array<{ id: string; name: string; modifiedTime: string }> = listData.files || [];

  const localAll = await getAllSermons(true);
  const localMap = new Map(localAll.map((s) => [s.id, s]));

  for (const file of remoteFiles) {
    const dlRes = await driveFetch(
      `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`,
      token
    );
    const remoteSermon = (await dlRes.json()) as Partial<SermonRecord>;
    if (!remoteSermon?.id) continue;

    const localSermon = localMap.get(remoteSermon.id);

    if (!localSermon) {
      // Só existe no Drive: baixa para o aparelho
      await saveSermonLocal({
        id: remoteSermon.id,
        title: remoteSermon.title || 'Sem título',
        content: remoteSermon.content,
        updatedAt: remoteSermon.updatedAt || Date.now(),
        deleted: Boolean(remoteSermon.deleted),
        syncStatus: 'synced',
        driveFileId: file.id,
      });
      downloaded++;
      continue;
    }

    // Se houve edição local pendente E edição mais recente diferente no Drive:
    // Regra de ouro: NUNCA apagar, criar cópia de conflito segura!
    if (
      (localSermon.syncStatus === 'pending' || localSermon.syncStatus === 'local_only') &&
      (remoteSermon.updatedAt || 0) !== localSermon.updatedAt
    ) {
      const conflictId = `${localSermon.id}_conflict_${Date.now()}`;
      const conflictTitle = `${localSermon.title} (Cópia de Conflito - ${formatConflictDate()})`;

      await saveSermonLocal({
        id: conflictId,
        title: conflictTitle,
        content: localSermon.content,
        updatedAt: Date.now(),
        deleted: false,
        syncStatus: 'pending',
      });

      await saveSermonLocal({
        id: remoteSermon.id,
        title: remoteSermon.title || localSermon.title,
        content: remoteSermon.content,
        updatedAt: remoteSermon.updatedAt || Date.now(),
        deleted: Boolean(remoteSermon.deleted),
        syncStatus: 'synced',
        driveFileId: file.id,
      });
      conflictsResolved++;
      continue;
    }

    // Atualização normal: mantém a versão com updatedAt mais recente
    if ((remoteSermon.updatedAt || 0) > localSermon.updatedAt) {
      await saveSermonLocal({
        id: remoteSermon.id,
        title: remoteSermon.title || localSermon.title,
        content: remoteSermon.content,
        updatedAt: remoteSermon.updatedAt || Date.now(),
        deleted: Boolean(remoteSermon.deleted),
        syncStatus: 'synced',
        driveFileId: file.id,
      });
      downloaded++;
    }
  }

  await setSyncMeta(META_LAST_SYNC, new Date().toISOString());
  return { uploaded, downloaded, conflictsResolved };
}

// Debounce de 3 segundos para evitar múltiplos uploads enquanto digita
let syncTimer: ReturnType<typeof setTimeout> | null = null;

export function scheduleBackgroundSync(delayMs = 3000): void {
  if (!isDriveConnected()) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncWithGoogleDrive().catch((err) => {
      console.warn('Sincronização em segundo plano adiada:', err);
    });
  }, delayMs);
}
