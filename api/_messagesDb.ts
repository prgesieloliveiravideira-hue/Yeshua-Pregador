import crypto from 'crypto';
import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import type {
  AppUiTheme,
  BibleVersion,
  QuickNote,
  ScheduleEvent,
  Sermon,
  SlideBackgroundAsset,
  SlideTheme,
} from '../src/types';
import type { HighlightEntry } from '../src/components/BibleView';

export const DEFAULT_WORKSPACE_ID = 'default';
export const MAX_MESSAGES_BATCH = 250;
export const MAX_EVENTS_BATCH = 300;
export const MAX_BACKGROUNDS_BATCH = 100;
export const MAX_JSON_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MB per record safety guard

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

export type SqlRunner = NeonQueryFunction<false, false>;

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
  workspaceId: string;
  messages: Sermon[];
  deletedMessageIds: string[];
  events: ScheduleEvent[];
  deletedEventIds: string[];
  backgroundAssets: SlideBackgroundAsset[];
  preferences: WorkspacePreferencesPayload | null;
  serverTime: string;
}

let cachedSql: { url: string; runner: SqlRunner } | null = null;
let schemaInitPromise: Promise<void> | null = null;
let schemaInitializedForUrl: string | null = null;

const DATABASE_ENV_PRIORITY = [
  'DATABASE_URL',
  'POSTGRES_URL',
  'POSTGRES_PRISMA_URL',
  'DATABASE_URL_UNPOOLED',
  'POSTGRES_URL_NON_POOLING',
  'NEON_DATABASE_URL',
] as const;

export function getDatabaseUrl(): string {
  for (const key of DATABASE_ENV_PRIORITY) {
    const val = String(process.env[key] || '').trim();
    if (val) return val;
  }
  return '';
}

export function getDatabaseConfigDiagnostic(): {
  configured: boolean;
  envSource: string | null;
  checkedVars: readonly string[];
  hasNonPostgresValue: boolean;
} {
  let envSource: string | null = null;
  let hasNonPostgresValue = false;
  for (const key of DATABASE_ENV_PRIORITY) {
    const val = String(process.env[key] || '').trim();
    if (!val) continue;
    if (/^postgres(ql)?:\/\//i.test(val)) {
      envSource = key;
      break;
    }
    hasNonPostgresValue = true;
  }
  return {
    configured: Boolean(envSource),
    envSource,
    checkedVars: DATABASE_ENV_PRIORITY,
    hasNonPostgresValue,
  };
}

export function sanitizeDatabaseErrorMessage(rawMessage: string): string {
  return String(rawMessage || '')
    .replace(/postgres(ql)?:\/\/[^\s"'`]+/gi, '[DATABASE_URL_OCULTADA]')
    .trim();
}

export function isDatabaseConfigured(): boolean {
  const url = getDatabaseUrl();
  return /^postgres(ql)?:\/\//i.test(url);
}

export function getWorkspaceId(raw?: unknown): string {
  const envDefault = sanitizeId(
    process.env.DEFAULT_WORKSPACE_ID || DEFAULT_WORKSPACE_ID,
    DEFAULT_WORKSPACE_ID
  );
  if (typeof raw !== 'string' || !raw.trim()) return envDefault;
  return sanitizeId(raw.trim(), envDefault);
}

export function getOptionalAccessKey(): string {
  return String(process.env.APP_ACCESS_KEY || '').trim();
}

export function verifyOptionalAccessKey(providedHeader: unknown): boolean {
  const expected = getOptionalAccessKey();
  if (!expected) return true; // Open workspace when APP_ACCESS_KEY is not configured
  const raw = typeof providedHeader === 'string' ? providedHeader.trim() : '';
  const bearerMatch = raw.match(/^Bearer\s+(.+)$/i);
  const candidate = (bearerMatch?.[1] || raw).trim();
  if (!candidate) return false;
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function getNeonSql(overrideUrl?: string): SqlRunner {
  const url = String(overrideUrl || getDatabaseUrl()).trim();
  if (!/^postgres(ql)?:\/\//i.test(url)) {
    const diag = getDatabaseConfigDiagnostic();
    const detail = diag.hasNonPostgresValue
      ? 'A variável encontrada não começa com postgres:// ou postgresql://.'
      : `Nenhuma variável encontrada (${diag.checkedVars.join(', ')}).`;
    const err = new Error(
      `Banco Neon Postgres não configurado nesta função serverless. ${detail}`
    ) as Error & { code?: string };
    err.code = 'DATABASE_NOT_CONFIGURED';
    throw err;
  }
  if (!cachedSql || cachedSql.url !== url) {
    cachedSql = { url, runner: neon(url) };
    schemaInitializedForUrl = null;
    schemaInitPromise = null;
  }
  return cachedSql.runner;
}

export function resetSchemaCacheForTests(): void {
  cachedSql = null;
  schemaInitPromise = null;
  schemaInitializedForUrl = null;
}

export function isValidRecordPayloadSize(value: unknown, maxBytes = MAX_JSON_PAYLOAD_BYTES): boolean {
  try {
    const bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
    return bytes > 0 && bytes <= maxBytes;
  } catch {
    return false;
  }
}

export function sanitizeSermonRecord(raw: unknown): Sermon | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? sanitizeId(obj.id, '') : '';
  if (!id) return null;
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim().slice(0, 300)
      : 'Sem título';
  const nowIso = new Date().toISOString();
  const normalized: Sermon = {
    ...(obj as unknown as Sermon),
    id,
    title,
    createdAt:
      typeof obj.createdAt === 'string' && obj.createdAt.trim()
        ? obj.createdAt
        : nowIso,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt
        : nowIso,
  };
  if (!isValidRecordPayloadSize(normalized)) return null;
  return normalized;
}

export function sanitizeEventRecord(raw: unknown): ScheduleEvent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? sanitizeId(obj.id, '') : '';
  if (!id) return null;
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim().slice(0, 240)
      : 'Compromisso';
  const normalized: ScheduleEvent = {
    ...(obj as unknown as ScheduleEvent),
    id,
    title,
  };
  if (!isValidRecordPayloadSize(normalized, 128 * 1024)) return null;
  return normalized;
}

export function sanitizeBackgroundRecord(raw: unknown): SlideBackgroundAsset | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? sanitizeId(obj.id, '') : '';
  const dataUrl = typeof obj.dataUrl === 'string' ? obj.dataUrl.trim() : '';
  if (!id || !dataUrl) return null;
  if (!/^(https?:\/\/|data:image\/|\/)/i.test(dataUrl)) return null;
  const normalized: SlideBackgroundAsset = {
    ...(obj as unknown as SlideBackgroundAsset),
    id,
    name:
      typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim().slice(0, 120)
        : 'Fundo personalizado',
    dataUrl,
  };
  if (!isValidRecordPayloadSize(normalized, 512 * 1024)) return null;
  return normalized;
}

export function sanitizePreferencesRecord(raw: unknown): WorkspacePreferencesPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const out: WorkspacePreferencesPayload = {};
  if (obj.bibleVersion === 'NVI' || obj.bibleVersion === 'ARA' || obj.bibleVersion === 'NVT') {
    out.bibleVersion = obj.bibleVersion;
  }
  if (
    obj.slideTheme === 'noir' ||
    obj.slideTheme === 'gold' ||
    obj.slideTheme === 'minimal' ||
    obj.slideTheme === 'warm'
  ) {
    out.slideTheme = obj.slideTheme;
  }
  if (obj.uiTheme === 'light' || obj.uiTheme === 'dark') {
    out.uiTheme = obj.uiTheme;
  }
  if (typeof obj.activeSermonId === 'string') {
    out.activeSermonId = sanitizeId(obj.activeSermonId, '');
  }
  if (Array.isArray(obj.folders)) {
    out.folders = obj.folders
      .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      .map((f) => f.trim().slice(0, 80))
      .slice(0, 100);
  }
  if (Array.isArray(obj.preachingThemes)) {
    out.preachingThemes = obj.preachingThemes
      .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      .map((t) => t.trim().slice(0, 80))
      .slice(0, 100);
  }
  if (Array.isArray(obj.quickNotes)) {
    out.quickNotes = obj.quickNotes.slice(0, 300) as QuickNote[];
  }
  if (Array.isArray(obj.savedHighlights)) {
    out.savedHighlights = obj.savedHighlights.slice(0, 1000) as HighlightEntry[];
  }
  if (!isValidRecordPayloadSize(out, 1024 * 1024)) return null;
  return out;
}

export async function ensureMessagesSchema(sql?: SqlRunner): Promise<void> {
  const runner = sql || getNeonSql();
  const currentUrl = sql ? '__injected__' : getDatabaseUrl();
  if (schemaInitializedForUrl === currentUrl && !sql) return;

  if (!sql && schemaInitPromise) {
    return schemaInitPromise;
  }

  const run = async () => {
    await runner`
      CREATE TABLE IF NOT EXISTS yeshua_messages (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL DEFAULT 'default',
        title TEXT NOT NULL DEFAULT 'Sem título',
        data JSONB NOT NULL,
        deleted BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await runner`
      CREATE INDEX IF NOT EXISTS idx_yeshua_messages_workspace_updated
      ON yeshua_messages (workspace_id, updated_at DESC)
    `;
    await runner`
      CREATE TABLE IF NOT EXISTS yeshua_events (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL DEFAULT 'default',
        data JSONB NOT NULL,
        deleted BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await runner`
      CREATE INDEX IF NOT EXISTS idx_yeshua_events_workspace_updated
      ON yeshua_events (workspace_id, updated_at DESC)
    `;
    await runner`
      CREATE TABLE IF NOT EXISTS yeshua_backgrounds (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL DEFAULT 'default',
        data JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await runner`
      CREATE TABLE IF NOT EXISTS yeshua_preferences (
        workspace_id TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    if (!sql) {
      schemaInitializedForUrl = currentUrl;
    }
  };

  if (sql) {
    await run();
    return;
  }

  schemaInitPromise = run().finally(() => {
    schemaInitPromise = null;
  });
  await schemaInitPromise;
}

export async function listMessages(
  workspaceId = getWorkspaceId(),
  sql?: SqlRunner
): Promise<{ messages: Sermon[]; deletedMessageIds: string[] }> {
  const runner = sql || getNeonSql();
  await ensureMessagesSchema(runner);

  const rows = (await runner`
    SELECT id, data, deleted, updated_at
    FROM yeshua_messages
    WHERE workspace_id = ${workspaceId}
    ORDER BY updated_at DESC
    LIMIT 500
  `) as Array<{ id: string; data: unknown; deleted: boolean; updated_at: string | Date }>;

  const messages: Sermon[] = [];
  const deletedMessageIds: string[] = [];

  for (const row of rows) {
    if (row.deleted) {
      deletedMessageIds.push(row.id);
      continue;
    }
    const clean = sanitizeSermonRecord(row.data);
    if (clean) {
      messages.push(clean);
    }
  }

  return { messages, deletedMessageIds };
}

export async function getMessageById(
  idRaw: string,
  workspaceId = getWorkspaceId(),
  sql?: SqlRunner
): Promise<Sermon | null> {
  const id = sanitizeId(idRaw, '');
  if (!id) return null;
  const runner = sql || getNeonSql();
  await ensureMessagesSchema(runner);

  const rows = (await runner`
    SELECT data, deleted
    FROM yeshua_messages
    WHERE id = ${id} AND workspace_id = ${workspaceId}
    LIMIT 1
  `) as Array<{ data: unknown; deleted: boolean }>;

  if (!rows[0] || rows[0].deleted) return null;
  return sanitizeSermonRecord(rows[0].data);
}

export async function upsertMessages(
  rawMessages: unknown[],
  workspaceId = getWorkspaceId(),
  sql?: SqlRunner
): Promise<{ saved: Sermon[]; skipped: number }> {
  const runner = sql || getNeonSql();
  await ensureMessagesSchema(runner);

  const slice = rawMessages.slice(0, MAX_MESSAGES_BATCH);
  const saved: Sermon[] = [];
  let skipped = 0;

  for (const item of slice) {
    const sermon = sanitizeSermonRecord(item);
    if (!sermon) {
      skipped += 1;
      continue;
    }
    const updatedIso = sermon.updatedAt || new Date().toISOString();
    const createdIso = sermon.createdAt || updatedIso;
    const jsonStr = JSON.stringify(sermon);

    await runner`
      INSERT INTO yeshua_messages (id, workspace_id, title, data, deleted, created_at, updated_at)
      VALUES (
        ${sermon.id},
        ${workspaceId},
        ${sermon.title},
        ${jsonStr}::jsonb,
        FALSE,
        ${createdIso}::timestamptz,
        ${updatedIso}::timestamptz
      )
      ON CONFLICT (id) DO UPDATE
      SET
        title = EXCLUDED.title,
        data = EXCLUDED.data,
        deleted = FALSE,
        updated_at = EXCLUDED.updated_at
      WHERE yeshua_messages.workspace_id = ${workspaceId}
    `;
    saved.push(sermon);
  }

  return { saved, skipped };
}

export async function softDeleteMessage(
  idRaw: string,
  workspaceId = getWorkspaceId(),
  sql?: SqlRunner
): Promise<boolean> {
  const id = sanitizeId(idRaw, '');
  if (!id) return false;
  const runner = sql || getNeonSql();
  await ensureMessagesSchema(runner);

  const nowIso = new Date().toISOString();
  const placeholderJson = JSON.stringify({ id, title: '', deleted: true, updatedAt: nowIso });

  await runner`
    INSERT INTO yeshua_messages (id, workspace_id, title, data, deleted, created_at, updated_at)
    VALUES (${id}, ${workspaceId}, '', ${placeholderJson}::jsonb, TRUE, ${nowIso}::timestamptz, ${nowIso}::timestamptz)
    ON CONFLICT (id) DO UPDATE
    SET
      deleted = TRUE,
      updated_at = ${nowIso}::timestamptz
    WHERE yeshua_messages.workspace_id = ${workspaceId}
  `;
  return true;
}

export async function listEvents(
  workspaceId = getWorkspaceId(),
  sql?: SqlRunner
): Promise<{ events: ScheduleEvent[]; deletedEventIds: string[] }> {
  const runner = sql || getNeonSql();
  await ensureMessagesSchema(runner);

  const rows = (await runner`
    SELECT id, data, deleted
    FROM yeshua_events
    WHERE workspace_id = ${workspaceId}
    ORDER BY updated_at DESC
    LIMIT 300
  `) as Array<{ id: string; data: unknown; deleted: boolean }>;

  const events: ScheduleEvent[] = [];
  const deletedEventIds: string[] = [];
  for (const row of rows) {
    if (row.deleted) {
      deletedEventIds.push(row.id);
      continue;
    }
    const clean = sanitizeEventRecord(row.data);
    if (clean) events.push(clean);
  }
  return { events, deletedEventIds };
}

export async function upsertEvents(
  rawEvents: unknown[],
  workspaceId = getWorkspaceId(),
  sql?: SqlRunner
): Promise<number> {
  const runner = sql || getNeonSql();
  await ensureMessagesSchema(runner);
  let count = 0;
  for (const item of rawEvents.slice(0, MAX_EVENTS_BATCH)) {
    const ev = sanitizeEventRecord(item);
    if (!ev) continue;
    const nowIso = new Date().toISOString();
    await runner`
      INSERT INTO yeshua_events (id, workspace_id, data, deleted, created_at, updated_at)
      VALUES (${ev.id}, ${workspaceId}, ${JSON.stringify(ev)}::jsonb, FALSE, ${nowIso}::timestamptz, ${nowIso}::timestamptz)
      ON CONFLICT (id) DO UPDATE
      SET
        data = EXCLUDED.data,
        deleted = FALSE,
        updated_at = EXCLUDED.updated_at
      WHERE yeshua_events.workspace_id = ${workspaceId}
    `;
    count += 1;
  }
  return count;
}

export async function softDeleteEvent(
  idRaw: string,
  workspaceId = getWorkspaceId(),
  sql?: SqlRunner
): Promise<boolean> {
  const id = sanitizeId(idRaw, '');
  if (!id) return false;
  const runner = sql || getNeonSql();
  await ensureMessagesSchema(runner);
  const nowIso = new Date().toISOString();
  await runner`
    INSERT INTO yeshua_events (id, workspace_id, data, deleted, created_at, updated_at)
    VALUES (${id}, ${workspaceId}, ${JSON.stringify({ id, deleted: true })}::jsonb, TRUE, ${nowIso}::timestamptz, ${nowIso}::timestamptz)
    ON CONFLICT (id) DO UPDATE
    SET
      deleted = TRUE,
      updated_at = ${nowIso}::timestamptz
    WHERE yeshua_events.workspace_id = ${workspaceId}
  `;
  return true;
}

export async function listBackgrounds(
  workspaceId = getWorkspaceId(),
  sql?: SqlRunner
): Promise<SlideBackgroundAsset[]> {
  const runner = sql || getNeonSql();
  await ensureMessagesSchema(runner);

  const rows = (await runner`
    SELECT data
    FROM yeshua_backgrounds
    WHERE workspace_id = ${workspaceId}
    ORDER BY updated_at DESC
    LIMIT 100
  `) as Array<{ data: unknown }>;

  const assets: SlideBackgroundAsset[] = [];
  for (const row of rows) {
    const clean = sanitizeBackgroundRecord(row.data);
    if (clean) assets.push(clean);
  }
  return assets;
}

export async function upsertBackgrounds(
  rawAssets: unknown[],
  workspaceId = getWorkspaceId(),
  sql?: SqlRunner
): Promise<number> {
  const runner = sql || getNeonSql();
  await ensureMessagesSchema(runner);
  let count = 0;
  for (const item of rawAssets.slice(0, MAX_BACKGROUNDS_BATCH)) {
    const bg = sanitizeBackgroundRecord(item);
    if (!bg) continue;
    const nowIso = new Date().toISOString();
    await runner`
      INSERT INTO yeshua_backgrounds (id, workspace_id, data, created_at, updated_at)
      VALUES (${bg.id}, ${workspaceId}, ${JSON.stringify(bg)}::jsonb, ${nowIso}::timestamptz, ${nowIso}::timestamptz)
      ON CONFLICT (id) DO UPDATE
      SET
        data = EXCLUDED.data,
        updated_at = EXCLUDED.updated_at
      WHERE yeshua_backgrounds.workspace_id = ${workspaceId}
    `;
    count += 1;
  }
  return count;
}

export async function deleteBackground(
  idRaw: string,
  workspaceId = getWorkspaceId(),
  sql?: SqlRunner
): Promise<boolean> {
  const id = sanitizeId(idRaw, '');
  if (!id) return false;
  const runner = sql || getNeonSql();
  await ensureMessagesSchema(runner);
  await runner`
    DELETE FROM yeshua_backgrounds
    WHERE id = ${id} AND workspace_id = ${workspaceId}
  `;
  return true;
}

export async function getPreferences(
  workspaceId = getWorkspaceId(),
  sql?: SqlRunner
): Promise<WorkspacePreferencesPayload | null> {
  const runner = sql || getNeonSql();
  await ensureMessagesSchema(runner);
  const rows = (await runner`
    SELECT data
    FROM yeshua_preferences
    WHERE workspace_id = ${workspaceId}
    LIMIT 1
  `) as Array<{ data: unknown }>;
  if (!rows[0]) return null;
  return sanitizePreferencesRecord(rows[0].data);
}

export async function upsertPreferences(
  rawPrefs: unknown,
  workspaceId = getWorkspaceId(),
  sql?: SqlRunner
): Promise<WorkspacePreferencesPayload | null> {
  const prefs = sanitizePreferencesRecord(rawPrefs);
  if (!prefs) return null;
  const runner = sql || getNeonSql();
  await ensureMessagesSchema(runner);
  const nowIso = new Date().toISOString();
  await runner`
    INSERT INTO yeshua_preferences (workspace_id, data, updated_at)
    VALUES (${workspaceId}, ${JSON.stringify(prefs)}::jsonb, ${nowIso}::timestamptz)
    ON CONFLICT (workspace_id) DO UPDATE
    SET
      data = EXCLUDED.data,
      updated_at = EXCLUDED.updated_at
  `;
  return prefs;
}

export async function fetchWorkspaceSnapshot(
  workspaceId = getWorkspaceId(),
  sql?: SqlRunner
): Promise<WorkspaceSyncSnapshot> {
  const runner = sql || getNeonSql();
  await ensureMessagesSchema(runner);

  const [msgRes, evRes, backgroundAssets, preferences] = await Promise.all([
    listMessages(workspaceId, runner),
    listEvents(workspaceId, runner),
    listBackgrounds(workspaceId, runner),
    getPreferences(workspaceId, runner),
  ]);

  return {
    workspaceId,
    messages: msgRes.messages,
    deletedMessageIds: msgRes.deletedMessageIds,
    events: evRes.events,
    deletedEventIds: evRes.deletedEventIds,
    backgroundAssets,
    preferences,
    serverTime: new Date().toISOString(),
  };
}
