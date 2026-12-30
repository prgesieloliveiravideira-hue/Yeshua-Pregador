import path from 'path';
import { del, list, put } from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';

export const VERCEL_BLOB_STORE_NAME = 'yeshua-pregador-g3ps-blob';
export const DEFAULT_BLOB_WORKSPACE_UID = 'yeshua-main';
export const MAX_VERCEL_BLOB_UPLOAD_BYTES = 250 * 1024 * 1024;
const DIRECT_TOKEN_TTL_MS = 15 * 60 * 1000;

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

const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;

function sanitizeId(raw: string | undefined, fallbackPrefix = 'item'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 128);
  if (cleaned && ID_PATTERN.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}-${Date.now()}`.slice(0, 128);
}

const CATEGORY_MAX_BYTES: Record<StorageUploadCategory, number> = {
  audio: 100 * 1024 * 1024,
  backgrounds: 25 * 1024 * 1024,
  documents: 250 * 1024 * 1024,
  uploads: 250 * 1024 * 1024,
};

function getCategoryMaxBytes(category: StorageUploadCategory): number {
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

function sanitizeStorageFileName(rawName: string, fallbackExt = ''): string {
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

function buildUserStoragePath(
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

function inferStorageCategoryFromFile(file: {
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

function validateStorageUploadFile(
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

export function getBlobReadWriteToken(): string {
  return String(process.env.BLOB_READ_WRITE_TOKEN || '').trim();
}

export function isVercelBlobConfigured(): boolean {
  return Boolean(getBlobReadWriteToken());
}

export function parseBearerToken(authHeader: unknown): string | null {
  if (typeof authHeader !== 'string') return null;
  const match = authHeader.trim().match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim() || '';
  return token.length > 20 ? token : null;
}

export function isOwnedVercelBlobTarget(targetRaw: string, verifiedUid: string): {
  ok: true;
  target: string;
} | {
  ok: false;
  error: string;
} {
  const uid = sanitizeId(verifiedUid, '');
  const trimmed = String(targetRaw || '').trim();
  if (!uid || !trimmed) {
    return { ok: false, error: 'Caminho ou URL do arquivo inválido.' };
  }
  const userPrefix = `users/${uid}/`;

  if (/^https?:\/\//i.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return { ok: false, error: 'URL do Vercel Blob inválida.' };
    }
    if (
      parsed.protocol !== 'https:' ||
      !parsed.hostname.toLowerCase().endsWith('.public.blob.vercel-storage.com')
    ) {
      return { ok: false, error: 'Apenas arquivos do armazenamento Vercel Blob podem ser excluídos.' };
    }
    const decodedPath = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
    if (decodedPath.includes('..') || !decodedPath.startsWith(userPrefix)) {
      return { ok: false, error: 'Você só pode excluir arquivos da sua própria conta.' };
    }
    return { ok: true, target: trimmed };
  }

  const normalized = trimmed.replace(/^\/+/, '');
  if (normalized.includes('..') || !normalized.startsWith(userPrefix)) {
    return { ok: false, error: 'Você só pode excluir arquivos da sua própria conta.' };
  }
  return { ok: true, target: normalized };
}

function parseCategoryFromPathname(pathname: string): StorageUploadCategory {
  const parts = pathname.split('/');
  const cat = parts[2];
  if (cat === 'audio' || cat === 'backgrounds' || cat === 'documents' || cat === 'uploads') {
    return cat;
  }
  return inferStorageCategoryFromFile({ name: pathname });
}

function displayNameFromPathname(pathname: string): string {
  const base = pathname.split('/').pop() || pathname;
  return base.replace(/^[a-z0-9]+-[a-z0-9]+-/, '') || base;
}

function guessContentTypeFromFileName(fileName: string, fallback = 'application/octet-stream'): string {
  const lower = String(fileName || '').toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.pptx')) {
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  }
  if (lower.endsWith('.ppt')) return 'application/vnd.ms-powerpoint';
  if (lower.endsWith('.txt')) return 'text/plain; charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json';
  return fallback;
}

export async function putFileToVercelBlob(params: {
  uid: string;
  buffer: Buffer;
  fileName: string;
  contentType?: string;
  category?: StorageUploadCategory;
  prefixId?: string;
}): Promise<{
  url: string;
  pathname: string;
  storagePath: string;
  fileName: string;
  sizeBytes: number;
  contentType: string;
  category: StorageUploadCategory;
}> {
  const token = getBlobReadWriteToken();
  if (!token) {
    throw new Error(
      'Armazenamento Vercel Blob não configurado. Defina a variável de ambiente BLOB_READ_WRITE_TOKEN no servidor.'
    );
  }

  const resolvedType =
    params.contentType && params.contentType.trim() && params.contentType !== 'application/octet-stream'
      ? params.contentType.trim()
      : guessContentTypeFromFileName(params.fileName);

  const check = validateStorageUploadFile(
    { name: params.fileName, size: params.buffer.length, type: resolvedType },
    params.category
  );
  if (!check.ok) {
    throw new Error(check.error);
  }

  const pathname = buildUserStoragePath(
    params.uid,
    check.category,
    params.fileName,
    params.prefixId
  );

  const blob = await put(pathname, params.buffer, {
    access: 'public',
    contentType: resolvedType,
    token,
    addRandomSuffix: true,
  });

  return {
    url: blob.url,
    pathname: blob.pathname,
    storagePath: blob.pathname,
    fileName: params.fileName,
    sizeBytes: params.buffer.length,
    contentType: blob.contentType || resolvedType,
    category: check.category,
  };
}

export function prepareDirectVercelBlobUpload(params: {
  uid: string;
  fileName: string;
  fileSize: number;
  contentType?: string;
  category?: StorageUploadCategory;
  prefixId?: string;
}):
  | {
      ok: true;
      pathname: string;
      contentType: string;
      category: StorageUploadCategory;
      maxBytes: number;
    }
  | { ok: false; error: string } {
  const uid = sanitizeId(params.uid, '');
  if (!uid) {
    return { ok: false, error: 'Usuário inválido para envio de arquivo.' };
  }
  const cleanName = path.basename(String(params.fileName || '').trim());
  const resolvedType =
    params.contentType &&
    params.contentType.trim() &&
    params.contentType.trim() !== 'application/octet-stream'
      ? params.contentType.trim()
      : guessContentTypeFromFileName(cleanName);

  const check = validateStorageUploadFile(
    { name: cleanName, size: Number(params.fileSize), type: resolvedType },
    params.category
  );
  if (!check.ok) {
    return { ok: false, error: check.error };
  }

  const maxBytes = getCategoryMaxBytes(check.category);
  const pathname = buildUserStoragePath(uid, check.category, cleanName, params.prefixId);
  return {
    ok: true,
    pathname,
    contentType: resolvedType,
    category: check.category,
    maxBytes,
  };
}

export async function createDirectVercelBlobUploadToken(params: {
  uid: string;
  fileName: string;
  fileSize: number;
  contentType?: string;
  category?: StorageUploadCategory;
  prefixId?: string;
}): Promise<{
  clientToken: string;
  pathname: string;
  contentType: string;
  category: StorageUploadCategory;
  maxBytes: number;
}> {
  const token = getBlobReadWriteToken();
  if (!token) {
    throw new Error(
      'Armazenamento Vercel Blob não configurado. Defina a variável de ambiente BLOB_READ_WRITE_TOKEN no servidor.'
    );
  }

  const prepared = prepareDirectVercelBlobUpload(params);
  if (!prepared.ok) {
    throw new Error(prepared.error);
  }

  const clientToken = await generateClientTokenFromReadWriteToken({
    token,
    pathname: prepared.pathname,
    allowedContentTypes: [prepared.contentType],
    maximumSizeInBytes: prepared.maxBytes,
    addRandomSuffix: true,
    validUntil: Date.now() + DIRECT_TOKEN_TTL_MS,
  });

  return {
    clientToken,
    pathname: prepared.pathname,
    contentType: prepared.contentType,
    category: prepared.category,
    maxBytes: prepared.maxBytes,
  };
}

export async function listUserVercelBlobs(uidRaw: string): Promise<StoredCloudFileItem[]> {
  const token = getBlobReadWriteToken();
  if (!token) {
    throw new Error(
      'Armazenamento Vercel Blob não configurado. Defina a variável de ambiente BLOB_READ_WRITE_TOKEN no servidor.'
    );
  }

  const uid = sanitizeId(uidRaw, '');
  if (!uid) {
    throw new Error('Usuário inválido para listagem de arquivos.');
  }

  const result = await list({
    prefix: `users/${uid}/`,
    limit: 200,
    token,
  });

  const items: StoredCloudFileItem[] = (result.blobs || []).map((blob) => ({
    id: blob.pathname,
    name: displayNameFromPathname(blob.pathname),
    fullPath: blob.pathname,
    category: parseCategoryFromPathname(blob.pathname),
    url: blob.url,
    sizeBytes: blob.size || 0,
    contentType: guessContentTypeFromFileName(blob.pathname),
    updatedAt: blob.uploadedAt ? new Date(blob.uploadedAt).toISOString() : undefined,
  }));

  return items.sort((a, b) =>
    String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
  );
}

export async function deleteUserVercelBlob(
  targetRaw: string,
  verifiedUid: string
): Promise<void> {
  const token = getBlobReadWriteToken();
  if (!token) {
    throw new Error(
      'Armazenamento Vercel Blob não configurado. Defina a variável de ambiente BLOB_READ_WRITE_TOKEN no servidor.'
    );
  }

  const check = isOwnedVercelBlobTarget(targetRaw, verifiedUid);
  if (!check.ok) {
    throw new Error(check.error);
  }

  await del(check.target, { token });
}
