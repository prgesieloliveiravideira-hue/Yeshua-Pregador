import {
  fetchWorkspaceSnapshot,
  getWorkspaceId,
  isDatabaseConfigured,
  listMessages,
  softDeleteMessage,
  upsertMessages,
} from '../server/messagesDb';
import {
  applyCorsAndSecurityHeaders,
  checkOptionalAuth,
  queryParam,
  readJsonBody,
  sendApiError,
  sendJson,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from './_helpers';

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

  const workspaceId = getWorkspaceId(queryParam(req, 'workspaceId'));
  const method = String(req.method || 'GET').toUpperCase();

  try {
    if (method === 'GET') {
      if (queryParam(req, 'includeAll') === '1') {
        const snapshot = await fetchWorkspaceSnapshot(workspaceId);
        sendJson(res, 200, { ok: true, ...snapshot });
        return;
      }
      const { messages, deletedMessageIds } = await listMessages(workspaceId);
      sendJson(res, 200, {
        ok: true,
        workspaceId,
        messages,
        deletedMessageIds,
        serverTime: new Date().toISOString(),
      });
      return;
    }

    if (method === 'POST' || method === 'PUT') {
      const body = await readJsonBody(req);
      const list = Array.isArray(body.messages)
        ? body.messages
        : body.message && typeof body.message === 'object'
        ? [body.message]
        : body.id
        ? [body]
        : [];

      if (list.length === 0) {
        sendJson(res, 400, {
          ok: false,
          error: 'Informe uma mensagem válida (ou lista "messages") para salvar.',
        });
        return;
      }

      const result = await upsertMessages(list, workspaceId);
      sendJson(res, 200, {
        ok: true,
        savedCount: result.saved.length,
        skippedCount: result.skipped,
        messages: result.saved,
        serverTime: new Date().toISOString(),
      });
      return;
    }

    if (method === 'DELETE') {
      let targetId = queryParam(req, 'id');
      if (!targetId) {
        const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>));
        targetId = typeof body.id === 'string' ? body.id.trim() : '';
      }
      if (!targetId) {
        sendJson(res, 400, { ok: false, error: 'Informe o ID da mensagem para excluir.' });
        return;
      }
      const deleted = await softDeleteMessage(targetId, workspaceId);
      if (!deleted) {
        sendJson(res, 400, { ok: false, error: 'ID de mensagem inválido.' });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        id: targetId,
        serverTime: new Date().toISOString(),
      });
      return;
    }

    sendJson(res, 405, { ok: false, error: `Método ${method} não permitido.` });
  } catch (err) {
    sendApiError(res, err, 'Erro ao acessar o banco Neon Postgres para mensagens.');
  }
}
