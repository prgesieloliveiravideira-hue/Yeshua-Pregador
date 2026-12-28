import type {
  AppUiTheme,
  BibleVersion,
  QuickNote,
  ScheduleEvent,
  Sermon,
  SlideBackgroundAsset,
  SlideTheme,
  VersesPerTelaoScreen,
} from '../types';
import type { HighlightEntry } from '../components/BibleView';
import { parseStoredSermons } from './sermonSync';

export const LOCAL_DB_NAME = 'yeshua_local_db';
export const LOCAL_DB_VERSION = 1;
export const APP_STATE_STORE = 'appState';
export const AUDIO_BLOBS_STORE = 'audioBlobs';
export const MAIN_SNAPSHOT_KEY = 'yeshua_main_snapshot';
export const LAST_NONEMPTY_SNAPSHOT_KEY = 'yeshua_last_nonempty_snapshot_v1';
export const SAFETY_SNAPSHOTS_KEY = 'yeshua_safety_snapshots_v1';
export const RECOVERY_VAULT_KEY = 'yeshua_recovery_vault_v1';
export const LOCAL_UPDATED_AT_KEY = 'ide_app_local_updated_at';
export const SAFETY_MIRROR_LS_KEY = 'ide_app_safety_sermons_backup';
export const UNSYNCED_SERMON_IDS_KEY = 'ide_app_unsynced_sermon_ids';

export type RecoveryVaultReason =
  | 'deleted'
  | 'cloud-conflict'
  | 'account-switch'
  | 'pre-sync';

export interface RecoveryVaultEntry {
  vaultId: string;
  sermon: Sermon;
  savedAt: string;
  reason: RecoveryVaultReason;
  note?: string;
}

export type SafetySnapshotTrigger = 'auto' | 'pre-sync' | 'pre-delete' | 'manual';

export interface SafetySnapshotEntry {
  id: string;
  createdAt: number;
  trigger: SafetySnapshotTrigger;
  sermonsCount: number;
  titlesPreview: string[];
  snapshot: LocalAppSnapshot;
}

export interface LocalAppSnapshot {
  version: 1;
  updatedAt: number;
  sermons: Sermon[];
  folders: string[];
  preachingThemes: string[];
  quickNotes: QuickNote[];
  events: ScheduleEvent[];
  backgroundAssets: SlideBackgroundAsset[];
  savedHighlights: HighlightEntry[];
  preacherName: string;
  activeSermonId: string;
  bibleVersion: BibleVersion;
  slideTheme: SlideTheme;
  uiTheme: AppUiTheme;
  versesPerScreen: VersesPerTelaoScreen;
  verseFontScale: number;
  lastDriveSyncAt?: string;
  lastDriveFileId?: string;
}

export interface StoredAudioBlobRecord {
  key: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
  driveFileId?: string;
  updatedAt: number;
}

export interface LocalStorageHealth {
  indexedDbSupported: boolean;
  persisted: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
  localStorageQuotaHit: boolean;
}

export function isQuotaExceededDomError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { name?: string; code?: number; message?: string };
  return (
    candidate.name === 'QuotaExceededError' ||
    candidate.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    candidate.code === 22 ||
    candidate.code === 1014 ||
    String(candidate.message || '').toLowerCase().includes('quota')
  );
}

export function safeLocalStorageSetItem(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  key: string,
  value: string
): { ok: boolean; quotaExceeded: boolean } {
  if (!storage) return { ok: false, quotaExceeded: false };
  try {
    storage.setItem(key, value);
    return { ok: true, quotaExceeded: false };
  } catch (err) {
    return { ok: false, quotaExceeded: isQuotaExceededDomError(err) };
  }
}

export function stripHeavyMediaForSafetyMirror(sermons: Sermon[]): Sermon[] {
  return sermons.map((s) => ({
    ...s,
    ...(s.audioTrack && s.audioTrack.url && !s.audioTrack.url.startsWith('data:')
      ? { audioTrack: s.audioTrack }
      : s.audioTrack
      ? { audioTrack: { ...s.audioTrack, url: '' } }
      : {}),
    ...(Array.isArray(s.audioTracks)
      ? {
          audioTracks: s.audioTracks.map((t) =>
            t.url && t.url.startsWith('data:') ? { ...t, url: '' } : t
          ),
        }
      : {}),
    topics: Array.isArray(s.topics)
      ? s.topics.map((t) => {
          const cleanTopicBg =
            t.customBackgroundUrl && t.customBackgroundUrl.startsWith('data:')
              ? undefined
              : t.customBackgroundUrl;
          const cleanSlide = t.slide
            ? {
                ...t.slide,
                ...(t.slide.customBackgroundUrl && t.slide.customBackgroundUrl.startsWith('data:')
                  ? { customBackgroundUrl: undefined }
                  : {}),
              }
            : undefined;
          return {
            ...t,
            ...(cleanTopicBg !== undefined
              ? { customBackgroundUrl: cleanTopicBg }
              : { customBackgroundUrl: undefined }),
            ...(cleanSlide ? { slide: cleanSlide } : {}),
          };
        })
      : [],
  }));
}

export function writeCompactSafetyMirror(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  sermons: Sermon[]
): { ok: boolean; quotaExceeded: boolean } {
  if (!storage || !Array.isArray(sermons) || sermons.length === 0) {
    return { ok: false, quotaExceeded: false };
  }
  try {
    const compact = stripHeavyMediaForSafetyMirror(sermons);
    return safeLocalStorageSetItem(
      storage,
      SAFETY_MIRROR_LS_KEY,
      JSON.stringify({
        updatedAt: Date.now(),
        sermons: compact,
      })
    );
  } catch {
    return { ok: false, quotaExceeded: false };
  }
}

export function readCompactSafetyMirror(
  storage: Pick<Storage, 'getItem'> | null | undefined
): { updatedAt: number; sermons: Sermon[] } | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SAFETY_MIRROR_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { updatedAt?: number; sermons?: unknown };
    if (!parsed || !Array.isArray(parsed.sermons) || parsed.sermons.length === 0) {
      return null;
    }
    const valid = parseStoredSermons(JSON.stringify(parsed.sermons), []);
    if (valid.length === 0) return null;
    return {
      updatedAt:
        typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
          ? parsed.updatedAt
          : 0,
      sermons: valid,
    };
  } catch {
    return null;
  }
}

export function readPersistedUnsyncedSermonIds(
  storage: Pick<Storage, 'getItem'> | null | undefined
): Set<string> {
  if (!storage) return new Set();
  try {
    const raw = storage.getItem(UNSYNCED_SERMON_IDS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    );
  } catch {
    return new Set();
  }
}

export function writePersistedUnsyncedSermonIds(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  ids: Iterable<string>
): void {
  if (!storage) return;
  try {
    const list = Array.from(
      new Set(Array.from(ids).filter((id) => typeof id === 'string' && id.trim().length > 0))
    ).slice(0, 500);
    safeLocalStorageSetItem(storage, UNSYNCED_SERMON_IDS_KEY, JSON.stringify(list));
  } catch {}
}

export function readLocalStorageSnapshotFallback(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  defaultSermons: Sermon[]
): Partial<LocalAppSnapshot> {
  if (!storage) return {};
  const result: Partial<LocalAppSnapshot> = {};

  try {
    const rawSermons = storage.getItem('ide_app_sermons');
    if (rawSermons) {
      result.sermons = parseStoredSermons(rawSermons, defaultSermons);
    }
  } catch {}

  try {
    const rawUpdatedAt = storage.getItem(LOCAL_UPDATED_AT_KEY);
    const parsedUpdatedAt = rawUpdatedAt ? Number(rawUpdatedAt) : NaN;
    if (Number.isFinite(parsedUpdatedAt) && parsedUpdatedAt > 0) {
      result.updatedAt = parsedUpdatedAt;
    }
  } catch {}

  // If primary ide_app_sermons is missing/empty (e.g., quota failure), recover from compact safety mirror
  if (!result.sermons || result.sermons.length === 0) {
    const mirror = readCompactSafetyMirror(storage);
    if (mirror && mirror.sermons.length > 0) {
      result.sermons = mirror.sermons;
      if (!result.updatedAt || mirror.updatedAt > result.updatedAt) {
        result.updatedAt = mirror.updatedAt;
      }
    }
  }

  try {
    const rawFolders = storage.getItem('ide_app_folders');
    if (rawFolders) {
      const parsed = JSON.parse(rawFolders);
      if (Array.isArray(parsed) && parsed.length > 0) {
        result.folders = parsed.filter(
          (f): f is string => typeof f === 'string' && f.trim().length > 0
        );
      }
    }
  } catch {}

  try {
    const rawThemes = storage.getItem('ide_app_preaching_themes');
    if (rawThemes) {
      const parsed = JSON.parse(rawThemes);
      if (Array.isArray(parsed) && parsed.length > 0) {
        result.preachingThemes = parsed.filter(
          (t): t is string => typeof t === 'string' && t.trim().length > 0
        );
      }
    }
  } catch {}

  try {
    const rawNotes = storage.getItem('ide_app_quick_notes');
    if (rawNotes) {
      const parsed = JSON.parse(rawNotes);
      if (Array.isArray(parsed)) result.quickNotes = parsed;
    }
  } catch {}

  try {
    const rawEvents = storage.getItem('ide_app_schedule_events');
    if (rawEvents) {
      const parsed = JSON.parse(rawEvents);
      if (Array.isArray(parsed)) result.events = parsed;
    }
  } catch {}

  try {
    const rawHighlights = storage.getItem('ide_app_bible_highlights');
    if (rawHighlights) {
      const parsed = JSON.parse(rawHighlights);
      if (Array.isArray(parsed)) result.savedHighlights = parsed;
    }
  } catch {}

  try {
    const rawBg = storage.getItem('ide_app_slide_backgrounds');
    if (rawBg) {
      const parsed = JSON.parse(rawBg);
      if (Array.isArray(parsed)) result.backgroundAssets = parsed;
    }
  } catch {}

  try {
    const preacher = storage.getItem('ide_app_preacher_name');
    if (typeof preacher === 'string') result.preacherName = preacher;
  } catch {}

  try {
    const activeId = storage.getItem('ide_app_active_sermon_id');
    if (typeof activeId === 'string' && activeId) result.activeSermonId = activeId;
  } catch {}

  try {
    const bv = storage.getItem('ide_app_bible_version');
    if (bv === 'NVI' || bv === 'ARA' || bv === 'NVT') result.bibleVersion = bv;
  } catch {}

  try {
    const st = storage.getItem('ide_app_slide_theme');
    if (st === 'noir' || st === 'gold' || st === 'minimal' || st === 'warm') {
      result.slideTheme = st;
    }
  } catch {}

  try {
    const ut = storage.getItem('ide_app_theme');
    if (ut === 'light' || ut === 'dark') result.uiTheme = ut;
  } catch {}

  return result;
}

export function hasCustomLocalContent(
  snapshot: Partial<LocalAppSnapshot> | null | undefined,
  defaultSermonIds: Set<string>
): boolean {
  if (!snapshot) return false;
  if (
    Array.isArray(snapshot.sermons) &&
    snapshot.sermons.some((s) => !defaultSermonIds.has(s.id))
  ) {
    return true;
  }
  if (Array.isArray(snapshot.quickNotes) && snapshot.quickNotes.length > 0) return true;
  if (Array.isArray(snapshot.backgroundAssets) && snapshot.backgroundAssets.length > 0) return true;
  if (Array.isArray(snapshot.savedHighlights) && snapshot.savedHighlights.length > 0) return true;
  if (typeof snapshot.preacherName === 'string' && snapshot.preacherName.trim().length > 0) {
    return true;
  }
  return false;
}

function preserveInlineMediaFromIndexedDb(
  newerSermons: Sermon[],
  idbSermons: Sermon[]
): Sermon[] {
  const idbById = new Map(idbSermons.map((s) => [s.id, s]));
  return newerSermons.map((s) => {
    const prev = idbById.get(s.id);
    if (!prev) return s;
    const prevTopicsById = new Map(prev.topics.map((t) => [t.id, t]));
    return {
      ...s,
      topics: s.topics.map((topic) => {
        const prevTopic = prevTopicsById.get(topic.id);
        if (!prevTopic) return topic;
        const topicBg = topic.customBackgroundUrl || prevTopic.customBackgroundUrl;
        const slideObj = topic.slide
          ? {
              ...topic.slide,
              ...(topic.slide.customBackgroundUrl || prevTopic.slide?.customBackgroundUrl
                ? {
                    customBackgroundUrl:
                      topic.slide.customBackgroundUrl || prevTopic.slide?.customBackgroundUrl,
                  }
                : {}),
            }
          : undefined;
        return {
          ...topic,
          ...(topicBg ? { customBackgroundUrl: topicBg } : {}),
          ...(slideObj ? { slide: slideObj } : {}),
        };
      }),
    };
  });
}

export function pickHydratedLocalSnapshot(params: {
  indexedDbSnapshot: LocalAppSnapshot | null;
  lastNonEmptySnapshot?: LocalAppSnapshot | null;
  localStorageSnapshot: Partial<LocalAppSnapshot>;
  defaultSermonIds: Set<string>;
}): LocalAppSnapshot | null {
  const {
    indexedDbSnapshot,
    lastNonEmptySnapshot = null,
    localStorageSnapshot,
    defaultSermonIds,
  } = params;

  const effectiveIdb =
    indexedDbSnapshot && Array.isArray(indexedDbSnapshot.sermons) && indexedDbSnapshot.sermons.length > 0
      ? indexedDbSnapshot
      : lastNonEmptySnapshot &&
        Array.isArray(lastNonEmptySnapshot.sermons) &&
        lastNonEmptySnapshot.sermons.length > 0 &&
        hasCustomLocalContent(lastNonEmptySnapshot, defaultSermonIds)
      ? lastNonEmptySnapshot
      : indexedDbSnapshot;

  if (effectiveIdb && Array.isArray(effectiveIdb.sermons)) {
    const lsUpdatedAt =
      typeof localStorageSnapshot.updatedAt === 'number' &&
      Number.isFinite(localStorageSnapshot.updatedAt)
        ? localStorageSnapshot.updatedAt
        : 0;
    const idbUpdatedAt =
      typeof effectiveIdb.updatedAt === 'number' &&
      Number.isFinite(effectiveIdb.updatedAt)
        ? effectiveIdb.updatedAt
        : 0;
    if (
      (lsUpdatedAt > idbUpdatedAt || effectiveIdb.sermons.length === 0) &&
      Array.isArray(localStorageSnapshot.sermons) &&
      localStorageSnapshot.sermons.length > 0
    ) {
      return {
        ...effectiveIdb,
        updatedAt: Math.max(lsUpdatedAt, idbUpdatedAt),
        sermons: preserveInlineMediaFromIndexedDb(
          localStorageSnapshot.sermons,
          effectiveIdb.sermons
        ),
        ...(localStorageSnapshot.activeSermonId
          ? { activeSermonId: localStorageSnapshot.activeSermonId }
          : {}),
      };
    }
    if (effectiveIdb.sermons.length > 0 || hasCustomLocalContent(effectiveIdb, defaultSermonIds)) {
      return effectiveIdb;
    }
  }
  if (hasCustomLocalContent(localStorageSnapshot, defaultSermonIds)) {
    return {
      version: 1,
      updatedAt: Date.now(),
      sermons: localStorageSnapshot.sermons || [],
      folders: localStorageSnapshot.folders || ['Pregação', 'Estudos Bíblicos', 'Discipulado'],
      preachingThemes:
        localStorageSnapshot.preachingThemes || ['Oferta', 'Culto', 'Encontro', 'Imersão'],
      quickNotes: localStorageSnapshot.quickNotes || [],
      events: localStorageSnapshot.events || [],
      backgroundAssets: localStorageSnapshot.backgroundAssets || [],
      savedHighlights: localStorageSnapshot.savedHighlights || [],
      preacherName: localStorageSnapshot.preacherName || '',
      activeSermonId:
        localStorageSnapshot.activeSermonId || localStorageSnapshot.sermons?.[0]?.id || '',
      bibleVersion: localStorageSnapshot.bibleVersion || 'NVI',
      slideTheme: localStorageSnapshot.slideTheme || 'noir',
      uiTheme: localStorageSnapshot.uiTheme || 'light',
      versesPerScreen: localStorageSnapshot.versesPerScreen || 2,
      verseFontScale: localStorageSnapshot.verseFontScale || 1.0,
    };
  }
  return null;
}

export function createRecoveryVaultEntry(
  sermon: Sermon,
  reason: RecoveryVaultReason,
  note?: string,
  savedAt = new Date().toISOString()
): RecoveryVaultEntry {
  const safeId = String(sermon.id || 'sermon').trim() || 'sermon';
  return {
    vaultId: `vault-${safeId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sermon: {
      ...sermon,
      topics: Array.isArray(sermon.topics) ? sermon.topics : [],
    },
    savedAt,
    reason,
    ...(note ? { note } : {}),
  };
}

export function mergeRecoveryVaultEntries(
  existing: RecoveryVaultEntry[],
  incoming: RecoveryVaultEntry[],
  maxEntries = 50
): RecoveryVaultEntry[] {
  const combined = [...incoming, ...existing];
  const deduped = new Map<string, RecoveryVaultEntry>();
  for (const item of combined) {
    if (!item?.sermon?.id || !item?.sermon?.title) continue;
    const dedupKey = `${item.sermon.id}::${item.sermon.updatedAt || ''}::${item.sermon.title}`;
    if (!deduped.has(dedupKey)) {
      deduped.set(dedupKey, item);
    }
  }
  return Array.from(deduped.values())
    .sort((a, b) => Date.parse(b.savedAt || '') - Date.parse(a.savedAt || ''))
    .slice(0, maxEntries);
}

export function appendSafetySnapshot(
  existing: SafetySnapshotEntry[],
  snapshot: LocalAppSnapshot,
  trigger: SafetySnapshotTrigger,
  minAutoIntervalMs = 5 * 60 * 1000,
  maxEntries = 8
): SafetySnapshotEntry[] {
  if (!snapshot || !Array.isArray(snapshot.sermons) || snapshot.sermons.length === 0) {
    return existing;
  }

  const now = snapshot.updatedAt || Date.now();
  const latest = existing[0];
  const candidateSig = snapshot.sermons
    .map((s) => `${s.id}:${s.updatedAt}:${s.topics.length}`)
    .join('|');

  if (latest) {
    const latestSig = latest.snapshot.sermons
      .map((s) => `${s.id}:${s.updatedAt}:${s.topics.length}`)
      .join('|');
    if (latestSig === candidateSig && trigger === 'auto') {
      return existing;
    }
    if (trigger === 'auto' && now - latest.createdAt < minAutoIntervalMs) {
      return existing;
    }
  }

  const compactSnapshot: LocalAppSnapshot = {
    ...snapshot,
    sermons: stripHeavyMediaForSafetyMirror(snapshot.sermons),
    backgroundAssets: [],
  };

  const entry: SafetySnapshotEntry = {
    id: `snap-${now}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: now,
    trigger,
    sermonsCount: snapshot.sermons.length,
    titlesPreview: snapshot.sermons.slice(0, 4).map((s) => s.title),
    snapshot: compactSnapshot,
  };

  return [entry, ...existing].slice(0, maxEntries);
}

export function evaluateSafeSermonSyncReplacement(params: {
  previousSermons: Sermon[];
  incomingSermons: Sermon[];
  defaultSermonIds: Set<string>;
  allowEmptyResult?: boolean;
}): {
  blocked: boolean;
  safeSermons: Sermon[];
  reason: 'empty-wipe-blocked' | null;
} {
  const { previousSermons, incomingSermons, defaultSermonIds, allowEmptyResult = false } = params;
  const previousHasCustom = previousSermons.some((s) => !defaultSermonIds.has(s.id));
  if (
    !allowEmptyResult &&
    previousHasCustom &&
    incomingSermons.length === 0
  ) {
    return {
      blocked: true,
      safeSermons: previousSermons,
      reason: 'empty-wipe-blocked',
    };
  }
  return {
    blocked: false,
    safeSermons: incomingSermons,
    reason: null,
  };
}

function openLocalDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(LOCAL_DB_NAME, LOCAL_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(APP_STATE_STORE)) {
          db.createObjectStore(APP_STATE_STORE);
        }
        if (!db.objectStoreNames.contains(AUDIO_BLOBS_STORE)) {
          db.createObjectStore(AUDIO_BLOBS_STORE, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readAppStateKey<T>(key: string): Promise<T | null> {
  const db = await openLocalDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(APP_STATE_STORE, 'readonly');
      const store = tx.objectStore(APP_STATE_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        resolve((req.result as T | undefined) ?? null);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function writeAppStateKey<T>(key: string, value: T): Promise<boolean> {
  const db = await openLocalDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(APP_STATE_STORE, 'readwrite');
      const store = tx.objectStore(APP_STATE_STORE);
      store.put(value, key);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadSnapshotFromIndexedDb(): Promise<LocalAppSnapshot | null> {
  const val = await readAppStateKey<LocalAppSnapshot>(MAIN_SNAPSHOT_KEY);
  return val && typeof val === 'object' && Array.isArray(val.sermons) ? val : null;
}

export async function loadLastNonEmptySnapshotFromIndexedDb(): Promise<LocalAppSnapshot | null> {
  const val = await readAppStateKey<LocalAppSnapshot>(LAST_NONEMPTY_SNAPSHOT_KEY);
  return val && typeof val === 'object' && Array.isArray(val.sermons) && val.sermons.length > 0
    ? val
    : null;
}

export async function saveSnapshotToIndexedDb(
  snapshot: LocalAppSnapshot,
  options?: { allowEmptyOverwrite?: boolean }
): Promise<boolean> {
  const db = await openLocalDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(APP_STATE_STORE, 'readwrite');
      const store = tx.objectStore(APP_STATE_STORE);
      if (snapshot.sermons.length > 0 || options?.allowEmptyOverwrite) {
        store.put(snapshot, MAIN_SNAPSHOT_KEY);
      }
      if (snapshot.sermons.length > 0) {
        store.put(snapshot, LAST_NONEMPTY_SNAPSHOT_KEY);
      }
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadRecoveryVaultFromIndexedDb(): Promise<RecoveryVaultEntry[]> {
  const val = await readAppStateKey<RecoveryVaultEntry[]>(RECOVERY_VAULT_KEY);
  return Array.isArray(val) ? val : [];
}

export async function saveRecoveryVaultToIndexedDb(
  entries: RecoveryVaultEntry[]
): Promise<boolean> {
  return writeAppStateKey(RECOVERY_VAULT_KEY, entries);
}

export async function vaultSermonsInIndexedDb(
  incoming: RecoveryVaultEntry[]
): Promise<RecoveryVaultEntry[]> {
  if (incoming.length === 0) {
    return loadRecoveryVaultFromIndexedDb();
  }
  const existing = await loadRecoveryVaultFromIndexedDb();
  const next = mergeRecoveryVaultEntries(existing, incoming);
  await saveRecoveryVaultToIndexedDb(next);
  return next;
}

export async function loadSafetySnapshotsFromIndexedDb(): Promise<SafetySnapshotEntry[]> {
  const val = await readAppStateKey<SafetySnapshotEntry[]>(SAFETY_SNAPSHOTS_KEY);
  return Array.isArray(val) ? val : [];
}

export async function recordSafetySnapshotInIndexedDb(
  snapshot: LocalAppSnapshot,
  trigger: SafetySnapshotTrigger,
  minAutoIntervalMs = 5 * 60 * 1000
): Promise<SafetySnapshotEntry[]> {
  const existing = await loadSafetySnapshotsFromIndexedDb();
  const next = appendSafetySnapshot(existing, snapshot, trigger, minAutoIntervalMs);
  if (next !== existing) {
    await writeAppStateKey(SAFETY_SNAPSHOTS_KEY, next);
  }
  return next;
}

export async function saveAudioBlobLocally(record: StoredAudioBlobRecord): Promise<boolean> {
  const db = await openLocalDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AUDIO_BLOBS_STORE, 'readwrite');
      const store = tx.objectStore(AUDIO_BLOBS_STORE);
      store.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadAudioBlobLocally(key: string): Promise<StoredAudioBlobRecord | null> {
  if (!key) return null;
  const db = await openLocalDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AUDIO_BLOBS_STORE, 'readonly');
      const store = tx.objectStore(AUDIO_BLOBS_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = req.result as StoredAudioBlobRecord | undefined;
        resolve(val && val.blob instanceof Blob ? val : null);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function requestPersistentBrowserStorage(): Promise<{
  persisted: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
}> {
  let persisted = false;
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;

  if (typeof navigator === 'undefined' || !navigator.storage) {
    return { persisted, usageBytes, quotaBytes };
  }

  try {
    if (typeof navigator.storage.persisted === 'function') {
      persisted = await navigator.storage.persisted();
    }
    if (!persisted && typeof navigator.storage.persist === 'function') {
      persisted = await navigator.storage.persist();
    }
  } catch {}

  try {
    if (typeof navigator.storage.estimate === 'function') {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') usageBytes = est.usage;
      if (typeof est.quota === 'number') quotaBytes = est.quota;
    }
  } catch {}

  return { persisted, usageBytes, quotaBytes };
}
