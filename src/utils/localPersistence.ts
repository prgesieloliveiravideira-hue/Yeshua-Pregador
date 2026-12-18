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
export const LOCAL_UPDATED_AT_KEY = 'ide_app_local_updated_at';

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
  localStorageSnapshot: Partial<LocalAppSnapshot>;
  defaultSermonIds: Set<string>;
}): LocalAppSnapshot | null {
  const { indexedDbSnapshot, localStorageSnapshot, defaultSermonIds } = params;
  if (indexedDbSnapshot && Array.isArray(indexedDbSnapshot.sermons)) {
    const lsUpdatedAt =
      typeof localStorageSnapshot.updatedAt === 'number' &&
      Number.isFinite(localStorageSnapshot.updatedAt)
        ? localStorageSnapshot.updatedAt
        : 0;
    const idbUpdatedAt =
      typeof indexedDbSnapshot.updatedAt === 'number' &&
      Number.isFinite(indexedDbSnapshot.updatedAt)
        ? indexedDbSnapshot.updatedAt
        : 0;
    if (
      lsUpdatedAt > idbUpdatedAt &&
      Array.isArray(localStorageSnapshot.sermons) &&
      localStorageSnapshot.sermons.length > 0
    ) {
      return {
        ...indexedDbSnapshot,
        updatedAt: lsUpdatedAt,
        sermons: preserveInlineMediaFromIndexedDb(
          localStorageSnapshot.sermons,
          indexedDbSnapshot.sermons
        ),
        ...(localStorageSnapshot.activeSermonId
          ? { activeSermonId: localStorageSnapshot.activeSermonId }
          : {}),
      };
    }
    return indexedDbSnapshot;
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

export async function loadSnapshotFromIndexedDb(): Promise<LocalAppSnapshot | null> {
  const db = await openLocalDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(APP_STATE_STORE, 'readonly');
      const store = tx.objectStore(APP_STATE_STORE);
      const req = store.get(MAIN_SNAPSHOT_KEY);
      req.onsuccess = () => {
        const val = req.result as LocalAppSnapshot | undefined;
        resolve(val && typeof val === 'object' && Array.isArray(val.sermons) ? val : null);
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

export async function saveSnapshotToIndexedDb(snapshot: LocalAppSnapshot): Promise<boolean> {
  const db = await openLocalDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(APP_STATE_STORE, 'readwrite');
      const store = tx.objectStore(APP_STATE_STORE);
      store.put(snapshot, MAIN_SNAPSHOT_KEY);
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
