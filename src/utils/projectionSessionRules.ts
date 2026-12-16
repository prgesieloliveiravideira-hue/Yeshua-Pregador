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
}): CompactRoomStatusSummary {
  const { target, pairingCode, connectedDisplays, cloudRelayActive, isSocketConnected } = params;
  if (target === 'fixed') {
    return {
      target,
      label: connectedDisplays > 0 ? `Telão Fixo (${connectedDisplays} conectado)` : 'Telão Fixo ativo',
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
