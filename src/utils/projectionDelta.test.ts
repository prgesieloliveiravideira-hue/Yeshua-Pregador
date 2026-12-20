import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyProjectionDelta,
  buildFirestoreDeltaFields,
  buildServerSyncPatch,
  computeProjectedTopicsSignature,
  getAdjacentSlideImageUrls,
  shouldAcceptIncomingRoomState,
} from './projectionDelta';
import type { ProjectionRoomSnapshot, Sermon } from '../types';

function makeHeavySermon(): Sermon {
  const bigDataUri1 = `data:image/jpeg;base64,${'A'.repeat(120_000)}`;
  const bigDataUri2 = `data:image/jpeg;base64,${'B'.repeat(120_000)}`;
  return {
    id: 'sermon-heavy-1',
    title: 'Culto de Poder',
    theme: 'Avivamento',
    mainPassage: 'Atos 2:1-4',
    targetTotalMinutes: 40,
    createdAt: '2026-12-16',
    updatedAt: '2026-12-16',
    presentationAspect: '16:9',
    topics: [
      {
        id: 't1',
        order: 1,
        title: 'Slide 1',
        targetMinutes: 10,
        notes: ['Nota longa do pregador que não vai para o telão'],
        customBackgroundUrl: bigDataUri1,
      },
      {
        id: 't2',
        order: 2,
        title: 'Slide 2',
        targetMinutes: 15,
        notes: [],
        customBackgroundUrl: bigDataUri2,
      },
      {
        id: 't3',
        order: 3,
        title: 'Slide 3',
        targetMinutes: 15,
        notes: [],
        slide: {
          topicId: 't3',
          layout: 'hero',
          theme: 'gold',
          headline: 'Final',
          keyPoints: ['Glória'],
          customBackgroundUrl: 'https://cdn.example.com/slide3.jpg',
        },
      },
    ],
  };
}

describe('projectionDelta sub-second delta optimization', () => {
  it('omits multi-hundred-KB topics payload on slide navigation when topics signature matches', () => {
    const sermon = makeHeavySermon();
    const sig = computeProjectedTopicsSignature({
      sermonId: sermon.id,
      sermonTitle: sermon.title,
      mainPassage: sermon.mainPassage,
      topics: sermon.topics,
    });

    const first = buildServerSyncPatch({
      fixedCode: 'FIXO_Igreja1',
      sermon,
      currentTopicIndex: 0,
      isBlackout: false,
      slideTheme: 'noir',
      customVerseSlide: null,
      audioState: null,
      topicsSignature: sig,
      lastSentTopicsSignature: '',
      syncSeq: 1,
    });
    assert.equal(first.isDeltaOnly, false);
    assert.ok(Array.isArray(first.patch.topics));

    const second = buildServerSyncPatch({
      fixedCode: 'FIXO_Igreja1',
      sermon,
      currentTopicIndex: 1,
      isBlackout: false,
      slideTheme: 'noir',
      customVerseSlide: null,
      audioState: null,
      topicsSignature: sig,
      lastSentTopicsSignature: sig,
      syncSeq: 2,
    });
    assert.equal(second.isDeltaOnly, true);
    assert.equal('topics' in second.patch, false);
    assert.equal(second.patch.currentTopicIndex, 1);
    assert.ok(JSON.stringify(second.patch).length < 400);
  });

  it('invalidates signature cleanly if a slide background or headline changes', () => {
    const sermon = makeHeavySermon();
    const sig1 = computeProjectedTopicsSignature({
      sermonId: sermon.id,
      sermonTitle: sermon.title,
      mainPassage: sermon.mainPassage,
      topics: sermon.topics,
    });

    const edited: Sermon = {
      ...sermon,
      topics: sermon.topics.map((t, i) => (i === 1 ? { ...t, title: 'Slide 2 Editado' } : t)),
    };
    const sig2 = computeProjectedTopicsSignature({
      sermonId: edited.id,
      sermonTitle: edited.title,
      mainPassage: edited.mainPassage,
      topics: edited.topics,
    });
    assert.notEqual(sig1, sig2);
  });

  it('builds tiny Firestore delta fields and merges session:delta onto cached snapshot cleanly', () => {
    const deltaFields = buildFirestoreDeltaFields({
      currentTopicIndex: 2,
      isBlackout: true,
      slideTheme: 'gold',
      presentationAspect: '16:9',
      customVerseSlide: null,
      audioState: null,
      updatedAt: 'TS',
    });
    assert.equal('topics' in deltaFields, false);
    assert.equal(deltaFields.currentTopicIndex, 2);
    assert.equal(deltaFields.isBlackout, true);

    const baseSnapshot: ProjectionRoomSnapshot = {
      code: '123456',
      sermonId: 's1',
      sermonTitle: 'Mensagem',
      mainPassage: 'João 3:16',
      topics: makeHeavySermon().topics,
      currentTopicIndex: 0,
      isBlackout: false,
      slideTheme: 'noir',
      presentationAspect: '16:9',
      customVerseSlide: null,
      audioState: null,
      connectedDisplays: 1,
      controllerOnline: true,
      updatedAt: 1000,
      syncSeq: 1,
    };

    const merged = applyProjectionDelta(baseSnapshot, {
      code: '123456',
      currentTopicIndex: 2,
      isBlackout: false,
      slideTheme: 'gold',
      connectedDisplays: 2,
      controllerOnline: true,
      updatedAt: 1020,
      syncSeq: 2,
    });
    assert.equal(merged.currentTopicIndex, 2);
    assert.equal(merged.slideTheme, 'gold');
    assert.equal(merged.topics.length, 3);
    assert.equal(merged.connectedDisplays, 2);
  });

  it('blocks delayed Firestore snapshots or lower syncSeq from reverting a newer WebSocket slide', () => {
    const now = 500_000;
    const currentWsState: ProjectionRoomSnapshot = {
      code: '123456',
      sermonId: 's1',
      sermonTitle: 'Mensagem',
      mainPassage: 'João 3:16',
      topics: makeHeavySermon().topics,
      currentTopicIndex: 2,
      isBlackout: false,
      slideTheme: 'noir',
      presentationAspect: '16:9',
      customVerseSlide: null,
      audioState: null,
      connectedDisplays: 1,
      controllerOnline: true,
      updatedAt: now,
      syncSeq: 5,
    };

    // Delayed Firestore snapshot still showing slide 1 arrives 400ms after WS delivered slide 2
    const staleFirestore: ProjectionRoomSnapshot = {
      ...currentWsState,
      currentTopicIndex: 1,
      updatedAt: now + 150,
      syncSeq: undefined,
    };
    assert.equal(
      shouldAcceptIncomingRoomState(
        currentWsState,
        staleFirestore,
        { transport: 'firestore' },
        now,
        now + 400
      ),
      false
    );

    // Lower syncSeq over any transport must be rejected
    const lowerSeqWs: ProjectionRoomSnapshot = {
      ...currentWsState,
      currentTopicIndex: 1,
      syncSeq: 4,
    };
    assert.equal(
      shouldAcceptIncomingRoomState(
        currentWsState,
        lowerSeqWs,
        { transport: 'ws', syncSeq: 4 },
        now,
        now + 20
      ),
      false
    );

    // Identical state is deduplicated (no needless re-render)
    assert.equal(
      shouldAcceptIncomingRoomState(
        currentWsState,
        { ...currentWsState },
        { transport: 'http' },
        now - 5000,
        now
      ),
      false
    );

    // Higher syncSeq advances cleanly
    const newerWs: ProjectionRoomSnapshot = {
      ...currentWsState,
      currentTopicIndex: 0,
      syncSeq: 6,
    };
    assert.equal(
      shouldAcceptIncomingRoomState(
        currentWsState,
        newerWs,
        { transport: 'ws', syncSeq: 6 },
        now,
        now + 50
      ),
      true
    );
  });

  it('collects unique adjacent slide background URLs for preloading', () => {
    const topics = makeHeavySermon().topics;
    const urls = getAdjacentSlideImageUrls(topics, 0);
    assert.equal(urls.length, 2);
    assert.ok(urls[0].startsWith('data:image/jpeg'));
    assert.equal(urls[1], 'https://cdn.example.com/slide3.jpg');
  });

  it('includes syncSeq and liveSlideBg in Firestore delta fields and accepts higher syncSeq across bc and firestore immediately', () => {
    const now = 600_000;
    const deltaFields = buildFirestoreDeltaFields({
      currentTopicIndex: 2,
      isBlackout: false,
      slideTheme: 'noir',
      presentationAspect: '16:9',
      customVerseSlide: null,
      audioState: null,
      updatedAt: 'TS',
      syncSeq: 12,
      liveSlideBg: 'https://cdn.example.com/slide3.jpg',
      liveSlideBgIndex: 2,
    });
    assert.equal(deltaFields.syncSeq, 12);
    assert.equal(deltaFields.liveSlideBg, 'https://cdn.example.com/slide3.jpg');
    assert.equal(deltaFields.liveSlideBgIndex, 2);

    const baseBcState: ProjectionRoomSnapshot = {
      code: 'FIXO_Igreja1',
      sermonId: 's1',
      sermonTitle: 'Mensagem',
      mainPassage: 'Atos 1:8',
      topics: makeHeavySermon().topics,
      currentTopicIndex: 0,
      isBlackout: false,
      slideTheme: 'noir',
      presentationAspect: '16:9',
      customVerseSlide: null,
      audioState: null,
      connectedDisplays: 1,
      controllerOnline: true,
      activeDeviceId: 'dev-host-1',
      updatedAt: now,
      syncSeq: 10,
    };

    // BroadcastChannel advances to syncSeq 11
    const bcNext: ProjectionRoomSnapshot = {
      ...baseBcState,
      currentTopicIndex: 1,
      syncSeq: 11,
      updatedAt: now + 10,
    };
    assert.equal(
      shouldAcceptIncomingRoomState(baseBcState, bcNext, { transport: 'bc', syncSeq: 11 }, now, now + 10),
      true
    );

    // Delayed Firestore with syncSeq 12 arrives within 1800ms -> MUST be accepted immediately because syncSeq > 11
    const firestoreNewer: ProjectionRoomSnapshot = {
      ...bcNext,
      currentTopicIndex: 2,
      syncSeq: 12,
      updatedAt: now + 20,
    };
    assert.equal(
      shouldAcceptIncomingRoomState(
        bcNext,
        firestoreNewer,
        { transport: 'firestore', syncSeq: 12 },
        now + 10,
        now + 120
      ),
      true
    );

    // Stale Firestore with syncSeq 9 arrives -> MUST be rejected
    const firestoreOlder: ProjectionRoomSnapshot = {
      ...bcNext,
      currentTopicIndex: 0,
      syncSeq: 9,
      updatedAt: now + 5000,
    };
    assert.equal(
      shouldAcceptIncomingRoomState(
        bcNext,
        firestoreOlder,
        { transport: 'firestore', syncSeq: 9 },
        now + 10,
        now + 300
      ),
      false
    );
  });
});
