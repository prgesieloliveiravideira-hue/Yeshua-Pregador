import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFixedChurchHostUid,
  buildFixedChurchReceiverLink,
  buildFixedChurchRoomCode,
  buildReceiverLink,
  firestoreDocToProjectionRoom,
  generateLocalHostId,
  isDevPreviewOrigin,
  isFixedChurchCode,
  isLegacyOrInvalidProjectionRoomDoc,
  isValidProjectionRoomCode,
  normalizeProjectionCode,
  pickFreshRoomCode,
  resolvePublicReceiverOrigin,
  sanitizeProjectionRoomForFirestore,
  sanitizeProjectionRoomForFirestoreDetailed,
} from './projectionSync';
import { buildStandaloneTelaoHtml } from './standaloneTelaoHtml';
import type { Sermon } from '../types';

describe('projectionSync cross-email link & Firestore room helpers', () => {
  it('converts owner-locked ais-dev origin into cross-email ais-pre Shared App origin', () => {
    const devOrigin =
      'https://ais-dev-yelf6unalcznz7gsbeqtxp-903805125025.us-east1.run.app';
    const expectedPre =
      'https://ais-pre-yelf6unalcznz7gsbeqtxp-903805125025.us-east1.run.app';

    assert.equal(isDevPreviewOrigin(devOrigin), true);
    assert.equal(isDevPreviewOrigin(expectedPre), false);
    assert.equal(resolvePublicReceiverOrigin(devOrigin), expectedPre);
    assert.equal(
      buildReceiverLink(devOrigin, '482910'),
      `${expectedPre}/?telao=1&codigo=482910`
    );
    assert.equal(
      buildReceiverLink(devOrigin, '482910', { preferPublicOrigin: false }),
      `${devOrigin}/?telao=1&codigo=482910`
    );
  });

  it('preserves localhost, LAN IP, and already-public origins untouched', () => {
    assert.equal(
      buildReceiverLink('http://localhost:3000', '123456'),
      'http://localhost:3000/?telao=1&codigo=123456'
    );
    assert.equal(
      buildReceiverLink('http://192.168.0.14:3000'),
      'http://192.168.0.14:3000/?telao=1'
    );
    assert.equal(
      buildReceiverLink('https://ais-pre-xyz.us-east1.run.app', '654321'),
      'https://ais-pre-xyz.us-east1.run.app/?telao=1&codigo=654321'
    );
  });

  it('sanitizes projection room payload within Firestore security rules limits and strips heavy notes', () => {
    const sermon: Sermon = {
      id: 'sermon_01',
      title: 'A Graça que Sustenta',
      theme: 'Fidelidade',
      mainPassage: '2 Coríntios 12:9',
      targetTotalMinutes: 40,
      createdAt: '2026-12-01',
      updatedAt: '2026-12-02',
      topics: [
        {
          id: 'top_1',
          order: 1,
          title: '1. Introdução',
          scriptureReference: '2 Coríntios 12:9',
          scriptureText: 'A minha graça te basta.',
          targetMinutes: 10,
          notes: ['Texto muito longo de pregação no púlpito...'.repeat(20)],
          slideHeadline: 'A Graça Basta',
          slideKeyPoints: ['Suficiência em Cristo'],
          slideLayout: 'hero',
          slideTheme: 'gold',
        },
      ],
    };

    const payload = sanitizeProjectionRoomForFirestore(
      {
        code: '482910',
        hostUid: 'uid-preacher-1',
        sermon,
        currentTopicIndex: 3, // out of bounds -> should clamp to 0
        isBlackout: false,
        slideTheme: 'gold',
        customVerseSlide: {
          reference: 'João 3:16',
          text: 'Porque Deus amou o mundo...',
          version: 'NVI',
        },
      },
      { createdAt: 'TS_CREATED', updatedAt: 'TS_UPDATED' }
    );

    assert.equal(payload.code, '482910');
    assert.equal(payload.hostUid, 'uid-preacher-1');
    assert.equal(payload.currentTopicIndex, 0);
    assert.equal((payload.topics as Array<{ notes: unknown[] }>)[0].notes.length, 0);
    assert.deepEqual(payload.customVerseSlide, {
      reference: 'João 3:16',
      text: 'Porque Deus amou o mundo...',
      version: 'NVI',
    });

    const parsed = firestoreDocToProjectionRoom({
      ...payload,
      updatedAt: { toMillis: () => 1700000123000 },
    });
    assert.ok(parsed);
    assert.equal(parsed?.code, '482910');
    assert.equal(parsed?.sermonTitle, 'A Graça que Sustenta');
    assert.equal(parsed?.updatedAt, 1700000123000);
    assert.equal(parsed?.controllerOnline, true);
  });

  it('builds self-contained standalone Telão HTML wired to named Firestore database', () => {
    const html = buildStandaloneTelaoHtml({
      initialCode: '91-9213</script>',
      firebaseConfig: {
        projectId: 'studied-vortex-pbcxw',
        appId: '1:123:web:abc',
        apiKey: 'AIzaTestKey',
        authDomain: 'studied-vortex-pbcxw.firebaseapp.com',
        firestoreDatabaseId: 'ai-studio-db-test</script>',
      },
    });

    assert.match(html, /https:\/\/www\.gstatic\.com\/firebasejs\/11\.6\.1\/firebase-app\.js/);
    assert.match(html, /https:\/\/www\.gstatic\.com\/firebasejs\/11\.6\.1\/firebase-firestore\.js/);
    assert.match(html, /getFirestore\(app, databaseId\)/);
    assert.match(html, /const initialCode = "919213"/);
    assert.match(html, /const autoConnectInitialCode = false;/);
    assert.match(html, /Parear Telão com Celular ou Tablet/);
    assert.match(html, /Parear Celular \/ Tablet/);
    assert.match(html, /URLSearchParams\(window\.location\.search\)/);
    assert.match(html, /hideError\(\);\s*hideWaiting\(\);\s*renderRoom\(snap\.data\(\)\)/);
    assert.ok(!html.includes('</script>"'));
    assert.match(html, /\\u003c\/script>/);
    assert.match(html, /doc\(db, 'projectionRooms', code\)/);
    assert.match(html, /id="telao-audio"/);
    assert.match(html, /id="unlock-audio-btn"/);
    assert.match(html, /syncTelaoAudio\(data && data\.audioState \? data\.audioState : null\)/);
  });

  it('detects legacy/occupied projectionRooms docs and rotates to fresh 6-digit codes cleanly', () => {
    const validTs = { toMillis: () => 1700000000000 };
    assert.equal(
      isLegacyOrInvalidProjectionRoomDoc(
        { code: '212008', hostUid: 'uid-1', createdAt: validTs, updatedAt: validTs },
        'uid-1',
        '212008'
      ),
      false
    );
    // Missing timestamp or obsolete legacy field or mismatched owner must trigger self-heal/rotation
    assert.equal(
      isLegacyOrInvalidProjectionRoomDoc({ code: '212008', hostUid: 'uid-1' }, 'uid-1', '212008'),
      true
    );
    assert.equal(
      isLegacyOrInvalidProjectionRoomDoc(
        { code: '212008', hostUid: 'uid-1', createdAt: validTs, controllerOnline: true, activeDeviceId: 'dev-1' },
        'uid-1',
        '212008'
      ),
      false
    );
    assert.equal(
      isLegacyOrInvalidProjectionRoomDoc(
        { code: '212008', hostUid: 'uid-1', createdAt: validTs, legacyObsoleteField: true },
        'uid-1',
        '212008'
      ),
      true
    );
    assert.equal(
      isLegacyOrInvalidProjectionRoomDoc(
        { code: '212008', hostUid: 'other-uid', createdAt: validTs },
        'uid-1',
        '212008'
      ),
      true
    );

    const rejected = new Set(['212008']);
    const nextCode = pickFreshRoomCode(rejected, () => 0.12445333);
    assert.match(nextCode, /^\d{6}$/);
    assert.notEqual(nextCode, '212008');
  });

  it('generates valid >=12 char local presenter host IDs and pads short IDs for Firestore public rooms', () => {
    const generated = generateLocalHostId();
    assert.match(generated, /^host_[a-zA-Z0-9_-]{7,}$/);
    assert.ok(generated.length >= 12);

    const payload = sanitizeProjectionRoomForFirestore(
      {
        code: '774411',
        hostUid: 'short',
        sermon: {
          id: 'sermon_1',
          title: 'Esperança',
          theme: 'Fé',
          mainPassage: 'Hebreus 11:1',
          targetTotalMinutes: 30,
          createdAt: '2026-12-01',
          updatedAt: '2026-12-01',
          topics: [{ id: 't1', order: 1, title: 'Intro', targetMinutes: 10, notes: [] }],
        },
        currentTopicIndex: 0,
        isBlackout: false,
        slideTheme: 'noir',
        customVerseSlide: null,
      },
      { createdAt: 'C', updatedAt: 'U' }
    );
    assert.equal(typeof payload.hostUid, 'string');
    assert.ok(String(payload.hostUid).length >= 12);
  });

  it('sanitizes full 12-key AI/imported topic.slide payloads for projectionRooms without redundant legacy keys', () => {
    const sermon: Sermon = {
      id: 'sermon-doc-1796932299478',
      title: 'A Beleza do Pertencimento',
      theme: 'Comunidade da Aliança',
      mainPassage: 'Mateus 16:13-19',
      targetTotalMinutes: 45,
      createdAt: '2026-12-10',
      updatedAt: '2026-12-10',
      presentationAspect: '16:9',
      topics: [
        {
          id: 'top-imp-1796932299460-1',
          order: 1,
          title: 'Introdução: A Beleza que Salvará o Mundo',
          scriptureReference: 'Mateus 16:13-19',
          scriptureText: 'Tu és o Cristo, o Filho do Deus vivo.',
          supportingScriptures: [{ reference: 'Mateus 16:1', text: 'Texto auxiliar' }],
          targetMinutes: 8,
          notes: ['Nota longa do pregador'.repeat(20)],
          slide: {
            topicId: 'top-imp-1796932299460-1',
            layout: 'hero',
            theme: 'warm',
            eyebrow: 'ABERTURA · TESE',
            headline: 'A Beleza que Salvará o Mundo',
            subtitle: 'Em tempos líquidos, a comunidade da aliança revela a glória de Deus',
            keyPoints: ['Ponto 1', 'Ponto 2', 'Ponto 3'],
            scriptureReference: 'Mateus 16:13-19',
            scriptureText: 'Tu és o Cristo, o Filho do Deus vivo.',
            footerCallout: 'A beleza do pertencimento em Cristo transforma o mundo',
            visualStyle: 'airy',
            backgroundPreset: 'airy',
          },
          slideHeadline: 'A Beleza que Salvará o Mundo',
          slideSubtitle: 'Em tempos líquidos',
          slideKeyPoints: ['Ponto 1'],
          slideVerse: 'Mateus 16:13-19',
          slideLayout: 'hero',
          slideTheme: 'noir',
          completed: false,
        },
      ],
    };

    const payload = sanitizeProjectionRoomForFirestore(
      {
        code: '896874',
        hostUid: 'host_abcdef1234567890',
        sermon,
        currentTopicIndex: 0,
        isBlackout: false,
        slideTheme: 'noir',
        customVerseSlide: null,
      },
      { createdAt: 'C', updatedAt: 'U' }
    );

    const topics = payload.topics as Array<Record<string, unknown>>;
    assert.equal(topics.length, 1);
    assert.deepEqual(topics[0].notes, []);
    assert.equal('supportingScriptures' in topics[0], false);
    assert.equal('slideHeadline' in topics[0], false);
    assert.equal('slideTheme' in topics[0], false);
    const slide = topics[0].slide as Record<string, unknown>;
    assert.equal(slide.visualStyle, 'airy');
    assert.equal(slide.backgroundPreset, 'airy');
    assert.equal(slide.footerCallout, 'A beleza do pertencimento em Cristo transforma o mundo');

    const restored = firestoreDocToProjectionRoom({
      ...payload,
      updatedAt: { toMillis: () => 1700000123000 },
    });
    assert.equal(restored?.topics[0].slide?.visualStyle, 'airy');
    assert.equal(restored?.topics[0].slide?.backgroundPreset, 'airy');
  });

  it('sanitizes and restores audioState for projectionRooms without disturbing active slide', () => {
    const sermon: Sermon = {
      id: 'sermon-audio-room',
      title: 'Última Palavra',
      theme: 'Adoração',
      mainPassage: 'Salmos 23:6',
      targetTotalMinutes: 30,
      createdAt: '2026-12-15',
      updatedAt: '2026-12-15',
      topics: [{ id: 't1', order: 1, title: 'Conclusão', targetMinutes: 5, notes: [] }],
    };

    const payload = sanitizeProjectionRoomForFirestore(
      {
        code: '551122',
        hostUid: 'host_abcdef1234567890',
        sermon,
        currentTopicIndex: 0,
        isBlackout: false,
        slideTheme: 'noir',
        customVerseSlide: null,
        audioState: {
          url: 'https://ais-pre-app.run.app/api/audio/aud-test.mp3',
          fileName: 'instrumental.mp3',
          isPlaying: true,
          volume: 0.65,
          loop: true,
          commandSeq: 4,
        },
      },
      { createdAt: 'C', updatedAt: 'U' }
    );

    assert.deepEqual(payload.audioState, {
      url: 'https://ais-pre-app.run.app/api/audio/aud-test.mp3',
      fileName: 'instrumental.mp3',
      isPlaying: true,
      volume: 0.65,
      loop: true,
      commandSeq: 4,
    });

    const restored = firestoreDocToProjectionRoom({
      ...payload,
      updatedAt: { toMillis: () => 1700000123000 },
    });
    assert.deepEqual(restored?.audioState, payload.audioState);
    assert.equal(restored?.currentTopicIndex, 0);
  });

  it('builds deterministic Fixed Church room codes, permanent URLs, and standalone Telão HTML', () => {
    const fixedCode = buildFixedChurchRoomCode('GoogleUser_AbCd1234');
    assert.equal(fixedCode, 'FIXO_GoogleUser_AbCd1234');
    assert.equal(isFixedChurchCode(fixedCode), true);
    assert.equal(isValidProjectionRoomCode(fixedCode), true);
    assert.equal(normalizeProjectionCode('  fixo_IgrejaLocal1  '), 'FIXO_IgrejaLocal1');
    assert.equal(normalizeProjectionCode('fixo'), 'FIXO');

    const fixedHost = buildFixedChurchHostUid('uid123');
    assert.ok(fixedHost.length >= 12);

    const devOrigin =
      'https://ais-dev-yelf6unalcznz7gsbeqtxp-903805125025.us-east1.run.app';
    const expectedPre =
      'https://ais-pre-yelf6unalcznz7gsbeqtxp-903805125025.us-east1.run.app';

    assert.equal(
      buildFixedChurchReceiverLink(devOrigin, fixedCode),
      `${expectedPre}/?telao=fixo&sala=FIXO_GoogleUser_AbCd1234`
    );
    assert.equal(
      buildReceiverLink(devOrigin, fixedCode),
      `${expectedPre}/?telao=fixo&sala=FIXO_GoogleUser_AbCd1234`
    );

    const sermon: Sermon = {
      id: 'sermon-fixed-1',
      title: 'Culto de Domingo',
      theme: 'Adoração',
      mainPassage: 'Salmos 100:1',
      targetTotalMinutes: 35,
      createdAt: '2026-12-16',
      updatedAt: '2026-12-16',
      topics: [{ id: 't1', order: 1, title: 'Intro', targetMinutes: 10, notes: [] }],
    };
    const payload = sanitizeProjectionRoomForFirestore(
      {
        code: fixedCode,
        hostUid: fixedHost,
        sermon,
        currentTopicIndex: 0,
        isBlackout: false,
        slideTheme: 'noir',
        customVerseSlide: null,
      },
      { createdAt: 'C', updatedAt: 'U' }
    );
    assert.equal(payload.code, fixedCode);

    const standaloneFixedHtml = buildStandaloneTelaoHtml({
      initialCode: fixedCode,
      autoConnectInitialCode: true,
      firebaseConfig: {
        projectId: 'studied-vortex-pbcxw',
        appId: '1:123:web:abc',
        apiKey: 'AIzaTestKey',
        authDomain: 'studied-vortex-pbcxw.firebaseapp.com',
        firestoreDatabaseId: 'ai-studio-db-test',
      },
    });
    assert.match(standaloneFixedHtml, /const initialCode = "FIXO_GoogleUser_AbCd1234"/);
    assert.match(standaloneFixedHtml, /const autoConnectInitialCode = true;/);
    assert.match(standaloneFixedHtml, /id="waiting-box"/);
  });

  it('compacts distant inline data URLs above 240 KB, emits syncSeq/waitingBackgroundUrl, and restores liveSlideBg on active slide', () => {
    const bg0 = `data:image/jpeg;base64,${'A'.repeat(110_000)}`;
    const bg1 = `data:image/jpeg;base64,${'B'.repeat(110_000)}`;
    const bg2 = `data:image/jpeg;base64,${'C'.repeat(110_000)}`;
    const heavySermon: Sermon = {
      id: 'sermon-heavy-compaction',
      title: 'Culto de Avivamento',
      theme: 'Fé',
      mainPassage: 'Atos 1:8',
      targetTotalMinutes: 30,
      createdAt: '2026-12-18',
      updatedAt: '2026-12-18',
      topics: [
        { id: 't0', order: 1, title: 'Slide 1', targetMinutes: 10, notes: [], customBackgroundUrl: bg0 },
        { id: 't1', order: 2, title: 'Slide 2', targetMinutes: 10, notes: [], customBackgroundUrl: bg1 },
        {
          id: 't2',
          order: 3,
          title: 'Slide 3',
          targetMinutes: 10,
          notes: [],
          customBackgroundUrl: bg2,
          slide: {
            topicId: 't2',
            layout: 'hero',
            theme: 'noir',
            headline: 'Slide 3',
            keyPoints: [],
            customBackgroundUrl: bg2,
          },
        },
      ],
    };

    const result = sanitizeProjectionRoomForFirestoreDetailed(
      {
        code: 'FIXO_IgrejaLocal1',
        hostUid: 'host_igreja_local_12345',
        sermon: heavySermon,
        currentTopicIndex: 0,
        isBlackout: false,
        slideTheme: 'noir',
        customVerseSlide: null,
        waitingBackgroundUrl: 'https://storage.googleapis.com/church-waiting/culto.jpg',
        syncSeq: 7,
      },
      { createdAt: 'C', updatedAt: 'U' }
    );

    assert.equal(result.hadIndexDependentTrim, true);
    assert.ok(result.strippedInlineTopicIndices.includes(2));
    assert.equal(result.payload.syncSeq, 7);
    assert.equal(
      result.payload.waitingBackgroundUrl,
      'https://storage.googleapis.com/church-waiting/culto.jpg'
    );

    const topics = result.payload.topics as Array<{ customBackgroundUrl?: string; slide?: { customBackgroundUrl?: string } }>;
    // Active + next slide retain their backgrounds while distant slide 2 is stripped
    assert.equal(topics[0].customBackgroundUrl, bg0);
    assert.equal(topics[1].customBackgroundUrl, bg1);
    assert.equal(topics[2].customBackgroundUrl, undefined);
    assert.equal(topics[2].slide?.customBackgroundUrl, undefined);

    // Restoring slide 2 with matching liveSlideBg + liveSlideBgIndex=2 recovers the stripped background
    const restoredWithLiveBg = firestoreDocToProjectionRoom({
      ...result.payload,
      currentTopicIndex: 2,
      liveSlideBg: bg2,
      liveSlideBgIndex: 2,
      updatedAt: { toMillis: () => 1700000999000 },
    });
    assert.ok(restoredWithLiveBg);
    assert.equal(restoredWithLiveBg?.topics[2].customBackgroundUrl, bg2);
    assert.equal(restoredWithLiveBg?.topics[2].slide?.customBackgroundUrl, bg2);
    assert.equal(restoredWithLiveBg?.syncSeq, 7);
    assert.equal(
      restoredWithLiveBg?.waitingBackgroundUrl,
      'https://storage.googleapis.com/church-waiting/culto.jpg'
    );

    // Non-matching liveSlideBgIndex must NOT overwrite another slide
    const restoredWrongIdx = firestoreDocToProjectionRoom({
      ...result.payload,
      currentTopicIndex: 0,
      liveSlideBg: bg2,
      liveSlideBgIndex: 2,
      updatedAt: { toMillis: () => 1700000999000 },
    });
    assert.equal(restoredWrongIdx?.topics[0].customBackgroundUrl, bg0);
  });

  it('tracks oversized (>215 KB) inline slide images in strippedInlineTopicIndices so host ships compressed liveSlideBg', () => {
    const oversizedBg = `data:image/jpeg;base64,${'X'.repeat(240_000)}`;
    const sermon: Sermon = {
      id: 'sermon-oversized-img',
      title: 'Slide Pesado Importado',
      theme: 'PowerPoint',
      mainPassage: 'João 1:1',
      targetTotalMinutes: 30,
      createdAt: '2026-12-18',
      updatedAt: '2026-12-18',
      topics: [
        {
          id: 't0',
          order: 1,
          title: 'Capa Original',
          targetMinutes: 5,
          notes: [],
          customBackgroundUrl: oversizedBg,
          slide: {
            topicId: 't0',
            layout: 'hero',
            theme: 'noir',
            headline: '',
            keyPoints: [],
            visualStyle: 'original',
            preserveOriginalVisual: true,
            customBackgroundUrl: oversizedBg,
          },
        },
      ],
    };

    const result = sanitizeProjectionRoomForFirestoreDetailed(
      {
        code: 'FIXO_IgrejaLocal1',
        hostUid: 'host_igreja_local_12345',
        sermon,
        currentTopicIndex: 0,
        isBlackout: false,
        slideTheme: 'noir',
        customVerseSlide: null,
      },
      { createdAt: 'C', updatedAt: 'U' }
    );

    assert.ok(result.strippedInlineTopicIndices.includes(0));
    const topics = result.payload.topics as Array<{ customBackgroundUrl?: string; slide?: { customBackgroundUrl?: string } }>;
    // Raw >215 KB URI is safely kept out of topics while index 0 is flagged for compressed liveSlideBg
    assert.equal(topics[0].customBackgroundUrl, undefined);
    assert.equal(topics[0].slide?.customBackgroundUrl, undefined);
  });

  it('wires preset backgrounds, appOrigin resolution, and matching WS/BC protocols into standalone Telão HTML', () => {
    const html = buildStandaloneTelaoHtml({
      initialCode: 'FIXO_IgrejaLocal1',
      autoConnectInitialCode: true,
      appOrigin: 'https://ais-pre-example.us-east1.run.app/',
      firebaseConfig: {
        projectId: 'studied-vortex-pbcxw',
        appId: '1:123:web:abc',
        apiKey: 'AIzaTestKey',
        authDomain: 'studied-vortex-pbcxw.firebaseapp.com',
        firestoreDatabaseId: 'ai-studio-db-test',
      },
    });

    assert.match(html, /const appOrigin = "https:\/\/ais-pre-example\.us-east1\.run\.app";/);
    assert.ok(html.includes('/^(data:|blob:|https?:\\/\\/)/i.test(trimmed)'));
    assert.match(html, /\/api\/projection\/preset-bg\/cinematic/);
    assert.match(html, /\/api\/projection\/preset-bg\/airy/);
    assert.match(html, /function resolvePresetBgUrl\(preset, visualStyle\)/);
    assert.match(html, /function resolveAssetUrl\(rawUrl\)/);
    assert.match(html, /type: 'session:join'/);
    assert.match(html, /msg\.type === 'session:state'/);
    assert.match(html, /msg\.type === 'session:delta'/);
    assert.match(html, /session:request-state/);
    assert.match(html, /lastAppliedTransport !== 'firestore'/);
    assert.doesNotMatch(html, /type: 'display:join'/);
  });
});



