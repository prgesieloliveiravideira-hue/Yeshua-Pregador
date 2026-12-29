import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { del, list, put } from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { sanitizeId } from '../src/utils/sermonSync';
import { formatReadableError } from '../src/utils/errorFormat';
import {
  buildUserStoragePath,
  getCategoryMaxBytes,
  inferStorageCategoryFromFile,
  type StorageUploadCategory,
  type StoredCloudFileItem,
  validateStorageUploadFile,
} from '../src/utils/firebaseStorageSync';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const VERCEL_BLOB_STORE_NAME = 'yeshua-pregador-g3ps-blob';
export const MAX_VERCEL_BLOB_UPLOAD_BYTES = 100 * 1024 * 1024;
const DIRECT_TOKEN_TTL_MS = 15 * 60 * 1000;

interface VerifiedTokenCacheEntry {
  uid: string;
  email?: string;
  expiresAtMs: number;
}

const verifiedTokenCache = new Map<string, VerifiedTokenCacheEntry>();
const TOKEN_CACHE_TTL_MS = 2 * 60 * 1000;

let cachedFirebaseWebApiKey: string | null | undefined;

function readFirebaseWebApiKey(): string | null {
  if (cachedFirebaseWebApiKey !== undefined) {
    return cachedFirebaseWebApiKey;
  }
  const envKey = String(
    process.env.FIREBASE_WEB_API_KEY || process.env.VITE_FIREBASE_API_KEY || ''
  ).trim();
  if (envKey) {
    cachedFirebaseWebApiKey = envKey;
    return envKey;
  }
  try {
    const cfgPath = path.resolve(__dirname, '..', 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: unknown };
      const key = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '';
      if (key) {
        cachedFirebaseWebApiKey = key;
        return key;
      }
    }
  } catch {
    // Ignore config read errors
  }
  cachedFirebaseWebApiKey = null;
  return null;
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

export async function verifyFirebaseIdToken(
  idToken: string,
  fetchFn: typeof fetch = fetch
): Promise<{ ok: true; uid: string; email?: string } | { ok: false; status: number; error: string }> {
  const cleanToken = String(idToken || '').trim();
  if (!cleanToken) {
    return {
      ok: false,
      status: 401,
      error: 'Faça login com sua conta para acessar o armazenamento na nuvem.',
    };
  }

  const now = Date.now();
  const cached = verifiedTokenCache.get(cleanToken);
  if (cached && cached.expiresAtMs > now) {
    return { ok: true, uid: cached.uid, email: cached.email };
  }

  const apiKey = readFirebaseWebApiKey();
  if (!apiKey) {
    return {
      ok: false,
      status: 500,
      error: 'Configuração de autenticação Firebase indisponível no servidor.',
    };
  }

  try {
    const res = await fetchFn(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: cleanToken }),
      }
    );
    const data = (await res.json().catch(() => null)) as {
      users?: Array<{ localId?: string; email?: string }>;
      error?: { message?: string };
    } | null;

    if (!res.ok || !data?.users?.[0]?.localId) {
      return {
        ok: false,
        status: 401,
        error: 'Sessão inválida ou expirada. Faça login novamente para continuar.',
      };
    }

    const uid = sanitizeId(data.users[0].localId, '');
    if (!uid) {
      return { ok: false, status: 401, error: 'Identificador de usuário inválido.' };
    }

    const email = typeof data.users[0].email === 'string' ? data.users[0].email : undefined;
    if (verifiedTokenCache.size > 500) {
      verifiedTokenCache.clear();
    }
    verifiedTokenCache.set(cleanToken, {
      uid,
      email,
      expiresAtMs: now + TOKEN_CACHE_TTL_MS,
    });

    return { ok: true, uid, email };
  } catch (err) {
    return {
      ok: false,
      status: 503,
      error: formatReadableError(err, 'Não foi possível validar sua sessão no momento.'),
    };
  }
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
