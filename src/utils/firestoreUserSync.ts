import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  OperationType,
  db,
  handleFirestoreError,
  isFirestoreQuotaPaused,
  isQuotaExceededError,
  markFirestoreQuotaExceeded,
} from '../firebase';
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
import {
  extractMutableBackgroundUpdateFields,
  extractMutableEventUpdateFields,
  extractMutablePreferenceUpdateFields,
  extractMutableSermonUpdateFields,
  firestoreDocToScheduleEvent,
  firestoreDocToSermon,
  firestoreDocToSlideBackground,
  fitSermonPayloadToFirestoreLimit,
  isFirestoreTimestampValue,
  isLegacyOrInvalidFirestoreEventDoc,
  isLegacyOrInvalidFirestorePrefDoc,
  isLegacyOrInvalidFirestoreSermonDoc,
  isLegacyOrInvalidPrivateProfileDoc,
  isLegacyOrInvalidUserRootDoc,
  sanitizeId,
  sanitizePreferencesForFirestore,
  sanitizeScheduleEventForFirestore,
  sanitizeSermonForFirestore,
  sanitizeSlideBackgroundForFirestore,
} from './sermonSync';

export interface FirestoreWriteResult {
  ok: boolean;
  quotaPaused?: boolean;
  permissionDenied?: boolean;
  errorMessage?: string;
}

const knownCloudDocPaths = new Set<string>();
const pendingDocWriteQueues = new Map<string, Promise<unknown>>();

function enqueueDocWrite<T>(docPath: string, task: () => Promise<T>): Promise<T> {
  const prev = pendingDocWriteQueues.get(docPath) || Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  const cleanup = next.then(
    () => {
      if (pendingDocWriteQueues.get(docPath) === cleanup) {
        pendingDocWriteQueues.delete(docPath);
      }
    },
    () => {
      if (pendingDocWriteQueues.get(docPath) === cleanup) {
        pendingDocWriteQueues.delete(docPath);
      }
    }
  );
  pendingDocWriteQueues.set(docPath, cleanup);
  return next;
}

export function clearKnownCloudSyncCache(): void {
  knownCloudDocPaths.clear();
  pendingDocWriteQueues.clear();
}

function isNotFoundFirestoreError(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return code === 'not-found' || /no document to update/i.test(msg);
}

function isPermissionDeniedError(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return code === 'permission-denied' || /missing or insufficient permissions/i.test(msg);
}

function handleFirestoreSyncFailure(
  err: unknown,
  operationType: OperationType,
  path: string
): FirestoreWriteResult {
  const errorMessage = err instanceof Error ? err.message : String(err || '');
  if (isQuotaExceededError(err)) {
    markFirestoreQuotaExceeded();
    return { ok: false, quotaPaused: true, errorMessage };
  }
  if (isPermissionDeniedError(err)) {
    try {
      handleFirestoreError(err, operationType, path);
    } catch {
      // Structured error logged via handleFirestoreError; keep UI responsive offline/local-first
    }
    return { ok: false, quotaPaused: false, permissionDenied: true, errorMessage };
  }
  console.warn(`Firestore ${operationType} (${path}) skipped:`, err);
  return { ok: false, quotaPaused: false, errorMessage };
}

function buildUserRootDoc(
  uid: string,
  displayName: string,
  timestamps: { createdAt: unknown; updatedAt: unknown }
): Record<string, unknown> {
  return {
    ownerId: sanitizeId(uid, 'user'),
    displayName: (displayName || 'Pregador').trim().slice(0, 120) || 'Pregador',
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  };
}

function buildPrivateProfileDoc(
  uid: string,
  profile: { email: string; displayName: string; photoURL?: string },
  timestamps: { createdAt: unknown; updatedAt: unknown }
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    ownerId: sanitizeId(uid, 'user'),
    email: (profile.email || '').trim().slice(0, 320),
    displayName: (profile.displayName || 'Pregador').trim().slice(0, 120) || 'Pregador',
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  };
  if (profile.photoURL && profile.photoURL.trim()) {
    out.photoURL = profile.photoURL.trim().slice(0, 500);
  }
  return out;
}

export async function ensureUserAccountDocs(user: User): Promise<void> {
  if (isFirestoreQuotaPaused()) return;
  const uid = sanitizeId(user.uid, 'user');
  const rootPath = `users/${uid}`;
  const profilePath = `users/${uid}/private/profile`;
  const rootRef = doc(db, 'users', uid);
  const profileRef = doc(db, 'users', uid, 'private', 'profile');

  try {
    const [rootSnap, profileSnap] = await Promise.all([getDoc(rootRef), getDoc(profileRef)]);
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Pregador').slice(0, 120);

    if (!rootSnap.exists() || isLegacyOrInvalidUserRootDoc(rootSnap.data(), uid)) {
      await setDoc(
        rootRef,
        buildUserRootDoc(uid, displayName, {
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } else if (rootSnap.data()?.displayName !== displayName) {
      await updateDoc(rootRef, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    }

    if (!profileSnap.exists() || isLegacyOrInvalidPrivateProfileDoc(profileSnap.data(), uid)) {
      await setDoc(
        profileRef,
        buildPrivateProfileDoc(
          uid,
          {
            email: user.email || '',
            displayName,
            photoURL: user.photoURL || undefined,
          },
          {
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }
        )
      );
    }
  } catch (err) {
    handleFirestoreSyncFailure(err, OperationType.WRITE, `${rootPath} | ${profilePath}`);
  }
}

export async function fetchUserCloudStateFromFirestore(uidRaw: string): Promise<{
  sermons: Sermon[];
  sermonsFromCache: boolean;
  events: ScheduleEvent[];
  backgroundAssets: SlideBackgroundAsset[];
  preferences: {
    bibleVersion?: BibleVersion;
    slideTheme?: SlideTheme;
    activeSermonId?: string;
    savedHighlights?: HighlightEntry[];
    folders?: string[];
    preachingThemes?: string[];
    quickNotes?: QuickNote[];
    uiTheme?: AppUiTheme;
  } | null;
} | null> {
  if (isFirestoreQuotaPaused()) return null;
  const uid = sanitizeId(uidRaw, 'user');
  try {
    const sermonsQuery = query(collection(db, 'users', uid, 'sermons'), limit(500));
    let sermonsFromCache = false;
    const sermonsPromise = getDocsFromServer(sermonsQuery).catch(async () => {
      sermonsFromCache = true;
      return getDocs(sermonsQuery);
    });

    const [sermonsSnap, eventsSnap, bgSnap, prefSnap] = await Promise.all([
      sermonsPromise,
      getDocs(query(collection(db, 'users', uid, 'scheduleEvents'), limit(300))),
      getDocs(query(collection(db, 'users', uid, 'backgrounds'), limit(300))),
      getDoc(doc(db, 'users', uid, 'preferences', 'settings')),
    ]);
    sermonsFromCache = sermonsFromCache || Boolean(sermonsSnap.metadata?.fromCache);

    const sermons: Sermon[] = [];
    sermonsSnap.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      const parsed = firestoreDocToSermon(data);
      if (parsed) {
        sermons.push(parsed);
        const cleanId = sanitizeId(parsed.id, 'sermon');
        if (!isLegacyOrInvalidFirestoreSermonDoc(data, uid, cleanId)) {
          knownCloudDocPaths.add(`users/${uid}/sermons/${d.id}`);
        }
      }
    });

    const events: ScheduleEvent[] = [];
    eventsSnap.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      const parsed = firestoreDocToScheduleEvent(data);
      if (parsed) {
        events.push(parsed);
        const cleanId = sanitizeId(parsed.id, 'event');
        if (!isLegacyOrInvalidFirestoreEventDoc(data, uid, cleanId)) {
          knownCloudDocPaths.add(`users/${uid}/scheduleEvents/${d.id}`);
        }
      }
    });

    const backgroundAssets: SlideBackgroundAsset[] = [];
    bgSnap.forEach((d) => {
      const parsed = firestoreDocToSlideBackground(d.data() as Record<string, unknown>);
      if (parsed) {
        backgroundAssets.push(parsed);
        knownCloudDocPaths.add(`users/${uid}/backgrounds/${d.id}`);
      }
    });

    const prefData = prefSnap.exists() ? (prefSnap.data() as Record<string, unknown>) : null;
    if (prefData && !isLegacyOrInvalidFirestorePrefDoc(prefData, uid)) {
      knownCloudDocPaths.add(`users/${uid}/preferences/settings`);
    }

    const preferences = prefData
      ? {
          bibleVersion:
            prefData.bibleVersion === 'NVI' ||
            prefData.bibleVersion === 'ARA' ||
            prefData.bibleVersion === 'NVT'
              ? (prefData.bibleVersion as BibleVersion)
              : undefined,
          slideTheme:
            prefData.slideTheme === 'noir' ||
            prefData.slideTheme === 'gold' ||
            prefData.slideTheme === 'minimal' ||
            prefData.slideTheme === 'warm'
              ? (prefData.slideTheme as SlideTheme)
              : undefined,
          activeSermonId:
            typeof prefData.activeSermonId === 'string' ? prefData.activeSermonId : undefined,
          savedHighlights: Array.isArray(prefData.savedHighlights)
            ? (prefData.savedHighlights as HighlightEntry[])
            : undefined,
          folders: Array.isArray(prefData.folders) ? (prefData.folders as string[]) : undefined,
          preachingThemes: Array.isArray(prefData.preachingThemes)
            ? (prefData.preachingThemes as string[])
            : undefined,
          quickNotes: Array.isArray(prefData.quickNotes)
            ? (prefData.quickNotes as QuickNote[])
            : undefined,
          uiTheme:
            prefData.uiTheme === 'light' || prefData.uiTheme === 'dark'
              ? (prefData.uiTheme as AppUiTheme)
              : undefined,
        }
      : null;

    return { sermons, sermonsFromCache, events, backgroundAssets, preferences };
  } catch (err) {
    handleFirestoreSyncFailure(err, OperationType.LIST, `users/${uid}`);
    return null;
  }
}

export async function pushSermonToFirestore(
  uidRaw: string,
  sermon: Sermon
): Promise<FirestoreWriteResult> {
  if (isFirestoreQuotaPaused()) return { ok: false, quotaPaused: true };
  const uid = sanitizeId(uidRaw, 'user');
  const sermonId = sanitizeId(sermon.id, 'sermon');
  const docPath = `users/${uid}/sermons/${sermonId}`;

  return enqueueDocWrite(docPath, async () => {
    if (isFirestoreQuotaPaused()) return { ok: false, quotaPaused: true };
    const ref = doc(db, 'users', uid, 'sermons', sermonId);

    const fullSanitized = fitSermonPayloadToFirestoreLimit(
      sanitizeSermonForFirestore(sermon, uid, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    try {
      if (knownCloudDocPaths.has(docPath)) {
        try {
          await updateDoc(ref, extractMutableSermonUpdateFields(fullSanitized));
          return { ok: true };
        } catch (updateErr) {
          if (!isNotFoundFirestoreError(updateErr) && !isPermissionDeniedError(updateErr)) {
            throw updateErr;
          }
          knownCloudDocPaths.delete(docPath);
        }
      }

      const existing = await getDoc(ref);
      if (existing.exists()) {
        const existingData = existing.data() as Record<string, unknown> | undefined;
        if (existingData && !isLegacyOrInvalidFirestoreSermonDoc(existingData, uid, sermonId)) {
          const hasExactExistingDateCreated =
            typeof existingData.dateCreated === 'string' && existingData.dateCreated.length <= 40;
          const preservedDateCreated = hasExactExistingDateCreated
            ? (existingData.dateCreated as string)
            : sermon.createdAt;
          const payload = fitSermonPayloadToFirestoreLimit(
            sanitizeSermonForFirestore(
              { ...sermon, createdAt: preservedDateCreated },
              uid,
              {
                createdAt: existingData.createdAt,
                updatedAt: serverTimestamp(),
              }
            )
          );
          if (hasExactExistingDateCreated) {
            payload.dateCreated = existingData.dateCreated;
          }
          await setDoc(ref, payload);
          knownCloudDocPaths.add(docPath);
          return { ok: true };
        }

        // Legacy or malformed existing doc cannot satisfy update diff/immutable rules cleanly:
        // delete & recreate atomically when permitted.
        try {
          await deleteDoc(ref);
        } catch {
          // Ignore delete failure and attempt safe setDoc fallback below
        }
      }

      await setDoc(ref, fullSanitized);
      knownCloudDocPaths.add(docPath);
      return { ok: true };
    } catch (err) {
      return handleFirestoreSyncFailure(err, OperationType.WRITE, docPath);
    }
  });
}

export async function deleteSermonFromFirestore(
  uidRaw: string,
  sermonIdRaw: string
): Promise<FirestoreWriteResult> {
  if (isFirestoreQuotaPaused()) return { ok: false, quotaPaused: true };
  const uid = sanitizeId(uidRaw, 'user');
  const sermonId = sanitizeId(sermonIdRaw, 'sermon');
  const docPath = `users/${uid}/sermons/${sermonId}`;
  return enqueueDocWrite(docPath, async () => {
    try {
      await deleteDoc(doc(db, 'users', uid, 'sermons', sermonId));
      knownCloudDocPaths.delete(docPath);
      return { ok: true };
    } catch (err) {
      if (isNotFoundFirestoreError(err)) {
        knownCloudDocPaths.delete(docPath);
        return { ok: true };
      }
      return handleFirestoreSyncFailure(err, OperationType.DELETE, docPath);
    }
  });
}

export async function pushPreferencesToFirestore(
  uidRaw: string,
  prefs: {
    bibleVersion: BibleVersion;
    slideTheme: SlideTheme;
    activeSermonId?: string;
    savedHighlights: HighlightEntry[];
    folders: string[];
    preachingThemes: string[];
    quickNotes: QuickNote[];
    uiTheme: AppUiTheme;
  }
): Promise<FirestoreWriteResult> {
  if (isFirestoreQuotaPaused()) return { ok: false, quotaPaused: true };
  const uid = sanitizeId(uidRaw, 'user');
  const docPath = `users/${uid}/preferences/settings`;

  return enqueueDocWrite(docPath, async () => {
    if (isFirestoreQuotaPaused()) return { ok: false, quotaPaused: true };
    const ref = doc(db, 'users', uid, 'preferences', 'settings');

    const fullSanitized = sanitizePreferencesForFirestore(prefs, uid, {
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      if (knownCloudDocPaths.has(docPath)) {
        try {
          await updateDoc(ref, extractMutablePreferenceUpdateFields(fullSanitized));
          return { ok: true };
        } catch (updateErr) {
          if (!isNotFoundFirestoreError(updateErr) && !isPermissionDeniedError(updateErr)) {
            throw updateErr;
          }
          knownCloudDocPaths.delete(docPath);
        }
      }

      const existing = await getDoc(ref);
      if (existing.exists()) {
        const existingData = existing.data() as Record<string, unknown> | undefined;
        if (existingData && !isLegacyOrInvalidFirestorePrefDoc(existingData, uid)) {
          const payload = sanitizePreferencesForFirestore(prefs, uid, {
            createdAt: existingData.createdAt,
            updatedAt: serverTimestamp(),
          });
          await setDoc(ref, payload);
          knownCloudDocPaths.add(docPath);
          return { ok: true };
        }
        try {
          await deleteDoc(ref);
        } catch {}
      }

      await setDoc(ref, fullSanitized);
      knownCloudDocPaths.add(docPath);
      return { ok: true };
    } catch (err) {
      return handleFirestoreSyncFailure(err, OperationType.WRITE, docPath);
    }
  });
}

export async function pushEventToFirestore(
  uidRaw: string,
  ev: ScheduleEvent
): Promise<FirestoreWriteResult> {
  if (isFirestoreQuotaPaused()) return { ok: false, quotaPaused: true };
  const uid = sanitizeId(uidRaw, 'user');
  const eventId = sanitizeId(ev.id, 'event');
  const docPath = `users/${uid}/scheduleEvents/${eventId}`;

  return enqueueDocWrite(docPath, async () => {
    if (isFirestoreQuotaPaused()) return { ok: false, quotaPaused: true };
    const ref = doc(db, 'users', uid, 'scheduleEvents', eventId);

    const fullSanitized = sanitizeScheduleEventForFirestore(ev, uid, {
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      if (knownCloudDocPaths.has(docPath)) {
        try {
          await updateDoc(ref, extractMutableEventUpdateFields(fullSanitized));
          return { ok: true };
        } catch (updateErr) {
          if (!isNotFoundFirestoreError(updateErr) && !isPermissionDeniedError(updateErr)) {
            throw updateErr;
          }
          knownCloudDocPaths.delete(docPath);
        }
      }

      const existing = await getDoc(ref);
      if (existing.exists()) {
        const existingData = existing.data() as Record<string, unknown> | undefined;
        if (existingData && !isLegacyOrInvalidFirestoreEventDoc(existingData, uid, eventId)) {
          await setDoc(
            ref,
            sanitizeScheduleEventForFirestore(ev, uid, {
              createdAt: existingData.createdAt,
              updatedAt: serverTimestamp(),
            })
          );
          knownCloudDocPaths.add(docPath);
          return { ok: true };
        }
        try {
          await deleteDoc(ref);
        } catch {}
      }

      await setDoc(ref, fullSanitized);
      knownCloudDocPaths.add(docPath);
      return { ok: true };
    } catch (err) {
      return handleFirestoreSyncFailure(err, OperationType.WRITE, docPath);
    }
  });
}

export async function pushBackgroundToFirestore(
  uidRaw: string,
  bg: SlideBackgroundAsset
): Promise<FirestoreWriteResult> {
  if (isFirestoreQuotaPaused()) return { ok: false, quotaPaused: true };
  const uid = sanitizeId(uidRaw, 'user');
  const bgId = sanitizeId(bg.id, 'bg');
  const docPath = `users/${uid}/backgrounds/${bgId}`;

  return enqueueDocWrite(docPath, async () => {
    if (isFirestoreQuotaPaused()) return { ok: false, quotaPaused: true };
    const ref = doc(db, 'users', uid, 'backgrounds', bgId);

    const fullSanitized = sanitizeSlideBackgroundForFirestore(bg, uid, {
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      if (knownCloudDocPaths.has(docPath)) {
        try {
          await updateDoc(ref, extractMutableBackgroundUpdateFields(fullSanitized));
          return { ok: true };
        } catch (updateErr) {
          if (!isNotFoundFirestoreError(updateErr) && !isPermissionDeniedError(updateErr)) {
            throw updateErr;
          }
          knownCloudDocPaths.delete(docPath);
        }
      }

      const existing = await getDoc(ref);
      const createdAtValue =
        existing.exists() && isFirestoreTimestampValue(existing.data()?.createdAt)
          ? existing.data().createdAt
          : serverTimestamp();
      await setDoc(
        ref,
        sanitizeSlideBackgroundForFirestore(bg, uid, {
          createdAt: createdAtValue,
          updatedAt: serverTimestamp(),
        })
      );
      knownCloudDocPaths.add(docPath);
      return { ok: true };
    } catch (err) {
      return handleFirestoreSyncFailure(err, OperationType.WRITE, docPath);
    }
  });
}

export async function deleteEventFromFirestore(uidRaw: string, eventIdRaw: string): Promise<void> {
  if (isFirestoreQuotaPaused()) return;
  const uid = sanitizeId(uidRaw, 'user');
  const eventId = sanitizeId(eventIdRaw, 'event');
  const docPath = `users/${uid}/scheduleEvents/${eventId}`;
  await enqueueDocWrite(docPath, async () => {
    try {
      await deleteDoc(doc(db, 'users', uid, 'scheduleEvents', eventId));
      knownCloudDocPaths.delete(docPath);
    } catch (err) {
      handleFirestoreSyncFailure(err, OperationType.DELETE, docPath);
    }
  });
}

export async function deleteBackgroundFromFirestore(uidRaw: string, bgIdRaw: string): Promise<void> {
  if (isFirestoreQuotaPaused()) return;
  const uid = sanitizeId(uidRaw, 'user');
  const bgId = sanitizeId(bgIdRaw, 'bg');
  const docPath = `users/${uid}/backgrounds/${bgId}`;
  await enqueueDocWrite(docPath, async () => {
    try {
      await deleteDoc(doc(db, 'users', uid, 'backgrounds', bgId));
      knownCloudDocPaths.delete(docPath);
    } catch (err) {
      handleFirestoreSyncFailure(err, OperationType.DELETE, docPath);
    }
  });
}

export interface UserSermonsSnapshotPayload {
  sermons: Sermon[];
  fromCache: boolean;
  hasPendingWrites: boolean;
}

export function subscribeUserSermons(
  uidRaw: string,
  callback: (payload: UserSermonsSnapshotPayload) => void
): () => void {
  if (isFirestoreQuotaPaused()) return () => {};
  const uid = sanitizeId(uidRaw, 'user');
  const q = query(collection(db, 'users', uid, 'sermons'), limit(150));

  return onSnapshot(
    q,
    (snapshot) => {
      const sermons: Sermon[] = [];
      snapshot.forEach((d) => {
        const data = d.data() as Record<string, unknown>;
        const parsed = firestoreDocToSermon(data);
        if (parsed) {
          sermons.push(parsed);
          const cleanId = sanitizeId(parsed.id, 'sermon');
          if (!isLegacyOrInvalidFirestoreSermonDoc(data, uid, cleanId)) {
            knownCloudDocPaths.add(`users/${uid}/sermons/${d.id}`);
          }
        }
      });
      callback({
        sermons,
        fromCache: Boolean(snapshot.metadata?.fromCache),
        hasPendingWrites: Boolean(snapshot.metadata?.hasPendingWrites),
      });
    },
    (err) => {
      handleFirestoreSyncFailure(err, OperationType.LIST, `users/${uid}/sermons`);
    }
  );
}

export interface UserEventsSnapshotPayload {
  events: ScheduleEvent[];
  fromCache: boolean;
}

export function subscribeUserEvents(
  uidRaw: string,
  callback: (payload: UserEventsSnapshotPayload) => void
): () => void {
  if (isFirestoreQuotaPaused()) return () => {};
  const uid = sanitizeId(uidRaw, 'user');
  const q = query(collection(db, 'users', uid, 'scheduleEvents'), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const events: ScheduleEvent[] = [];
      snapshot.forEach((d) => {
        const data = d.data() as Record<string, unknown>;
        const parsed = firestoreDocToScheduleEvent(data);
        if (parsed) {
          events.push(parsed);
          const cleanId = sanitizeId(parsed.id, 'event');
          if (!isLegacyOrInvalidFirestoreEventDoc(data, uid, cleanId)) {
            knownCloudDocPaths.add(`users/${uid}/scheduleEvents/${d.id}`);
          }
        }
      });
      callback({
        events,
        fromCache: Boolean(snapshot.metadata?.fromCache),
      });
    },
    (err) => {
      handleFirestoreSyncFailure(err, OperationType.LIST, `users/${uid}/scheduleEvents`);
    }
  );
}

export interface UserPreferencesSnapshotPayload {
  preferences: {
    bibleVersion?: BibleVersion;
    slideTheme?: SlideTheme;
    activeSermonId?: string;
    savedHighlights?: HighlightEntry[];
    folders?: string[];
    preachingThemes?: string[];
    quickNotes?: QuickNote[];
    uiTheme?: AppUiTheme;
  } | null;
  fromCache: boolean;
}

export function subscribeUserPreferences(
  uidRaw: string,
  callback: (payload: UserPreferencesSnapshotPayload) => void
): () => void {
  if (isFirestoreQuotaPaused()) return () => {};
  const uid = sanitizeId(uidRaw, 'user');
  const ref = doc(db, 'users', uid, 'preferences', 'settings');

  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        callback({ preferences: null, fromCache: Boolean(snap.metadata?.fromCache) });
        return;
      }
      const prefData = snap.data() as Record<string, unknown>;
      if (!isLegacyOrInvalidFirestorePrefDoc(prefData, uid)) {
        knownCloudDocPaths.add(`users/${uid}/preferences/settings`);
      }
      callback({
        fromCache: Boolean(snap.metadata?.fromCache),
        preferences: {
          bibleVersion:
            prefData.bibleVersion === 'NVI' ||
            prefData.bibleVersion === 'ARA' ||
            prefData.bibleVersion === 'NVT'
              ? (prefData.bibleVersion as BibleVersion)
              : undefined,
          slideTheme:
            prefData.slideTheme === 'noir' ||
            prefData.slideTheme === 'gold' ||
            prefData.slideTheme === 'minimal' ||
            prefData.slideTheme === 'warm'
              ? (prefData.slideTheme as SlideTheme)
              : undefined,
          activeSermonId:
            typeof prefData.activeSermonId === 'string' ? prefData.activeSermonId : undefined,
          savedHighlights: Array.isArray(prefData.savedHighlights)
            ? (prefData.savedHighlights as HighlightEntry[])
            : undefined,
          folders: Array.isArray(prefData.folders) ? (prefData.folders as string[]) : undefined,
          preachingThemes: Array.isArray(prefData.preachingThemes)
            ? (prefData.preachingThemes as string[])
            : undefined,
          quickNotes: Array.isArray(prefData.quickNotes)
            ? (prefData.quickNotes as QuickNote[])
            : undefined,
          uiTheme:
            prefData.uiTheme === 'light' || prefData.uiTheme === 'dark'
              ? (prefData.uiTheme as AppUiTheme)
              : undefined,
        },
      });
    },
    (err) => {
      handleFirestoreSyncFailure(err, OperationType.GET, `users/${uid}/preferences/settings`);
    }
  );
}
