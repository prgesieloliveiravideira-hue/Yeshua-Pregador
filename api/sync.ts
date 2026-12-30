import {
  deleteBackground,
  fetchWorkspaceSnapshot,
  getWorkspaceId,
  isDatabaseConfigured,
  softDeleteEvent,
  softDeleteMessage,
  upsertBackgrounds,
  upsertEvents,
  upsertMessages,
  upsertPreferences,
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
      const snapshot = await fetchWorkspaceSnapshot(workspaceId);
      sendJson(res, 200, { ok: true, ...snapshot });
      return;
    }

    if (method === 'POST' || method === 'PUT') {
      const body = await readJsonBody(req);
      let messagesSaved = 0;
      let eventsSaved = 0;
      let backgroundsSaved = 0;
      let preferencesSaved = false;

      if (Array.isArray(body.messages) && body.messages.length > 0) {
        const resMsgs = await upsertMessages(body.messages, workspaceId);
        messagesSaved = resMsgs.saved.length;
      }
      if (Array.isArray(body.deletedMessageIds)) {
        for (const delId of body.deletedMessageIds.slice(0, 100)) {
          if (typeof delId === 'string' && delId.trim()) {
            await softDeleteMessage(delId, workspaceId);
          }
        }
      }
      if (Array.isArray(body.events) && body.events.length > 0) {
        eventsSaved = await upsertEvents(body.events, workspaceId);
      }
      if (Array.isArray(body.deletedEventIds)) {
        for (const delId of body.deletedEventIds.slice(0, 100)) {
          if (typeof delId === 'string' && delId.trim()) {
            await softDeleteEvent(delId, workspaceId);
          }
        }
      }
      if (Array.isArray(body.backgroundAssets) && body.backgroundAssets.length > 0) {
        backgroundsSaved = await upsertBackgrounds(body.backgroundAssets, workspaceId);
      }
      if (Array.isArray(body.deletedBackgroundIds)) {
        for (const delId of body.deletedBackgroundIds.slice(0, 100)) {
          if (typeof delId === 'string' && delId.trim()) {
            await deleteBackground(delId, workspaceId);
          }
        }
      }
      if (body.preferences && typeof body.preferences === 'object') {
        const saved = await upsertPreferences(body.preferences, workspaceId);
        preferencesSaved = Boolean(saved);
      }

      sendJson(res, 200, {
        ok: true,
        workspaceId,
        messagesSaved,
        eventsSaved,
        backgroundsSaved,
        preferencesSaved,
        serverTime: new Date().toISOString(),
      });
      return;
    }

    sendJson(res, 405, { ok: false, error: `Método ${method} não permitido.` });
  } catch (err) {
    sendApiError(res, err, 'Erro ao sincronizar dados com o Neon Postgres.');
  }
}
