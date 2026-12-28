import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendSafetySnapshot,
  createRecoveryVaultEntry,
  evaluateSafeSermonSyncReplacement,
  hasCustomLocalContent,
  isQuotaExceededDomError,
  mergeRecoveryVaultEntries,
  pickHydratedLocalSnapshot,
  readCompactSafetyMirror,
  readLocalStorageSnapshotFallback,
  readPersistedUnsyncedSermonIds,
  safeLocalStorageSetItem,
  stripHeavyMediaForSafetyMirror,
  writeCompactSafetyMirror,
  writePersistedUnsyncedSermonIds,
  type LocalAppSnapshot,
  type SafetySnapshotEntry,
} from './localPersistence.ts';
import { DEFAULT_SERMONS } from '../data/defaultSermons.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
    removeItem(k: string) {
      map.delete(k);
    },
  };
}

describe('localPersistence quota safety and IndexedDB hydration helpers', () => {
  it('handles QuotaExceededError gracefully without throwing', () => {
    const quotaStorage = {
      setItem() {
        const err = new Error('QuotaExceededError: storage full');
        err.name = 'QuotaExceededError';
        throw err;
      },
    };

    const res = safeLocalStorageSetItem(quotaStorage, 'ide_app_sermons', 'huge-json');
    assert.equal(res.ok, false);
    assert.equal(res.quotaExceeded, true);
    assert.equal(isQuotaExceededDomError({ code: 22 }), true);
    assert.equal(isQuotaExceededDomError(new Error('normal error')), false);
  });

  it('prefers IndexedDB snapshot over localStorage fallback and prevents overwriting user edits with defaults', () => {
    const defaultIds = new Set(DEFAULT_SERMONS.map((s) => s.id));
    const customSermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-custom-1',
      title: 'Palavra Salva no Tablet',
    };

    const idbSnap: LocalAppSnapshot = {
      version: 1,
      updatedAt: 1700000500000,
      sermons: [customSermon],
      folders: ['Pregação', 'Jovens'],
      preachingThemes: ['Culto'],
      quickNotes: [{ id: 'n1', title: 'Nota', content: 'Texto', updatedAt: '2026-12-15' }],
      events: [],
      backgroundAssets: [],
      savedHighlights: [],
      preacherName: 'Pr. Gesiel',
      activeSermonId: 'sermon-custom-1',
      bibleVersion: 'NVI',
      slideTheme: 'noir',
      uiTheme: 'light',
      versesPerScreen: 2,
      verseFontScale: 1,
    };

    const picked = pickHydratedLocalSnapshot({
      indexedDbSnapshot: idbSnap,
      localStorageSnapshot: { sermons: DEFAULT_SERMONS },
      defaultSermonIds: defaultIds,
    });
    assert.equal(picked?.sermons[0].title, 'Palavra Salva no Tablet');
    assert.equal(picked?.preacherName, 'Pr. Gesiel');
  });

  it('migrates custom localStorage data to snapshot when IndexedDB is initially empty', () => {
    const defaultIds = new Set(DEFAULT_SERMONS.map((s) => s.id));
    const customLocal = {
      sermons: [
        {
          ...DEFAULT_SERMONS[0],
          id: 'sermon-local-99',
          title: 'Esboço Antigo Local',
        },
      ],
      preacherName: 'Pastor',
    };

    assert.equal(hasCustomLocalContent(customLocal, defaultIds), true);
    const migrated = pickHydratedLocalSnapshot({
      indexedDbSnapshot: null,
      localStorageSnapshot: customLocal,
      defaultSermonIds: defaultIds,
    });
    assert.ok(migrated);
    assert.equal(migrated.sermons[0].id, 'sermon-local-99');
    assert.equal(migrated.preacherName, 'Pastor');

    const emptyDefaults = pickHydratedLocalSnapshot({
      indexedDbSnapshot: null,
      localStorageSnapshot: { sermons: DEFAULT_SERMONS },
      defaultSermonIds: defaultIds,
    });
    assert.equal(emptyDefaults, null);
  });

  it('preserves newer synchronous localStorage sermons when reload interrupts async IndexedDB flush', () => {
    const defaultIds = new Set(DEFAULT_SERMONS.map((s) => s.id));
    const existingSermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-existing-1',
      title: 'Existente com Fundo',
      topics: [
        {
          ...DEFAULT_SERMONS[0].topics[0],
          customBackgroundUrl: 'data:image/jpeg;base64,IDB_BG',
        },
      ],
    };
    const newlyGenerated = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-flourish-new-99',
      title: 'Mensagem Gerada Agora',
    };

    const staleIdbSnap: LocalAppSnapshot = {
      version: 1,
      updatedAt: 1700000500000,
      sermons: [existingSermon],
      folders: ['Pregação'],
      preachingThemes: ['Culto'],
      quickNotes: [],
      events: [],
      backgroundAssets: [],
      savedHighlights: [],
      preacherName: '',
      activeSermonId: 'sermon-existing-1',
      bibleVersion: 'NVI',
      slideTheme: 'noir',
      uiTheme: 'light',
      versesPerScreen: 2,
      verseFontScale: 1,
    };

    const newerLsFallback: Partial<LocalAppSnapshot> = {
      updatedAt: 1700000500250,
      activeSermonId: 'sermon-flourish-new-99',
      sermons: [
        newlyGenerated,
        {
          ...existingSermon,
          topics: [{ ...existingSermon.topics[0], customBackgroundUrl: undefined }],
        },
      ],
    };

    const hydrated = pickHydratedLocalSnapshot({
      indexedDbSnapshot: staleIdbSnap,
      localStorageSnapshot: newerLsFallback,
      defaultSermonIds: defaultIds,
    });

    assert.ok(hydrated);
    assert.equal(hydrated.sermons.length, 2);
    assert.equal(hydrated.sermons[0].id, 'sermon-flourish-new-99');
    assert.equal(hydrated.activeSermonId, 'sermon-flourish-new-99');
    assert.equal(hydrated.sermons[1].topics[0].customBackgroundUrl, 'data:image/jpeg;base64,IDB_BG');
  });

  it('prefers newer IndexedDB snapshot when localStorage quota prevented bumping local updatedAt', () => {
    const defaultIds = new Set(DEFAULT_SERMONS.map((s) => s.id));
    const newerIdbSnap: LocalAppSnapshot = {
      version: 1,
      updatedAt: 1700000900000,
      sermons: [
        { ...DEFAULT_SERMONS[0], id: 'sermon-idb-1', title: 'Mensagem 1' },
        { ...DEFAULT_SERMONS[0], id: 'sermon-idb-2', title: 'Mensagem 2 (só no IndexedDB)' },
      ],
      folders: ['Pregação'],
      preachingThemes: ['Culto'],
      quickNotes: [],
      events: [],
      backgroundAssets: [],
      savedHighlights: [],
      preacherName: '',
      activeSermonId: 'sermon-idb-2',
      bibleVersion: 'NVI',
      slideTheme: 'noir',
      uiTheme: 'light',
      versesPerScreen: 2,
      verseFontScale: 1,
    };

    const staleLsFallback: Partial<LocalAppSnapshot> = {
      updatedAt: 1700000500000,
      sermons: [{ ...DEFAULT_SERMONS[0], id: 'sermon-idb-1', title: 'Mensagem 1' }],
    };

    const hydrated = pickHydratedLocalSnapshot({
      indexedDbSnapshot: newerIdbSnap,
      localStorageSnapshot: staleLsFallback,
      defaultSermonIds: defaultIds,
    });

    assert.ok(hydrated);
    assert.equal(hydrated.sermons.length, 2);
    assert.equal(hydrated.sermons[1].id, 'sermon-idb-2');
    assert.equal(hydrated.activeSermonId, 'sermon-idb-2');
  });

  it('recovers sermons from compact safety mirror when primary localStorage key was dropped by quota and strips inline base64 blobs', () => {
    const mem = createMemoryStorage();
    const richSermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-rich-tablet',
      title: 'Pregação do Altar Protegida',
      topics: [
        {
          ...DEFAULT_SERMONS[0].topics[0],
          customBackgroundUrl: 'data:image/png;base64,HUGE_IMAGE_PAYLOAD',
          slide: {
            topicId: DEFAULT_SERMONS[0].topics[0].id,
            layout: 'hero' as const,
            theme: 'noir' as const,
            headline: 'Slide Principal',
            keyPoints: ['Ponto 1'],
            customBackgroundUrl: 'data:image/png;base64,HUGE_SLIDE_PAYLOAD',
          },
        },
      ],
    };

    const stripped = stripHeavyMediaForSafetyMirror([richSermon]);
    assert.equal(stripped[0].topics[0].customBackgroundUrl, undefined);
    assert.equal(stripped[0].topics[0].slide?.customBackgroundUrl, undefined);

    const writeRes = writeCompactSafetyMirror(mem, [richSermon]);
    assert.equal(writeRes.ok, true);

    const directMirror = readCompactSafetyMirror(mem);
    assert.equal(directMirror?.sermons[0].title, 'Pregação do Altar Protegida');

    const fallback = readLocalStorageSnapshotFallback(mem, []);
    assert.equal(fallback.sermons?.length, 1);
    assert.equal(fallback.sermons?.[0].id, 'sermon-rich-tablet');
  });

  it('persists unsynced sermon IDs across reloads and recovers from lastNonEmptySnapshot if main IDB snapshot becomes empty', () => {
    const mem = createMemoryStorage();
    writePersistedUnsyncedSermonIds(mem, ['sermon-draft-1', 'sermon-draft-2', 'sermon-draft-1']);
    const loadedIds = readPersistedUnsyncedSermonIds(mem);
    assert.equal(loadedIds.size, 2);
    assert.equal(loadedIds.has('sermon-draft-1'), true);
    assert.equal(loadedIds.has('sermon-draft-2'), true);

    const defaultIds = new Set(DEFAULT_SERMONS.map((s) => s.id));
    const emptyMainSnap: LocalAppSnapshot = {
      version: 1,
      updatedAt: 1700001000000,
      sermons: [],
      folders: ['Pregação'],
      preachingThemes: ['Culto'],
      quickNotes: [],
      events: [],
      backgroundAssets: [],
      savedHighlights: [],
      preacherName: '',
      activeSermonId: '',
      bibleVersion: 'NVI',
      slideTheme: 'noir',
      uiTheme: 'light',
      versesPerScreen: 2,
      verseFontScale: 1,
    };
    const lastGoodSnap: LocalAppSnapshot = {
      ...emptyMainSnap,
      updatedAt: 1700000800000,
      sermons: [{ ...DEFAULT_SERMONS[0], id: 'sermon-saved-1', title: 'Sermão Salvo no Tablet' }],
      activeSermonId: 'sermon-saved-1',
    };

    const recovered = pickHydratedLocalSnapshot({
      indexedDbSnapshot: emptyMainSnap,
      lastNonEmptySnapshot: lastGoodSnap,
      localStorageSnapshot: {},
      defaultSermonIds: defaultIds,
    });
    assert.ok(recovered);
    assert.equal(recovered.sermons.length, 1);
    assert.equal(recovered.sermons[0].title, 'Sermão Salvo no Tablet');
  });

  it('vaults displaced sermons, appends rolling safety snapshots with throttling, and blocks accidental empty-cloud wipes', () => {
    const defaultIds = new Set(DEFAULT_SERMONS.map((s) => s.id));
    const savedSermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-tablet-vip',
      title: 'Mensagem do Culto de Domingo',
      updatedAt: '2026-12-20T12:00:00.000Z',
    };

    const entry1 = createRecoveryVaultEntry(savedSermon, 'deleted', undefined, '2026-12-20T12:05:00.000Z');
    const entry2Dup = createRecoveryVaultEntry(savedSermon, 'cloud-conflict', undefined, '2026-12-20T12:04:00.000Z');
    const mergedVault = mergeRecoveryVaultEntries([entry2Dup], [entry1]);
    assert.equal(mergedVault.length, 1);
    assert.equal(mergedVault[0].reason, 'deleted');

    const baseSnap: LocalAppSnapshot = {
      version: 1,
      updatedAt: 1000,
      sermons: [savedSermon],
      folders: ['Pregação'],
      preachingThemes: ['Culto'],
      quickNotes: [],
      events: [],
      backgroundAssets: [],
      savedHighlights: [],
      preacherName: '',
      activeSermonId: savedSermon.id,
      bibleVersion: 'NVI',
      slideTheme: 'noir',
      uiTheme: 'light',
      versesPerScreen: 2,
      verseFontScale: 1,
    };

    let snapshots: SafetySnapshotEntry[] = appendSafetySnapshot([], baseSnap, 'auto', 60_000, 5);
    assert.equal(snapshots.length, 1);
    // Throttled auto snapshot within interval is skipped
    snapshots = appendSafetySnapshot(snapshots, { ...baseSnap, updatedAt: 2000 }, 'auto', 60_000, 5);
    assert.equal(snapshots.length, 1);
    // Pre-sync / manual snapshots always record immediately
    snapshots = appendSafetySnapshot(snapshots, { ...baseSnap, updatedAt: 2500 }, 'pre-sync', 60_000, 5);
    assert.equal(snapshots.length, 2);

    const wipeAttempt = evaluateSafeSermonSyncReplacement({
      previousSermons: [savedSermon],
      incomingSermons: [],
      defaultSermonIds: defaultIds,
    });
    assert.equal(wipeAttempt.blocked, true);
    assert.equal(wipeAttempt.reason, 'empty-wipe-blocked');
    assert.equal(wipeAttempt.safeSermons.length, 1);
    assert.equal(wipeAttempt.safeSermons[0].id, 'sermon-tablet-vip');
  });
});
