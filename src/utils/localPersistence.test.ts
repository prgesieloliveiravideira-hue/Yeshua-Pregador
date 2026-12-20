import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  hasCustomLocalContent,
  isQuotaExceededDomError,
  pickHydratedLocalSnapshot,
  safeLocalStorageSetItem,
  type LocalAppSnapshot,
} from './localPersistence.ts';
import { DEFAULT_SERMONS } from '../data/defaultSermons.ts';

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
});
