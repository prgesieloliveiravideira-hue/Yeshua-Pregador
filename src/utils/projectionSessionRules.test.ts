import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessFixedRoomOccupancy,
  FIXED_ROOM_STALE_WINDOW_MS,
  mergeFixedOccupancySnapshots,
  resolveActiveBroadcastRoomCode,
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

test('shouldOpenModalBeforePresenting and summarizeRoomStatus reflect clean lifecycle', () => {
  assert.equal(shouldOpenModalBeforePresenting('none'), true);
  assert.equal(shouldOpenModalBeforePresenting('fixed'), false);
  assert.equal(shouldOpenModalBeforePresenting('code'), false);

  const idle = summarizeRoomStatus({
    target: 'none',
    pairingCode: '',
    connectedDisplays: 0,
    cloudRelayActive: false,
    isSocketConnected: false,
  });
  assert.equal(idle.activeCode, null);
  assert.equal(idle.label, 'Sem transmissão ativa');
});
