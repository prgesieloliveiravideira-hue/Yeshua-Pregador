import {
  DEFAULT_BLOB_WORKSPACE_UID,
  isVercelBlobConfigured,
  listUserVercelBlobs,
  VERCEL_BLOB_STORE_NAME,
} from '../../server/blobStorage';
import { formatReadableError } from '../../src/utils/errorFormat';
import {
  applyCorsAndSecurityHeaders,
  checkOptionalAuth,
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

  try {
    const files = await listUserVercelBlobs(DEFAULT_BLOB_WORKSPACE_UID);
    sendJson(res, 200, {
      ok: true,
      store: VERCEL_BLOB_STORE_NAME,
      access: 'public',
      files,
    });
  } catch (err) {
    sendJson(res, 502, {
      ok: false,
      error: formatReadableError(err, 'Não foi possível listar seus arquivos no Vercel Blob.'),
    });
  }
}
