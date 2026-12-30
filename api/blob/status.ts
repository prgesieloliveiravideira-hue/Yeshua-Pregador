import {
  isVercelBlobConfigured,
  VERCEL_BLOB_STORE_NAME,
} from '../../server/blobStorage';
import {
  applyCorsAndSecurityHeaders,
  sendJson,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../_helpers';

export default async function handler(
  req: VercelLikeRequest,
  res: VercelLikeResponse
): Promise<void> {
  if (applyCorsAndSecurityHeaders(req, res)) return;
  sendJson(res, 200, {
    ok: true,
    configured: isVercelBlobConfigured(),
    store: VERCEL_BLOB_STORE_NAME,
    access: 'public',
    directUpload: true,
    maxDocumentBytes: 250 * 1024 * 1024,
  });
}
