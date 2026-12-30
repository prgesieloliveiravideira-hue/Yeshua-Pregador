import {
  getMessageById,
  getWorkspaceId,
  isDatabaseConfigured,
  softDeleteMessage,
  upsertMessages,
} from '../../server/messagesDb';
import {
  applyCorsAndSecurityHeaders,
  checkOptionalAuth,
  queryParam,
  readJsonBody,
  sendApiError,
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

  if (!isDatabaseConfigured()) {
    sendJson(res, 503, {
      ok: false,
      code: 'DATABASE_NOT_CONFIGURED',
      error:
        'Banco Neon Postgres não configurado. Defina a variável DATABASE_URL nas variáveis de ambiente da Vercel.',
    });
    return;
  }

  const id = queryParam(req, 'id');
  if (!id) {
    sendJson(res, 400, { ok: false, error: 'ID da mensagem ausente.' });
    return;
  }

  const workspaceId = getWorkspaceId(queryParam(req, 'workspaceId'));
  const method = String(req.method || 'GET').toUpperCase();

  try {
    if (method === 'GET') {
      const message = await getMessageById(id, workspaceId);
      if (!message) {
        sendJson(res, 404, { ok: false, error: 'Mensagem não encontrada.' });
        return;
      }
      sendJson(res, 200, { ok: true, message });
      return;
    }

    if (method === 'PUT' || method === 'PATCH' || method === 'POST') {
      const body = await readJsonBody(req);
      const rawMessage =
        body.message && typeof body.message === 'object'
          ? { ...(body.message as Record<string, unknown>), id }
          : { ...body, id };
      const result = await upsertMessages([rawMessage], workspaceId);
      if (result.saved.length === 0) {
        sendJson(res, 400, { ok: false, error: 'Dados da mensagem inválidos.' });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        message: result.saved[0],
        serverTime: new Date().toISOString(),
      });
      return;
    }

    if (method === 'DELETE') {
      const ok = await softDeleteMessage(id, workspaceId);
      if (!ok) {
        sendJson(res, 400, { ok: false, error: 'ID de mensagem inválido.' });
        return;
      }
      sendJson(res, 200, { ok: true, id, serverTime: new Date().toISOString() });
      return;
    }

    sendJson(res, 405, { ok: false, error: `Método ${method} não permitido.` });
  } catch (err) {
    sendApiError(res, err, 'Erro ao processar mensagem no Neon Postgres.');
  }
}
