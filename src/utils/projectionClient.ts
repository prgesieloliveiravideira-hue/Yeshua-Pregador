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
  sanitizeCustomVerseSlide,
  sanitizeProjectionRoomForFirestoreDetailed,
} from './projectionSync';
import { normalizeSlideAspectRatio } from './slideUtils';
import { resolveAudioPlaybackUrl, sanitizeProjectionAudioState } from './audioSync';
import {
  applyProjectionDelta,
  buildFirestoreDeltaFields,
  buildServerSyncPatch,
  computeProjectedTopicsSignature,
  shouldAcceptIncomingRoomState,
} from './projectionDelta';
import { buildStandaloneTelaoHtml } from './standaloneTelaoHtml';

export function getProjectionWsUrl(): string {
  if (typeof window === 'undefined') return 'ws://localhost:3000/ws/projection';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/projection`;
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
  hadIndexTrim: boolean;
  lastTrimmedTopicIdx: number;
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
  const [pairingCode, setPairingCode] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem('ide_app_host_code');
      if (saved && /^\d{6}$/.test(saved)) return saved;
    } catch {}
    return '';
  });
  const [isSocketConnected, setIsSocketConnected] = useState(false);
  const [isHttpFallbackActive, setIsHttpFallbackActive] = useState(false);
  const [connectedDisplays, setConnectedDisplays] = useState(0);
  const [cloudRelayActive, setCloudRelayActive] = useState(false);
  const [cloudRelayError, setCloudRelayError] = useState<string | null>(null);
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
  const codeRef = useRef(pairingCode);
  const localHostIdRef = useRef<string>(getOrCreateLocalHostId());
  const identitySource = hostIdentityUid?.trim() || localHostIdRef.current;
  const fixedChurchCode = buildFixedChurchRoomCode(identitySource);
  const fixedHostUid = buildFixedChurchHostUid(identitySource);
  const fixedChurchCodeRef = useRef(fixedChurchCode);
  const fixedHostUidRef = useRef(fixedHostUid);
  fixedChurchCodeRef.current = fixedChurchCode;
  fixedHostUidRef.current = fixedHostUid;
  const knownCreatedCodesRef = useRef<Set<string>>(new Set());
  const rotatedRejectedCodesRef = useRef<Set<string>>(new Set());
  const syncedCloudTopicsMapRef = useRef<Map<string, SyncedCloudRoomState>>(new Map());
  const lastServerTopicsSigRef = useRef<string>('');
  const syncSeqRef = useRef<number>(1);
  const isWritingCloudRef = useRef(false);
  const pendingCloudSyncRef = useRef(false);
  const prevFastCloudSigRef = useRef<string>('');

  const resolvedAudioState: ProjectionAudioState | null = (() => {
    const clean = sanitizeProjectionAudioState(audioState);
    if (!clean) return null;
    if (typeof window === 'undefined') return clean;
    const preferPublic = !isRunningOnDevPreview() || publicUrlReachable === true;
    const resolvedUrl = resolveAudioPlaybackUrl(clean.url, window.location.origin, preferPublic);
    return resolvedUrl ? { ...clean, url: resolvedUrl } : null;
  })();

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

  const sendMessage = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const syncRoomViaHttp = useCallback(
    async (preferredCodeOverride?: string, forceFull = false) => {
      const snap = latestStateRef.current;
      const preferred = preferredCodeOverride || codeRef.current || undefined;
      const topicsSignature = computeProjectedTopicsSignature({
        sermonId: snap.sermon.id,
        sermonTitle: snap.sermon.title,
        mainPassage: snap.sermon.mainPassage,
        topics: snap.sermon.topics,
      });
      const nextSeq = ++syncSeqRef.current;

      const tryDeltaPatch =
        !forceFull &&
        !preferredCodeOverride &&
        Boolean(preferred) &&
        lastServerTopicsSigRef.current === topicsSignature;

      try {
        let res: Response | null = null;
        if (tryDeltaPatch && preferred) {
          const { patch } = buildServerSyncPatch({
            fixedCode: fixedChurchCodeRef.current,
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
          res = await fetch(`/api/projection/session/${encodeURIComponent(preferred)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
          });
          if (res.status === 404) {
            lastServerTopicsSigRef.current = '';
            res = null;
          }
        }

        if (!res) {
          res = await fetch('/api/projection/session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              preferredCode: preferred,
              fixedCode: fixedChurchCodeRef.current,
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
          const nextCode = String(data.state.code || '');
          if (nextCode && (!codeRef.current || preferredCodeOverride)) {
            setPairingCode(nextCode);
            codeRef.current = nextCode;
            try {
              sessionStorage.setItem('ide_app_host_code', nextCode);
            } catch {}
          }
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
      const snap = latestStateRef.current;
      lastServerTopicsSigRef.current = '';
      const topicsSignature = computeProjectedTopicsSignature({
        sermonId: snap.sermon.id,
        sermonTitle: snap.sermon.title,
        mainPassage: snap.sermon.mainPassage,
        topics: snap.sermon.topics,
      });
      const nextSeq = ++syncSeqRef.current;
      setPairingCode(freshCode);
      codeRef.current = freshCode;
      try {
        sessionStorage.setItem('ide_app_host_code', freshCode);
      } catch {}

      const sent = sendMessage({
        type: 'session:host',
        payload: {
          preferredCode: freshCode,
          fixedCode: fixedChurchCodeRef.current,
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
    if (isWritingCloudRef.current) {
      pendingCloudSyncRef.current = true;
      return;
    }

    const activeCode = codeRef.current;
    const fixedCode = fixedChurchCodeRef.current;
    const fixedHost = fixedHostUidRef.current;
    const snap = latestStateRef.current;
    const hostUidStr = localHostIdRef.current;
    if (!activeCode || !/^\d{6}$/.test(activeCode)) {
      setCloudRelayActive(false);
      setCloudRelayError(null);
      return;
    }

    if (rotatedRejectedCodesRef.current.has(activeCode)) {
      const freshCode = pickFreshRoomCode(rotatedRejectedCodesRef.current);
      applyRotatedRoomCode(freshCode);
      pendingCloudSyncRef.current = true;
      return;
    }

    isWritingCloudRef.current = true;
    pendingCloudSyncRef.current = false;

    const roomPath = `projectionRooms/${activeCode}`;
    const topicsSig = computeProjectedTopicsSignature({
      sermonId: snap.sermon.id,
      sermonTitle: snap.sermon.title,
      mainPassage: snap.sermon.mainPassage,
      topics: snap.sermon.topics,
    });

    const syncTargetRoom = async (
      targetCode: string,
      targetHostUid: string,
      allowRotation: boolean
    ): Promise<'ok' | 'rotated'> => {
      const roomRef = doc(db, 'projectionRooms', targetCode);
      const prevSynced = syncedCloudTopicsMapRef.current.get(targetCode);
      const canUseDeltaOnly =
        knownCreatedCodesRef.current.has(targetCode) &&
        Boolean(prevSynced) &&
        prevSynced!.sig === topicsSig &&
        (!prevSynced!.hadIndexTrim || prevSynced!.lastTrimmedTopicIdx === snap.currentTopicIndex);

      if (canUseDeltaOnly) {
        const deltaPatch = buildFirestoreDeltaFields({
          currentTopicIndex: snap.currentTopicIndex,
          isBlackout: snap.isBlackout,
          slideTheme: snap.slideTheme,
          presentationAspect: normalizeSlideAspectRatio(snap.sermon.presentationAspect),
          customVerseSlide: sanitizeCustomVerseSlide(snap.customVerseSlide),
          audioState: snap.audioState,
          updatedAt: serverTimestamp(),
        });
        try {
          await updateDoc(roomRef, deltaPatch);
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
          knownCreatedCodesRef.current.delete(targetCode);
          syncedCloudTopicsMapRef.current.delete(targetCode);
        }
      }

      const { payload, hadIndexDependentTrim } = sanitizeProjectionRoomForFirestoreDetailed(
        {
          code: targetCode,
          hostUid: targetHostUid,
          sermon: snap.sermon,
          currentTopicIndex: snap.currentTopicIndex,
          isBlackout: snap.isBlackout,
          slideTheme: snap.slideTheme,
          customVerseSlide: snap.customVerseSlide,
          audioState: snap.audioState,
        },
        {
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      );

      const writeRoomDoc = async (forceServerCheck: boolean): Promise<'ok' | 'rotated'> => {
        if (forceServerCheck || !knownCreatedCodesRef.current.has(targetCode)) {
          let existingSnap = forceServerCheck
            ? await getDocFromServer(roomRef)
            : await getDoc(roomRef);

          if (!forceServerCheck && existingSnap.metadata?.fromCache) {
            try {
              existingSnap = await getDocFromServer(roomRef);
            } catch {
              // Keep cached snapshot if offline/unavailable
            }
          }

          if (!existingSnap.exists()) {
            await setDoc(roomRef, payload);
            knownCreatedCodesRef.current.add(targetCode);
            syncedCloudTopicsMapRef.current.set(targetCode, {
              sig: topicsSig,
              hadIndexTrim: hadIndexDependentTrim,
              lastTrimmedTopicIdx: snap.currentTopicIndex,
            });
            return 'ok';
          }

          const existingData = existingSnap.data() as Record<string, unknown>;
          if (
            existingData?.hostUid === targetHostUid &&
            !isLegacyOrInvalidProjectionRoomDoc(existingData, targetHostUid, targetCode)
          ) {
            try {
              await updateDoc(roomRef, {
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
                updatedAt: serverTimestamp(),
              });
              knownCreatedCodesRef.current.add(targetCode);
              syncedCloudTopicsMapRef.current.set(targetCode, {
                sig: topicsSig,
                hadIndexTrim: hadIndexDependentTrim,
                lastTrimmedTopicIdx: snap.currentTopicIndex,
              });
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
                if (allowRotation) {
                  rotatedRejectedCodesRef.current.add(targetCode);
                }
                knownCreatedCodesRef.current.delete(targetCode);
                syncedCloudTopicsMapRef.current.delete(targetCode);
                return 'rotated';
              }
              throw updateErr;
            }
          }

          // Room code belongs to another session/device or old schema; rotate automatically for temp codes
          if (allowRotation) {
            rotatedRejectedCodesRef.current.add(targetCode);
          }
          knownCreatedCodesRef.current.delete(targetCode);
          syncedCloudTopicsMapRef.current.delete(targetCode);
          return 'rotated';
        }

        await updateDoc(roomRef, {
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
          updatedAt: serverTimestamp(),
        });
        syncedCloudTopicsMapRef.current.set(targetCode, {
          sig: topicsSig,
          hadIndexTrim: hadIndexDependentTrim,
          lastTrimmedTopicIdx: snap.currentTopicIndex,
        });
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
        knownCreatedCodesRef.current.delete(targetCode);
        syncedCloudTopicsMapRef.current.delete(targetCode);
        return await writeRoomDoc(true);
      }
    };

    try {
      // Run active temporary room and permanent local-church fixed room IN PARALLEL to halve cloud latency
      const hasFixedTarget = isFixedChurchCode(fixedCode);
      const [activeResult] = await Promise.all([
        syncTargetRoom(activeCode, hostUidStr, true),
        hasFixedTarget
          ? syncTargetRoom(fixedCode, fixedHost, false).catch(() => 'ok' as const)
          : Promise.resolve('ok' as const),
      ]);

      if (activeResult === 'rotated') {
        const excluded = new Set(rotatedRejectedCodesRef.current);
        excluded.add(activeCode);
        const freshCode = pickFreshRoomCode(excluded);
        knownCreatedCodesRef.current.delete(activeCode);
        syncedCloudTopicsMapRef.current.delete(activeCode);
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
      knownCreatedCodesRef.current.delete(activeCode);
      syncedCloudTopicsMapRef.current.delete(activeCode);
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
      if (pendingCloudSyncRef.current) {
        pendingCloudSyncRef.current = false;
        void flushCloudSync();
      }
    }
  }, [applyRotatedRoomCode]);

  useEffect(() => {
    let unmounted = false;
    let retryDelay = 400;

    // Immediately register via HTTP if we already restored a 6-digit code from sessionStorage
    if (codeRef.current && /^\d{6}$/.test(codeRef.current)) {
      void syncRoomViaHttp(codeRef.current, true);
    }

    // Ensure a 6-digit code is ready quickly even if WS takes longer or is blocked
    const fallbackTimer = window.setTimeout(() => {
      if (!unmounted && !codeRef.current) {
        const fallbackCode = generateClientFallbackCode();
        setPairingCode(fallbackCode);
        codeRef.current = fallbackCode;
        try {
          sessionStorage.setItem('ide_app_host_code', fallbackCode);
        } catch {}
        void syncRoomViaHttp(fallbackCode, true);
      }
    }, 250);

    const startHttpHeartbeat = () => {
      if (httpHeartbeatTimerRef.current) return;
      httpHeartbeatTimerRef.current = window.setInterval(() => {
        if (!unmounted && codeRef.current) {
          void syncRoomViaHttp(codeRef.current);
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
      if (unmounted) return;
      const ws = new WebSocket(getProjectionWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted) {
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
              preferredCode: codeRef.current || undefined,
              fixedCode: fixedChurchCodeRef.current,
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
              // Half-open zombie socket detected: drop immediately and fall back to HTTP + fast reconnect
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
            const nextCode = String(msg.state.code || '');
            if (nextCode && !rotatedRejectedCodesRef.current.has(nextCode)) {
              setPairingCode(nextCode);
              codeRef.current = nextCode;
              try {
                sessionStorage.setItem('ide_app_host_code', nextCode);
              } catch {}
            }
            setConnectedDisplays(Number(msg.state.connectedDisplays || 0));
          } else if (msg.type === 'session:delta' && msg.delta) {
            const nextCode = String(msg.delta.code || msg.code || '');
            if (nextCode && !rotatedRejectedCodesRef.current.has(nextCode)) {
              setPairingCode(nextCode);
              codeRef.current = nextCode;
              try {
                sessionStorage.setItem('ide_app_host_code', nextCode);
              } catch {}
            }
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
        if (!unmounted) {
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

    return () => {
      unmounted = true;
      window.clearTimeout(fallbackTimer);
      stopHttpHeartbeat();
      clearPongWatchdog();
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
      if (cloudRetryTimerRef.current) window.clearTimeout(cloudRetryTimerRef.current);
      if (cloudDebounceTimerRef.current) window.clearTimeout(cloudDebounceTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [syncRoomViaHttp]);

  // Push ultra-fast delta state over WebSocket (or HTTP PATCH fallback) AND Firestore delta (cross-origin / standalone)
  useEffect(() => {
    if (!pairingCode) return;

    const topicsSignature = computeProjectedTopicsSignature({
      sermonId: sermon.id,
      sermonTitle: sermon.title,
      mainPassage: sermon.mainPassage,
      topics: sermon.topics,
    });
    const nextSeq = ++syncSeqRef.current;

    const { patch } = buildServerSyncPatch({
      fixedCode: fixedChurchCode,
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
      code: pairingCode,
      patch,
    });

    if (wsSent) {
      lastServerTopicsSigRef.current = topicsSignature;
    } else {
      void syncRoomViaHttp(undefined, false);
    }

    const fastSig = JSON.stringify([
      pairingCode,
      fixedChurchCode,
      fixedHostUid,
      localHostIdRef.current,
      sermon.id,
      currentTopicIndex,
      isBlackout,
      slideTheme,
      sermon.presentationAspect || '16:9',
      customVerseSlide
        ? `${customVerseSlide.reference}:${customVerseSlide.version}:${customVerseSlide.text.length}:${customVerseSlide.fontScale ?? 1}`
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
      cloudDebounceTimerRef.current = window.setTimeout(() => {
        cloudDebounceTimerRef.current = null;
        void flushCloudSync();
      }, 300);
    }
  }, [
    pairingCode,
    fixedChurchCode,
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
      const res = await fetch('/api/projection/public-status');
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
    const html = buildStandaloneTelaoHtml({
      initialCode: code,
      autoConnectInitialCode: isFixed,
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
    pairingCode,
    fixedChurchCode,
    isSocketConnected,
    isHttpFallbackActive,
    connectedDisplays,
    cloudRelayActive,
    cloudRelayError,
    isDevHost,
    publicUrlReachable,
    checkingPublicUrl,
    recheckPublicUrl,
    retryCloudSync: flushCloudSync,
    downloadStandaloneTelaoFile,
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
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const pongWatchdogRef = useRef<number | null>(null);
  const httpPollTimerRef = useRef<number | null>(null);
  const unsubFirestoreRef = useRef<(() => void) | null>(null);
  const activeCodeRef = useRef<string>(initialValid ? cleanInitial : '');
  const manualDisconnectRef = useRef(false);
  const roomStateRef = useRef<ProjectionRoomSnapshot | null>(null);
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
      window.clearInterval(httpPollTimerRef.current);
      httpPollTimerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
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
        transport: 'ws' | 'http' | 'firestore'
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
        if (transport === 'ws' || transport === 'http') {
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
        setRoomState(nextState);
        setConnectionStatus('connected');
        setErrorMessage(null);
      };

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
              if (roomStateRef.current) {
                const merged = applyProjectionDelta(roomStateRef.current, msg.delta);
                applyRoomState(merged, 'ws');
              } else {
                // Edge case: received delta before initial full snapshot — request full snapshot once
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

      // 3. Same-origin HTTP lookup & lightweight knownSig fallback polling whenever WS is not OPEN
      const pollSessionHttp = async () => {
        if (manualDisconnectRef.current || activeCodeRef.current !== code) return;
        const wsOpen = wsRef.current?.readyState === WebSocket.OPEN;
        if (hasAnyState && wsOpen) return;

        try {
          const cachedSig = roomStateRef.current?.topicsSignature || '';
          const qs = new URLSearchParams({
            clientId: displayClientIdRef.current,
          });
          if (cachedSig && roomStateRef.current && roomStateRef.current.topics.length > 0) {
            qs.set('knownSig', cachedSig);
          }
          const res = await fetch(
            `/api/projection/session/${encodeURIComponent(code)}?${qs.toString()}`
          );
          if (manualDisconnectRef.current || activeCodeRef.current !== code) return;

          if (!res.ok) {
            httpResolvedNotFound = true;
            maybeShowNotFoundError();
            return;
          }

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
        } catch {
          httpResolvedNotFound = true;
          maybeShowNotFoundError();
        }
      };

      openWs();
      void pollSessionHttp();
      httpPollTimerRef.current = window.setInterval(() => {
        void pollSessionHttp();
      }, 900);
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
