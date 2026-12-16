import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ProjectionHub,
  ProjectionSocketLike,
  normalizePairingCode,
  isValidPairingCode,
} from './projectionHub';
import type { SermonTopic } from '../src/types';

class MockSocket implements ProjectionSocketLike {
  public readyState = 1;
  public messages: any[] = [];

  send(data: string): void {
    this.messages.push(JSON.parse(data));
  }

  lastMessage(): any {
    return this.messages[this.messages.length - 1];
  }
}

const sampleTopics: SermonTopic[] = [
  {
    id: 't1',
    order: 1,
    title: 'Introdução',
    scriptureReference: 'Romanos 8:28',
    scriptureText: 'Sabemos que Deus age em todas as coisas...',
    targetMinutes: 5,
    notes: ['Nota 1'],
    slideHeadline: 'Propósito Eterno',
  },
  {
    id: 't2',
    order: 2,
    title: 'Desenvolvimento',
    scriptureReference: 'Filipenses 4:6-7',
    scriptureText: 'Não andem ansiosos...',
    targetMinutes: 15,
    notes: ['Nota 2'],
    slideHeadline: 'A Paz que Excede',
  },
];

test('normalizePairingCode strips prefix and whitespace cleanly', () => {
  assert.equal(normalizePairingCode('IDE-482915'), '482915');
  assert.equal(normalizePairingCode(' 482 915 '), '482915');
  assert.equal(isValidPairingCode('482915'), true);
  assert.equal(isValidPairingCode('123'), false);
});

test('controller hosts a session and PC display joins with 6-digit code', () => {
  const hub = new ProjectionHub();
  const tablet = new MockSocket();
  const pc = new MockSocket();

  const hosted = hub.hostRoom(tablet, {
    sermonId: 's1',
    sermonTitle: 'Esperança Viva',
    mainPassage: 'Romanos 8:28',
    topics: sampleTopics,
    currentTopicIndex: 0,
  });

  assert.match(hosted.code, /^\d{6}$/);
  assert.equal(hosted.connectedDisplays, 0);
  assert.equal(hosted.controllerOnline, true);

  const joined = hub.joinRoom(pc, hosted.code);
  assert.equal(joined.ok, true);
  if (joined.ok) {
    assert.equal(joined.state.connectedDisplays, 1);
    assert.equal(joined.state.sermonTitle, 'Esperança Viva');
  }

  // Controller should have received updated presence count
  assert.equal(tablet.lastMessage().state.connectedDisplays, 1);
  assert.equal(pc.lastMessage().state.currentTopicIndex, 0);
});

test('tablet slide advance, theme change, blackout, and direct Bible verse sync to PC', () => {
  const hub = new ProjectionHub();
  const tablet = new MockSocket();
  const pc = new MockSocket();

  const hosted = hub.hostRoom(tablet, {
    sermonId: 's1',
    sermonTitle: 'Esperança Viva',
    mainPassage: 'Romanos 8:28',
    topics: sampleTopics,
    currentTopicIndex: 0,
  });

  hub.joinRoom(pc, hosted.code);

  // Advance slide to index 1 and change theme
  hub.handleMessage(
    tablet,
    JSON.stringify({
      type: 'session:update',
      code: hosted.code,
      patch: { currentTopicIndex: 1, slideTheme: 'gold', isBlackout: true },
    })
  );

  const pcUpdate = pc.lastMessage();
  assert.equal(pcUpdate.type, 'session:state');
  assert.equal(pcUpdate.state.currentTopicIndex, 1);
  assert.equal(pcUpdate.state.slideTheme, 'gold');
  assert.equal(pcUpdate.state.isBlackout, true);

  // Project live Bible verse directly
  hub.handleMessage(
    tablet,
    JSON.stringify({
      type: 'session:update',
      code: hosted.code,
      patch: {
        isBlackout: false,
        customVerseSlide: {
          reference: 'João 3:16',
          text: 'Porque Deus tanto amou o mundo...',
          version: 'NVI',
        },
      },
    })
  );

  assert.equal(pc.lastMessage().state.customVerseSlide.reference, 'João 3:16');
  assert.equal(pc.lastMessage().state.isBlackout, false);
});

test('joining with unknown or invalid code emits session:error', () => {
  const hub = new ProjectionHub();
  const pc = new MockSocket();

  const badCode = hub.joinRoom(pc, '999999');
  assert.equal(badCode.ok, false);
  assert.equal(pc.lastMessage().type, 'session:error');

  const shortCode = hub.joinRoom(pc, '12');
  assert.equal(shortCode.ok, false);
  assert.equal(pc.lastMessage().type, 'session:error');
});

test('disconnecting PC decrements connectedDisplays cleanly', () => {
  const hub = new ProjectionHub();
  const tablet = new MockSocket();
  const pc = new MockSocket();

  const hosted = hub.hostRoom(tablet, {
    sermonId: 's1',
    sermonTitle: 'Esperança Viva',
    mainPassage: 'Romanos 8:28',
    topics: sampleTopics,
    currentTopicIndex: 0,
  });

  hub.joinRoom(pc, hosted.code);
  assert.equal(tablet.lastMessage().state.connectedDisplays, 1);

  hub.disconnect(pc);
  assert.equal(tablet.lastMessage().state.connectedDisplays, 0);
});

test('HTTP REST fallback keeps room live and tracks HTTP polling displays without WebSockets', () => {
  const hub = new ProjectionHub();

  const created = hub.createRestRoom({
    preferredCode: '919213',
    sermonId: 's-http',
    sermonTitle: 'Mensagem Via HTTP',
    mainPassage: 'João 3:16',
    topics: sampleTopics,
    currentTopicIndex: 0,
    isBlackout: false,
    slideTheme: 'noir',
  });

  assert.equal(created.code, '919213');
  assert.equal(created.controllerOnline, true);
  assert.equal(created.connectedDisplays, 0);

  const polled = hub.getRoomSnapshot('919213', { displayClientId: 'disp-pc-1' });
  assert.ok(polled);
  assert.equal(polled?.connectedDisplays, 1);
  assert.equal(polled?.controllerOnline, true);

  const updated = hub.createRestRoom({
    preferredCode: '919213',
    sermonId: 's-http',
    sermonTitle: 'Mensagem Via HTTP',
    mainPassage: 'João 3:16',
    topics: sampleTopics,
    currentTopicIndex: 1,
    isBlackout: true,
    slideTheme: 'gold',
  });

  assert.equal(updated.currentTopicIndex, 1);
  assert.equal(updated.isBlackout, true);
  assert.equal(updated.slideTheme, 'gold');
  assert.equal(updated.connectedDisplays, 1);
});

test('audioState syncs play/pause, volume, and loop over WebSocket and REST while keeping current slide active', () => {
  const hub = new ProjectionHub();
  const tablet = new MockSocket();
  const pc = new MockSocket();

  const hosted = hub.hostRoom(tablet, {
    sermonId: 's-audio',
    sermonTitle: 'Palavra Final',
    mainPassage: 'Salmos 23:1',
    topics: sampleTopics,
    currentTopicIndex: 1,
    audioState: {
      url: '/api/audio/aud-123.mp3',
      fileName: 'ministracao.mp3',
      isPlaying: false,
      volume: 0.7,
      loop: true,
      commandSeq: 1,
    },
  });

  assert.equal(hosted.currentTopicIndex, 1);
  assert.equal(hosted.audioState?.fileName, 'ministracao.mp3');
  assert.equal(hosted.audioState?.isPlaying, false);

  hub.joinRoom(pc, hosted.code);

  hub.handleMessage(
    tablet,
    JSON.stringify({
      type: 'session:update',
      code: hosted.code,
      patch: {
        audioState: {
          url: '/api/audio/aud-123.mp3',
          fileName: 'ministracao.mp3',
          isPlaying: true,
          volume: 0.45,
          loop: false,
          commandSeq: 2,
        },
      },
    })
  );

  const pcState = pc.lastMessage().state;
  assert.equal(pcState.currentTopicIndex, 1);
  assert.equal(pcState.audioState?.isPlaying, true);
  assert.equal(pcState.audioState?.volume, 0.45);
  assert.equal(pcState.audioState?.loop, false);
  assert.equal(pcState.audioState?.commandSeq, 2);

  // Clearing audioState via REST null resets audio without changing slide
  const cleared = hub.createRestRoom({
    preferredCode: hosted.code,
    sermonId: 's-audio',
    sermonTitle: 'Palavra Final',
    mainPassage: 'Salmos 23:1',
    topics: sampleTopics,
    currentTopicIndex: 1,
    audioState: null,
  });
  assert.equal(cleared.currentTopicIndex, 1);
  assert.equal(cleared.audioState, null);
});

test('fixed church room accepts waiting display before host starts, mirrors 6-digit host updates, and survives temp code rotation', () => {
  assert.equal(normalizePairingCode('FIXO_IgrejaSede_1'), 'FIXO_IgrejaSede_1');
  assert.equal(normalizePairingCode('fixo'), 'FIXO');
  assert.equal(isValidPairingCode('FIXO_IgrejaSede_1'), true);
  assert.equal(isValidPairingCode('FIXO'), true);

  const hub = new ProjectionHub();
  const churchDisplay = new MockSocket();
  const preacherTablet = new MockSocket();

  // Fixed church display opens bookmark before the preacher starts the service
  const earlyJoin = hub.joinRoom(churchDisplay, 'FIXO_IgrejaSede_1');
  assert.equal(earlyJoin.ok, true);
  if (earlyJoin.ok) {
    assert.equal(earlyJoin.state.sermonId, 'waiting-fixed');
    assert.equal(earlyJoin.state.controllerOnline, false);
  }

  // Preacher starts session with both temporary 6-digit code and permanent church alias
  const hosted = hub.hostRoom(preacherTablet, {
    preferredCode: '445566',
    fixedCode: 'FIXO_IgrejaSede_1',
    sermonId: 'sermon-domingo',
    sermonTitle: 'Culto da Vitória',
    mainPassage: 'Salmos 23:1',
    topics: sampleTopics,
    currentTopicIndex: 0,
  });

  assert.equal(hosted.code, '445566');
  assert.equal(hosted.connectedDisplays, 1);
  assert.equal(churchDisplay.lastMessage().state.sermonTitle, 'Culto da Vitória');
  assert.equal(churchDisplay.lastMessage().state.controllerOnline, true);

  // Preacher advances slide via temp code -> fixed display mirrors automatically
  hub.handleMessage(
    preacherTablet,
    JSON.stringify({
      type: 'session:update',
      code: '445566',
      patch: { currentTopicIndex: 1, slideTheme: 'gold' },
    })
  );
  assert.equal(churchDisplay.lastMessage().state.currentTopicIndex, 1);
  assert.equal(churchDisplay.lastMessage().state.slideTheme, 'gold');

  // Preacher regenerates a fresh 6-digit guest code -> fixed church display remains connected & updated
  const rotated = hub.hostRoom(preacherTablet, {
    preferredCode: '778899',
    fixedCode: 'FIXO_IgrejaSede_1',
    sermonId: 'sermon-domingo',
    sermonTitle: 'Culto da Vitória',
    mainPassage: 'Salmos 23:1',
    topics: sampleTopics,
    currentTopicIndex: 1,
  });
  assert.equal(rotated.code, '778899');
  assert.equal(rotated.connectedDisplays, 1);
  assert.equal(churchDisplay.lastMessage().state.sermonTitle, 'Culto da Vitória');

  // HTTP polling on a fixed church room before host starts returns standby state (HTTP 200) instead of null/404
  const httpStandby = hub.getRoomSnapshot('FIXO_HttpEarly_2', { displayClientId: 'disp-http-2' });
  assert.ok(httpStandby);
  assert.equal(httpStandby?.sermonId, 'waiting-fixed');
  assert.equal(httpStandby?.controllerOnline, false);
  assert.equal(httpStandby?.connectedDisplays, 1);
});

test('supportsDelta clients receive tiny session:delta packets without re-sending topics, and controller receives zero echo bloat', () => {
  const hub = new ProjectionHub();
  const tablet = new MockSocket();
  const pc = new MockSocket();

  const hosted = hub.hostRoom(tablet, {
    preferredCode: '314159',
    fixedCode: 'FIXO_DeltaChurch1',
    sermonId: 'sermon-delta',
    sermonTitle: 'Velocidade Máxima',
    mainPassage: 'Hebreus 4:12',
    topics: sampleTopics,
    currentTopicIndex: 0,
    supportsDelta: true,
    syncSeq: 1,
  });

  // Controller initial ack must be delta-only (no topics echoed back to tablet)
  assert.equal(tablet.lastMessage().type, 'session:delta');
  assert.equal(tablet.lastMessage().delta.code, '314159');

  // Display joins with supportsDelta: true -> gets initial full session:state once
  hub.joinRoom(pc, hosted.code, { supportsDelta: true });
  assert.equal(pc.lastMessage().type, 'session:state');
  assert.equal(pc.lastMessage().state.topics.length, 2);
  const sig = pc.lastMessage().state.topicsSignature;
  assert.ok(sig);

  // Slide advance with delta-only patch -> PC receives tiny session:delta (< 400 bytes)
  hub.handleMessage(
    tablet,
    JSON.stringify({
      type: 'session:update',
      code: hosted.code,
      patch: { currentTopicIndex: 1, slideTheme: 'warm', syncSeq: 2 },
    })
  );

  const pcDelta = pc.lastMessage();
  assert.equal(pcDelta.type, 'session:delta');
  assert.equal(pcDelta.delta.currentTopicIndex, 1);
  assert.equal(pcDelta.delta.slideTheme, 'warm');
  assert.equal(pcDelta.delta.syncSeq, 2);
  assert.equal('topics' in pcDelta.delta, false);

  // HTTP PATCH + knownSig polling also omits topics when signature matches
  const restPatched = hub.updateRestRoom('314159', {
    currentTopicIndex: 0,
    isBlackout: true,
    syncSeq: 3,
  });
  assert.ok(restPatched);
  assert.equal(restPatched?.currentTopicIndex, 0);
  assert.equal(restPatched?.isBlackout, true);

  const polledOmitted = hub.getRoomSnapshot('314159', {
    displayClientId: 'disp-delta-http',
    knownSig: sig,
  });
  assert.ok(polledOmitted);
  assert.equal(polledOmitted?.topicsOmitted, true);
  assert.equal(polledOmitted?.topics.length, 0);
  assert.equal(polledOmitted?.currentTopicIndex, 0);
  assert.equal(polledOmitted?.isBlackout, true);

  // If topics change, hub automatically upgrades back to full session:state once
  hub.handleMessage(
    tablet,
    JSON.stringify({
      type: 'session:update',
      code: hosted.code,
      patch: {
        topics: [
          ...sampleTopics,
          { id: 't3', order: 3, title: 'Apelo', targetMinutes: 5, notes: [] },
        ],
        currentTopicIndex: 2,
        syncSeq: 4,
      },
    })
  );
  assert.equal(pc.lastMessage().type, 'session:state');
  assert.equal(pc.lastMessage().state.topics.length, 3);
  assert.equal(pc.lastMessage().state.currentTopicIndex, 2);
});

test('code-only session does not create duplicate fixed rooms and stopRoom cleans up cleanly', () => {
  const hub = new ProjectionHub();
  const tablet = new MockSocket();

  const hosted = hub.hostRoom(tablet, {
    preferredCode: '551122',
    sermonId: 's-single',
    sermonTitle: 'Sala Única',
    mainPassage: 'Salmos 1:1',
    topics: sampleTopics,
    currentTopicIndex: 0,
    activeDeviceId: 'host_tab_A',
  });

  assert.equal(hosted.code, '551122');
  assert.equal(hosted.activeDeviceId, 'host_tab_A');
  assert.equal(hub.countActiveRooms(), 1);

  // Rotating code removes previous temporary room rather than leaving multiple open
  const next = hub.hostRoom(tablet, {
    preferredCode: '662233',
    sermonId: 's-single',
    sermonTitle: 'Sala Única',
    mainPassage: 'Salmos 1:1',
    topics: sampleTopics,
    currentTopicIndex: 0,
    activeDeviceId: 'host_tab_A',
  });
  assert.equal(next.code, '662233');
  assert.equal(hub.countActiveRooms(), 1);
  assert.equal(hub.getRoomSnapshot('551122'), null);

  // Stopping active room clears it cleanly
  assert.equal(hub.stopRoom('662233'), true);
  assert.equal(hub.countActiveRooms(), 0);

  // Fixed room marks controllerOnline false on stopRoom so another device won't get false conflict prompt
  const fixedTablet = new MockSocket();
  hub.hostRoom(fixedTablet, {
    preferredCode: 'FIXO_igreja_central',
    sermonId: 's-fixed',
    sermonTitle: 'Culto Domingo',
    mainPassage: 'João 3:16',
    topics: sampleTopics,
    currentTopicIndex: 0,
    activeDeviceId: 'host_ipad_1',
  });
  const liveFixed = hub.getRoomSnapshot('FIXO_igreja_central');
  assert.equal(liveFixed?.controllerOnline, true);
  assert.equal(liveFixed?.activeDeviceId, 'host_ipad_1');

  hub.stopRoom('FIXO_igreja_central', 'host_ipad_1');
  const stoppedFixed = hub.getRoomSnapshot('FIXO_igreja_central');
  assert.equal(stoppedFixed?.controllerOnline, false);
  assert.equal(stoppedFixed?.activeDeviceId, undefined);
});




