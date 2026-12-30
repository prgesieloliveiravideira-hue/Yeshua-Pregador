import { useCallback, useEffect, useRef, useState } from 'react';
import {
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { FIRESTORE_DATABASE_ID, OperationType, db, handleFirestoreError } from '../firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  CustomVerseSlide,
  ProjectionAudioState,
  ProjectionRoomSnapshot,
  Sermon,
  SlideTheme,
} from '../types';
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
  sanitizeCustomVerseSlide,
  sanitizeProjectionRoomForFirestoreDetailed,
} from './projectionSync';
import { normalizeSlideAspectRatio } from './slideUtils';
import { resolveAudioPlaybackUrl, sanitizeProjectionAudioState } from './audioSync';
import { getBibleBannerVisualKey } from './bibleBanners';
import {
  applyProjectionDelta,
  buildFirestoreDeltaFields,
  buildServerSyncPatch,
  computeProjectedTopicsSignature,
  shouldAcceptIncomingRoomState,
} from './projectionDelta';
import { buildStandaloneTelaoHtml } from './standaloneTelaoHtml';
import { compressDataUrlForProjection } from './backgroundLibrary';
import {
  assessFixedRoomOccupancy,
  isRemoteDeviceTakeover,
  type FixedRoomOccupancyInfo,
} from './projectionSessionRules';
import { apiUrl, wsUrl } from './apiConfig';

const FIXED_CONNECTED_STORAGE_KEY = 'ide_app_fixed_connected_code';

function getSavedFixedConnectedCode(): string {
  try {
    return localStorage.getItem(FIXED_CONNECTED_STORAGE_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

function setSavedFixedConnectedCode(code: string | null): void {
  try {
    if (code && isFixedChurchCode(code)) {
      localStorage.setItem(FIXED_CONNECTED_STORAGE_KEY, code);
    } else {
      localStorage.removeItem(FIXED_CONNECTED_STORAGE_KEY);
    }
  } catch {}
}

export function getProjectionWsUrl(): string {
  return wsUrl('/ws/projection');
}

export function getReceiverLink(
  code?: string,
  options?: { preferPublicOrigin?: boolean }
): string {
  if (typeof window === 'undefined') return '';
  return buildReceiverLink(window.location.origin, code, options);
}

export function getFixedChurchReceiverLink(
  fixedCode?: string,
  options?: { preferPublicOrigin?: boolean }
): string {
  if (typeof window === 'undefined') return '';
  return buildFixedChurchReceiverLink(window.location.origin, fixedCode, options);
}

export function isRunningOnDevPreview(): boolean {
  if (typeof window === 'undefined') return false;
  return isDevPreviewOrigin(window.location.origin);
}

export function formatPairingCodeInput(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (/^fixo/i.test(trimmed)) {
    if (/^fixo$/i.test(trimmed)) return 'FIXO';
    if (/^fixo_/i.test(trimmed)) {
      const cleanSuffix = trimmed
        .slice(5)
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 64);
      return `FIXO_${cleanSuffix}`;
    }
    return trimmed.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 69);
  }
  return trimmed
    .toUpperCase()
    .replace(/^IDE-?/i, '')
    .replace(/[^0-9]/g, '')
    .slice(0, 6);
}

function generateClientFallbackCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function getOrCreateLocalHostId(): string {
  const storageKey = 'ide_app_projection_host_id';
  try {
    const existing = localStorage.getItem(storageKey);
    if (existing && /^[a-zA-Z0-9_-]{12,128}$/.test(existing)) {
      return existing;
    }
    const created = generateLocalHostId();
    localStorage.setItem(storageKey, created);
    return created;
  } catch {
    return generateLocalHostId();
  }
}

function describeCloudRelayError(err: unknown): string {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  if (msg.includes('permission') || msg.includes('insufficient')) {
    return 'Não foi possível publicar este código de sala pública. Gere um novo código para continuar.';
  }
  if (msg.includes('quota') || msg.includes('resource-exhausted')) {
    return 'Cota diária gratuita da nuvem atingida. Use a mesma rede local/Wi-Fi ou tente amanhã.';
  }
  if (msg.includes('offline') || msg.includes('network') || msg.includes('unavailable')) {
    return 'Sem acesso à internet para a sala pública. A projeção local (Wi-Fi/Bluetooth) continua ativa.';
  }
  return 'Falha ao sincronizar a sala pública do Telão. Tentando novamente...';
}

const PROJECTION_BC_CHANNEL = 'ide_app_projection_v1';

function postProjectionBroadcast(message: Record<string, unknown>): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const bc = new BroadcastChannel(PROJECTION_BC_CHANNEL);
    bc.postMessage(message);
    bc.close();
  } catch {
    // Ignore BroadcastChannel errors in restricted contexts
  }
}

function getWaitingBackgroundUrl(): string | undefined {
  try {
    const raw = localStorage.getItem('ide_app_waiting_photo_url');
    const trimmed = raw ? raw.trim() : '';
    return trimmed || undefined;
  } catch {
    return undefined;
  }
}

function withFastTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, timeoutMs);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

interface UseProjectionHostOptions {
  sermon: Sermon;
  currentTopicIndex: number;
  isBlackout: boolean;
  slideTheme: SlideTheme;
  customVerseSlide: CustomVerseSlide | null;
  audioState?: ProjectionAudioState | null;
  hostIdentityUid?: string | null;
}

interface SyncedCloudRoomState {
  sig: string;
  fastSig: string;
  strippedInlineIndices: Set<number>;
  lastSentLiveBgIdx: number | null;
}

export function useProjectionHost({
  sermon,
  currentTopicIndex,
  isBlackout,
  slideTheme,
  customVerseSlide,
  audioState = null,
  hostIdentityUid = null,
}: UseProjectionHostOptions) {
  const [transmissionTarget, setTransmissionTarget] = useState<'none' | 'fixed' | 'code'>('none');
  const [pairingCode, setPairingCode] = useState<string>('');
  const [isSocketConnected, setIsSocketConnected] = useState(false);
  const [isHttpFallbackActive, setIsHttpFallbackActive] = useState(false);
  const [connectedDisplays, setConnectedDisplays] = useState(0);
  const [cloudRelayActive, setCloudRelayActive] = useState(false);
  const [cloudRelayError, setCloudRelayError] = useState<string | null>(null);
  const [fixedRoomOccupancy, setFixedRoomOccupancy] = useState<FixedRoomOccupancyInfo>({
    occupiedByOtherDevice: false,
  });
  const [fixedRoomTakenOverNotice, setFixedRoomTakenOverNotice] = useState<string | null>(null);
  const [publicUrlReachable, setPublicUrlReachable] = useState<boolean | null>(() =>
    isRunningOnDevPreview() ? null : true
  );
  const [checkingPublicUrl, setCheckingPublicUrl] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const pongWatchdogRef = useRef<number | null>(null);
  const httpHeartbeatTimerRef = useRef<number | null>(null);
  const cloudRetryTimerRef = useRef<number | null>(null);
  const cloudDebounceTimerRef = useRef<number | null>(null);
  const transmissionTargetRef = useRef<'none' | 'fixed' | 'code'>('none');
  const codeRef = useRef(pairingCode);
  const localHostIdRef = useRef<string>(getOrCreateLocalHostId());
  const identitySource = hostIdentityUid?.trim() || localHostIdRef.current;
  const fixedChurchCode = buildFixedChurchRoomCode(identitySource);
  const fixedHostUid = buildFixedChurchHostUid(identitySource);
  const fixedChurchCodeRef = useRef(fixedChurchCode);
  const fixedHostUidRef = useRef(fixedHostUid);
  fixedChurchCodeRef.current = fixedChurchCode;
  fixedHostUidRef.current = fixedHostUid;
  transmissionTargetRef.current = transmissionTarget;
  const knownCreatedCodesRef = useRef<Set<string>>(new Set());
  const rotatedRejectedCodesRef = useRef<Set<string>>(new Set());
  const syncedCloudTopicsMapRef = useRef<Map<string, SyncedCloudRoomState>>(new Map());
  const lastServerTopicsSigRef = useRef<string>('');
  const lastBcTopicsSigRef = useRef<string>('');
  const lastStartupHttpKeyRef = useRef<string>('');
  const lastStartupVisualKeyRef = useRef<string>('');
  const syncSeqRef = useRef<number>(1);
  const isWritingCloudRef = useRef(false);
  const pendingCloudSyncRef = useRef(false);
  const prevFastCloudSigRef = useRef<string>('');
  const localFixedConnectedAtRef = useRef<number>(0);
  const remoteTakeoverBlockedRef = useRef<boolean>(false);
  const restoredFixedForCodeRef = useRef<string>('');

  const resolvedAudioState: ProjectionAudioState | null = (() => {
    const clean = sanitizeProjectionAudioState(audioState);
    if (!clean) return null;
    if (typeof window === 'undefined') return clean;
    const preferPublic = !isRunningOnDevPreview() || publicUrlReachable === true;
    const resolvedUrl = resolveAudioPlaybackUrl(clean.url, window.location.origin, preferPublic);
    return resolvedUrl ? { ...clean, url: resolvedUrl } : null;
  })();

  const activeBroadcastCode =
    transmissionTarget === 'fixed'
      ? fixedChurchCode
      : transmissionTarget === 'code' && /^\d{6}$/.test(pairingCode)
      ? pairingCode
      : '';

  const latestStateRef = useRef({
    sermon,
    currentTopicIndex,
    isBlackout,
    slideTheme,
    customVerseSlide,
    audioState: resolvedAudioState,
  });

  codeRef.current = pairingCode;
  latestStateRef.current = {
    sermon,
    currentTopicIndex,
    isBlackout,
    slideTheme,
    customVerseSlide,
    audioState: resolvedAudioState,
  };

  // Clear any leftover temporary pairing code from previous sessions on boot so no ghost room exists before presenting
  useEffect(() => {
    try {
      sessionStorage.removeItem('ide_app_host_code');
    } catch {}
  }, []);

  // Single-document live listener for Fixed Church Telão occupancy & single-device conflict takeover
  useEffect(() => {
    if (!isFixedChurchCode(fixedChurchCode)) {
      setFixedRoomOccupancy({ occupiedByOtherDevice: false });
      return;
    }

    const fixedRoomRef = doc(db, 'projectionRooms', fixedChurchCode);
    const unsub = onSnapshot(
      fixedRoomRef,
      (snap) => {
        const myDeviceId = localHostIdRef.current;
        const myFixedHostUid = fixedHostUidRef.current;

        if (!snap.exists()) {
          setFixedRoomOccupancy((prev) =>
            prev.occupiedByOtherDevice ? { occupiedByOtherDevice: false } : prev
          );
          if (getSavedFixedConnectedCode() === fixedChurchCode) {
            setSavedFixedConnectedCode(null);
          }
          restoredFixedForCodeRef.current = fixedChurchCode;
          return;
        }

        const raw = snap.data() as Record<string, unknown>;
        const parsed = firestoreDocToProjectionRoom(raw);
        const remoteHostUid = typeof raw.hostUid === 'string' ? raw.hostUid : undefined;

        const nextOccupancy = assessFixedRoomOccupancy(
          parsed
            ? {
                exists: true,
                sermonId: parsed.sermonId,
                sermonTitle: parsed.sermonTitle,
                controllerOnline: parsed.controllerOnline,
                activeDeviceId: parsed.activeDeviceId,
                hostUid: remoteHostUid,
                updatedAt: parsed.updatedAt,
              }
            : null,
          myDeviceId,
          myFixedHostUid
        );

        setFixedRoomOccupancy((prev) => {
          if (
            prev.occupiedByOtherDevice === nextOccupancy.occupiedByOtherDevice &&
            prev.activeDeviceId === nextOccupancy.activeDeviceId &&
            prev.sermonTitle === nextOccupancy.sermonTitle &&
            prev.updatedAt === nextOccupancy.updatedAt
          ) {
            return prev;
          }
          return nextOccupancy;
        });

        // If this device holds the Fixed Telão lock and another device intentionally took over,
        // yield immediately without sending a stop write so the new owner keeps control with zero ping-pong.
        if (
          transmissionTargetRef.current === 'fixed' &&
          parsed &&
          isRemoteDeviceTakeover({
            remoteDeviceId: parsed.activeDeviceId,
            controllerOnline: parsed.controllerOnline,
            sermonId: parsed.sermonId,
            myDeviceId,
            localConnectedAtMs: localFixedConnectedAtRef.current,
            remoteUpdatedAtMs: parsed.updatedAt,
          })
        ) {
          remoteTakeoverBlockedRef.current = true;
          setSavedFixedConnectedCode(null);
          if (cloudRetryTimerRef.current) {
            window.clearTimeout(cloudRetryTimerRef.current);
            cloudRetryTimerRef.current = null;
          }
          if (cloudDebounceTimerRef.current) {
            window.clearTimeout(cloudDebounceTimerRef.current);
            cloudDebounceTimerRef.current = null;
          }
          pendingCloudSyncRef.current = false;
          setTransmissionTarget('none');
          transmissionTargetRef.current = 'none';
          setConnectedDisplays(0);
          setIsSocketConnected(false);
          setIsHttpFallbackActive(false);
          setCloudRelayActive(false);
          setCloudRelayError(null);
          setFixedRoomTakenOverNotice(
            'O Telão Fixo foi conectado em outro aparelho. Este aparelho foi desconectado para evitar conflito.'
          );
          return;
        }

        // Restore Fixed Telão connection automatically after a reload on the SAME device
        // only when Firestore still shows this device as the active single controller.
        if (
          transmissionTargetRef.current === 'none' &&
          restoredFixedForCodeRef.current !== fixedChurchCode
        ) {
          restoredFixedForCodeRef.current = fixedChurchCode;
          const savedCode = getSavedFixedConnectedCode();
          if (
            savedCode === fixedChurchCode &&
            parsed &&
            parsed.activeDeviceId === myDeviceId &&
            parsed.controllerOnline !== false &&
            parsed.sermonId &&
            parsed.sermonId !== 'waiting-fixed'
          ) {
            remoteTakeoverBlockedRef.current = false;
            localFixedConnectedAtRef.current = Date.now();
            knownCreatedCodesRef.current.add(fixedChurchCode);
            setTransmissionTarget('fixed');
            transmissionTargetRef.current = 'fixed';
          } else if (savedCode === fixedChurchCode) {
            setSavedFixedConnectedCode(null);
          }
        }
      },
      () => {
        // Ignore transient listener errors; explicit occupancy check still runs on connect.
      }
    );

    return () => {
      unsub();
    };
  }, [fixedChurchCode]);

  const clearFixedRoomTakenOverNotice = useCallback(() => {
    setFixedRoomTakenOverNotice(null);
  }, []);

  const sendMessage = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const buildHostFullSnapshot = useCallback(
    (code: string, topicsSignature: string, syncSeq: number): ProjectionRoomSnapshot => {
      const snap = latestStateRef.current;
      const topics = Array.isArray(snap.sermon.topics) ? snap.sermon.topics.slice(0, 60) : [];
      const maxIdx = Math.max(0, topics.length - 1);
      const clampedIdx =
        topics.length > 0
          ? Math.min(Math.max(0, Math.floor(snap.currentTopicIndex || 0)), maxIdx)
          : 0;
      const waitingBg = getWaitingBackgroundUrl();
      return {
        code,
        sermonId: snap.sermon.id || 'sermon-live',
        sermonTitle: snap.sermon.title || 'Mensagem no Púlpito',
        mainPassage: snap.sermon.mainPassage || '',
        topics,
        currentTopicIndex: clampedIdx,
        isBlackout: Boolean(snap.isBlackout),
        slideTheme: snap.slideTheme,
        presentationAspect: normalizeSlideAspectRatio(snap.sermon.presentationAspect),
        customVerseSlide: snap.customVerseSlide,
        audioState: snap.audioState,
        connectedDisplays: 0,
        controllerOnline: true,
        activeDeviceId: localHostIdRef.current,
        ...(waitingBg ? { waitingBackgroundUrl: waitingBg } : {}),
        updatedAt: Date.now(),
        syncSeq,
        topicsSignature,
      };
    },
    []
  );

  const emitBroadcastChannelUpdate = useCallback(
    (code: string, topicsSignature: string, syncSeq: number, forceFull = false) => {
      if (!code || typeof BroadcastChannel === 'undefined') return;
      const snap = latestStateRef.current;
      const canSendDelta =
        !forceFull &&
        lastBcTopicsSigRef.current === topicsSignature &&
        Boolean(topicsSignature);

      if (canSendDelta) {
        postProjectionBroadcast({
          type: 'session:delta',
          code,
          delta: {
            code,
            currentTopicIndex: snap.currentTopicIndex,
            isBlackout: snap.isBlackout,
            slideTheme: snap.slideTheme,
            presentationAspect: normalizeSlideAspectRatio(snap.sermon.presentationAspect),
            customVerseSlide: snap.customVerseSlide,
            audioState: snap.audioState,
            controllerOnline: true,
            activeDeviceId: localHostIdRef.current,
            updatedAt: Date.now(),
            syncSeq,
            topicsSignature,
          },
        });
      } else {
        const fullState = buildHostFullSnapshot(code, topicsSignature, syncSeq);
        postProjectionBroadcast({
          type: 'session:state',
          code,
          state: fullState,
        });
        lastBcTopicsSigRef.current = topicsSignature;
      }
    },
    [buildHostFullSnapshot]
  );

  const stopRoomOnTransports = useCallback(
    (roomCode: string, wasFixed: boolean) => {
      if (!roomCode) return;
      const myDeviceId = localHostIdRef.current;
      sendMessage({
        type: 'session:stop',
        code: roomCode,
        deviceId: myDeviceId,
      });
      if (wasFixed) {
        postProjectionBroadcast({
          type: 'session:delta',
          code: roomCode,
          delta: {
            code: roomCode,
            controllerOnline: false,
            updatedAt: Date.now(),
          },
        });
      } else {
        postProjectionBroadcast({
          type: 'session:error',
          code: roomCode,
          error: 'A apresentação desta sala foi encerrada pelo pregador.',
        });
      }
      void fetch(
        apiUrl(
          `/api/projection/session/${encodeURIComponent(roomCode)}?deviceId=${encodeURIComponent(myDeviceId)}`
        ),
        { method: 'DELETE', keepalive: true }
      ).catch(() => {});

      if (wasFixed && isFixedChurchCode(roomCode)) {
        const roomRef = doc(db, 'projectionRooms', roomCode);
        void updateDoc(roomRef, {
          controllerOnline: false,
          activeDeviceId: '',
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    },
    [sendMessage]
  );

  const syncRoomViaHttp = useCallback(
    async (targetCodeOverride?: string, forceFull = false) => {
      const target = transmissionTargetRef.current;
      if (target === 'none' && !targetCodeOverride) return;

      const preferred =
        targetCodeOverride ||
        (target === 'fixed' ? fixedChurchCodeRef.current : codeRef.current);
      if (!preferred) return;

      const snap = latestStateRef.current;
      const topicsSignature = computeProjectedTopicsSignature({
        sermonId: snap.sermon.id,
        sermonTitle: snap.sermon.title,
        mainPassage: snap.sermon.mainPassage,
        topics: snap.sermon.topics,
      });
      const nextSeq = ++syncSeqRef.current;

      const tryDeltaPatch =
        !forceFull &&
        !targetCodeOverride &&
        lastServerTopicsSigRef.current === topicsSignature;

      try {
        let res: Response | null = null;
        if (tryDeltaPatch) {
          const { patch } = buildServerSyncPatch({
            sermon: snap.sermon,
            currentTopicIndex: snap.currentTopicIndex,
            isBlackout: snap.isBlackout,
            slideTheme: snap.slideTheme,
            customVerseSlide: snap.customVerseSlide,
            audioState: snap.audioState,
            topicsSignature,
            lastSentTopicsSignature: lastServerTopicsSigRef.current,
            syncSeq: nextSeq,
          });
          res = await fetch(
            apiUrl(`/api/projection/session/${encodeURIComponent(preferred)}`),
            {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...patch,
              activeDeviceId: localHostIdRef.current,
              controllerOnline: true,
              waitingBackgroundUrl: getWaitingBackgroundUrl(),
            }),
          });
          if (res.status === 404) {
            lastServerTopicsSigRef.current = '';
            res = null;
          }
        }

        if (!res) {
          res = await fetch(apiUrl('/api/projection/session'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              preferredCode: preferred,
              sermonId: snap.sermon.id,
              sermonTitle: snap.sermon.title,
              mainPassage: snap.sermon.mainPassage,
              topics: snap.sermon.topics,
              currentTopicIndex: snap.currentTopicIndex,
              isBlackout: snap.isBlackout,
              slideTheme: snap.slideTheme,
              presentationAspect: snap.sermon.presentationAspect || '16:9',
              customVerseSlide: snap.customVerseSlide,
              audioState: snap.audioState,
              activeDeviceId: localHostIdRef.current,
              controllerOnline: true,
              waitingBackgroundUrl: getWaitingBackgroundUrl(),
              topicsSignature,
              syncSeq: nextSeq,
              lightweightAck: true,
            }),
          });
        }

        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          state?: ProjectionRoomSnapshot;
        };
        if (data?.ok && data.state) {
          lastServerTopicsSigRef.current = topicsSignature;
          setIsHttpFallbackActive(true);
          if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
            setConnectedDisplays(Number(data.state.connectedDisplays || 0));
          }
        }
      } catch {
        // Ignore transient HTTP fallback errors
      }
    },
    []
  );

  const applyRotatedRoomCode = useCallback(
    (freshCode: string) => {
      const oldCode = codeRef.current;
      if (oldCode && oldCode !== freshCode && /^\d{6}$/.test(oldCode)) {
        void fetch(apiUrl(`/api/projection/session/${encodeURIComponent(oldCode)}`), {
          method: 'DELETE',
        }).catch(() => {});
      }

      const snap = latestStateRef.current;
      lastServerTopicsSigRef.current = '';
      const topicsSignature = computeProjectedTopicsSignature({
        sermonId: snap.sermon.id,
        sermonTitle: snap.sermon.title,
        mainPassage: snap.sermon.mainPassage,
        topics: snap.sermon.topics,
      });
      const nextSeq = ++syncSeqRef.current;
      setTransmissionTarget('code');
      transmissionTargetRef.current = 'code';
      setPairingCode(freshCode);
      codeRef.current = freshCode;
      try {
        sessionStorage.setItem('ide_app_host_code', freshCode);
      } catch {}

      const sent = sendMessage({
        type: 'session:host',
        payload: {
          preferredCode: freshCode,
          sermonId: snap.sermon.id,
          sermonTitle: snap.sermon.title,
          mainPassage: snap.sermon.mainPassage,
          topics: snap.sermon.topics,
          currentTopicIndex: snap.currentTopicIndex,
          isBlackout: snap.isBlackout,
          slideTheme: snap.slideTheme,
          presentationAspect: snap.sermon.presentationAspect || '16:9',
          customVerseSlide: snap.customVerseSlide,
          audioState: snap.audioState,
          activeDeviceId: localHostIdRef.current,
          controllerOnline: true,
          supportsDelta: true,
          topicsSignature,
          syncSeq: nextSeq,
        },
      });
      if (sent) {
        lastServerTopicsSigRef.current = topicsSignature;
      } else {
        void syncRoomViaHttp(freshCode, true);
      }
    },
    [sendMessage, syncRoomViaHttp]
  );

  const checkFixedRoomOccupancy = useCallback(async (): Promise<FixedRoomOccupancyInfo> => {
    const fixedCode = fixedChurchCodeRef.current;
    const myDeviceId = localHostIdRef.current;
    const myFixedHostUid = fixedHostUidRef.current;
    if (!isFixedChurchCode(fixedCode)) {
      return { occupiedByOtherDevice: false };
    }

    const [serverCheck, firestoreCheck] = await Promise.all([
      withFastTimeout(
        fetch(apiUrl(`/api/projection/session/${encodeURIComponent(fixedCode)}`))
          .then(async (res) => {
            if (!res.ok) return { occupiedByOtherDevice: false };
            const data = (await res.json()) as {
              ok?: boolean;
              state?: ProjectionRoomSnapshot;
            };
            if (!data?.state) return { occupiedByOtherDevice: false };
            return assessFixedRoomOccupancy(
              {
                exists: true,
                sermonId: data.state.sermonId,
                sermonTitle: data.state.sermonTitle,
                controllerOnline: data.state.controllerOnline,
                activeDeviceId: data.state.activeDeviceId,
                updatedAt: data.state.updatedAt,
              },
              myDeviceId,
              myFixedHostUid
            );
          })
          .catch(() => ({ occupiedByOtherDevice: false })),
        900,
        { occupiedByOtherDevice: false }
      ),
      withFastTimeout(
        getDocFromServer(doc(db, 'projectionRooms', fixedCode))
          .then((snap) => {
            if (!snap.exists()) return { occupiedByOtherDevice: false };
            knownCreatedCodesRef.current.add(fixedCode);
            const raw = snap.data() as Record<string, unknown>;
            const parsed = firestoreDocToProjectionRoom(raw);
            if (!parsed) return { occupiedByOtherDevice: false };
            return assessFixedRoomOccupancy(
              {
                exists: true,
                sermonId: parsed.sermonId,
                sermonTitle: parsed.sermonTitle,
                controllerOnline: parsed.controllerOnline,
                activeDeviceId: parsed.activeDeviceId,
                hostUid: typeof raw.hostUid === 'string' ? raw.hostUid : undefined,
                updatedAt: parsed.updatedAt,
              },
              myDeviceId,
              myFixedHostUid
            );
          })
          .catch(() => ({ occupiedByOtherDevice: false })),
        1100,
        { occupiedByOtherDevice: false }
      ),
    ]);

    if (serverCheck.occupiedByOtherDevice) return serverCheck;
    if (firestoreCheck.occupiedByOtherDevice) return firestoreCheck;
    return { occupiedByOtherDevice: false };
  }, []);

  const startFixedTransmission = useCallback(
    async (
      forceTakeover = false
    ): Promise<
      | { ok: true }
      | {
          ok: false;
          conflict: {
            occupiedByOtherDevice: boolean;
            sermonTitle?: string;
            activeDeviceId?: string;
            updatedAt?: number;
          };
        }
    > => {
      knownCreatedCodesRef.current.clear();
      syncedCloudTopicsMapRef.current.clear();

      if (!forceTakeover) {
        const conflict = await checkFixedRoomOccupancy();
        if (conflict.occupiedByOtherDevice) {
          return { ok: false, conflict };
        }
      }

      if (transmissionTargetRef.current === 'code' && codeRef.current) {
        stopRoomOnTransports(codeRef.current, false);
      }

      lastServerTopicsSigRef.current = '';
      lastBcTopicsSigRef.current = '';
      lastStartupHttpKeyRef.current = '';
      lastStartupVisualKeyRef.current = '';
      prevFastCloudSigRef.current = '';
      remoteTakeoverBlockedRef.current = false;
      localFixedConnectedAtRef.current = Date.now();
      restoredFixedForCodeRef.current = fixedChurchCodeRef.current;
      setFixedRoomTakenOverNotice(null);
      setFixedRoomOccupancy({ occupiedByOtherDevice: false });
      setSavedFixedConnectedCode(fixedChurchCodeRef.current);
      setPairingCode('');
      codeRef.current = '';
      try {
        sessionStorage.removeItem('ide_app_host_code');
      } catch {}

      setTransmissionTarget('fixed');
      transmissionTargetRef.current = 'fixed';
      return { ok: true };
    },
    [checkFixedRoomOccupancy, stopRoomOnTransports]
  );

  const startCodeTransmission = useCallback((): string => {
    const prevTarget = transmissionTargetRef.current;
    const prevCode = codeRef.current;
    if (prevTarget === 'fixed') {
      stopRoomOnTransports(fixedChurchCodeRef.current, true);
    } else if (prevTarget === 'code' && prevCode) {
      stopRoomOnTransports(prevCode, false);
      rotatedRejectedCodesRef.current.add(prevCode);
    }

    setSavedFixedConnectedCode(null);
    restoredFixedForCodeRef.current = fixedChurchCodeRef.current;
    remoteTakeoverBlockedRef.current = false;
    setFixedRoomTakenOverNotice(null);

    const freshCode = pickFreshRoomCode(rotatedRejectedCodesRef.current);
    lastServerTopicsSigRef.current = '';
    lastBcTopicsSigRef.current = '';
    lastStartupHttpKeyRef.current = '';
    lastStartupVisualKeyRef.current = '';
    prevFastCloudSigRef.current = '';
    knownCreatedCodesRef.current.clear();
    syncedCloudTopicsMapRef.current.clear();
    setPairingCode(freshCode);
    codeRef.current = freshCode;
    try {
      sessionStorage.setItem('ide_app_host_code', freshCode);
    } catch {}
    setTransmissionTarget('code');
    transmissionTargetRef.current = 'code';
    return freshCode;
  }, [stopRoomOnTransports]);

  const stopTransmission = useCallback(() => {
    const prevTarget = transmissionTargetRef.current;
    const prevRoom =
      prevTarget === 'fixed'
        ? fixedChurchCodeRef.current
        : prevTarget === 'code'
        ? codeRef.current
        : '';

    if (prevRoom) {
      stopRoomOnTransports(prevRoom, prevTarget === 'fixed');
    }

    setSavedFixedConnectedCode(null);
    restoredFixedForCodeRef.current = fixedChurchCodeRef.current;
    remoteTakeoverBlockedRef.current = false;
    setFixedRoomTakenOverNotice(null);
    if (prevTarget === 'fixed') {
      setFixedRoomOccupancy({ occupiedByOtherDevice: false });
    }

    setTransmissionTarget('none');
    transmissionTargetRef.current = 'none';
    setPairingCode('');
    codeRef.current = '';
    try {
      sessionStorage.removeItem('ide_app_host_code');
    } catch {}
    lastServerTopicsSigRef.current = '';
    lastBcTopicsSigRef.current = '';
    lastStartupHttpKeyRef.current = '';
    lastStartupVisualKeyRef.current = '';
    prevFastCloudSigRef.current = '';
    setConnectedDisplays(0);
    setIsSocketConnected(false);
    setIsHttpFallbackActive(false);
    setCloudRelayActive(false);
    setCloudRelayError(null);
  }, [stopRoomOnTransports]);

  const regenerateCode = useCallback(() => {
    const oldCode = codeRef.current;
    if (oldCode && /^\d{6}$/.test(oldCode)) {
      rotatedRejectedCodesRef.current.add(oldCode);
      knownCreatedCodesRef.current.delete(oldCode);
      syncedCloudTopicsMapRef.current.delete(oldCode);
    }

    const freshCode = pickFreshRoomCode(rotatedRejectedCodesRef.current);
    applyRotatedRoomCode(freshCode);
  }, [applyRotatedRoomCode]);

  const flushCloudSync = useCallback(async () => {
    const currentTarget = transmissionTargetRef.current;
    if (currentTarget === 'none') {
      setCloudRelayActive(false);
      setCloudRelayError(null);
      return;
    }

    if (isWritingCloudRef.current) {
      pendingCloudSyncRef.current = true;
      return;
    }

    const targetRoomCode =
      currentTarget === 'fixed' ? fixedChurchCodeRef.current : codeRef.current;
    const targetHostUid =
      currentTarget === 'fixed' ? fixedHostUidRef.current : localHostIdRef.current;
    const isFixedMode = currentTarget === 'fixed';
    const snap = latestStateRef.current;

    if (
      !targetRoomCode ||
      (!isFixedMode && !/^\d{6}$/.test(targetRoomCode)) ||
      (isFixedMode && !isFixedChurchCode(targetRoomCode))
    ) {
      setCloudRelayActive(false);
      setCloudRelayError(null);
      return;
    }

    if (isFixedMode && remoteTakeoverBlockedRef.current) {
      return;
    }

    if (!isFixedMode && rotatedRejectedCodesRef.current.has(targetRoomCode)) {
      const freshCode = pickFreshRoomCode(rotatedRejectedCodesRef.current);
      applyRotatedRoomCode(freshCode);
      pendingCloudSyncRef.current = true;
      return;
    }

    isWritingCloudRef.current = true;
    pendingCloudSyncRef.current = false;

    const roomPath = `projectionRooms/${targetRoomCode}`;
    const topicsSig = computeProjectedTopicsSignature({
      sermonId: snap.sermon.id,
      sermonTitle: snap.sermon.title,
      mainPassage: snap.sermon.mainPassage,
      topics: snap.sermon.topics,
    });
    const currentFastSig = JSON.stringify([
      currentTarget,
      targetRoomCode,
      targetHostUid,
      localHostIdRef.current,
      snap.sermon.id,
      snap.currentTopicIndex,
      snap.isBlackout,
      snap.slideTheme,
      snap.sermon.presentationAspect || '16:9',
      snap.customVerseSlide
        ? `${snap.customVerseSlide.reference}:${snap.customVerseSlide.version}:${snap.customVerseSlide.text.length}:${snap.customVerseSlide.fontScale ?? 1}:${getBibleBannerVisualKey(snap.customVerseSlide)}`
        : '',
      snap.audioState
        ? `${snap.audioState.url}:${snap.audioState.isPlaying}:${snap.audioState.volume}:${snap.audioState.loop}:${snap.audioState.commandSeq ?? 0}`
        : '',
    ]);
    const prevSyncedCheck = syncedCloudTopicsMapRef.current.get(targetRoomCode);
    if (
      knownCreatedCodesRef.current.has(targetRoomCode) &&
      prevSyncedCheck &&
      prevSyncedCheck.sig === topicsSig &&
      prevSyncedCheck.fastSig === currentFastSig
    ) {
      isWritingCloudRef.current = false;
      return;
    }

    const syncTargetRoom = async (): Promise<'ok' | 'rotated'> => {
      const roomRef = doc(db, 'projectionRooms', targetRoomCode);
      const prevSynced = syncedCloudTopicsMapRef.current.get(targetRoomCode);
      const canUseDeltaOnly =
        knownCreatedCodesRef.current.has(targetRoomCode) &&
        Boolean(prevSynced) &&
        prevSynced!.sig === topicsSig;

      if (canUseDeltaOnly) {
        const idx = Math.max(0, Math.floor(snap.currentTopicIndex || 0));
        let liveSlideBgUpdate: string | null | undefined;
        let liveSlideBgIdxUpdate: number | null | undefined;

        const targetTopic = snap.sermon.topics?.[idx];
        const rawBg = String(
          targetTopic?.customBackgroundUrl ?? targetTopic?.slide?.customBackgroundUrl ?? ''
        ).trim();
        const needsLiveBg =
          prevSynced!.strippedInlineIndices.has(idx) ||
          (rawBg.startsWith('data:') && rawBg.length > 215_000);

        if (needsLiveBg && rawBg && rawBg !== 'none' && rawBg !== 'solid') {
          const fittedBg =
            rawBg.length <= 215_000
              ? rawBg
              : await compressDataUrlForProjection(rawBg, 195_000);
          if (fittedBg && fittedBg.length <= 215_000) {
            liveSlideBgUpdate = fittedBg;
            liveSlideBgIdxUpdate = idx;
          } else if (prevSynced!.lastSentLiveBgIdx !== null) {
            liveSlideBgUpdate = null;
            liveSlideBgIdxUpdate = null;
          }
        } else if (prevSynced!.lastSentLiveBgIdx !== null) {
          liveSlideBgUpdate = null;
          liveSlideBgIdxUpdate = null;
        }

        const deltaPatch = buildFirestoreDeltaFields({
          currentTopicIndex: snap.currentTopicIndex,
          isBlackout: snap.isBlackout,
          slideTheme: snap.slideTheme,
          presentationAspect: normalizeSlideAspectRatio(snap.sermon.presentationAspect),
          customVerseSlide: sanitizeCustomVerseSlide(snap.customVerseSlide),
          audioState: snap.audioState,
          updatedAt: serverTimestamp(),
          syncSeq: syncSeqRef.current,
          ...(liveSlideBgUpdate !== undefined ? { liveSlideBg: liveSlideBgUpdate } : {}),
          ...(liveSlideBgIdxUpdate !== undefined ? { liveSlideBgIndex: liveSlideBgIdxUpdate } : {}),
        });
        try {
          if (isFixedMode && remoteTakeoverBlockedRef.current) {
            return 'ok';
          }
          await updateDoc(roomRef, {
            ...deltaPatch,
            activeDeviceId: localHostIdRef.current,
            controllerOnline: true,
          });
          prevSynced!.fastSig = currentFastSig;
          if (liveSlideBgIdxUpdate === null) {
            prevSynced!.lastSentLiveBgIdx = null;
          } else if (liveSlideBgIdxUpdate !== undefined) {
            prevSynced!.lastSentLiveBgIdx = liveSlideBgIdxUpdate;
          }
          return 'ok';
        } catch (deltaErr) {
          const dCode = (deltaErr as { code?: string })?.code || '';
          const dMsg = (deltaErr instanceof Error ? deltaErr.message : String(deltaErr || '')).toLowerCase();
          if (
            dCode !== 'permission-denied' &&
            dCode !== 'not-found' &&
            !dMsg.includes('permission') &&
            !dMsg.includes('not-found')
          ) {
            throw deltaErr;
          }
          knownCreatedCodesRef.current.delete(targetRoomCode);
          syncedCloudTopicsMapRef.current.delete(targetRoomCode);
        }
      }

      const waitingBg = getWaitingBackgroundUrl();
      const { payload, strippedInlineTopicIndices } = sanitizeProjectionRoomForFirestoreDetailed(
        {
          code: targetRoomCode,
          hostUid: targetHostUid,
          sermon: snap.sermon,
          currentTopicIndex: snap.currentTopicIndex,
          isBlackout: snap.isBlackout,
          slideTheme: snap.slideTheme,
          customVerseSlide: snap.customVerseSlide,
          audioState: snap.audioState,
          activeDeviceId: localHostIdRef.current,
          controllerOnline: true,
          waitingBackgroundUrl: waitingBg,
          syncSeq: syncSeqRef.current,
        },
        {
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      );

      // If the active slide's background exceeded 215 KB or was stripped during compaction,
      // compress it once and ship it via `liveSlideBg` so the very first Firestore snapshot has the image!
      const activeIdx = Math.max(0, Math.floor(snap.currentTopicIndex || 0));
      let initialLiveBg: string | null = null;
      let initialLiveBgIdx: number | null = null;
      if (strippedInlineTopicIndices.includes(activeIdx)) {
        const activeTopic = snap.sermon.topics?.[activeIdx];
        const rawActiveBg = String(
          activeTopic?.customBackgroundUrl ?? activeTopic?.slide?.customBackgroundUrl ?? ''
        ).trim();
        if (rawActiveBg && rawActiveBg !== 'none' && rawActiveBg !== 'solid') {
          const fitted =
            rawActiveBg.length <= 215_000
              ? rawActiveBg
              : await compressDataUrlForProjection(rawActiveBg, 195_000);
          if (fitted && fitted.length <= 215_000) {
            initialLiveBg = fitted;
            initialLiveBgIdx = activeIdx;
            payload.liveSlideBg = fitted;
            payload.liveSlideBgIndex = activeIdx;
          }
        }
      }

      const recordSynced = () => {
        knownCreatedCodesRef.current.add(targetRoomCode);
        syncedCloudTopicsMapRef.current.set(targetRoomCode, {
          sig: topicsSig,
          fastSig: currentFastSig,
          strippedInlineIndices: new Set(strippedInlineTopicIndices),
          lastSentLiveBgIdx: initialLiveBgIdx,
        });
      };

      const buildMutableRoomFields = () => ({
        sermonId: payload.sermonId,
        sermonTitle: payload.sermonTitle,
        mainPassage: payload.mainPassage,
        topics: payload.topics,
        currentTopicIndex: payload.currentTopicIndex,
        isBlackout: payload.isBlackout,
        slideTheme: payload.slideTheme,
        presentationAspect: payload.presentationAspect,
        customVerseSlide: payload.customVerseSlide,
        audioState: payload.audioState,
        activeDeviceId: localHostIdRef.current,
        controllerOnline: true,
        waitingBackgroundUrl: waitingBg ?? null,
        syncSeq: syncSeqRef.current,
        liveSlideBg: initialLiveBg,
        liveSlideBgIndex: initialLiveBgIdx,
        updatedAt: serverTimestamp(),
      });

      const writeRoomDoc = async (forceServerCheck: boolean): Promise<'ok' | 'rotated'> => {
        if (isFixedMode && remoteTakeoverBlockedRef.current) {
          return 'ok';
        }
        // Optimistic fast-path on first write: 1 RTT instead of pre-flight getDoc + getDocFromServer!
        if (!forceServerCheck && !knownCreatedCodesRef.current.has(targetRoomCode)) {
          if (!isFixedMode) {
            try {
              await setDoc(roomRef, payload);
              recordSynced();
              return 'ok';
            } catch (createErr) {
              const cCode = (createErr as { code?: string })?.code || '';
              const cMsg = (createErr instanceof Error ? createErr.message : String(createErr || '')).toLowerCase();
              if (
                cCode !== 'permission-denied' &&
                cCode !== 'already-exists' &&
                !cMsg.includes('permission')
              ) {
                throw createErr;
              }
              return await writeRoomDoc(true);
            }
          } else {
            // Fixed room: try direct updateDoc first (most common after first ever setup -> 1 RTT)
            try {
              await updateDoc(roomRef, buildMutableRoomFields());
              recordSynced();
              return 'ok';
            } catch (optUpdateErr) {
              const oCode = (optUpdateErr as { code?: string })?.code || '';
              const oMsg = (optUpdateErr instanceof Error ? optUpdateErr.message : String(optUpdateErr || '')).toLowerCase();
              if (oCode === 'not-found' || oMsg.includes('no document to update') || oMsg.includes('not-found')) {
                await setDoc(roomRef, payload);
                recordSynced();
                return 'ok';
              }
              if (oCode !== 'permission-denied' && !oMsg.includes('permission')) {
                throw optUpdateErr;
              }
              return await writeRoomDoc(true);
            }
          }
        }

        if (forceServerCheck) {
          const existingSnap = await getDocFromServer(roomRef);
          if (!existingSnap.exists()) {
            await setDoc(roomRef, payload);
            recordSynced();
            return 'ok';
          }

          const existingData = existingSnap.data() as Record<string, unknown>;
          const canUpdateExisting =
            isFixedMode ||
            (existingData?.hostUid === targetHostUid &&
              !isLegacyOrInvalidProjectionRoomDoc(existingData, targetHostUid, targetRoomCode));

          if (canUpdateExisting) {
            try {
              await updateDoc(roomRef, buildMutableRoomFields());
              recordSynced();
              return 'ok';
            } catch (updateErr) {
              const uCode = (updateErr as { code?: string })?.code || '';
              const uMsg = (updateErr instanceof Error ? updateErr.message : String(updateErr || '')).toLowerCase();
              if (
                uCode === 'permission-denied' ||
                uCode === 'not-found' ||
                uMsg.includes('permission') ||
                uMsg.includes('not-found')
              ) {
                if (!isFixedMode) {
                  rotatedRejectedCodesRef.current.add(targetRoomCode);
                }
                knownCreatedCodesRef.current.delete(targetRoomCode);
                syncedCloudTopicsMapRef.current.delete(targetRoomCode);
                return isFixedMode ? 'ok' : 'rotated';
              }
              throw updateErr;
            }
          }

          if (!isFixedMode) {
            rotatedRejectedCodesRef.current.add(targetRoomCode);
          }
          knownCreatedCodesRef.current.delete(targetRoomCode);
          syncedCloudTopicsMapRef.current.delete(targetRoomCode);
          return 'rotated';
        }

        await updateDoc(roomRef, buildMutableRoomFields());
        recordSynced();
        return 'ok';
      };

      try {
        return await writeRoomDoc(false);
      } catch (firstErr) {
        const errCode = (firstErr as { code?: string })?.code || '';
        const errMsg = (firstErr instanceof Error ? firstErr.message : String(firstErr || '')).toLowerCase();
        const isRecoverable =
          errCode === 'permission-denied' ||
          errCode === 'not-found' ||
          errMsg.includes('permission') ||
          errMsg.includes('not-found');
        if (!isRecoverable) {
          throw firstErr;
        }
        knownCreatedCodesRef.current.delete(targetRoomCode);
        syncedCloudTopicsMapRef.current.delete(targetRoomCode);
        return await writeRoomDoc(true);
      }
    };

    try {
      const result = await syncTargetRoom();

      if (result === 'rotated' && !isFixedMode) {
        const excluded = new Set(rotatedRejectedCodesRef.current);
        excluded.add(targetRoomCode);
        const freshCode = pickFreshRoomCode(excluded);
        knownCreatedCodesRef.current.delete(targetRoomCode);
        syncedCloudTopicsMapRef.current.delete(targetRoomCode);
        applyRotatedRoomCode(freshCode);
        pendingCloudSyncRef.current = true;
        return;
      }

      if (cloudRetryTimerRef.current) {
        window.clearTimeout(cloudRetryTimerRef.current);
        cloudRetryTimerRef.current = null;
      }
      setCloudRelayActive(true);
      setCloudRelayError(null);
    } catch (err) {
      knownCreatedCodesRef.current.delete(targetRoomCode);
      syncedCloudTopicsMapRef.current.delete(targetRoomCode);
      setCloudRelayActive(false);
      setCloudRelayError(describeCloudRelayError(err));
      try {
        handleFirestoreError(err, OperationType.WRITE, roomPath);
      } catch {}
      const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
      const isPermanentError =
        msg.includes('permission') ||
        msg.includes('insufficient') ||
        msg.includes('quota') ||
        msg.includes('resource-exhausted');
      if (!isPermanentError && !cloudRetryTimerRef.current) {
        cloudRetryTimerRef.current = window.setTimeout(() => {
          cloudRetryTimerRef.current = null;
          void flushCloudSync();
        }, 3000);
      }
    } finally {
      isWritingCloudRef.current = false;
      if (pendingCloudSyncRef.current && transmissionTargetRef.current !== 'none') {
        pendingCloudSyncRef.current = false;
        void flushCloudSync();
      }
    }
  }, [applyRotatedRoomCode]);

  // Connect WS & HTTP heartbeat ONLY while a presentation broadcast is active ('fixed' or 'code')
  useEffect(() => {
    if (transmissionTarget === 'none' || !activeBroadcastCode) {
      return;
    }

    let unmounted = false;
    let retryDelay = 400;

    const initialSnap = latestStateRef.current;
    const initialSig = computeProjectedTopicsSignature({
      sermonId: initialSnap.sermon.id,
      sermonTitle: initialSnap.sermon.title,
      mainPassage: initialSnap.sermon.mainPassage,
      topics: initialSnap.sermon.topics,
    });
    const initialVisualKey = `${activeBroadcastCode}:${initialSig}:${initialSnap.currentTopicIndex}:${initialSnap.isBlackout}:${initialSnap.slideTheme}:${initialSnap.customVerseSlide?.reference || ''}:${getBibleBannerVisualKey(initialSnap.customVerseSlide)}:${initialSnap.audioState?.commandSeq ?? ''}`;
    lastStartupHttpKeyRef.current = `${activeBroadcastCode}:${initialSig}`;
    lastStartupVisualKeyRef.current = initialVisualKey;

    // Register immediately via HTTP fallback so receivers see state within milliseconds even during WS handshake
    void syncRoomViaHttp(activeBroadcastCode, true);

    const startHttpHeartbeat = () => {
      if (httpHeartbeatTimerRef.current) return;
      httpHeartbeatTimerRef.current = window.setInterval(() => {
        if (!unmounted && transmissionTargetRef.current !== 'none') {
          void syncRoomViaHttp();
        }
      }, 6000);
    };

    const stopHttpHeartbeat = () => {
      if (httpHeartbeatTimerRef.current) {
        window.clearInterval(httpHeartbeatTimerRef.current);
        httpHeartbeatTimerRef.current = null;
      }
    };

    const clearPongWatchdog = () => {
      if (pongWatchdogRef.current) {
        window.clearTimeout(pongWatchdogRef.current);
        pongWatchdogRef.current = null;
      }
    };

    const connect = () => {
      if (unmounted || transmissionTargetRef.current === 'none') return;
      const ws = new WebSocket(getProjectionWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted || transmissionTargetRef.current === 'none') {
          ws.close();
          return;
        }
        retryDelay = 400;
        setIsSocketConnected(true);
        stopHttpHeartbeat();
        const snap = latestStateRef.current;
        const topicsSignature = computeProjectedTopicsSignature({
          sermonId: snap.sermon.id,
          sermonTitle: snap.sermon.title,
          mainPassage: snap.sermon.mainPassage,
          topics: snap.sermon.topics,
        });
        const nextSeq = ++syncSeqRef.current;
        ws.send(
          JSON.stringify({
            type: 'session:host',
            payload: {
              preferredCode: activeBroadcastCode,
              sermonId: snap.sermon.id,
              sermonTitle: snap.sermon.title,
              mainPassage: snap.sermon.mainPassage,
              topics: snap.sermon.topics,
              currentTopicIndex: snap.currentTopicIndex,
              isBlackout: snap.isBlackout,
              slideTheme: snap.slideTheme,
              presentationAspect: snap.sermon.presentationAspect || '16:9',
              customVerseSlide: snap.customVerseSlide,
              audioState: snap.audioState,
              activeDeviceId: localHostIdRef.current,
              controllerOnline: true,
              supportsDelta: true,
              topicsSignature,
              syncSeq: nextSeq,
            },
          })
        );
        lastServerTopicsSigRef.current = topicsSignature;

        if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            clearPongWatchdog();
            ws.send(JSON.stringify({ type: 'ping' }));
            pongWatchdogRef.current = window.setTimeout(() => {
              try {
                ws.close();
              } catch {}
            }, 3500);
          }
        }, 10000);
      };

      ws.onmessage = (event) => {
        clearPongWatchdog();
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'session:state' && msg.state) {
            setConnectedDisplays(Number(msg.state.connectedDisplays || 0));
          } else if (msg.type === 'session:delta' && msg.delta) {
            if (typeof msg.delta.connectedDisplays === 'number') {
              setConnectedDisplays(Number(msg.delta.connectedDisplays));
            }
          }
        } catch {}
      };

      ws.onclose = () => {
        setIsSocketConnected(false);
        clearPongWatchdog();
        lastServerTopicsSigRef.current = '';
        if (pingTimerRef.current) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (!unmounted && transmissionTargetRef.current !== 'none') {
          startHttpHeartbeat();
          reconnectTimerRef.current = window.setTimeout(connect, retryDelay);
          retryDelay = Math.min(retryDelay * 1.5, 4000);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    // Reply with full unstripped state when a same-browser receiver requests recovery from Firestore
    let hostBc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        hostBc = new BroadcastChannel(PROJECTION_BC_CHANNEL);
        hostBc.onmessage = (ev) => {
          const msg = ev.data as { type?: string; code?: string } | null;
          if (msg && msg.type === 'session:request-state' && msg.code === activeBroadcastCode) {
            const curSnap = latestStateRef.current;
            const sig = computeProjectedTopicsSignature({
              sermonId: curSnap.sermon.id,
              sermonTitle: curSnap.sermon.title,
              mainPassage: curSnap.sermon.mainPassage,
              topics: curSnap.sermon.topics,
            });
            emitBroadcastChannelUpdate(activeBroadcastCode, sig, syncSeqRef.current, true);
          }
        };
      } catch {}
    }

    return () => {
      unmounted = true;
      stopHttpHeartbeat();
      clearPongWatchdog();
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
      if (cloudRetryTimerRef.current) window.clearTimeout(cloudRetryTimerRef.current);
      if (cloudDebounceTimerRef.current) window.clearTimeout(cloudDebounceTimerRef.current);
      if (hostBc) {
        hostBc.close();
        hostBc = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [transmissionTarget, activeBroadcastCode, syncRoomViaHttp, emitBroadcastChannelUpdate]);

  // Push ultra-fast delta state over BroadcastChannel + WebSocket (or HTTP PATCH fallback) AND Firestore delta ONLY when transmitting
  useEffect(() => {
    if (transmissionTarget === 'none' || !activeBroadcastCode) return;

    const topicsSignature = computeProjectedTopicsSignature({
      sermonId: sermon.id,
      sermonTitle: sermon.title,
      mainPassage: sermon.mainPassage,
      topics: sermon.topics,
    });
    const nextSeq = ++syncSeqRef.current;

    emitBroadcastChannelUpdate(activeBroadcastCode, topicsSignature, nextSeq, false);

    const { patch } = buildServerSyncPatch({
      sermon,
      currentTopicIndex,
      isBlackout,
      slideTheme,
      customVerseSlide,
      audioState: resolvedAudioState,
      topicsSignature,
      lastSentTopicsSignature: lastServerTopicsSigRef.current,
      syncSeq: nextSeq,
    });

    const wsSent = sendMessage({
      type: 'session:update',
      code: activeBroadcastCode,
      patch: {
        ...patch,
        activeDeviceId: localHostIdRef.current,
        controllerOnline: true,
      },
    });

    const currentVisualKey = `${activeBroadcastCode}:${topicsSignature}:${currentTopicIndex}:${isBlackout}:${slideTheme}:${customVerseSlide?.reference || ''}:${getBibleBannerVisualKey(customVerseSlide)}:${resolvedAudioState?.commandSeq ?? ''}`;
    if (wsSent) {
      lastServerTopicsSigRef.current = topicsSignature;
    } else if (
      lastStartupHttpKeyRef.current !== `${activeBroadcastCode}:${topicsSignature}` ||
      lastStartupVisualKeyRef.current !== currentVisualKey
    ) {
      lastStartupVisualKeyRef.current = currentVisualKey;
      void syncRoomViaHttp(activeBroadcastCode, false);
    }

    const fastSig = JSON.stringify([
      transmissionTarget,
      activeBroadcastCode,
      fixedHostUid,
      localHostIdRef.current,
      sermon.id,
      currentTopicIndex,
      isBlackout,
      slideTheme,
      sermon.presentationAspect || '16:9',
      customVerseSlide
        ? `${customVerseSlide.reference}:${customVerseSlide.version}:${customVerseSlide.text.length}:${customVerseSlide.fontScale ?? 1}:${getBibleBannerVisualKey(customVerseSlide)}`
        : '',
      resolvedAudioState
        ? `${resolvedAudioState.url}:${resolvedAudioState.isPlaying}:${resolvedAudioState.volume}:${resolvedAudioState.loop}:${resolvedAudioState.commandSeq ?? 0}`
        : '',
    ]);
    const needsImmediate = fastSig !== prevFastCloudSigRef.current;
    prevFastCloudSigRef.current = fastSig;

    if (cloudDebounceTimerRef.current) {
      window.clearTimeout(cloudDebounceTimerRef.current);
      cloudDebounceTimerRef.current = null;
    }

    if (needsImmediate) {
      void flushCloudSync();
    } else {
      const prevCloud = syncedCloudTopicsMapRef.current.get(activeBroadcastCode);
      if (!prevCloud || prevCloud.sig !== topicsSignature) {
        cloudDebounceTimerRef.current = window.setTimeout(() => {
          cloudDebounceTimerRef.current = null;
          void flushCloudSync();
        }, 250);
      }
    }
  }, [
    transmissionTarget,
    activeBroadcastCode,
    fixedHostUid,
    sermon.id,
    sermon.title,
    sermon.mainPassage,
    sermon.topics,
    sermon.presentationAspect,
    currentTopicIndex,
    isBlackout,
    slideTheme,
    customVerseSlide,
    resolvedAudioState?.url,
    resolvedAudioState?.fileName,
    resolvedAudioState?.isPlaying,
    resolvedAudioState?.volume,
    resolvedAudioState?.loop,
    resolvedAudioState?.commandSeq,
    emitBroadcastChannelUpdate,
    sendMessage,
    syncRoomViaHttp,
    flushCloudSync,
  ]);

  const recheckPublicUrl = useCallback(async () => {
    if (!isRunningOnDevPreview()) {
      setPublicUrlReachable(true);
      return;
    }
    setCheckingPublicUrl(true);
    try {
      const res = await fetch(apiUrl('/api/projection/public-status'));
      if (res.ok) {
        const data = (await res.json()) as { publicUrlReachable?: boolean };
        setPublicUrlReachable(Boolean(data.publicUrlReachable));
      } else {
        setPublicUrlReachable(false);
      }
    } catch {
      setPublicUrlReachable(false);
    } finally {
      setCheckingPublicUrl(false);
    }
  }, []);

  useEffect(() => {
    void recheckPublicUrl();

    const handleFocus = () => {
      if (isRunningOnDevPreview()) {
        void recheckPublicUrl();
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [recheckPublicUrl]);

  const downloadStandaloneTelaoFile = useCallback((mode: 'temporary' | 'fixed' = 'temporary') => {
    const isFixed = mode === 'fixed';
    const code = isFixed ? fixedChurchCodeRef.current : codeRef.current || '';
    const appOrigin =
      typeof window !== 'undefined'
        ? resolvePublicReceiverOrigin(window.location.origin)
        : '';
    const html = buildStandaloneTelaoHtml({
      initialCode: code,
      autoConnectInitialCode: isFixed,
      appOrigin,
      firebaseConfig: {
        ...firebaseConfig,
        firestoreDatabaseId: FIRESTORE_DATABASE_ID,
      },
    });
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = isFixed ? 'IDE-Telao-Fixo-Igreja.html' : 'IDE-Telao-Parear.html';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  const isDevHost = isRunningOnDevPreview();
  const usePublicOrigin = !isDevHost || publicUrlReachable === true;
  const receiverBaseUrl = getReceiverLink(undefined, { preferPublicOrigin: usePublicOrigin });
  const receiverDirectUrl = pairingCode
    ? getReceiverLink(pairingCode, { preferPublicOrigin: usePublicOrigin })
    : receiverBaseUrl;
  const publicReceiverDirectUrl = pairingCode
    ? getReceiverLink(pairingCode, { preferPublicOrigin: true })
    : getReceiverLink(undefined, { preferPublicOrigin: true });
  const localPreviewBaseUrl = getReceiverLink(undefined, { preferPublicOrigin: false });
  const localPreviewDirectUrl = pairingCode
    ? getReceiverLink(pairingCode, { preferPublicOrigin: false })
    : localPreviewBaseUrl;

  const fixedChurchReceiverUrl = getFixedChurchReceiverLink(fixedChurchCode, {
    preferPublicOrigin: usePublicOrigin,
  });
  const publicFixedChurchReceiverUrl = getFixedChurchReceiverLink(fixedChurchCode, {
    preferPublicOrigin: true,
  });
  const localFixedChurchReceiverUrl = getFixedChurchReceiverLink(fixedChurchCode, {
    preferPublicOrigin: false,
  });

  return {
    transmissionTarget,
    pairingCode,
    fixedChurchCode,
    isSocketConnected,
    isHttpFallbackActive,
    connectedDisplays,
    cloudRelayActive,
    cloudRelayError,
    fixedRoomOccupancy,
    fixedRoomTakenOverNotice,
    clearFixedRoomTakenOverNotice,
    isDevHost,
    publicUrlReachable,
    checkingPublicUrl,
    recheckPublicUrl,
    retryCloudSync: flushCloudSync,
    downloadStandaloneTelaoFile,
    checkFixedRoomOccupancy,
    startFixedTransmission,
    startCodeTransmission,
    stopTransmission,
    regenerateCode,
    receiverBaseUrl,
    receiverDirectUrl,
    publicReceiverDirectUrl,
    localPreviewBaseUrl,
    localPreviewDirectUrl,
    fixedChurchReceiverUrl,
    publicFixedChurchReceiverUrl,
    localFixedChurchReceiverUrl,
  };
}

export type DisplayConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'waiting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export function useProjectionDisplay(initialCode = '') {
  const cleanInitial = normalizeProjectionCode(initialCode);
  const initialValid = isValidProjectionRoomCode(cleanInitial) || cleanInitial === 'FIXO';
  const [inputCode, setInputCode] = useState(isFixedChurchCode(cleanInitial) ? '' : cleanInitial);
  const [connectedCode, setConnectedCode] = useState<string>(initialValid ? cleanInitial : '');
  const [roomState, setRoomState] = useState<ProjectionRoomSnapshot | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<DisplayConnectionStatus>(
    initialValid ? (isFixedChurchCode(cleanInitial) ? 'waiting' : 'connecting') : 'idle'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const bcRef = useRef<BroadcastChannel | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const pongWatchdogRef = useRef<number | null>(null);
  const httpPollTimerRef = useRef<number | null>(null);
  const unsubFirestoreRef = useRef<(() => void) | null>(null);
  const activeCodeRef = useRef<string>(initialValid ? cleanInitial : '');
  const manualDisconnectRef = useRef(false);
  const roomStateRef = useRef<ProjectionRoomSnapshot | null>(null);
  const roomStateSourceRef = useRef<'bc' | 'ws' | 'http' | 'firestore' | null>(null);
  const lastFastTransportAtRef = useRef<number>(0);
  const displayClientIdRef = useRef<string>(
    `disp-${Math.random().toString(36).slice(2, 10)}`
  );

  const cleanupTransports = useCallback(() => {
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (pingTimerRef.current) {
      window.clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
    if (pongWatchdogRef.current) {
      window.clearTimeout(pongWatchdogRef.current);
      pongWatchdogRef.current = null;
    }
    if (httpPollTimerRef.current) {
      window.clearTimeout(httpPollTimerRef.current);
      httpPollTimerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }
    if (bcRef.current) {
      bcRef.current.close();
      bcRef.current = null;
    }
    if (unsubFirestoreRef.current) {
      unsubFirestoreRef.current();
      unsubFirestoreRef.current = null;
    }
  }, []);

  const connectWithCode = useCallback(
    async (rawCode: string) => {
      const code = normalizeProjectionCode(rawCode);
      const isFixedTarget = isFixedChurchCode(code);
      if (!isValidProjectionRoomCode(code) && code !== 'FIXO') {
        setConnectionStatus('error');
        setErrorMessage('Digite o código completo de 6 dígitos gerado no tablet.');
        return;
      }

      cleanupTransports();
      manualDisconnectRef.current = false;
      activeCodeRef.current = code;
      roomStateRef.current = null;
      roomStateSourceRef.current = null;
      lastFastTransportAtRef.current = 0;
      setConnectedCode(code);
      setConnectionStatus(isFixedTarget ? 'waiting' : 'connecting');
      setErrorMessage(null);

      let hasAnyState = false;
      let hasFirestoreState = false;
      let firestoreResolved = false;
      let firestoreNotFound = false;
      let httpResolvedNotFound = false;
      let wsResolvedNotFound = false;
      let lastHttpUpdatedAt = 0;

      const maybeShowNotFoundError = () => {
        if (
          manualDisconnectRef.current ||
          activeCodeRef.current !== code ||
          hasAnyState
        ) {
          return;
        }
        // In Fixed Local Church mode, never show an error while waiting for the pastor to open the app
        if (isFixedTarget) {
          setConnectionStatus('waiting');
          setErrorMessage(null);
          return;
        }
        if (firestoreResolved && firestoreNotFound && httpResolvedNotFound && wsResolvedNotFound) {
          setConnectionStatus('error');
          setErrorMessage(
            `Sala ${code} não encontrada no momento. Confira se o aparelho do pregador está com a apresentação aberta.`
          );
        }
      };

      const applyRoomState = (
        nextState: ProjectionRoomSnapshot,
        transport: 'bc' | 'ws' | 'http' | 'firestore'
      ) => {
        if (
          isFixedTarget &&
          nextState.sermonId === 'waiting-fixed' &&
          nextState.topics.length === 0 &&
          !nextState.customVerseSlide
        ) {
          if (!roomStateRef.current || roomStateRef.current.sermonId === 'waiting-fixed') {
            roomStateRef.current = nextState;
            setRoomState(nextState);
            setConnectionStatus('waiting');
            setErrorMessage(null);
          }
          return;
        }

        const nowMs = Date.now();
        if (transport === 'bc' || transport === 'ws' || transport === 'http') {
          lastFastTransportAtRef.current = nowMs;
        }

        const accepted = shouldAcceptIncomingRoomState(
          roomStateRef.current,
          nextState,
          { transport, syncSeq: nextState.syncSeq },
          lastFastTransportAtRef.current,
          nowMs
        );
        if (!accepted) {
          if (!hasAnyState) {
            hasAnyState = true;
            setConnectionStatus('connected');
            setErrorMessage(null);
          }
          return;
        }

        hasAnyState = true;
        roomStateRef.current = nextState;
        roomStateSourceRef.current = transport;
        setRoomState(nextState);
        setConnectionStatus('connected');
        setErrorMessage(null);
      };

      // 0. Zero-latency same-browser BroadcastChannel listener (< 2ms for second monitor / dual tab)
      if (typeof BroadcastChannel !== 'undefined') {
        try {
          const bc = new BroadcastChannel(PROJECTION_BC_CHANNEL);
          bcRef.current = bc;
          bc.onmessage = (ev) => {
            if (manualDisconnectRef.current || activeCodeRef.current !== code) return;
            const msg = ev.data as {
              type?: string;
              code?: string;
              state?: ProjectionRoomSnapshot;
              delta?: Partial<ProjectionRoomSnapshot>;
            } | null;
            if (!msg || msg.code !== code) return;
            if (msg.type === 'session:state' && msg.state) {
              applyRoomState(msg.state, 'bc');
            } else if (msg.type === 'session:delta' && msg.delta) {
              // Never merge a fast-lane delta onto Firestore-stripped topics — request full unstripped state!
              if (roomStateRef.current && roomStateSourceRef.current !== 'firestore') {
                applyRoomState(applyProjectionDelta(roomStateRef.current, msg.delta), 'bc');
              } else {
                try {
                  bc.postMessage({ type: 'session:request-state', code });
                } catch {}
              }
            }
          };
          // Immediately ask an open host tab for its full unstripped state (including high-res images)
          try {
            bc.postMessage({ type: 'session:request-state', code });
          } catch {}
        } catch {}
      }

      const clearDisplayPongWatchdog = () => {
        if (pongWatchdogRef.current) {
          window.clearTimeout(pongWatchdogRef.current);
          pongWatchdogRef.current = null;
        }
      };

      // 1. Cross-email & cross-origin real-time listener via Firestore (skip bare local 'FIXO')
      if (isValidProjectionRoomCode(code)) {
        const firestorePath = `projectionRooms/${code}`;
        unsubFirestoreRef.current = onSnapshot(
          doc(db, 'projectionRooms', code),
          (snapshot) => {
            if (manualDisconnectRef.current || activeCodeRef.current !== code) return;
            firestoreResolved = true;

            if (snapshot.exists()) {
              const parsed = firestoreDocToProjectionRoom(
                snapshot.data() as Record<string, unknown>
              );
              if (parsed) {
                firestoreNotFound = false;
                hasFirestoreState = true;
                applyRoomState(parsed, 'firestore');
                return;
              }
            }

            firestoreNotFound = true;
            maybeShowNotFoundError();
          },
          (error) => {
            firestoreResolved = true;
            firestoreNotFound = true;
            try {
              handleFirestoreError(error, OperationType.GET, firestorePath);
            } catch {}
            maybeShowNotFoundError();
          }
        );
      } else {
        firestoreResolved = true;
        firestoreNotFound = true;
      }

      // 2. Same-origin / LAN / Bluetooth PAN low-latency WebSocket transport with delta streaming
      const openWs = (retryDelay = 400) => {
        if (manualDisconnectRef.current || activeCodeRef.current !== code) return;

        const ws = new WebSocket(getProjectionWsUrl());
        wsRef.current = ws;

        ws.onopen = () => {
          if (manualDisconnectRef.current || activeCodeRef.current !== code) {
            ws.close();
            return;
          }
          ws.send(JSON.stringify({ type: 'session:join', code, supportsDelta: true }));
          if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              clearDisplayPongWatchdog();
              ws.send(JSON.stringify({ type: 'ping' }));
              pongWatchdogRef.current = window.setTimeout(() => {
                try {
                  ws.close();
                } catch {}
              }, 3500);
            }
          }, 10000);
        };

        ws.onmessage = (event) => {
          clearDisplayPongWatchdog();
          try {
            const msg = JSON.parse(event.data);
            if (msg.type === 'session:state' && msg.state) {
              wsResolvedNotFound = false;
              applyRoomState(msg.state, 'ws');
            } else if (msg.type === 'session:delta' && msg.delta) {
              wsResolvedNotFound = false;
              // Never merge a WS delta onto Firestore-stripped topics — re-join for full unstripped state
              if (roomStateRef.current && roomStateSourceRef.current !== 'firestore') {
                const merged = applyProjectionDelta(roomStateRef.current, msg.delta);
                applyRoomState(merged, 'ws');
              } else {
                ws.send(JSON.stringify({ type: 'session:join', code, supportsDelta: true }));
              }
            } else if (msg.type === 'session:error') {
              wsResolvedNotFound = true;
              if (wsRef.current) {
                wsRef.current.onclose = null;
                wsRef.current.close();
                wsRef.current = null;
              }
              maybeShowNotFoundError();
              if (!manualDisconnectRef.current && activeCodeRef.current === code && !hasAnyState) {
                reconnectTimerRef.current = window.setTimeout(() => openWs(2500), 2500);
              }
            }
          } catch {}
        };

        ws.onclose = () => {
          clearDisplayPongWatchdog();
          if (pingTimerRef.current) {
            window.clearInterval(pingTimerRef.current);
            pingTimerRef.current = null;
          }
          if (!manualDisconnectRef.current && activeCodeRef.current === code) {
            if (hasAnyState && !hasFirestoreState) {
              setConnectionStatus('reconnecting');
            }
            reconnectTimerRef.current = window.setTimeout(
              () => openWs(Math.min(retryDelay * 1.5, 4000)),
              retryDelay
            );
          }
        };

        ws.onerror = () => {
          ws.close();
        };
      };

      // 3. Adaptive same-origin HTTP lookup & lightweight knownSig fallback polling
      const pollSessionHttp = async () => {
        if (manualDisconnectRef.current || activeCodeRef.current !== code) return;
        const wsOpen = wsRef.current?.readyState === WebSocket.OPEN;

        if (!(hasAnyState && wsOpen)) {
          try {
            const cachedSig = roomStateRef.current?.topicsSignature || '';
            const qs = new URLSearchParams({
              clientId: displayClientIdRef.current,
            });
            if (
              cachedSig &&
              roomStateRef.current &&
              roomStateRef.current.topics.length > 0 &&
              roomStateSourceRef.current !== 'firestore'
            ) {
              qs.set('knownSig', cachedSig);
            }
            const res = await fetch(
              apiUrl(`/api/projection/session/${encodeURIComponent(code)}?${qs.toString()}`)
            );
            if (manualDisconnectRef.current || activeCodeRef.current !== code) return;

            if (!res.ok) {
              httpResolvedNotFound = true;
              maybeShowNotFoundError();
            } else {
              const json = (await res.json()) as {
                ok?: boolean;
                state?: ProjectionRoomSnapshot & { topicsOmitted?: boolean };
              };
              if (json?.state) {
                httpResolvedNotFound = false;
                const nextUpdated = Number(json.state.updatedAt || Date.now());
                const resolvedState =
                  json.state.topicsOmitted && roomStateRef.current
                    ? applyProjectionDelta(roomStateRef.current, json.state)
                    : json.state;
                if (!hasAnyState || nextUpdated !== lastHttpUpdatedAt) {
                  lastHttpUpdatedAt = nextUpdated;
                  applyRoomState(resolvedState, 'http');
                }
              }
            }
          } catch {
            httpResolvedNotFound = true;
            maybeShowNotFoundError();
          }
        }

        if (!manualDisconnectRef.current && activeCodeRef.current === code) {
          const nextInterval =
            wsRef.current?.readyState === WebSocket.OPEN
              ? 3000
              : hasFirestoreState && httpResolvedNotFound
              ? 5000
              : 650;
          httpPollTimerRef.current = window.setTimeout(() => {
            void pollSessionHttp();
          }, nextInterval);
        }
      };

      openWs();
      void pollSessionHttp();
    },
    [cleanupTransports]
  );

  // Auto-connect if launched with ?codigo=XXXXXX or ?telao=fixo&sala=FIXO_...
  useEffect(() => {
    if (initialValid) {
      connectWithCode(cleanInitial);
    }
    return () => {
      manualDisconnectRef.current = true;
      cleanupTransports();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const disconnectDisplay = useCallback(() => {
    manualDisconnectRef.current = true;
    activeCodeRef.current = '';
    roomStateRef.current = null;
    setInputCode('');
    setConnectedCode('');
    setRoomState(null);
    setConnectionStatus('idle');
    setErrorMessage(null);
    cleanupTransports();
    if (typeof window !== 'undefined' && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      let changed = false;
      for (const k of ['codigo', 'code', 'sala', 'room']) {
        if (params.has(k)) {
          params.delete(k);
          changed = true;
        }
      }
      if (params.get('telao') === 'fixo') {
        params.set('telao', '1');
        changed = true;
      }
      if (changed) {
        const nextQuery = params.toString();
        const nextUrl = nextQuery
          ? `${window.location.pathname}?${nextQuery}`
          : window.location.pathname;
        window.history.replaceState({}, '', nextUrl);
      }
    }
  }, [cleanupTransports]);

  return {
    inputCode,
    setInputCode: (val: string) => setInputCode(formatPairingCodeInput(val)),
    connectedCode,
    isFixedMode: isFixedChurchCode(connectedCode),
    roomState,
    connectionStatus,
    errorMessage,
    connectWithCode,
    disconnectDisplay,
  };
}
