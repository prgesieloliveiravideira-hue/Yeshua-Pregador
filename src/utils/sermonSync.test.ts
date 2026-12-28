import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSermonBackupBundle,
  buildSingleSermonBackupBundle,
  buildSingleSermonBackupFilename,
  compareRevisionDates,
  computeSermonContentSignature,
  estimateUtf8Bytes,
  extractMutableBackgroundUpdateFields,
  extractMutableEventUpdateFields,
  extractMutablePreferenceUpdateFields,
  extractMutableSermonUpdateFields,
  firestoreDocToSermon,
  fitSermonPayloadToFirestoreLimit,
  isLegacyOrInvalidFirestoreEventDoc,
  isLegacyOrInvalidFirestorePrefDoc,
  isLegacyOrInvalidFirestoreSermonDoc,
  isLegacyOrInvalidPrivateProfileDoc,
  isLegacyOrInvalidUserRootDoc,
  mergeCloudAndLocalSermons,
  mergeImportedSermonBackup,
  mergePreachedRecords,
  parseSermonBackupBundle,
  parseStoredSermons,
  reconcileAccountSermons,
  sanitizeId,
  sanitizePreferencesForFirestore,
  sanitizeScheduleEventForFirestore,
  sanitizeSermonForFirestore,
  selectLocalSermonsToMigrate,
  selectUnsyncedLocalSermons,
  shouldMigrateLocalSermonsForAccount,
} from './sermonSync.ts';
import { DEFAULT_SERMONS } from '../data/defaultSermons.ts';
import { Sermon, SermonPreachedRecord, SermonSlide } from '../types/index.ts';

describe('sermonSync payload sanitization and multi-device merge', () => {
  const ts = { createdAt: 'SERVER_TS', updatedAt: 'SERVER_TS' };

  it('sanitizes Sermon fields to blueprint limits and strips undefined keys', () => {
    const dirtySermon: Sermon = {
      id: 'sermon / custom #1',
      title: 'A'.repeat(250),
      theme: 'Tema '.repeat(120),
      mainPassage: 'Romanos 8:28',
      folder: 'Pregação',
      subFolder: 'Oferta',
      presentationAspect: '4:3',
      presentationBackgroundMode: 'per-topic',
      presentationVisualStyle: 'airy',
      targetTotalMinutes: 999,
      createdAt: '2026-11-30',
      updatedAt: '2026-11-30',
      speakerNotes: undefined,
      tags: Array.from({ length: 20 }, (_, i) => `Tag${i}`),
      topics: [
        {
          id: 'top-1',
          order: 1,
          title: 'Tópico 1',
          targetMinutes: 10,
          notes: ['Nota 1'],
          scriptureReference: undefined,
          slide: {
            topicId: 'top-1',
            layout: 'hero',
            theme: 'noir',
            visualStyle: 'airy',
            backgroundPreset: 'airy',
            headline: 'H'.repeat(250),
            keyPoints: Array.from({ length: 14 }, (_, i) => `Ponto ${i}`),
            subtitle: undefined,
          },
        },
      ],
    };

    const payload = sanitizeSermonForFirestore(dirtySermon, 'user_123', ts);
    assert.match(payload.id as string, /^[a-zA-Z0-9_\-]+$/);
    assert.equal((payload.title as string).length, 200);
    assert.equal((payload.theme as string).length, 400);
    assert.equal(payload.subFolder, 'Oferta');
    assert.equal(payload.presentationAspect, '4:3');
    assert.equal(payload.presentationBackgroundMode, 'per-topic');
    assert.equal(payload.presentationVisualStyle, 'airy');
    assert.equal(payload.targetTotalMinutes, 600);
    assert.equal('speakerNotes' in payload, false);
    assert.equal((payload.tags as string[]).length, 15);
    const firstTopic = (payload.topics as Record<string, unknown>[])[0];
    assert.equal('scriptureReference' in firstTopic, false);
    const slide = firstTopic.slide as Record<string, unknown>;
    assert.equal((slide.headline as string).length, 200);
    assert.equal((slide.keyPoints as string[]).length, 10);
    assert.equal(slide.visualStyle, 'airy');
    assert.equal(slide.backgroundPreset, 'airy');
    assert.equal('subtitle' in slide, false);

    const restored = firestoreDocToSermon(payload);
    assert.ok(restored);
    assert.equal(restored.title.length, 200);
    assert.equal(restored.subFolder, 'Oferta');
    assert.equal(restored.presentationAspect, '4:3');
    assert.equal(restored.presentationBackgroundMode, 'per-topic');
    assert.equal(restored.presentationVisualStyle, 'airy');
    assert.equal(restored.topics[0].slide?.visualStyle, 'airy');
    assert.equal(restored.topics[0].slide?.backgroundPreset, 'airy');
    assert.equal(restored.topics.length, 1);
  });

  it('migrates defaults only on empty cloud account and preserves custom local drafts on second device', () => {
    const defaultIds = new Set(DEFAULT_SERMONS.map((s) => s.id));
    const customLocal: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-1760000001',
      title: 'Mensagem criada offline no celular',
    };

    // First ever login (cloud is empty): migrate everything local
    const firstLogin = selectLocalSermonsToMigrate([], [...DEFAULT_SERMONS, customLocal], defaultIds);
    assert.equal(firstLogin.length, DEFAULT_SERMONS.length + 1);

    // Second device login (cloud already has sermon-1): ignore untouched default sermon-2, migrate customLocal
    const secondDevice = selectLocalSermonsToMigrate(
      [DEFAULT_SERMONS[0]],
      [...DEFAULT_SERMONS, customLocal],
      defaultIds
    );
    assert.deepEqual(
      secondDevice.map((s) => s.id),
      ['sermon-1760000001']
    );
  });

  it('sanitizes preferences, schedule events, and IDs safely', () => {
    assert.equal(sanitizeId('../../bad/id!'), 'bad-id');
    const prefs = sanitizePreferencesForFirestore(
      {
        bibleVersion: 'NVT',
        slideTheme: 'gold',
        activeSermonId: 'sermon-1',
        savedHighlights: [],
        preachingThemes: ['Oferta', 'Culto', 'Encontro', 'Imersão', 'Jovens'],
      },
      'uid-1',
      ts
    );
    assert.equal(prefs.bibleVersion, 'NVT');
    assert.equal(prefs.slideTheme, 'gold');
    assert.deepEqual(prefs.preachingThemes, ['Oferta', 'Culto', 'Encontro', 'Imersão', 'Jovens']);

    const ev = sanitizeScheduleEventForFirestore(
      {
        id: 'ev-1',
        title: 'Culto de Domingo',
        churchOrLocation: 'Igreja Central',
        date: '2026-12-06',
        time: '19:00',
        durationMinutes: 40,
        status: 'scheduled',
      },
      'uid-1',
      ts
    );
    assert.equal(ev.status, 'scheduled');
    assert.equal('notes' in ev, false);
  });

  it('recovers safely when localStorage sermons are empty, corrupted, or missing topics', () => {
    assert.deepEqual(parseStoredSermons(null, DEFAULT_SERMONS), DEFAULT_SERMONS);
    assert.deepEqual(parseStoredSermons('[]', DEFAULT_SERMONS), DEFAULT_SERMONS);
    assert.deepEqual(parseStoredSermons('{bad-json', DEFAULT_SERMONS), DEFAULT_SERMONS);

    const parsed = parseStoredSermons(
      JSON.stringify([{ id: 's-empty', title: 'Sem tópicos', topics: [] }]),
      DEFAULT_SERMONS
    );
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].topics.length, 1);
    assert.equal(parsed[0].topics[0].title, '1. INTRODUÇÃO');
  });

  it('prevents cross-account sermon leaks while allowing anonymous-to-cloud and same-account migration', () => {
    assert.equal(shouldMigrateLocalSermonsForAccount(null, 'uid-a'), true);
    assert.equal(shouldMigrateLocalSermonsForAccount('uid-a', 'uid-a'), true);
    assert.equal(shouldMigrateLocalSermonsForAccount('uid-a', 'uid-b'), false);
    assert.equal(shouldMigrateLocalSermonsForAccount('uid-a', ''), false);

    const payload = sanitizeSermonForFirestore(
      { ...DEFAULT_SERMONS[0], id: '' },
      'uid-a',
      ts,
      'forced-id-123'
    );
    assert.equal(payload.id, 'forced-id-123');
  });

  it('normalizes legacy ai-8k background mode to per-topic and strips customImageUrl', () => {
    const legacySermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-legacy-8k',
      presentationBackgroundMode: 'ai-8k' as unknown as Sermon['presentationBackgroundMode'],
      topics: [
        {
          ...DEFAULT_SERMONS[0].topics[0],
          slide: {
            topicId: DEFAULT_SERMONS[0].topics[0].id,
            layout: 'hero',
            theme: 'noir',
            headline: 'Esperança Viva',
            keyPoints: ['Firmeza em Cristo'],
            customImageUrl: '/api/slides/images/slide-8k-1234.png',
          } as SermonSlide & { customImageUrl?: string },
        },
      ],
    } as Sermon;

    const payload = sanitizeSermonForFirestore(legacySermon, 'uid-a', ts);
    assert.equal(payload.presentationBackgroundMode, 'per-topic');
    const topics = payload.topics as Array<Record<string, unknown>>;
    const sanitizedSlide = topics[0].slide as Record<string, unknown>;
    assert.equal('customImageUrl' in sanitizedSlide, false);

    const restored = firestoreDocToSermon(payload);
    assert.equal(restored?.presentationBackgroundMode, 'per-topic');
    assert.equal(
      'customImageUrl' in ((restored?.topics[0].slide as unknown as Record<string, unknown>) || {}),
      false
    );
  });


  it('compacts oversized Word/PDF sermon payloads safely below Firestore 850 KB threshold', () => {
    const hugeNote = 'Palavra detalhada '.repeat(180); // ~3,200 chars
    const hugeSermon: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-huge-import',
      speakerNotes: 'Anotação extensa '.repeat(500),
      importAudit: {
        fileName: 'esboco-gigante.pdf',
        fileFormat: 'pdf',
        extractedCharacters: 400000,
        totalBibleVersesDetected: 100,
        totalBibleVersesPreserved: 100,
        reconciledCount: 0,
        verses: Array.from({ length: 100 }, (_, i) => ({
          reference: `Salmos ${i + 1}:1`,
          text: 'Texto bíblico completo '.repeat(40),
        })),
      },
      topics: Array.from({ length: 40 }, (_, i) => ({
        id: `top-${i + 1}`,
        order: i + 1,
        title: `Tópico ${i + 1}`,
        targetMinutes: 5,
        notes: Array.from({ length: 10 }, () => hugeNote),
      })),
    };

    const sentinelCreated = { _sentinel: 'createdAt' };
    const sentinelUpdated = { _sentinel: 'updatedAt' };
    const raw = sanitizeSermonForFirestore(hugeSermon, 'uid-1', {
      createdAt: sentinelCreated,
      updatedAt: sentinelUpdated,
    });
    assert.ok(estimateUtf8Bytes(raw) > 850_000, 'Expected raw sermon fixture to exceed 850KB');
    const compacted = fitSermonPayloadToFirestoreLimit(raw, 850_000);
    assert.ok(estimateUtf8Bytes(compacted) <= 850_000, 'Compacted payload must stay <= 850KB');
    assert.ok(Array.isArray(compacted.topics) && (compacted.topics as unknown[]).length === 40);
    assert.equal(compacted.createdAt, sentinelCreated);
    assert.equal(compacted.updatedAt, sentinelUpdated);
  });

  it('reconciles 19 local sermons against partial 8-sermon cloud state without resurrecting deletions', () => {
    const defaultIds = new Set(DEFAULT_SERMONS.map((s) => s.id));
    const local19: Sermon[] = Array.from({ length: 19 }, (_, idx) => ({
      ...DEFAULT_SERMONS[0],
      id: `sermon-msg-${idx + 1}`,
      title: `Mensagem ${idx + 1}`,
      updatedAt: '2026-12-10',
    }));

    // Cloud only has first 8 sermons; sermons 9..18 never uploaded; sermon-msg-19 was previously synced then deleted on tablet
    const cloud8 = local19.slice(0, 8).map((s) =>
      s.id === 'sermon-msg-3' ? { ...s, updatedAt: '2026-12-09' } : s
    );
    const previouslySyncedIds = new Set([...cloud8.map((s) => s.id), 'sermon-msg-19']);

    const toUpload = selectUnsyncedLocalSermons({
      cloudSermons: cloud8,
      localSermons: local19,
      defaultSermons: DEFAULT_SERMONS,
      defaultSermonIds: defaultIds,
      previouslySyncedIds,
      canMigrateLocalDrafts: true,
    });

    const uploadIds = toUpload.map((s) => s.id);
    // Should upload sermon-msg-3 (newer locally) + sermon-msg-9..18, and NOT resurrect sermon-msg-19
    assert.equal(uploadIds.includes('sermon-msg-3'), true);
    assert.equal(uploadIds.includes('sermon-msg-9'), true);
    assert.equal(uploadIds.includes('sermon-msg-18'), true);
    assert.equal(uploadIds.includes('sermon-msg-19'), false);
    assert.equal(uploadIds.length, 11);

    // Merging incoming server snapshot keeps unsynced 9..18 while removing deleted 19
    const merged = mergeCloudAndLocalSermons({
      cloudSermons: cloud8,
      localSermons: local19,
      previouslySyncedIds,
      defaultSermonIds: defaultIds,
      fromCache: false,
      allowKeepUnsyncedLocal: true,
    });
    assert.equal(merged.length, 18);
    assert.equal(merged.some((s) => s.id === 'sermon-msg-19'), false);
    assert.equal(merged.some((s) => s.id === 'sermon-msg-18'), true);
  });

  it('builds and parses portable YESHUA .json backup bundles accurately', () => {
    const bundle = buildSermonBackupBundle({
      sermons: DEFAULT_SERMONS,
      folders: ['Pregação', 'Jovens'],
      preachingThemes: ['Oferta', 'Culto'],
      quickNotes: [{ id: 'n-1', title: 'Ideia', content: 'Texto', updatedAt: '2026-12-10' }],
      events: [
        {
          id: 'ev-99',
          title: 'Culto de Domingo',
          churchOrLocation: 'Sede',
          date: '2026-12-20',
          time: '19:30',
          durationMinutes: 40,
          status: 'scheduled',
        },
      ],
      backgroundAssets: [
        {
          id: 'bg-99',
          name: 'Céu Dourado',
          dataUrl: 'https://example.com/bg.jpg',
          mimeType: 'text/uri-list',
          createdAt: '2026-12-10T00:00:00.000Z',
          updatedAt: '2026-12-10T00:00:00.000Z',
        },
      ],
      savedHighlights: [
        {
          key: 'Salmos_23_1',
          book: 'Salmos',
          chapter: 23,
          verse: 1,
          text: 'O Senhor é o meu pastor.',
          version: 'NVI',
        },
      ],
      preacherName: 'Pastor Gesiel',
    });

    const parsed = parseSermonBackupBundle(JSON.stringify(bundle));
    assert.ok(parsed);
    assert.equal(parsed.sermons.length, DEFAULT_SERMONS.length);
    assert.deepEqual(parsed.folders, ['Pregação', 'Jovens']);
    assert.deepEqual(parsed.preachingThemes, ['Oferta', 'Culto']);
    assert.equal(parsed.quickNotes.length, 1);
    assert.equal(parsed.events.length, 1);
    assert.equal(parsed.backgroundAssets.length, 1);
    assert.equal(parsed.savedHighlights.length, 1);
    assert.equal(parsed.preacherName, 'Pastor Gesiel');
    assert.equal(parseSermonBackupBundle('{invalid'), null);
  });

  it('detects legacy or malformed user, private profile, sermon, preference, and event docs for safe self-healing', () => {
    const validTs = { toMillis: () => 1700000000000 };
    const uid = 'oyyIGhRVgDOwIwgnbcRPWRp0km22';

    assert.equal(
      isLegacyOrInvalidUserRootDoc({ ownerId: uid, displayName: 'Gesiel', createdAt: validTs, updatedAt: validTs }, uid),
      false
    );
    assert.equal(isLegacyOrInvalidUserRootDoc({ displayName: 'Gesiel', createdAt: validTs }, uid), true);
    assert.equal(
      isLegacyOrInvalidUserRootDoc({ ownerId: uid, displayName: 'Gesiel', createdAt: '2026-12-10' }, uid),
      true
    );
    assert.equal(
      isLegacyOrInvalidUserRootDoc({ ownerId: uid, displayName: 'Gesiel', createdAt: validTs, email: 'leak@x.com' }, uid),
      true
    );

    assert.equal(
      isLegacyOrInvalidPrivateProfileDoc(
        { ownerId: uid, email: 'p@x.com', displayName: 'Gesiel', createdAt: validTs, updatedAt: validTs },
        uid
      ),
      false
    );
    assert.equal(isLegacyOrInvalidPrivateProfileDoc({ ownerId: uid, email: 'p@x.com', displayName: 'Gesiel' }, uid), true);

    assert.equal(
      isLegacyOrInvalidFirestoreSermonDoc(
        { id: 'sermon-doc-1796932299478', ownerId: uid, dateCreated: '2026-12-10', createdAt: validTs },
        uid,
        'sermon-doc-1796932299478'
      ),
      false
    );
    assert.equal(
      isLegacyOrInvalidFirestoreSermonDoc(
        {
          id: 'sermon-doc-1796932299478',
          ownerId: uid,
          dateCreated: '2026-12-10',
          createdAt: validTs,
          customImageUrl: 'legacy-top-level-field',
        },
        uid,
        'sermon-doc-1796932299478'
      ),
      true
    );

    assert.equal(
      isLegacyOrInvalidFirestorePrefDoc({ ownerId: uid, createdAt: validTs, bibleVersion: 'NVI' }, uid),
      false
    );
    assert.equal(isLegacyOrInvalidFirestorePrefDoc({ ownerId: uid, legacyKey: 1, createdAt: validTs }, uid), true);

    assert.equal(
      isLegacyOrInvalidFirestoreEventDoc({ id: 'ev-1', ownerId: uid, createdAt: validTs }, uid, 'ev-1'),
      false
    );
    assert.equal(isLegacyOrInvalidFirestoreEventDoc({ id: 'ev-1', ownerId: uid }, uid, 'ev-1'), true);
  });

  it('sanitizes imported Word/PDF sermon-doc payloads cleanly without disallowed keys', () => {
    const uid = 'oyyIGhRVgDOwIwgnbcRPWRp0km22';
    const importedDocSermon: Sermon = {
      id: 'sermon-doc-1796932299478',
      title: 'A Fé que Vence o Mundo',
      theme: 'Importado de sermao.docx (NVI)',
      mainPassage: '1 João 5:4',
      targetTotalMinutes: 35,
      createdAt: '2026-12-10',
      updatedAt: '2026-12-10',
      folder: 'Pregação',
      subFolder: 'Culto',
      presentationAspect: '16:9',
      presentationBackgroundMode: 'per-topic',
      presentationVisualStyle: 'cinematic',
      importAudit: {
        fileName: 'sermao.docx',
        fileFormat: 'docx',
        extractedCharacters: 4200,
        totalBibleVersesDetected: 3,
        totalBibleVersesPreserved: 3,
        reconciledCount: 3,
        verses: [{ reference: '1 João 5:4', text: 'Todo o que é nascido de Deus vence o mundo.' }],
      },
      topics: [
        {
          id: 'top-man-1796932299478-1',
          order: 1,
          title: '1. O Novo Nascimento',
          scriptureReference: '1 João 5:4',
          scriptureText: 'Todo o que é nascido de Deus vence o mundo.',
          supportingScriptures: [{ reference: 'Romanos 8:37', text: 'Mais que vencedores.' }],
          targetMinutes: 12,
          notes: ['Introdução do esboço importado.'],
          slide: {
            topicId: 'top-man-1796932299478-1',
            layout: 'hero',
            theme: 'noir',
            eyebrow: 'ABERTURA',
            headline: 'O Novo Nascimento',
            keyPoints: ['Nascidos de Deus', 'Vitória pela fé'],
            scriptureReference: '1 João 5:4',
            scriptureText: 'Todo o que é nascido de Deus vence o mundo.',
            visualStyle: 'cinematic',
            backgroundPreset: 'horizon',
          },
          slideHeadline: 'O Novo Nascimento',
          slideKeyPoints: ['Nascidos de Deus', 'Vitória pela fé'],
          slideVerse: '',
          slideLayout: 'hero',
          slideTheme: 'noir',
          completed: false,
        },
      ],
    };

    const payload = sanitizeSermonForFirestore(importedDocSermon, uid, ts);
    assert.equal(payload.id, 'sermon-doc-1796932299478');
    assert.equal(payload.ownerId, uid);
    assert.equal(payload.subFolder, 'Culto');
    assert.equal(payload.presentationAspect, '16:9');
    const firstTopic = (payload.topics as Array<Record<string, unknown>>)[0];
    assert.equal('slideVerse' in firstTopic, false);
    assert.equal((firstTopic.slide as Record<string, unknown>).backgroundPreset, 'horizon');
  });

  it('sanitizes and restores sermon audioTrack while stripping invalid/blob URLs', () => {
    const withAudio: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-mp3-1',
      audioTrack: {
        url: '/api/audio/aud-12345.mp3',
        fileName: 'fundo-oracao.mp3',
        defaultVolume: 0.55,
        loop: true,
      },
    };
    const payload = sanitizeSermonForFirestore(withAudio, 'uid-1', ts);
    assert.deepEqual(payload.audioTrack, {
      url: '/api/audio/aud-12345.mp3',
      fileName: 'fundo-oracao.mp3',
      defaultVolume: 0.55,
      loop: true,
    });
    const restored = firestoreDocToSermon(payload);
    assert.deepEqual(restored?.audioTrack, payload.audioTrack);

    const blobPayload = sanitizeSermonForFirestore(
      {
        ...DEFAULT_SERMONS[0],
        id: 'sermon-mp3-2',
        audioTrack: {
          url: 'blob:http://localhost:3000/bad',
          fileName: 'bad.mp3',
          defaultVolume: 0.7,
          loop: false,
        },
      },
      'uid-1',
      ts
    );
    assert.equal('audioTrack' in blobPayload, false);
  });

  it('omits oversized customBackgroundUrl cleanly instead of truncating data URIs and preserves local slide visuals on cloud merge', () => {
    const oversizedDataUrl = `data:image/jpeg;base64,${'A'.repeat(220_000)}`;
    const validLocalDataUrl = 'data:image/jpeg;base64,VALID_SLIDE_IMAGE';
    const sermonWithOversizedBg: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-bg-check',
      updatedAt: '2026-12-15',
      audioTrack: {
        url: 'data:audio/mp3;base64,LOCALAUDIO',
        fileName: 'fundo.mp3',
        defaultVolume: 0.6,
        loop: true,
      },
      topics: [
        {
          ...DEFAULT_SERMONS[0].topics[0],
          id: 'top-bg-1',
          customBackgroundUrl: oversizedDataUrl,
          slide: {
            topicId: 'top-bg-1',
            layout: 'hero',
            theme: 'noir',
            headline: 'Slide Visual',
            keyPoints: ['Ponto 1'],
            customBackgroundUrl: oversizedDataUrl,
          },
        },
      ],
    };

    const payload = sanitizeSermonForFirestore(sermonWithOversizedBg, 'uid-1', ts);
    const sanitizedTopic = (payload.topics as Array<Record<string, unknown>>)[0];
    const sanitizedSlide = sanitizedTopic.slide as Record<string, unknown>;
    assert.equal('customBackgroundUrl' in sanitizedTopic, false);
    assert.equal('customBackgroundUrl' in sanitizedSlide, false);

    // Simulate cloud copy stripped of inline data: media merging back on reload with same updatedAt
    const cloudStripped: Sermon = {
      ...sermonWithOversizedBg,
      audioTrack: undefined,
      topics: [
        {
          ...sermonWithOversizedBg.topics[0],
          customBackgroundUrl: undefined,
          slide: {
            ...sermonWithOversizedBg.topics[0].slide!,
            customBackgroundUrl: undefined,
          },
        },
      ],
    };
    const localWithCompactSlide: Sermon = {
      ...sermonWithOversizedBg,
      topics: [
        {
          ...sermonWithOversizedBg.topics[0],
          customBackgroundUrl: validLocalDataUrl,
          slide: {
            ...sermonWithOversizedBg.topics[0].slide!,
            customBackgroundUrl: validLocalDataUrl,
          },
        },
      ],
    };

    const merged = mergeCloudAndLocalSermons({
      cloudSermons: [cloudStripped],
      localSermons: [localWithCompactSlide],
      fromCache: false,
      allowKeepUnsyncedLocal: true,
    });

    assert.equal(merged.length, 1);
    assert.equal(merged[0].topics[0].customBackgroundUrl, validLocalDataUrl);
    assert.equal(merged[0].topics[0].slide?.customBackgroundUrl, validLocalDataUrl);
    assert.equal(merged[0].audioTrack?.fileName, 'fundo.mp3');
  });

  it('extractMutable* helpers strip immutable keys while preserving updatable fields', () => {
    const sermonUpdate = extractMutableSermonUpdateFields({
      id: 's1',
      ownerId: 'uid-1',
      dateCreated: '2026-12-01',
      createdAt: 'CREATED',
      updatedAt: 'UPDATED',
      title: 'Nova Mensagem',
    });
    assert.deepEqual(sermonUpdate, { updatedAt: 'UPDATED', title: 'Nova Mensagem' });

    const prefUpdate = extractMutablePreferenceUpdateFields({
      ownerId: 'uid-1',
      createdAt: 'CREATED',
      updatedAt: 'UPDATED',
      bibleVersion: 'ARA',
    });
    assert.deepEqual(prefUpdate, { updatedAt: 'UPDATED', bibleVersion: 'ARA' });

    const eventUpdate = extractMutableEventUpdateFields({
      id: 'ev-1',
      ownerId: 'uid-1',
      createdAt: 'CREATED',
      updatedAt: 'UPDATED',
      title: 'Culto',
    });
    assert.deepEqual(eventUpdate, { updatedAt: 'UPDATED', title: 'Culto' });

    const bgUpdate = extractMutableBackgroundUpdateFields({
      id: 'bg-1',
      ownerId: 'uid-1',
      createdAt: 'CREATED',
      updatedAt: 'UPDATED',
      name: 'Fundo Ouro',
    });
    assert.deepEqual(bgUpdate, { updatedAt: 'UPDATED', name: 'Fundo Ouro' });
  });

  it('sanitizes and preserves preachedRecords across Firestore roundtrip and multi-location history', () => {
    const rawSermon: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-multi-preached',
      title: 'O Poder da Fé',
      preachedRecords: [
        {
          id: 'rec-1',
          date: '2026-10-12',
          locationNotes: 'Igreja Videira Sede - Culto de Domingo',
          createdAt: '2026-10-12T20:00:00Z',
        },
        {
          id: 'rec-2',
          date: '2026-11-05',
          locationNotes: 'Congresso de Jovens - Igreja Batista Central',
        },
        {
          id: 'rec-3',
          date: '2026-12-01',
          locationNotes: '', // non-mandatory note
        },
      ],
    };

    const payload = sanitizeSermonForFirestore(rawSermon, 'user-12345', {
      createdAt: 'CREATED',
      updatedAt: 'UPDATED',
    });

    assert.equal(Array.isArray(payload.preachedRecords), true);
    const records = payload.preachedRecords as SermonPreachedRecord[];
    assert.equal(records.length, 3);
    assert.equal(records[0].date, '2026-10-12');
    assert.equal(records[0].locationNotes, 'Igreja Videira Sede - Culto de Domingo');
    assert.equal(records[1].locationNotes, 'Congresso de Jovens - Igreja Batista Central');
    assert.equal(records[2].date, '2026-12-01');
    assert.equal(records[2].locationNotes, undefined);

    const docData: Record<string, unknown> = {
      ...payload,
      id: 'sermon-multi-preached',
      ownerId: 'user-12345',
      dateCreated: '2026-10-01',
      dateUpdated: '2026-12-01',
    };

    const restored = firestoreDocToSermon(docData);
    assert.notEqual(restored, null);
    assert.equal(restored?.preachedRecords?.length, 3);
    assert.equal(restored?.preachedRecords?.[0].locationNotes, 'Igreja Videira Sede - Culto de Domingo');
    assert.equal(restored?.preachedRecords?.[1].locationNotes, 'Congresso de Jovens - Igreja Batista Central');
  });

  it('compares same-day ISO revision timestamps accurately and falls back to Firestore server timestamp', () => {
    assert.equal(compareRevisionDates('2026-12-17T14:30:00.000Z', '2026-12-17T10:15:00.000Z'), 1);
    assert.equal(compareRevisionDates('2026-12-17T09:00:00.000Z', '2026-12-17T10:15:00.000Z'), -1);
    assert.equal(compareRevisionDates('2026-12-17T09:00:00.000Z', '2026-12-17'), 1);
    assert.equal(compareRevisionDates('2026-12-17', '2026-12-17'), 0);

    const payload = sanitizeSermonForFirestore(
      {
        ...DEFAULT_SERMONS[0],
        id: 'sermon-iso-test',
        updatedAt: '2026-12-17',
      },
      'uid-1',
      ts
    );
    const restoredWithServerTs = firestoreDocToSermon({
      ...payload,
      updatedAt: { toMillis: () => Date.parse('2026-12-17T16:45:00.000Z') },
    });
    assert.equal(restoredWithServerTs?.updatedAt, '2026-12-17T16:45:00.000Z');
  });

  it('reconciles single-cloud account messages: deduplicates identical content, resolves same-day edits, merges preachedRecords, and isolates accounts', () => {
    const defaultIds = new Set(DEFAULT_SERMONS.map((s) => s.id));

    const cloudCanonical: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-cloud-100',
      title: 'A Graça que Transforma',
      mainPassage: 'Efésios 2:8',
      updatedAt: '2026-12-17T10:00:00.000Z',
      preachedRecords: [{ id: 'rec-cloud', date: '2026-12-10', locationNotes: 'Igreja Sede' }],
    };

    const localDuplicateNewer: Sermon = {
      ...cloudCanonical,
      id: 'sermon-tablet-999',
      updatedAt: '2026-12-17T15:30:00.000Z',
      preachedRecords: [{ id: 'rec-tablet', date: '2026-12-14', locationNotes: 'Congregação Sul' }],
    };

    const localDeletedRemotely: Sermon = {
      ...DEFAULT_SERMONS[1],
      id: 'sermon-old-deleted',
      title: 'Mensagem Apagada no PC',
      updatedAt: '2026-12-15T12:00:00.000Z',
    };

    const localNewDraft: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-new-tablet-draft',
      title: 'Rascunho Novo do Tablet',
      mainPassage: 'Filipenses 4:13',
      updatedAt: '2026-12-17T16:00:00.000Z',
    };

    assert.equal(
      computeSermonContentSignature(cloudCanonical),
      computeSermonContentSignature(localDuplicateNewer)
    );
    assert.equal(
      mergePreachedRecords(cloudCanonical.preachedRecords, localDuplicateNewer.preachedRecords)?.length,
      2
    );

    const reconciled = reconcileAccountSermons({
      cloudSermons: [cloudCanonical],
      localSermons: [
        DEFAULT_SERMONS[1], // untouched default should be dropped since cloud has sermons
        localDuplicateNewer,
        localDeletedRemotely,
        localNewDraft,
      ],
      defaultSermons: DEFAULT_SERMONS,
      defaultSermonIds: defaultIds,
      previouslySyncedIds: new Set(['sermon-cloud-100', 'sermon-old-deleted']),
      lastCloudOwnerUid: 'uid-shared',
      currentUid: 'uid-shared',
      fromCache: false,
    });

    const ids = reconciled.sermons.map((s) => s.id);
    assert.equal(ids.includes('sermon-cloud-100'), true);
    assert.equal(ids.includes('sermon-tablet-999'), false); // aligned into canonical cloud ID!
    assert.equal(ids.includes('sermon-old-deleted'), false); // removed by remote delete!
    assert.equal(ids.includes('sermon-new-tablet-draft'), true); // kept & queued for upload!
    assert.equal(ids.includes(DEFAULT_SERMONS[1].id), false); // untouched starter dropped!

    const alignedCloud = reconciled.sermons.find((s) => s.id === 'sermon-cloud-100');
    assert.equal(alignedCloud?.updatedAt, '2026-12-17T15:30:00.000Z');
    assert.equal(alignedCloud?.preachedRecords?.length, 2);
    assert.equal(reconciled.stats.deduplicatedAligned, 1);
    assert.equal(reconciled.stats.removedByRemoteDelete, 1);
    assert.equal(reconciled.stats.uploadedNewFromLocal, 1);
    assert.equal(reconciled.sermonsToUpload.length, 2); // aligned canonical + new draft

    // Cross-account switch: Account A's cached sermons never leak into Account B
    const switchedAccount = reconcileAccountSermons({
      cloudSermons: [cloudCanonical],
      localSermons: [localNewDraft],
      defaultSermons: DEFAULT_SERMONS,
      defaultSermonIds: defaultIds,
      lastCloudOwnerUid: 'uid-account-a',
      currentUid: 'uid-account-b',
      fromCache: false,
    });
    assert.deepEqual(
      switchedAccount.sermons.map((s) => s.id),
      ['sermon-cloud-100']
    );
    assert.equal(switchedAccount.sermonsToUpload.length, 0);
  });

  it('guarantees extreme >1MB sermon payloads compact <= 850KB while keeping >=1 topic and valid timestamps', () => {
    const hugeText = 'Palavra detalhada de estudo exegetico '.repeat(120); // ~4440 chars
    const extremeSermon: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-extreme-bytes',
      title: 'Mensagem Monumental de Estudo',
      speakerNotes: hugeText.repeat(2),
      topics: Array.from({ length: 50 }, (_, idx) => ({
        id: `top-ext-${idx + 1}`,
        order: idx + 1,
        title: `Tópico Extenso ${idx + 1}`,
        scriptureReference: `Salmos ${idx + 1}:1`,
        scriptureText: hugeText,
        supportingScriptures: Array.from({ length: 5 }, (_, j) => ({
          reference: `Provérbios ${idx + 1}:${j + 1}`,
          text: hugeText,
        })),
        targetMinutes: 5,
        notes: Array.from({ length: 12 }, () => hugeText),
        customBackgroundUrl: `data:image/jpeg;base64,${'B'.repeat(16_000)}`,
        slide: {
          topicId: `top-ext-${idx + 1}`,
          layout: 'hero',
          theme: 'noir',
          headline: `Slide ${idx + 1}`,
          keyPoints: Array.from({ length: 8 }, () => 'Ponto extenso de exposicao biblica '.repeat(6)),
          scriptureText: hugeText,
          customBackgroundUrl: `data:image/jpeg;base64,${'C'.repeat(16_000)}`,
        },
      })),
    };

    const sentinelCreated = { _sentinel: 'createdAt' };
    const sentinelUpdated = { _sentinel: 'updatedAt' };
    const raw = sanitizeSermonForFirestore(extremeSermon, 'uid-extreme', {
      createdAt: sentinelCreated,
      updatedAt: sentinelUpdated,
    });
    assert.ok(estimateUtf8Bytes(raw) > 850_000, 'Expected extreme fixture to exceed 850KB before fitting');

    const compacted = fitSermonPayloadToFirestoreLimit(raw, 850_000);
    assert.ok(estimateUtf8Bytes(compacted) <= 850_000, 'Step 5/6 must guarantee payload <= 850KB');
    assert.ok(Array.isArray(compacted.topics) && (compacted.topics as unknown[]).length >= 1);
    assert.equal(compacted.id, 'sermon-extreme-bytes');
    assert.equal(compacted.createdAt, sentinelCreated);
    assert.equal(compacted.updatedAt, sentinelUpdated);
  });

  it('rejects preachedRecords with short/invalid dates and validates AI/Wizard ISO payloads', () => {
    const withShortRecordDate: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-ai-1760000123456',
      createdAt: '2026-12-17',
      updatedAt: '2026-12-17T21:15:00.000Z',
      preachedRecords: [
        { id: 'bad-rec', date: '12', locationNotes: 'Curto demais' },
        { id: 'ok-rec', date: '2026-12-17', locationNotes: 'Igreja Local' },
      ],
    };

    const payload = sanitizeSermonForFirestore(withShortRecordDate, 'uid-1', ts);
    const records = payload.preachedRecords as SermonPreachedRecord[];
    assert.equal(records.length, 1);
    assert.equal(records[0].id, 'ok-rec');
    assert.equal(payload.dateUpdated, '2026-12-17T21:15:00.000Z');
  });

  it('never drops a newly generated protected sermon when authoritative cloud snapshot returns earlier sermons', () => {
    const defaultIds = new Set(DEFAULT_SERMONS.map((s) => s.id));
    const existingCloudSermon: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-existing-1',
      title: 'Mensagem Antiga na Nuvem',
      updatedAt: '2026-12-16T10:00:00.000Z',
    };
    const newlyGeneratedSermon: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-ai-gen-1760000999',
      title: 'Apresentação Gerada Agora pela IA',
      updatedAt: '2026-12-17T21:20:00.000Z',
    };

    // Even if previouslySyncedIds wasn't populated or protectedIds holds it during retry,
    // a freshly generated sermon missing from server snapshot must stay and be queued for upload.
    const reconciledProtected = reconcileAccountSermons({
      cloudSermons: [existingCloudSermon],
      localSermons: [existingCloudSermon, newlyGeneratedSermon],
      defaultSermons: DEFAULT_SERMONS,
      defaultSermonIds: defaultIds,
      previouslySyncedIds: new Set(['sermon-existing-1', 'sermon-ai-gen-1760000999']),
      protectedIds: new Set(['sermon-ai-gen-1760000999']),
      lastCloudOwnerUid: 'uid-shared',
      currentUid: 'uid-shared',
      fromCache: false,
    });

    assert.equal(reconciledProtected.sermons.some((s) => s.id === 'sermon-ai-gen-1760000999'), true);
    assert.equal(reconciledProtected.sermonsToUpload.some((s) => s.id === 'sermon-ai-gen-1760000999'), true);

    const reconciledUnseen = reconcileAccountSermons({
      cloudSermons: [existingCloudSermon],
      localSermons: [existingCloudSermon, newlyGeneratedSermon],
      defaultSermons: DEFAULT_SERMONS,
      defaultSermonIds: defaultIds,
      previouslySyncedIds: new Set(['sermon-existing-1']),
      lastCloudOwnerUid: 'uid-shared',
      currentUid: 'uid-shared',
      fromCache: false,
    });

    assert.equal(reconciledUnseen.sermons.some((s) => s.id === 'sermon-ai-gen-1760000999'), true);
    assert.equal(reconciledUnseen.sermonsToUpload.some((s) => s.id === 'sermon-ai-gen-1760000999'), true);
  });

  it('keeps previously synced local sermons visible on cached Firestore reads without deleting or blindly re-uploading them', () => {
    const defaultIds = new Set(DEFAULT_SERMONS.map((s) => s.id));
    const syncedSermon: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-synced-cloud-1',
      title: 'Mensagem Já Sincronizada',
      updatedAt: '2026-12-18T10:00:00.000Z',
    };
    const unsyncedDraft: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-offline-draft-2',
      title: 'Rascunho Offline Novo',
      updatedAt: '2026-12-18T11:00:00.000Z',
    };

    const cachedReconcile = reconcileAccountSermons({
      cloudSermons: [],
      localSermons: [syncedSermon, unsyncedDraft],
      defaultSermons: DEFAULT_SERMONS,
      defaultSermonIds: defaultIds,
      previouslySyncedIds: new Set(['sermon-synced-cloud-1']),
      lastCloudOwnerUid: 'uid-shared',
      currentUid: 'uid-shared',
      fromCache: true,
    });

    assert.equal(cachedReconcile.sermons.some((s) => s.id === 'sermon-synced-cloud-1'), true);
    assert.equal(cachedReconcile.sermons.some((s) => s.id === 'sermon-offline-draft-2'), true);
    assert.equal(cachedReconcile.stats.removedByRemoteDelete, 0);
    // Only the brand-new unsynced draft should be queued; already-synced sermon waits for authoritative server read
    assert.deepEqual(
      cachedReconcile.sermonsToUpload.map((s) => s.id),
      ['sermon-offline-draft-2']
    );
  });

  it('suppresses tombstoned deleted sermons from both cloud and local lists across reloads', () => {
    const defaultIds = new Set(DEFAULT_SERMONS.map((s) => s.id));
    const keptSermon: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-keep-1',
      title: 'Mensagem Mantida',
      updatedAt: '2026-12-18T10:00:00.000Z',
    };
    const deletedSermon: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-deleted-1',
      title: 'Mensagem Excluída Offline',
      updatedAt: '2026-12-18T10:05:00.000Z',
    };

    const reconciled = reconcileAccountSermons({
      cloudSermons: [keptSermon, deletedSermon],
      localSermons: [keptSermon, deletedSermon],
      defaultSermons: DEFAULT_SERMONS,
      defaultSermonIds: defaultIds,
      previouslySyncedIds: new Set(['sermon-keep-1', 'sermon-deleted-1']),
      lastCloudOwnerUid: 'uid-shared',
      currentUid: 'uid-shared',
      fromCache: false,
      pendingDeleteIds: new Set(['sermon-deleted-1']),
    });

    assert.deepEqual(
      reconciled.sermons.map((s) => s.id),
      ['sermon-keep-1']
    );
    assert.equal(reconciled.sermonsToUpload.length, 0);
    assert.equal(reconciled.nextSyncedIds.has('sermon-deleted-1'), false);
  });

  it('preserves 100% original PowerPoint + Word slide images across Firestore sanitization and size fitting', () => {
    const dataBg = `data:image/webp;base64,${'A'.repeat(180_000)}`;
    const cloudUrl = 'https://firebasestorage.googleapis.com/v0/b/app/o/slide-1.webp?alt=media';
    const pptxSermon: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-pptx-word-roundtrip',
      title: 'A Fé Que Move Montanhas',
      tags: ['PowerPoint + Word', 'PDF Imagens + Mensagem', 'PowerPoint IA'],
      presentationAspect: '16:9',
      presentationBackgroundMode: 'single',
      presentationVisualStyle: 'original',
      topics: [
        {
          id: 'top-pptx-1',
          order: 1,
          title: 'Slide 1',
          targetMinutes: 6,
          notes: ['Introdução alinhada do Word'],
          customBackgroundUrl: cloudUrl,
          slide: {
            topicId: 'top-pptx-1',
            layout: 'hero',
            theme: 'noir',
            headline: '',
            keyPoints: [],
            visualStyle: 'original',
            preserveOriginalVisual: true,
            customBackgroundUrl: cloudUrl,
          },
        },
        {
          id: 'top-pptx-2',
          order: 2,
          title: 'Slide 2',
          targetMinutes: 6,
          notes: ['Anotação longa '.repeat(250)],
          customBackgroundUrl: dataBg,
          slide: {
            topicId: 'top-pptx-2',
            layout: 'hero',
            theme: 'noir',
            headline: '',
            keyPoints: [],
            visualStyle: 'original',
            preserveOriginalVisual: true,
            customBackgroundUrl: dataBg,
          },
        },
      ],
    };

    const sanitized = sanitizeSermonForFirestore(pptxSermon, 'uid-pptx', ts);
    const fitted = fitSermonPayloadToFirestoreLimit(sanitized);
    const restored = firestoreDocToSermon(fitted);

    assert.ok(restored);
    assert.equal(restored.presentationVisualStyle, 'original');
    assert.equal(restored.topics[0].slide?.preserveOriginalVisual, true);
    assert.equal(restored.topics[0].slide?.visualStyle, 'original');
    assert.equal(restored.topics[0].slide?.customBackgroundUrl, cloudUrl);
    assert.equal(restored.topics[1].slide?.preserveOriginalVisual, true);
    assert.equal(restored.topics[1].slide?.customBackgroundUrl, dataBg);
    assert.equal(restored.topics[0].slide?.headline, '');
    assert.deepEqual(restored.topics[0].slide?.keyPoints, []);
  });

  it('exports an individual sermon backup bundle with only that sermon, its folder/theme, and referenced backgrounds', () => {
    const usedBgUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const unusedBgUrl = 'data:image/png;base64,UNUSED';

    const targetSermon: Sermon = {
      id: 'sermon-individual-1',
      title: 'A Glória da Segunda Casa',
      theme: 'Avivamento e Fidelidade',
      mainPassage: 'Ageu 2:9',
      folder: 'Pregação',
      subFolder: 'Conferência',
      targetTotalMinutes: 40,
      createdAt: '2026-12-19T22:00:00.000Z',
      updatedAt: '2026-12-19T22:00:00.000Z',
      topics: [
        {
          id: 'top-1',
          order: 1,
          title: '1. PROMESSA',
          scriptureReference: 'Ageu 2:9',
          targetMinutes: 15,
          notes: ['Deus restaura e multiplica'],
          customBackgroundUrl: usedBgUrl,
          slide: {
            topicId: 'top-1',
            layout: 'hero',
            theme: 'noir',
            headline: 'A Glória da Segunda Casa',
            keyPoints: ['Promessa fiel'],
            customBackgroundUrl: usedBgUrl,
          },
        },
      ],
    };

    const bundle = buildSingleSermonBackupBundle({
      sermon: targetSermon,
      backgroundAssets: [
        {
          id: 'bg-used',
          name: 'Usado',
          dataUrl: usedBgUrl,
          mimeType: 'image/png',
          createdAt: '2026-12-19T00:00:00.000Z',
          updatedAt: '2026-12-19T00:00:00.000Z',
        },
        {
          id: 'bg-unused',
          name: 'Outro',
          dataUrl: unusedBgUrl,
          mimeType: 'image/png',
          createdAt: '2026-12-19T00:00:00.000Z',
          updatedAt: '2026-12-19T00:00:00.000Z',
        },
      ],
      preacherName: 'Pastor Gesiel',
      bibleVersion: 'NVI',
      slideTheme: 'noir',
    });

    assert.equal(bundle.scope, 'single-sermon');
    assert.equal(bundle.sermons.length, 1);
    assert.equal(bundle.sermons[0].id, 'sermon-individual-1');
    assert.deepEqual(bundle.folders, ['Pregação']);
    assert.deepEqual(bundle.preachingThemes, ['Conferência']);
    assert.equal(bundle.backgroundAssets?.length, 1);
    assert.equal(bundle.backgroundAssets?.[0].id, 'bg-used');
    assert.equal(bundle.events, undefined);
    assert.equal(bundle.quickNotes, undefined);

    const filename = buildSingleSermonBackupFilename(targetSermon.title);
    assert.equal(filename, 'YESHUA-Mensagem-a-gloria-da-segunda-casa.json');

    const parsed = parseSermonBackupBundle(JSON.stringify(bundle));
    assert.ok(parsed);
    assert.equal(parsed.scope, 'single-sermon');
    assert.equal(parsed.sermons.length, 1);
    assert.equal(parsed.sermons[0].topics[0].slide?.customBackgroundUrl, usedBgUrl);
  });

  it('merges an imported single sermon backup into another device without disturbing other sermons', () => {
    const existingOther: Sermon = {
      id: 'existing-other',
      title: 'Outro Sermão do Aparelho',
      theme: 'Paz',
      mainPassage: 'João 14:27',
      folder: 'Estudos Bíblicos',
      targetTotalMinutes: 30,
      createdAt: '2026-12-10T12:00:00.000Z',
      updatedAt: '2026-12-10T12:00:00.000Z',
      topics: [{ id: 't-o', order: 1, title: 'Intro', targetMinutes: 30, notes: ['Nota'] }],
    };
    const importedOne: Sermon = {
      id: 'imported-one',
      title: 'Mensagem Enviada',
      theme: 'Fé',
      mainPassage: 'Hebreus 11:1',
      folder: 'Pregação',
      targetTotalMinutes: 35,
      createdAt: '2026-12-19T22:05:00.000Z',
      updatedAt: '2026-12-19T22:05:00.000Z',
      topics: [{ id: 't-i', order: 1, title: 'Fé', targetMinutes: 35, notes: ['Certeza'] }],
    };

    const firstImport = mergeImportedSermonBackup({
      existingSermons: [existingOther],
      incomingSermons: [importedOne],
      scope: 'single-sermon',
    });

    assert.equal(firstImport.addedCount, 1);
    assert.equal(firstImport.updatedCount, 0);
    assert.equal(firstImport.sermons.length, 2);
    assert.equal(firstImport.sermons[0].id, 'existing-other');
    assert.equal(firstImport.sermons[1].id, 'imported-one');

    // Re-importing same single-sermon backup with equal revision timestamp safely refreshes it
    const reimportSame = mergeImportedSermonBackup({
      existingSermons: firstImport.sermons,
      incomingSermons: [{ ...importedOne, theme: 'Fé Renovada' }],
      scope: 'single-sermon',
    });
    assert.equal(reimportSame.addedCount, 0);
    assert.equal(reimportSame.updatedCount, 1);
    assert.equal(reimportSame.sermons.find((s) => s.id === 'imported-one')?.theme, 'Fé Renovada');
  });

  it('sanitizes and restores up to 3 audioTracks for Firestore while capping excess and rejecting blob URLs', () => {
    const sermonWith4Tracks: Sermon = {
      ...DEFAULT_SERMONS[0],
      id: 'sermon-3mp3-firestore',
      audioTracks: [
        { url: 'blob:http://localhost:3000/unsafe', fileName: 'unsafe.mp3', defaultVolume: 0.5, loop: true },
        { url: '/api/audio/aud-opt1.mp3', fileName: 'opcao-1.mp3', defaultVolume: 0.7, loop: true },
        { url: '/api/audio/aud-opt2.mp3', fileName: 'opcao-2.mp3', defaultVolume: 0.6, loop: false },
        { url: '/api/audio/aud-opt3.mp3', fileName: 'opcao-3.mp3', defaultVolume: 0.8, loop: true },
        { url: '/api/audio/aud-opt4.mp3', fileName: 'opcao-4.mp3', defaultVolume: 0.5, loop: true },
      ],
    };

    const payload = sanitizeSermonForFirestore(sermonWith4Tracks, 'uid-mp3', ts);
    const tracks = payload.audioTracks as Array<Record<string, unknown>>;
    assert.equal(Array.isArray(tracks), true);
    assert.equal(tracks.length, 3);
    assert.deepEqual(
      tracks.map((t) => t.fileName),
      ['opcao-1.mp3', 'opcao-2.mp3', 'opcao-3.mp3']
    );
    assert.equal((payload.audioTrack as Record<string, unknown>).fileName, 'opcao-1.mp3');

    const restored = firestoreDocToSermon(payload);
    assert.ok(restored);
    assert.equal(restored.audioTracks?.length, 3);
    assert.equal(restored.audioTrack?.fileName, 'opcao-1.mp3');
  });

  it('keeps local sermons safe when nonDestructiveMode is active even if previously synced ID is missing on cloud', () => {
    const localSermon: Sermon = {
      id: 'sermon-local-safe',
      title: 'Mensagem Salva Localmente',
      theme: 'Fé',
      mainPassage: 'Salmos 91',
      targetTotalMinutes: 30,
      createdAt: '2026-12-20T12:00:00.000Z',
      updatedAt: '2026-12-20T12:00:00.000Z',
      topics: [{ id: 't1', order: 1, title: 'Salmos 91', targetMinutes: 30, notes: ['Proteção local'] }],
    };
    const otherCloudSermon: Sermon = {
      id: 'sermon-cloud-other',
      title: 'Outro Sermão na Nuvem',
      theme: 'Amor',
      mainPassage: 'João 3:16',
      targetTotalMinutes: 25,
      createdAt: '2026-12-19T12:00:00.000Z',
      updatedAt: '2026-12-19T12:00:00.000Z',
      topics: [{ id: 't2', order: 1, title: 'João 3:16', targetMinutes: 25, notes: ['Outro conteúdo'] }],
    };

    const result = reconcileAccountSermons({
      cloudSermons: [otherCloudSermon],
      localSermons: [localSermon],
      defaultSermonIds: new Set<string>(),
      previouslySyncedIds: new Set<string>(['sermon-local-safe']),
      lastCloudOwnerUid: 'uid-a',
      currentUid: 'uid-a',
      nonDestructiveMode: true,
    });

    assert.equal(result.sermons.some((s) => s.id === 'sermon-local-safe'), true);
    assert.equal(result.sermons.some((s) => s.id === 'sermon-cloud-other'), true);
    assert.equal(result.displacedSermons.length, 0);
  });

  it('preserves custom local drafts when switching accounts onto an empty cloud if preserveCustomLocalOnEmptyCloud is true', () => {
    const customLocal: Sermon = {
      id: 'sermon-tablet-preacher',
      title: 'Culto da Noite',
      theme: 'Avivamento',
      mainPassage: 'Atos 2',
      targetTotalMinutes: 40,
      createdAt: '2026-12-20T18:00:00.000Z',
      updatedAt: '2026-12-20T18:00:00.000Z',
      topics: [{ id: 't1', order: 1, title: 'Culto', targetMinutes: 40, notes: ['Mensagem gravada no tablet'] }],
    };

    const result = reconcileAccountSermons({
      cloudSermons: [],
      localSermons: [customLocal],
      defaultSermons: DEFAULT_SERMONS,
      defaultSermonIds: new Set(DEFAULT_SERMONS.map((d) => d.id)),
      lastCloudOwnerUid: 'uid-old',
      currentUid: 'uid-new',
      nonDestructiveMode: true,
      preserveCustomLocalOnEmptyCloud: true,
    });

    assert.equal(result.sermons.length, 1);
    assert.equal(result.sermons[0].id, 'sermon-tablet-preacher');
    assert.equal(result.sermonsToUpload[0].id, 'sermon-tablet-preacher');
    assert.equal(result.displacedSermons.length, 0);
  });

  it('records displaced local sermons when switching to an account that has its own cloud sermons', () => {
    const customOld: Sermon = {
      id: 'sermon-account-old',
      title: 'Sermão Conta Antiga',
      theme: 'Graça',
      mainPassage: 'Romanos 8',
      targetTotalMinutes: 30,
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
      topics: [{ id: 't1', order: 1, title: 'Romanos 8', targetMinutes: 30, notes: ['Conteúdo antigo'] }],
    };
    const newAccountCloud: Sermon = {
      id: 'sermon-account-new',
      title: 'Sermão Conta Nova',
      theme: 'Salvação',
      mainPassage: 'Efésios 2',
      targetTotalMinutes: 35,
      createdAt: '2026-12-15T10:00:00.000Z',
      updatedAt: '2026-12-15T10:00:00.000Z',
      topics: [{ id: 't2', order: 1, title: 'Efésios 2', targetMinutes: 35, notes: ['Conteúdo novo'] }],
    };

    const result = reconcileAccountSermons({
      cloudSermons: [newAccountCloud],
      localSermons: [customOld],
      defaultSermonIds: new Set<string>(),
      lastCloudOwnerUid: 'uid-old',
      currentUid: 'uid-new',
      nonDestructiveMode: true,
      preserveCustomLocalOnEmptyCloud: true,
    });

    assert.equal(result.sermons.length, 1);
    assert.equal(result.sermons[0].id, 'sermon-account-new');
    assert.equal(result.displacedSermons.length, 1);
    assert.equal(result.displacedSermons[0].reason, 'account-switch');
    assert.equal(result.displacedSermons[0].sermon.id, 'sermon-account-old');
  });

  it('never drops local sermons in mergeCloudAndLocalSermons when cloudSermons is empty', () => {
    const localSermon: Sermon = {
      id: 'sermon-keep-me',
      title: 'Não Apagar',
      theme: 'Força',
      mainPassage: 'Isaías 41:10',
      targetTotalMinutes: 25,
      createdAt: '2026-12-20T10:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
      topics: [{ id: 't1', order: 1, title: 'Isaías 41:10', targetMinutes: 25, notes: ['Não temas'] }],
    };

    const merged = mergeCloudAndLocalSermons({
      cloudSermons: [],
      localSermons: [localSermon],
      previouslySyncedIds: new Set(['sermon-keep-me']),
    });

    assert.equal(merged.length, 1);
    assert.equal(merged[0].id, 'sermon-keep-me');
  });
});







