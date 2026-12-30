import {
  DEFAULT_BLOB_WORKSPACE_UID,
  deleteUserVercelBlob,
  isVercelBlobConfigured,
} from '../../server/blobStorage';
import { formatReadableError } from '../../src/utils/errorFormat';
import {
  applyCorsAndSecurityHeaders,
  checkOptionalAuth,
  queryParam,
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
  const target = String(
    body.url || body.pathname || body.path || queryParam(req, 'url') || queryParam(req, 'pathname') || ''
  ).trim();

  if (!target) {
    sendJson(res, 400, { ok: false, error: 'Informe a URL ou caminho do arquivo para excluir.' });
    return;
  }

  try {
    await deleteUserVercelBlob(target, DEFAULT_BLOB_WORKSPACE_UID);
    sendJson(res, 200, { ok: true });
  } catch (err) {
    const message = formatReadableError(err, 'Não foi possível excluir o arquivo do Vercel Blob.');
    const status = /própria conta|inválid|Apenas arquivos/i.test(message) ? 403 : 502;
    sendJson(res, status, { ok: false, error: message });
  }
}
