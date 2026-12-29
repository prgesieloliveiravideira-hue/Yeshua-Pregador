import { sanitizeId } from './sermonSync';
import { formatReadableError } from './errorFormat';
import { apiUrl } from './apiConfig';

export const VERCEL_BLOB_STORE_NAME = 'yeshua-pregador-g3ps-blob';

export type StorageUploadCategory = 'audio' | 'backgrounds' | 'documents' | 'uploads';

export interface StoredCloudFileItem {
  id: string;
  name: string;
  fullPath: string;
  category: StorageUploadCategory;
  url: string;
  sizeBytes: number;
  contentType: string;
  updatedAt?: string;
}

export interface StorageUploadResult {
  url: string;
  storagePath: string;
  fileName: string;
  sizeBytes: number;
  contentType: string;
  category: StorageUploadCategory;
}

export const CATEGORY_MAX_BYTES: Record<StorageUploadCategory, number> = {
  audio: 100 * 1024 * 1024,
  backgrounds: 25 * 1024 * 1024,
  documents: 250 * 1024 * 1024,
  uploads: 250 * 1024 * 1024,
};

export function getCategoryMaxBytes(category: StorageUploadCategory): number {
  return CATEGORY_MAX_BYTES[category] ?? CATEGORY_MAX_BYTES.uploads;
}

const BLOCKED_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.sh',
  '.msi',
  '.scr',
  '.ps1',
  '.vbs',
  '.js',
  '.mjs',
  '.html',
  '.htm',
  '.svg',
]);

const DOCUMENT_EXTENSIONS = new Set(['.pdf', '.docx', '.doc', '.pptx', '.ppt', '.txt', '.md', '.json']);
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

function getLowerExtension(fileName: string): string {
  const base = String(fileName || '').trim().split(/[\\/]/).pop() || '';
  const idx = base.lastIndexOf('.');
  return idx >= 0 ? base.slice(idx).toLowerCase() : '';
}

export function sanitizeStorageFileName(rawName: string, fallbackExt = ''): string {
  const base = String(rawName || '')
    .trim()
    .split(/[\\/]/)
    .pop() || '';
  const withoutTraversal = base.replace(/\.\.+/g, '.');
  const dotIdx = withoutTraversal.lastIndexOf('.');
  const rawStem = dotIdx > 0 ? withoutTraversal.slice(0, dotIdx) : withoutTraversal;
  const rawExt = dotIdx > 0 ? withoutTraversal.slice(dotIdx) : fallbackExt;

  const cleanStem = rawStem
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42) || 'arquivo';

  const cleanExt = rawExt
    .toLowerCase()
    .replace(/[^a-z0-9.]/g, '')
    .slice(0, 12);

  return `${cleanStem}${cleanExt}`;
}

export function buildUserStoragePath(
  uidRaw: string,
  category: StorageUploadCategory,
  fileName: string,
  prefixId?: string
): string {
  const uid = sanitizeId(uidRaw, 'user');
  const cleanName = sanitizeStorageFileName(fileName);
  const stamp = prefixId
    ? sanitizeId(prefixId, 'f').slice(0, 24)
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return `users/${uid}/${category}/${stamp}-${cleanName}`;
}

export function inferStorageCategoryFromFile(file: {
  name: string;
  type?: string;
}): StorageUploadCategory {
  const ext = getLowerExtension(file.name);
  const mime = String(file.type || '').toLowerCase();
  if (mime.startsWith('audio/') || ext === '.mp3' || ext === '.wav' || ext === '.m4a' || ext === '.ogg') {
    return 'audio';
  }
  if (mime.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) {
    return 'backgrounds';
  }
  if (DOCUMENT_EXTENSIONS.has(ext)) {
    return 'documents';
  }
  return 'uploads';
}

export function validateStorageUploadFile(
  file: { name: string; size: number; type?: string },
  category?: StorageUploadCategory
): { ok: true; category: StorageUploadCategory } | { ok: false; error: string } {
  if (!file || !file.name) {
    return { ok: false, error: 'Selecione um arquivo válido para enviar.' };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: 'O arquivo selecionado está vazio.' };
  }

  const ext = getLowerExtension(file.name);
  if (BLOCKED_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: 'Por segurança, arquivos executáveis ou HTML/scripts não são permitidos.',
    };
  }

  const resolvedCategory = category || inferStorageCategoryFromFile(file);
  const maxBytes = CATEGORY_MAX_BYTES[resolvedCategory];
  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return {
      ok: false,
      error: `O arquivo excede o limite máximo de ${maxMb} MB para esta categoria.`,
    };
  }

  const mime = String(file.type || '').toLowerCase();
  if (resolvedCategory === 'audio' && !mime.startsWith('audio/') && ext !== '.mp3' && ext !== '.wav' && ext !== '.m4a' && ext !== '.ogg') {
    return {
      ok: false,
      error: 'Selecione um arquivo de áudio válido (.mp3 ou áudio compatível).',
    };
  }

  if (resolvedCategory === 'backgrounds' && !mime.startsWith('image/') && !IMAGE_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: 'Selecione uma imagem válida (.jpg, .png, .webp).',
    };
  }

  return { ok: true, category: resolvedCategory };
}

let sessionBlobUnavailableFlag = false;

export function isVercelBlobUnavailable(): boolean {
  if (sessionBlobUnavailableFlag) return true;
  try {
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage.getItem('yeshua_vercel_blob_unavailable') === '1';
    }
  } catch {}
  return false;
}

export function markVercelBlobUnavailable(): void {
  sessionBlobUnavailableFlag = true;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem('yeshua_vercel_blob_unavailable', '1');
    }
  } catch {}
}

export function resetVercelBlobAvailability(): void {
  sessionBlobUnavailableFlag = false;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('yeshua_vercel_blob_unavailable');
    }
  } catch {}
}

// Compatibility aliases kept for existing callers/tests
export const isFirebaseStorageUnavailable = isVercelBlobUnavailable;
export const markFirebaseStorageUnavailable = markVercelBlobUnavailable;
export const resetFirebaseStorageAvailability = resetVercelBlobAvailability;

export function mapStorageError(err: unknown): string {
  const raw = formatReadableError(err, 'Falha ao enviar ou ler arquivo no Vercel Blob.');
  if (/BLOB_READ_WRITE_TOKEN|não configurado/i.test(raw)) {
    return 'Armazenamento Vercel Blob não está configurado neste ambiente. Verifique a variável BLOB_READ_WRITE_TOKEN.';
  }
  if (/401|Faça login|Sessão inválida/i.test(raw)) {
    return 'Faça login com sua conta para enviar ou gerenciar arquivos no Vercel Blob.';
  }
  if (/403|própria conta/i.test(raw)) {
    return 'Permissão negada: você só pode gerenciar arquivos da sua própria conta.';
  }
  if (/404|not found|não encontrado/i.test(raw)) {
    return 'Arquivo ou rota de envio não encontrada no servidor.';
  }
  return raw;
}

export const mapFirebaseStorageError = mapStorageError;

export function isVercelBlobUrl(urlRaw: unknown): boolean {
  if (typeof urlRaw !== 'string') return false;
  const trimmed = urlRaw.trim();
  return /^https:\/\/[^/]+\.public\.blob\.vercel-storage\.com\//i.test(trimmed);
}

export function isCloudStorageUrl(urlRaw: unknown): boolean {
  if (isVercelBlobUrl(urlRaw)) return true;
  if (typeof urlRaw !== 'string') return false;
  const trimmed = urlRaw.trim();
  return (
    /^https:\/\/firebasestorage\.googleapis\.com\//i.test(trimmed) ||
    /^gs:\/\//i.test(trimmed)
  );
}

export const isFirebaseStorageUrl = isCloudStorageUrl;

async function getCurrentFirebaseIdToken(): Promise<string> {
  if (typeof window === 'undefined') {
    throw new Error('Autenticação disponível apenas no navegador.');
  }
  const { auth } = await import('../firebase');
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Faça login com sua conta para enviar arquivos ao Vercel Blob.');
  }
  return currentUser.getIdToken();
}

export async function uploadFileToVercelBlob(params: {
  uid?: string;
  file: File | Blob;
  fileName?: string;
  contentType?: string;
  category?: StorageUploadCategory;
  prefixId?: string;
  onProgress?: (percent: number) => void;
  idToken?: string;
  fetchFn?: typeof fetch;
}): Promise<StorageUploadResult> {
  const resolvedName =
    params.fileName || (params.file instanceof File ? params.file.name : 'arquivo.bin');
  const resolvedType =
    params.contentType ||
    (params.file instanceof File ? params.file.type : params.file.type) ||
    'application/octet-stream';

  const check = validateStorageUploadFile(
    { name: resolvedName, size: params.file.size, type: resolvedType },
    params.category
  );
  if (!check.ok) {
    throw new Error(check.error);
  }

  const token = params.idToken || (await getCurrentFirebaseIdToken());
  const fileForForm =
    params.file instanceof File
      ? params.file
      : new File([params.file], resolvedName, { type: resolvedType });

  // Preferred path in browser: direct-to-Vercel-Blob upload using a short-lived
  // scoped client token (bypasses Vercel 4.5 MB payload cap and Render RAM limits).
  if (typeof window !== 'undefined' && !params.fetchFn) {
    let shouldFallbackToServerUpload = false;
    try {
      const tokenRes = await fetch(apiUrl('/api/blob/upload-token'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileName: resolvedName,
          fileSize: params.file.size,
          contentType: resolvedType,
          category: check.category,
          prefixId: params.prefixId,
        }),
      });

      if (tokenRes.status === 404) {
        shouldFallbackToServerUpload = true;
      } else {
        const tokenData = (await tokenRes.json().catch(() => null)) as {
          ok?: boolean;
          clientToken?: string;
          pathname?: string;
          contentType?: string;
          category?: StorageUploadCategory;
          error?: unknown;
          code?: string;
        } | null;

        if (!tokenRes.ok || !tokenData?.ok || !tokenData.clientToken || !tokenData.pathname) {
          if (tokenRes.status === 503 || tokenData?.code === 'BLOB_NOT_CONFIGURED') {
            markVercelBlobUnavailable();
          }
          throw new Error(
            formatReadableError(
              tokenData?.error,
              `Falha ao preparar envio direto para o Vercel Blob (HTTP ${tokenRes.status}).`
            )
          );
        }

        const { put } = await import('@vercel/blob/client');
        const uploadContentType = tokenData.contentType || resolvedType;
        const blob = await put(tokenData.pathname, fileForForm, {
          access: 'public',
          token: tokenData.clientToken,
          contentType: uploadContentType,
          multipart: fileForForm.size > 4 * 1024 * 1024,
          onUploadProgress: params.onProgress
            ? (evt) => {
                const pct = Math.min(100, Math.max(0, Math.round(evt.percentage || 0)));
                params.onProgress?.(pct);
              }
            : undefined,
        });

        params.onProgress?.(100);
        return {
          url: blob.url,
          storagePath: blob.pathname || tokenData.pathname,
          fileName: resolvedName,
          sizeBytes: params.file.size,
          contentType: blob.contentType || uploadContentType,
          category: tokenData.category || check.category,
        };
      }
    } catch (directErr) {
      if (!shouldFallbackToServerUpload) {
        throw directErr;
      }
    }
  }

  const formData = new FormData();
  formData.append('file', fileForForm, resolvedName);
  formData.append('fileName', resolvedName);
  formData.append('contentType', resolvedType);
  formData.append('category', check.category);
  if (params.prefixId) {
    formData.append('prefixId', params.prefixId);
  }

  if (params.onProgress && typeof XMLHttpRequest !== 'undefined' && !params.fetchFn) {
    return new Promise<StorageUploadResult>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', apiUrl('/api/upload'), true);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          const pct = Math.min(100, Math.max(0, Math.round((evt.loaded / evt.total) * 100)));
          params.onProgress?.(pct);
        }
      };

      xhr.onerror = () => {
        reject(new Error('Falha de rede ao enviar arquivo para o Vercel Blob.'));
      };

      xhr.onload = () => {
        let data: {
          ok?: boolean;
          url?: string;
          storagePath?: string;
          pathname?: string;
          fileName?: string;
          sizeBytes?: number;
          contentType?: string;
          category?: StorageUploadCategory;
          error?: unknown;
          code?: string;
        } | null = null;
        try {
          data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        } catch {
          data = null;
        }

        if (xhr.status >= 200 && xhr.status < 300 && data?.ok && data.url) {
          params.onProgress?.(100);
          resolve({
            url: data.url,
            storagePath: data.storagePath || data.pathname || data.url,
            fileName: data.fileName || resolvedName,
            sizeBytes: data.sizeBytes ?? params.file.size,
            contentType: data.contentType || resolvedType,
            category: data.category || check.category,
          });
          return;
        }

        if (xhr.status === 503 || data?.code === 'BLOB_NOT_CONFIGURED') {
          markVercelBlobUnavailable();
        }
        const errMsg = formatReadableError(
          data?.error,
          `Falha ao enviar arquivo para o Vercel Blob (HTTP ${xhr.status}).`
        );
        reject(new Error(errMsg));
      };

      xhr.send(formData);
    });
  }

  const doFetch = params.fetchFn || fetch;
  const res = await doFetch(apiUrl('/api/upload'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    url?: string;
    storagePath?: string;
    pathname?: string;
    fileName?: string;
    sizeBytes?: number;
    contentType?: string;
    category?: StorageUploadCategory;
    error?: unknown;
    code?: string;
  } | null;

  if (!res.ok || !data?.ok || !data.url) {
    if (res.status === 503 || data?.code === 'BLOB_NOT_CONFIGURED') {
      markVercelBlobUnavailable();
    }
    throw new Error(
      formatReadableError(
        data?.error,
        `Falha ao enviar arquivo para o Vercel Blob (HTTP ${res.status}).`
      )
    );
  }

  params.onProgress?.(100);
  return {
    url: data.url,
    storagePath: data.storagePath || data.pathname || data.url,
    fileName: data.fileName || resolvedName,
    sizeBytes: data.sizeBytes ?? params.file.size,
    contentType: data.contentType || resolvedType,
    category: data.category || check.category,
  };
}

// Compatibility alias for existing callers
export const uploadFileToFirebaseStorage = uploadFileToVercelBlob;

export interface AudioFallbackUploadResult {
  url: string;
  fileName: string;
  source: 'vercel-blob' | 'firebase' | 'server';
}

export async function uploadAudioFileWithFallback(params: {
  uid?: string | null;
  file: File | Blob;
  fileName?: string;
  contentType?: string;
  prefixId?: string;
  onProgress?: (percent: number) => void;
  firebaseUploadFn?: typeof uploadFileToVercelBlob;
  blobUploadFn?: typeof uploadFileToVercelBlob;
  fetchFn?: typeof fetch;
}): Promise<AudioFallbackUploadResult> {
  const resolvedName =
    params.fileName || (params.file instanceof File ? params.file.name : 'audio-mensagem.mp3');
  const resolvedType =
    params.contentType ||
    (params.file instanceof File ? params.file.type : params.file.type) ||
    'audio/mpeg';

  const check = validateStorageUploadFile(
    { name: resolvedName, size: params.file.size, type: resolvedType },
    'audio'
  );
  if (!check.ok) {
    throw new Error(check.error);
  }

  const blobUpload = params.blobUploadFn || params.firebaseUploadFn || uploadFileToVercelBlob;
  const doFetch = params.fetchFn || fetch;

  if (params.uid && !isVercelBlobUnavailable()) {
    try {
      const stored = await blobUpload({
        uid: params.uid,
        file: params.file,
        fileName: resolvedName,
        contentType: resolvedType,
        category: 'audio',
        prefixId: params.prefixId,
        onProgress: params.onProgress,
      });
      return {
        url: stored.url,
        fileName: stored.fileName,
        source: 'vercel-blob',
      };
    } catch (err) {
      const msg = formatReadableError(err, '');
      if (
        /BLOB_READ_WRITE_TOKEN|não configurado|não está disponível|storage\/unknown|Permissão negada/i.test(
          msg
        )
      ) {
        markVercelBlobUnavailable();
      }
      if (params.onProgress) {
        params.onProgress(0);
      }
    }
  }

  const formData = new FormData();
  const fileForForm =
    params.file instanceof File
      ? params.file
      : new File([params.file], resolvedName, { type: resolvedType });
  formData.append('file', fileForForm);

  const res = await doFetch(apiUrl('/api/audio/upload'), {
    method: 'POST',
    body: formData,
  });
  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    url?: string;
    fileName?: string;
    error?: unknown;
  } | null;

  if (!res.ok || !data?.ok || !data.url) {
    throw new Error(
      formatReadableError(data?.error, 'Não foi possível enviar o áudio MP3. Tente novamente.')
    );
  }

  if (params.onProgress) {
    params.onProgress(100);
  }

  return {
    url: data.url.startsWith('/api/') ? apiUrl(data.url) : data.url,
    fileName: data.fileName || resolvedName,
    source: 'server',
  };
}

export async function listUserVercelBlobFiles(
  _uidRaw?: string,
  options?: { idToken?: string; fetchFn?: typeof fetch }
): Promise<StoredCloudFileItem[]> {
  const token = options?.idToken || (await getCurrentFirebaseIdToken());
  const doFetch = options?.fetchFn || fetch;
  const res = await doFetch(apiUrl('/api/blob/list'), {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    files?: StoredCloudFileItem[];
    error?: unknown;
  } | null;

  if (!res.ok || !data?.ok || !Array.isArray(data.files)) {
    throw new Error(
      formatReadableError(
        data?.error,
        'Não foi possível listar seus arquivos no Vercel Blob.'
      )
    );
  }

  return data.files;
}

export const listUserFirebaseStorageFiles = listUserVercelBlobFiles;

export async function deleteFileFromVercelBlob(
  storagePathOrUrl: string,
  _uidRaw?: string,
  options?: { idToken?: string; fetchFn?: typeof fetch }
): Promise<void> {
  const trimmed = String(storagePathOrUrl || '').trim();
  if (!trimmed) return;
  const token = options?.idToken || (await getCurrentFirebaseIdToken());
  const doFetch = options?.fetchFn || fetch;

  const isUrl = /^https?:\/\//i.test(trimmed);
  const res = await doFetch(apiUrl('/api/blob/delete'), {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(isUrl ? { url: trimmed } : { pathname: trimmed }),
  });

  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    error?: unknown;
  } | null;

  if (!res.ok || !data?.ok) {
    throw new Error(
      formatReadableError(
        data?.error,
        'Não foi possível excluir o arquivo do Vercel Blob.'
      )
    );
  }
}

export const deleteFileFromFirebaseStorage = deleteFileFromVercelBlob;
