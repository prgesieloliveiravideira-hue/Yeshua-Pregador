import type {
  AppUiTheme,
  BibleVersion,
  QuickNote,
  ScheduleEvent,
  Sermon,
  SlideBackgroundAsset,
  SlideTheme,
} from '../types';
import type { HighlightEntry } from '../components/BibleView';
import { normalizeApiBaseUrl, resolveApiUrl } from './apiConfig';
import { formatReadableError } from './errorFormat';

export function resolveMessagesApiUrl(
  path: string,
  messagesBaseUrlOverride?: string | null
): string {
  // Always target same-origin /api/* (Vercel Serverless Functions where Neon DATABASE_URL lives,
  // or local Express in dev). Never route message sync through Render's VITE_API_URL unless
  // VITE_MESSAGES_API_URL is explicitly configured.
  const base = normalizeApiBaseUrl(messagesBaseUrlOverride);
  return resolveApiUrl(path, base);
}

export function messagesApiUrl(path: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return resolveMessagesApiUrl(path, env?.VITE_MESSAGES_API_URL);
  } catch {
    return resolveMessagesApiUrl(path, '');
  }
}

function formatApiFailure(
  status: number,
  rawError: unknown,
  fallbackLabel: string,
  code?: string
): string {
  const detail = formatReadableError(rawError, fallbackLabel);
  const parts: string[] = [];
  if (status > 0) parts.push(`HTTP ${status}`);
  if (code && code !== 'DATABASE_NOT_CONFIGURED') parts.push(code);
  return parts.length > 0 ? `${detail} (${parts.join(' · ')})` : detail;
}

export interface WorkspacePreferencesPayload {
  bibleVersion?: BibleVersion;
  slideTheme?: SlideTheme;
  activeSermonId?: string;
  savedHighlights?: HighlightEntry[];
  folders?: string[];
  preachingThemes?: string[];
  quickNotes?: QuickNote[];
  uiTheme?: AppUiTheme;
}

export interface WorkspaceSyncSnapshot {
  ok: true;
  workspaceId: string;
  messages: Sermon[];
  deletedMessageIds: string[];
  events: ScheduleEvent[];
  deletedEventIds: string[];
  backgroundAssets: SlideBackgroundAsset[];
  preferences: WorkspacePreferencesPayload | null;
  serverTime: string;
}

export type WorkspaceApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; code?: string; status: number; error: string };

export const API_ACCESS_KEY_STORAGE = 'yeshua_api_access_key';

export function getStoredAccessKey(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      return String(localStorage.getItem(API_ACCESS_KEY_STORAGE) || '').trim();
    }
  } catch {
    // ignore storage errors
  }
  return '';
}

function buildApiHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...extra,
  };
  const key = getStoredAccessKey();
  if (key) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

function parseTimestampMs(raw?: string): number {
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

export function mergeServerAndLocalSermons(params: {
  serverMessages: Sermon[];
  localMessages: Sermon[];
  deletedMessageIds?: string[];
  pendingLocalDeletes?: string[];
}): {
  merged: Sermon[];
  localOnlyToPush: Sermon[];
} {
  const deletedSet = new Set<string>([
    ...(params.deletedMessageIds || []),
    ...(params.pendingLocalDeletes || []),
  ]);

  const byId = new Map<string, Sermon>();
  const serverIds = new Set<string>();
  const localOnlyToPush: Sermon[] = [];

  for (const s of params.serverMessages) {
    if (!s || !s.id || deletedSet.has(s.id)) continue;
    serverIds.add(s.id);
    byId.set(s.id, s);
  }

  for (const local of params.localMessages) {
    if (!local || !local.id) continue;
    if (deletedSet.has(local.id)) continue;

    const existing = byId.get(local.id);
    if (!existing) {
      byId.set(local.id, local);
      if (!serverIds.has(local.id)) {
        localOnlyToPush.push(local);
      }
      continue;
    }

    const localMs = parseTimestampMs(local.updatedAt || local.createdAt);
    const serverMs = parseTimestampMs(existing.updatedAt || existing.createdAt);
    if (localMs > serverMs) {
      byId.set(local.id, local);
      localOnlyToPush.push(local);
    }
  }

  const merged = Array.from(byId.values()).sort(
    (a, b) =>
      parseTimestampMs(b.updatedAt || b.createdAt) -
      parseTimestampMs(a.updatedAt || a.createdAt)
  );

  return { merged, localOnlyToPush };
}

export function mergeServerAndLocalEvents(params: {
  serverEvents: ScheduleEvent[];
  localEvents: ScheduleEvent[];
  deletedEventIds?: string[];
  pendingLocalDeletes?: string[];
}): {
  merged: ScheduleEvent[];
  localOnlyToPush: ScheduleEvent[];
} {
  const deletedSet = new Set<string>([
    ...(params.deletedEventIds || []),
    ...(params.pendingLocalDeletes || []),
  ]);

  const byId = new Map<string, ScheduleEvent>();
  const localOnlyToPush: ScheduleEvent[] = [];

  for (const ev of params.serverEvents) {
    if (!ev || !ev.id || deletedSet.has(ev.id)) continue;
    byId.set(ev.id, ev);
  }

  for (const local of params.localEvents) {
    if (!local || !local.id || deletedSet.has(local.id)) continue;
    if (!byId.has(local.id)) {
      byId.set(local.id, local);
      localOnlyToPush.push(local);
    }
  }

  return {
    merged: Array.from(byId.values()),
    localOnlyToPush,
  };
}

export async function fetchWorkspaceFromApi(
  fetchFn: typeof fetch = fetch
): Promise<WorkspaceApiResult<WorkspaceSyncSnapshot>> {
  try {
    const res = await fetchFn(messagesApiUrl('/api/sync'), {
      method: 'GET',
      cache: 'no-store',
      headers: buildApiHeaders(),
    });
    const payload = (await res.json().catch(() => null)) as
      | (WorkspaceSyncSnapshot & { error?: unknown; code?: string })
      | null;

    if (!res.ok || !payload?.ok) {
      return {
        ok: false,
        status: res.status,
        code: payload?.code,
        error: formatApiFailure(
          res.status,
          payload?.error,
          'Falha ao buscar mensagens na API da Vercel.',
          payload?.code
        ),
      };
    }

    return {
      ok: true,
      data: {
        ok: true,
        workspaceId: payload.workspaceId || 'default',
        messages: Array.isArray(payload.messages) ? payload.messages : [],
        deletedMessageIds: Array.isArray(payload.deletedMessageIds)
          ? payload.deletedMessageIds
          : [],
        events: Array.isArray(payload.events) ? payload.events : [],
        deletedEventIds: Array.isArray(payload.deletedEventIds) ? payload.deletedEventIds : [],
        backgroundAssets: Array.isArray(payload.backgroundAssets)
          ? payload.backgroundAssets
          : [],
        preferences: payload.preferences || null,
        serverTime: payload.serverTime || new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_ERROR',
      error: formatReadableError(err, 'Sem conexão com a API da Vercel no momento.'),
    };
  }
}

export async function saveMessagesToApi(
  messages: Sermon[],
  fetchFn: typeof fetch = fetch
): Promise<WorkspaceApiResult<{ savedCount: number; serverTime: string }>> {
  if (!messages.length) {
    return { ok: true, data: { savedCount: 0, serverTime: new Date().toISOString() } };
  }
  try {
    const res = await fetchFn(messagesApiUrl('/api/messages'), {
      method: 'POST',
      cache: 'no-store',
      headers: buildApiHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ messages }),
    });
    const payload = (await res.json().catch(() => null)) as {
      ok?: boolean;
      savedCount?: number;
      serverTime?: string;
      code?: string;
      error?: unknown;
    } | null;

    if (!res.ok || !payload?.ok) {
      return {
        ok: false,
        status: res.status,
        code: payload?.code,
        error: formatApiFailure(
          res.status,
          payload?.error,
          'Falha ao salvar mensagem na API da Vercel.',
          payload?.code
        ),
      };
    }

    return {
      ok: true,
      data: {
        savedCount: payload.savedCount ?? messages.length,
        serverTime: payload.serverTime || new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_ERROR',
      error: formatReadableError(err, 'Falha de rede ao salvar mensagem na API da Vercel.'),
    };
  }
}

export async function deleteMessageInApi(
  messageId: string,
  fetchFn: typeof fetch = fetch
): Promise<WorkspaceApiResult<{ id: string; serverTime: string }>> {
  const cleanId = String(messageId || '').trim();
  if (!cleanId) {
    return { ok: false, status: 400, error: 'ID de mensagem inválido.' };
  }
  try {
    const res = await fetchFn(messagesApiUrl(`/api/messages/${encodeURIComponent(cleanId)}`), {
      method: 'DELETE',
      cache: 'no-store',
      headers: buildApiHeaders(),
    });
    const payload = (await res.json().catch(() => null)) as {
      ok?: boolean;
      id?: string;
      serverTime?: string;
      code?: string;
      error?: unknown;
    } | null;

    if (!res.ok || !payload?.ok) {
      return {
        ok: false,
        status: res.status,
        code: payload?.code,
        error: formatApiFailure(
          res.status,
          payload?.error,
          'Falha ao excluir mensagem na API da Vercel.',
          payload?.code
        ),
      };
    }

    return {
      ok: true,
      data: {
        id: payload.id || cleanId,
        serverTime: payload.serverTime || new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_ERROR',
      error: formatReadableError(err, 'Falha de rede ao excluir mensagem na API da Vercel.'),
    };
  }
}

export async function saveWorkspaceChangesToApi(
  changes: {
    messages?: Sermon[];
    deletedMessageIds?: string[];
    events?: ScheduleEvent[];
    deletedEventIds?: string[];
    backgroundAssets?: SlideBackgroundAsset[];
    deletedBackgroundIds?: string[];
    preferences?: WorkspacePreferencesPayload;
  },
  fetchFn: typeof fetch = fetch
): Promise<WorkspaceApiResult<{ serverTime: string }>> {
  try {
    const res = await fetchFn(messagesApiUrl('/api/sync'), {
      method: 'POST',
      cache: 'no-store',
      headers: buildApiHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(changes),
    });
    const payload = (await res.json().catch(() => null)) as {
      ok?: boolean;
      serverTime?: string;
      code?: string;
      error?: unknown;
    } | null;

    if (!res.ok || !payload?.ok) {
      return {
        ok: false,
        status: res.status,
        code: payload?.code,
        error: formatApiFailure(
          res.status,
          payload?.error,
          'Falha ao sincronizar alterações na API da Vercel.',
          payload?.code
        ),
      };
    }

    return {
      ok: true,
      data: { serverTime: payload.serverTime || new Date().toISOString() },
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_ERROR',
      error: formatReadableError(err, 'Falha de rede ao sincronizar com a API da Vercel.'),
    };
  }
}
