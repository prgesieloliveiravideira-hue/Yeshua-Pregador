import {
  deleteObject,
  getDownloadURL,
  getMetadata,
  listAll,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { storage } from '../firebase';
import { sanitizeId } from './sermonSync';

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

const CATEGORY_MAX_BYTES: Record<StorageUploadCategory, number> = {
  audio: 35 * 1024 * 1024,
  backgrounds: 10 * 1024 * 1024,
  documents: 25 * 1024 * 1024,
  uploads: 35 * 1024 * 1024,
};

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
  if (mime.startsWith('audio/') || ext === '.mp3' || ext === '.wav' || ext === '.m4a') {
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
  if (resolvedCategory === 'audio' && !mime.startsWith('audio/') && ext !== '.mp3') {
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

let sessionStorageUnavailableFlag = false;

const UNAVAILABLE_STORAGE_CODES = new Set([
  'storage/unknown',
  'storage/bucket-not-found',
  'storage/project-not-found',
  'storage/unauthorized',
]);

function extractStorageErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = String((err as { code?: unknown }).code || '').trim();
    if (code) return code;
  }
  if (err instanceof Error) {
    const match = err.message.match(/storage\/[a-z-]+/i);
    if (match) return match[0].toLowerCase();
  }
  return '';
}

export function isFirebaseStorageUnavailable(): boolean {
  if (sessionStorageUnavailableFlag) return true;
  try {
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage.getItem('yeshua_fb_storage_unavailable') === '1';
    }
  } catch {}
  return false;
}

export function markFirebaseStorageUnavailable(): void {
  sessionStorageUnavailableFlag = true;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem('yeshua_fb_storage_unavailable', '1');
    }
  } catch {}
}

export function resetFirebaseStorageAvailability(): void {
  sessionStorageUnavailableFlag = false;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('yeshua_fb_storage_unavailable');
    }
  } catch {}
}

export function mapFirebaseStorageError(err: unknown): string {
  const code = extractStorageErrorCode(err);

  switch (code) {
    case 'storage/unauthenticated':
      return 'Faça login com sua conta para enviar arquivos ao Firebase Storage.';
    case 'storage/unauthorized':
      return 'Permissão negada no Firebase Storage. Verifique se as regras do bucket permitem gravação em users/{uid}/... para usuários autenticados.';
    case 'storage/canceled':
      return 'O envio do arquivo foi cancelado.';
    case 'storage/quota-exceeded':
      return 'A cota do Firebase Storage foi atingida.';
    case 'storage/retry-limit-exceeded':
      return 'Conexão instável durante o envio. Verifique sua internet e tente novamente.';
    case 'storage/object-not-found':
      return 'Arquivo não encontrado no Firebase Storage.';
    case 'storage/bucket-not-found':
      return 'O Firebase Storage não está configurado neste projeto.';
    case 'storage/project-not-found':
      return 'Projeto do Firebase Storage não encontrado.';
    case 'storage/unknown':
      return 'O Firebase Storage não está disponível neste projeto no momento. O áudio será salvo no servidor do aplicativo.';
    default:
      if (err instanceof Error && err.message.trim()) {
        return err.message;
      }
      return 'Falha ao enviar ou ler arquivo no Firebase Storage.';
  }
}

export function isFirebaseStorageUrl(urlRaw: unknown): boolean {
  if (typeof urlRaw !== 'string') return false;
  const trimmed = urlRaw.trim();
  return /^https:\/\/firebasestorage\.googleapis\.com\//i.test(trimmed) || /^gs:\/\//i.test(trimmed);
}

export async function uploadFileToFirebaseStorage(params: {
  uid: string;
  file: File | Blob;
  fileName?: string;
  contentType?: string;
  category?: StorageUploadCategory;
  prefixId?: string;
  onProgress?: (percent: number) => void;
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

  const storagePath = buildUserStoragePath(
    params.uid,
    check.category,
    resolvedName,
    params.prefixId
  );
  const storageRef = ref(storage, storagePath);

  return new Promise<StorageUploadResult>((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, params.file, {
      contentType: resolvedType,
      customMetadata: {
        originalName: resolvedName.slice(0, 140),
        category: check.category,
      },
    });

    task.on(
      'state_changed',
      (snapshot) => {
        if (params.onProgress && snapshot.totalBytes > 0) {
          const pct = Math.min(
            100,
            Math.max(0, Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100))
          );
          params.onProgress(pct);
        }
      },
      (err) => {
        reject(new Error(mapFirebaseStorageError(err)));
      },
      () => {
        void getDownloadURL(task.snapshot.ref)
          .then((url) => {
            resolve({
              url,
              storagePath,
              fileName: resolvedName,
              sizeBytes: params.file.size,
              contentType: resolvedType,
              category: check.category,
            });
          })
          .catch((err) => {
            reject(new Error(mapFirebaseStorageError(err)));
          });
      }
    );
  });
}

export interface AudioFallbackUploadResult {
  url: string;
  fileName: string;
  source: 'firebase' | 'server';
}

export async function uploadAudioFileWithFallback(params: {
  uid?: string | null;
  file: File | Blob;
  fileName?: string;
  contentType?: string;
  prefixId?: string;
  onProgress?: (percent: number) => void;
  firebaseUploadFn?: typeof uploadFileToFirebaseStorage;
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

  const firebaseUpload = params.firebaseUploadFn || uploadFileToFirebaseStorage;
  const doFetch = params.fetchFn || fetch;

  if (params.uid && !isFirebaseStorageUnavailable()) {
    try {
      const stored = await firebaseUpload({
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
        source: 'firebase',
      };
    } catch (err) {
      const code = extractStorageErrorCode(err);
      if (
        UNAVAILABLE_STORAGE_CODES.has(code) ||
        /não está disponível|não está configurado|Permissão negada no Firebase Storage|unknown/i.test(
          err instanceof Error ? err.message : ''
        )
      ) {
        markFirebaseStorageUnavailable();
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

  const res = await doFetch('/api/audio/upload', {
    method: 'POST',
    body: formData,
  });
  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    url?: string;
    fileName?: string;
    error?: string;
  } | null;

  if (!res.ok || !data?.ok || !data.url) {
    throw new Error(data?.error || 'Não foi possível enviar o áudio MP3. Tente novamente.');
  }

  if (params.onProgress) {
    params.onProgress(100);
  }

  return {
    url: data.url,
    fileName: data.fileName || resolvedName,
    source: 'server',
  };
}

export async function listUserFirebaseStorageFiles(
  uidRaw: string
): Promise<StoredCloudFileItem[]> {
  const uid = sanitizeId(uidRaw, 'user');
  const categories: StorageUploadCategory[] = ['audio', 'backgrounds', 'documents', 'uploads'];
  const items: StoredCloudFileItem[] = [];

  await Promise.all(
    categories.map(async (category) => {
      try {
        const folderRef = ref(storage, `users/${uid}/${category}`);
        const res = await listAll(folderRef);
        await Promise.all(
          res.items.slice(0, 50).map(async (itemRef) => {
            try {
              const [meta, url] = await Promise.all([
                getMetadata(itemRef),
                getDownloadURL(itemRef),
              ]);
              const displayName =
                meta.customMetadata?.originalName ||
                itemRef.name.replace(/^[a-z0-9]+-[a-z0-9]+-/, '') ||
                itemRef.name;
              items.push({
                id: itemRef.fullPath,
                name: displayName,
                fullPath: itemRef.fullPath,
                category,
                url,
                sizeBytes: meta.size || 0,
                contentType: meta.contentType || 'application/octet-stream',
                updatedAt: meta.updated || meta.timeCreated,
              });
            } catch {
              // Skip unreadable individual object without failing full listing
            }
          })
        );
      } catch (err) {
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        if (code === 'storage/unauthorized') {
          throw new Error(mapFirebaseStorageError(err));
        }
      }
    })
  );

  return items.sort((a, b) =>
    String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
  );
}

export async function deleteFileFromFirebaseStorage(
  storagePathOrUrl: string,
  uidRaw?: string
): Promise<void> {
  const trimmed = String(storagePathOrUrl || '').trim();
  if (!trimmed) return;
  try {
    const fileRef = ref(storage, trimmed);
    if (uidRaw) {
      const uid = sanitizeId(uidRaw, 'user');
      if (!fileRef.fullPath.startsWith(`users/${uid}/`)) {
        throw new Error('Você só pode excluir arquivos da sua própria conta.');
      }
    }
    await deleteObject(fileRef);
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'storage/object-not-found') return;
    throw new Error(mapFirebaseStorageError(err));
  }
}
