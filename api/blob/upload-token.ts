import {
  createDirectVercelBlobUploadToken,
  DEFAULT_BLOB_WORKSPACE_UID,
  isVercelBlobConfigured,
  VERCEL_BLOB_STORE_NAME,
} from '../../server/blobStorage';
import { formatReadableError } from '../../src/utils/errorFormat';
import {
  applyCorsAndSecurityHeaders,
  checkOptionalAuth,
  readJsonBody,
  sendJson,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../_helpers';

export default async function handler(
  req: VercelLikeRequest,
  res: VercelLikeResponse
): Promise<void> {
  if (applyCorsAndSecurityHeaders(req, res)) return;
  if (!checkOptionalAuth(req, res)) return;

  if (String(req.method || '').toUpperCase() !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Método não permitido.' });
    return;
  }

  if (!isVercelBlobConfigured()) {
    sendJson(res, 503, {
      ok: false,
      code: 'BLOB_NOT_CONFIGURED',
      error:
        'Armazenamento Vercel Blob não configurado. Defina a variável BLOB_READ_WRITE_TOKEN nas variáveis de ambiente.',
    });
    return;
  }

  const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>));
  const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : '';
  const fileSize = Number(body.fileSize);
  const contentType = typeof body.contentType === 'string' ? body.contentType.trim() : undefined;
  const rawCategory = typeof body.category === 'string' ? body.category.trim() : undefined;
  const prefixId = typeof body.prefixId === 'string' ? body.prefixId.trim() : undefined;
  const validCategories = new Set(['audio', 'backgrounds', 'documents', 'uploads']);
  const category =
    rawCategory && validCategories.has(rawCategory)
      ? (rawCategory as 'audio' | 'backgrounds' | 'documents' | 'uploads')
      : undefined;

  try {
    const issued = await createDirectVercelBlobUploadToken({
      uid: DEFAULT_BLOB_WORKSPACE_UID,
      fileName,
      fileSize,
      contentType,
      category,
      prefixId,
    });
    sendJson(res, 200, {
      ok: true,
      store: VERCEL_BLOB_STORE_NAME,
      access: 'public',
      ...issued,
    });
  } catch (err) {
    const message = formatReadableError(
      err,
      'Falha ao gerar token de envio direto para o Vercel Blob.'
    );
    const status = /excede o limite|não são permitidos|vazio|válid|Selecione/i.test(message)
      ? 400
      : /BLOB_READ_WRITE_TOKEN|não configurado/i.test(message)
      ? 503
      : 502;
    sendJson(res, status, { ok: false, error: message });
  }
}
