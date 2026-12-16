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
  sanitizeProjectionRoomForFirestore,
} from './projectionSync';
import { resolveAudioPlaybackUrl, sanitizeProjectionAudioState } from './audioSync';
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

  const syncRoomViaHttp = useCallback(async (preferredCodeOverride?: string) => {
    const snap = latestStateRef.current;
    const preferred = preferredCodeOverride || codeRef.current || undefined;
    try {
      const res = await fetch('/api/projection/session', {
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
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        state?: ProjectionRoomSnapshot;
      };
      if (data?.ok && data.state) {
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
  }, []);

  const applyRotatedRoomCode = useCallback(
    (freshCode: string) => {
      const snap = latestStateRef.current;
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
        },
      });
      if (!sent) {
        void syncRoomViaHttp(freshCode);
      }
    },
    [sendMessage, syncRoomViaHttp]
  );

  const regenerateCode = useCallback(() => {
    const oldCode = codeRef.current;
    if (oldCode && /^\d{6}$/.test(oldCode)) {
      rotatedRejectedCodesRef.current.add(oldCode);
      knownCreatedCodesRef.current.delete(oldCode);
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

    const syncTargetRoom = async (
      targetCode: string,
      targetHostUid: string,
      allowRotation: boolean
    ): Promise<'ok' | 'rotated'> => {
      const roomRef = doc(db, 'projectionRooms', targetCode);
      const payload = sanitizeProjectionRoomForFirestore(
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
        return await writeRoomDoc(true);
      }
    };

    try {
      const outcome = await syncTargetRoom(activeCode, hostUidStr, true);

      if (outcome === 'rotated') {
        const excluded = new Set(rotatedRejectedCodesRef.current);
        excluded.add(activeCode);
        const freshCode = pickFreshRoomCode(excluded);
        knownCreatedCodesRef.current.delete(activeCode);
        applyRotatedRoomCode(freshCode);
        pendingCloudSyncRef.current = true;
        return;
      }

      // Mirror live sermon state to the pastor's permanent local-church fixed room
      if (isFixedChurchCode(fixedCode)) {
        try {
          await syncTargetRoom(fixedCode, fixedHost, false);
        } catch {
          // Non-fatal: LAN WebSocket/REST fixed channel and temporary 6-digit cloud room remain active
        }
      }

      if (cloudRetryTimerRef.current) {
        window.clearTimeout(cloudRetryTimerRef.current);
        cloudRetryTimerRef.current = null;
      }
      setCloudRelayActive(true);
      setCloudRelayError(null);
    } catch (err) {
      knownCreatedCodesRef.current.delete(activeCode);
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
        }, 4000);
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
    let retryDelay = 800;

    // Immediately register via HTTP if we already restored a 6-digit code from sessionStorage
    if (codeRef.current && /^\d{6}$/.test(codeRef.current)) {
      void syncRoomViaHttp(codeRef.current);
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
        void syncRoomViaHttp(fallbackCode);
      }
    }, 600);

    const startHttpHeartbeat = () => {
      if (httpHeartbeatTimerRef.current) return;
      httpHeartbeatTimerRef.current = window.setInterval(() => {
        if (!unmounted && codeRef.current) {
          void syncRoomViaHttp(codeRef.current);
        }
      }, 10000);
    };

    const stopHttpHeartbeat = () => {
      if (httpHeartbeatTimerRef.current) {
        window.clearInterval(httpHeartbeatTimerRef.current);
        httpHeartbeatTimerRef.current = null;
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
        retryDelay = 800;
        setIsSocketConnected(true);
        stopHttpHeartbeat();
        const snap = latestStateRef.current;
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
            },
          })
        );

        if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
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
          }
        } catch {}
      };

      ws.onclose = () => {
        setIsSocketConnected(false);
        if (pingTimerRef.current) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (!unmounted) {
          startHttpHeartbeat();
          reconnectTimerRef.current = window.setTimeout(connect, retryDelay);
          retryDelay = Math.min(retryDelay * 1.5, 5000);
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

  // Push live state deltas over WebSocket (or HTTP REST fallback) AND Firestore (cross-email/cross-origin)
  useEffect(() => {
    if (!pairingCode) return;

    const wsSent = sendMessage({
      type: 'session:update',
      code: pairingCode,
      patch: {
        fixedCode: fixedChurchCode,
        sermonId: sermon.id,
        sermonTitle: sermon.title,
        mainPassage: sermon.mainPassage,
        topics: sermon.topics,
        currentTopicIndex,
        isBlackout,
        slideTheme,
        presentationAspect: sermon.presentationAspect || '16:9',
        customVerseSlide,
        audioState: resolvedAudioState,
      },
    });

    if (!wsSent) {
      void syncRoomViaHttp(pairingCode);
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
      customVerseSlide ? `${customVerseSlide.reference}:${customVerseSlide.version}` : '',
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
      }, 500);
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
  const httpPollTimerRef = useRef<number | null>(null);
  const unsubFirestoreRef = useRef<(() => void) | null>(null);
  const activeCodeRef = useRef<string>(initialValid ? cleanInitial : '');
  const manualDisconnectRef = useRef(false);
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

      const applyRoomState = (nextState: ProjectionRoomSnapshot) => {
        if (
          isFixedTarget &&
          nextState.sermonId === 'waiting-fixed' &&
          nextState.topics.length === 0 &&
          !nextState.customVerseSlide
        ) {
          setRoomState(nextState);
          setConnectionStatus('waiting');
          setErrorMessage(null);
          return;
        }
        hasAnyState = true;
        setRoomState(nextState);
        setConnectionStatus('connected');
        setErrorMessage(null);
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
                applyRoomState(parsed);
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

      // 2. Same-origin / LAN / Bluetooth PAN low-latency WebSocket transport
      const openWs = (retryDelay = 1200) => {
        if (manualDisconnectRef.current || activeCodeRef.current !== code) return;

        const ws = new WebSocket(getProjectionWsUrl());
        wsRef.current = ws;

        ws.onopen = () => {
          if (manualDisconnectRef.current || activeCodeRef.current !== code) {
            ws.close();
            return;
          }
          ws.send(JSON.stringify({ type: 'session:join', code }));
          if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 20000);
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data);
            if (msg.type === 'session:state' && msg.state) {
              wsResolvedNotFound = false;
              applyRoomState(msg.state);
            } else if (msg.type === 'session:error') {
              wsResolvedNotFound = true;
              if (wsRef.current) {
                wsRef.current.onclose = null;
                wsRef.current.close();
                wsRef.current = null;
              }
              maybeShowNotFoundError();
              if (!manualDisconnectRef.current && activeCodeRef.current === code && !hasAnyState) {
                reconnectTimerRef.current = window.setTimeout(() => openWs(3000), 3000);
              }
            }
          } catch {}
        };

        ws.onclose = () => {
          if (pingTimerRef.current) {
            window.clearInterval(pingTimerRef.current);
            pingTimerRef.current = null;
          }
          if (!manualDisconnectRef.current && activeCodeRef.current === code) {
            if (hasAnyState && !hasFirestoreState) {
              setConnectionStatus('reconnecting');
            }
            reconnectTimerRef.current = window.setTimeout(
              () => openWs(Math.min(retryDelay * 1.5, 5000)),
              retryDelay
            );
          }
        };

        ws.onerror = () => {
          ws.close();
        };
      };

      // 3. Same-origin HTTP lookup & automatic fallback polling (works even if WS is blocked)
      const pollSessionHttp = async () => {
        if (manualDisconnectRef.current || activeCodeRef.current !== code) return;
        const wsOpen = wsRef.current?.readyState === WebSocket.OPEN;
        if (hasAnyState && (wsOpen || hasFirestoreState)) return;

        try {
          const res = await fetch(
            `/api/projection/session/${encodeURIComponent(code)}?clientId=${encodeURIComponent(
              displayClientIdRef.current
            )}`
          );
          if (manualDisconnectRef.current || activeCodeRef.current !== code) return;

          if (!res.ok) {
            httpResolvedNotFound = true;
            maybeShowNotFoundError();
            return;
          }

          const json = (await res.json()) as { ok?: boolean; state?: ProjectionRoomSnapshot };
          if (json?.state) {
            httpResolvedNotFound = false;
            const nextUpdated = Number(json.state.updatedAt || Date.now());
            if (!hasAnyState || nextUpdated !== lastHttpUpdatedAt) {
              lastHttpUpdatedAt = nextUpdated;
              applyRoomState(json.state);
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
      }, 2000);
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
