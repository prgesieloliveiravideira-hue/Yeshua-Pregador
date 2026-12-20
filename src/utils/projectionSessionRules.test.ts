import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessFixedRoomOccupancy,
  FIXED_ROOM_STALE_WINDOW_MS,
  formatFixedOccupancyTimeLabel,
  isRemoteDeviceTakeover,
  mergeFixedOccupancySnapshots,
  resolveActiveBroadcastRoomCode,
  shouldDisconnectOnExitPulpit,
  shouldOpenModalBeforePresenting,
  summarizeRoomStatus,
} from './projectionSessionRules';

test('resolveActiveBroadcastRoomCode enforces single exclusive room per presentation mode', () => {
  assert.equal(resolveActiveBroadcastRoomCode('none', '123456', 'FIXO_igreja1'), null);
  assert.equal(resolveActiveBroadcastRoomCode('fixed', '123456', 'FIXO_igreja1'), 'FIXO_igreja1');
  assert.equal(resolveActiveBroadcastRoomCode('code', '123456', 'FIXO_igreja1'), '123456');
  assert.equal(resolveActiveBroadcastRoomCode('code', '', 'FIXO_igreja1'), null);
});

test('assessFixedRoomOccupancy detects active transmission from another device and ignores self or stopped/stale rooms', () => {
  const now = 1_700_000_000_000;
  const myDevice = 'host_tablet_2';
  const myFixedHost = 'host_user_abc';

  // Active on another tablet -> prompt to take over
  const occupied = assessFixedRoomOccupancy(
    {
      exists: true,
      sermonId: 'sermon-1',
      sermonTitle: 'O Poder da Fé',
      controllerOnline: true,
      activeDeviceId: 'host_tablet_1',
      hostUid: myFixedHost,
      updatedAt: now - 10_000,
    },
    myDevice,
    myFixedHost,
    now
  );
  assert.equal(occupied.occupiedByOtherDevice, true);
  assert.equal(occupied.sermonTitle, 'O Poder da Fé');

  // Same device -> no prompt
  const sameDevice = assessFixedRoomOccupancy(
    {
      exists: true,
      sermonId: 'sermon-1',
      sermonTitle: 'O Poder da Fé',
      controllerOnline: true,
      activeDeviceId: myDevice,
      hostUid: myFixedHost,
      updatedAt: now - 5_000,
    },
    myDevice,
    myFixedHost,
    now
  );
  assert.equal(sameDevice.occupiedByOtherDevice, false);

  // Other device exited presentation cleanly -> controllerOnline: false -> no prompt
  const stopped = assessFixedRoomOccupancy(
    {
      exists: true,
      sermonId: 'sermon-1',
      sermonTitle: 'O Poder da Fé',
      controllerOnline: false,
      activeDeviceId: 'host_tablet_1',
      hostUid: myFixedHost,
      updatedAt: now - 5_000,
    },
    myDevice,
    myFixedHost,
    now
  );
  assert.equal(stopped.occupiedByOtherDevice, false);

  // Abandoned stale session (> 15 min old) -> no prompt
  const stale = assessFixedRoomOccupancy(
    {
      exists: true,
      sermonId: 'sermon-1',
      sermonTitle: 'Culto Anterior',
      controllerOnline: true,
      activeDeviceId: 'host_tablet_1',
      hostUid: myFixedHost,
      updatedAt: now - FIXED_ROOM_STALE_WINDOW_MS - 1000,
    },
    myDevice,
    myFixedHost,
    now
  );
  assert.equal(stale.occupiedByOtherDevice, false);
});

test('mergeFixedOccupancySnapshots prioritizes any active remote conflict across transports', () => {
  const merged = mergeFixedOccupancySnapshots([
    { occupiedByOtherDevice: false },
    { occupiedByOtherDevice: true, sermonTitle: 'Culto da Noite', activeDeviceId: 'host_pc_9' },
  ]);
  assert.equal(merged.occupiedByOtherDevice, true);
  assert.equal(merged.sermonTitle, 'Culto da Noite');
});

test('shouldOpenModalBeforePresenting, shouldDisconnectOnExitPulpit, and summarizeRoomStatus reflect single-device Fixed Telão lifecycle', () => {
  assert.equal(shouldOpenModalBeforePresenting('none'), true);
  assert.equal(shouldOpenModalBeforePresenting('fixed'), false);
  assert.equal(shouldOpenModalBeforePresenting('code'), false);

  // Fixed Telão stays connected when exiting Pulpit to preach a second word
  assert.equal(shouldDisconnectOnExitPulpit('fixed'), false);
  assert.equal(shouldDisconnectOnExitPulpit('code'), true);
  assert.equal(shouldDisconnectOnExitPulpit('none'), false);

  const idle = summarizeRoomStatus({
    target: 'none',
    pairingCode: '',
    connectedDisplays: 0,
    cloudRelayActive: false,
    isSocketConnected: false,
  });
  assert.equal(idle.activeCode, null);
  assert.equal(idle.label, 'Sem transmissão ativa');

  const fixedConnected = summarizeRoomStatus({
    target: 'fixed',
    pairingCode: '',
    connectedDisplays: 1,
    cloudRelayActive: true,
    isSocketConnected: true,
  });
  assert.equal(fixedConnected.label, 'Telão Fixo conectado neste aparelho (1/1 · 1 tela)');

  const fixedOccupied = summarizeRoomStatus({
    target: 'none',
    pairingCode: '',
    connectedDisplays: 0,
    cloudRelayActive: false,
    isSocketConnected: false,
    fixedOccupiedByOther: true,
  });
  assert.equal(fixedOccupied.label, 'Telão Fixo conectado em outro aparelho');
});

test('isRemoteDeviceTakeover yields only when another device actively takes over after local connection', () => {
  const connectedAt = 1_700_000_000_000;
  assert.equal(
    isRemoteDeviceTakeover({
      remoteDeviceId: 'host_phone_2',
      controllerOnline: true,
      sermonId: 'sermon-2',
      myDeviceId: 'host_pc_1',
      localConnectedAtMs: connectedAt,
      remoteUpdatedAtMs: connectedAt + 2_000,
    }),
    true
  );

  // Same device never triggers takeover
  assert.equal(
    isRemoteDeviceTakeover({
      remoteDeviceId: 'host_pc_1',
      controllerOnline: true,
      sermonId: 'sermon-2',
      myDeviceId: 'host_pc_1',
      localConnectedAtMs: connectedAt,
      remoteUpdatedAtMs: connectedAt + 5_000,
    }),
    false
  );

  // Stale snapshot older than our local connect timestamp must not kick us out
  assert.equal(
    isRemoteDeviceTakeover({
      remoteDeviceId: 'host_old_1',
      controllerOnline: true,
      sermonId: 'sermon-1',
      myDeviceId: 'host_pc_1',
      localConnectedAtMs: connectedAt,
      remoteUpdatedAtMs: connectedAt - 10_000,
    }),
    false
  );

  assert.equal(formatFixedOccupancyTimeLabel(connectedAt - 10_000, connectedAt), 'agora mesmo');
  assert.equal(formatFixedOccupancyTimeLabel(connectedAt - 60_000, connectedAt), 'há 1 min');
  assert.equal(formatFixedOccupancyTimeLabel(connectedAt - 5 * 60_000, connectedAt), 'há 5 min');
});
