import type { CustomVerseSlide, ProjectionRoomSnapshot, SlideTheme } from '../types';

export type TransmissionTarget = 'none' | 'fixed' | 'code';

export interface FixedRoomOccupancyInfo {
  occupiedByOtherDevice: boolean;
  sermonTitle?: string;
  activeDeviceId?: string;
  updatedAt?: number;
}

export const FIXED_ROOM_STALE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export function assessFixedRoomOccupancy(
  remote: {
    exists: boolean;
    sermonId?: string;
    sermonTitle?: string;
    controllerOnline?: boolean;
    activeDeviceId?: string;
    hostUid?: string;
    updatedAt?: number;
  } | null,
  myDeviceId: string,
  myFixedHostUid: string,
  nowMs = Date.now(),
  staleWindowMs = FIXED_ROOM_STALE_WINDOW_MS
): FixedRoomOccupancyInfo {
  if (!remote || !remote.exists) {
    return { occupiedByOtherDevice: false };
  }
  if (!remote.sermonId || remote.sermonId === 'waiting-fixed') {
    return { occupiedByOtherDevice: false };
  }
  if (remote.controllerOnline === false) {
    return { occupiedByOtherDevice: false };
  }
  if (
    typeof remote.updatedAt === 'number' &&
    remote.updatedAt > 0 &&
    nowMs - remote.updatedAt > staleWindowMs
  ) {
    return { occupiedByOtherDevice: false };
  }

  const remoteDevice = typeof remote.activeDeviceId === 'string' ? remote.activeDeviceId.trim() : '';
  if (remoteDevice) {
    if (remoteDevice === myDeviceId) {
      return { occupiedByOtherDevice: false };
    }
    return {
      occupiedByOtherDevice: true,
      sermonTitle: remote.sermonTitle,
      activeDeviceId: remoteDevice,
      updatedAt: remote.updatedAt,
    };
  }

  // Fallback when remote doc has controllerOnline === true but no explicit activeDeviceId yet
  const remoteHostUid = typeof remote.hostUid === 'string' ? remote.hostUid.trim() : '';
  if (remote.controllerOnline === true && remoteHostUid && remoteHostUid !== myFixedHostUid) {
    return {
      occupiedByOtherDevice: true,
      sermonTitle: remote.sermonTitle,
      updatedAt: remote.updatedAt,
    };
  }

  return { occupiedByOtherDevice: false };
}

export function resolveActiveBroadcastRoomCode(
  target: TransmissionTarget,
  pairingCode: string,
  fixedChurchCode: string
): string | null {
  if (target === 'fixed') {
    return fixedChurchCode?.trim() || null;
  }
  if (target === 'code') {
    const clean = String(pairingCode || '').trim();
    return /^\d{6}$/.test(clean) ? clean : null;
  }
  return null;
}

export function shouldOpenModalBeforePresenting(target: TransmissionTarget): boolean {
  return target === 'none';
}

/**
 * Keeps the Fixed Church Telão connected when exiting Pulpit so the pastor
 * can open and preach a second message without reconnecting. Only temporary
 * code rooms disconnect on exit.
 */
export function shouldDisconnectOnExitPulpit(target: TransmissionTarget): boolean {
  return target === 'code';
}

/**
 * Determines whether an incoming Fixed room snapshot proves another device
 * intentionally took over the Fixed Telão while this device held the lock.
 */
export function isRemoteDeviceTakeover(params: {
  remoteDeviceId?: string;
  controllerOnline?: boolean;
  sermonId?: string;
  myDeviceId: string;
  localConnectedAtMs: number;
  remoteUpdatedAtMs?: number;
  graceWindowMs?: number;
}): boolean {
  const {
    remoteDeviceId,
    controllerOnline,
    sermonId,
    myDeviceId,
    localConnectedAtMs,
    remoteUpdatedAtMs,
    graceWindowMs = 2500,
  } = params;
  if (controllerOnline === false) return false;
  if (!sermonId || sermonId === 'waiting-fixed') return false;
  const cleanRemote = typeof remoteDeviceId === 'string' ? remoteDeviceId.trim() : '';
  if (!cleanRemote || cleanRemote === myDeviceId) return false;
  if (
    typeof remoteUpdatedAtMs === 'number' &&
    remoteUpdatedAtMs > 0 &&
    localConnectedAtMs > 0 &&
    remoteUpdatedAtMs + graceWindowMs < localConnectedAtMs
  ) {
    return false;
  }
  return true;
}

export function formatFixedOccupancyTimeLabel(
  updatedAtMs?: number,
  nowMs = Date.now()
): string {
  if (typeof updatedAtMs !== 'number' || !Number.isFinite(updatedAtMs) || updatedAtMs <= 0) {
    return 'agora mesmo';
  }
  const diffSec = Math.max(0, Math.floor((nowMs - updatedAtMs) / 1000));
  if (diffSec < 45) return 'agora mesmo';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin === 1) return 'há 1 min';
  if (diffMin < 60) return `há ${diffMin} min`;
  return 'há mais de 1h';
}

export function mergeFixedOccupancySnapshots(
  candidates: Array<FixedRoomOccupancyInfo | null | undefined>
): FixedRoomOccupancyInfo {
  for (const candidate of candidates) {
    if (candidate?.occupiedByOtherDevice) {
      return candidate;
    }
  }
  return { occupiedByOtherDevice: false };
}

export interface CompactRoomStatusSummary {
  target: TransmissionTarget;
  label: string;
  activeCode: string | null;
  isLive: boolean;
}

export function summarizeRoomStatus(params: {
  target: TransmissionTarget;
  pairingCode: string;
  connectedDisplays: number;
  cloudRelayActive: boolean;
  isSocketConnected: boolean;
  fixedOccupiedByOther?: boolean;
}): CompactRoomStatusSummary {
  const {
    target,
    pairingCode,
    connectedDisplays,
    cloudRelayActive,
    isSocketConnected,
    fixedOccupiedByOther = false,
  } = params;
  if (target === 'fixed') {
    return {
      target,
      label:
        connectedDisplays > 0
          ? `Telão Fixo conectado neste aparelho (1/1 · ${connectedDisplays} tela)`
          : 'Telão Fixo conectado neste aparelho (1/1)',
      activeCode: null,
      isLive: cloudRelayActive || isSocketConnected || connectedDisplays > 0,
    };
  }
  if (target === 'code' && /^\d{6}$/.test(pairingCode)) {
    return {
      target,
      label:
        connectedDisplays > 0
          ? `Sala ${pairingCode} (${connectedDisplays} conectado)`
          : `Sala ${pairingCode}`,
      activeCode: pairingCode,
      isLive: cloudRelayActive || isSocketConnected || connectedDisplays > 0,
    };
  }
  if (fixedOccupiedByOther) {
    return {
      target: 'none',
      label: 'Telão Fixo conectado em outro aparelho',
      activeCode: null,
      isLive: false,
    };
  }
  return {
    target: 'none',
    label: 'Sem transmissão ativa',
    activeCode: null,
    isLive: false,
  };
}

export function isWaitingFixedSnapshot(snap: ProjectionRoomSnapshot | null): boolean {
  if (!snap) return true;
  return (
    snap.sermonId === 'waiting-fixed' &&
    snap.topics.length === 0 &&
    !(snap.customVerseSlide as CustomVerseSlide | null)
  );
}

export function sanitizeTransmissionTarget(raw: unknown): TransmissionTarget {
  return raw === 'fixed' || raw === 'code' ? raw : 'none';
}

export type SlideThemeOption = SlideTheme;
