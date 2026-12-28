import React, { useEffect, useRef, useState } from 'react';
import {
  Tv,
  Maximize2,
  Minimize2,
  Wifi,
  WifiOff,
  Loader2,
  ArrowLeft,
  RefreshCw,
  MonitorPlay,
  AlertCircle,
  Bluetooth,
  BluetoothConnected,
  Usb,
  Copy,
  Check,
  Music,
  Volume2,
  ShieldCheck,
} from 'lucide-react';
import { useProjectionDisplay } from '../utils/projectionClient';
import { buildReceiverLink, isFixedChurchCode } from '../utils/projectionSync';
import { clampAudioVolume } from '../utils/audioSync';
import {
  saveActiveReceiverSession,
  resolveReceiverBackAction,
} from '../utils/appNavigation';
import {
  BleFrameAssembler,
  BluetoothSlidePayload,
  IDE_BT_SERVICE_UUID,
  IDE_BT_SLIDE_CHAR_UUID,
} from '../utils/bluetoothProtocol';
import { SlideCanvas } from './SlideCanvas';

interface ProjectorReceiverViewProps {
  initialCode?: string;
  exitConfirmNonce?: number;
  onExitReceiverMode: () => void;
}

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable?: ReadableStream<Uint8Array>;
}

export const ProjectorReceiverView: React.FC<ProjectorReceiverViewProps> = ({
  initialCode = '',
  exitConfirmNonce = 0,
  onExitReceiverMode,
}) => {
  const {
    inputCode,
    setInputCode,
    connectedCode,
    isFixedMode,
    roomState,
    connectionStatus,
    errorMessage,
    connectWithCode,
    disconnectDisplay,
  } = useProjectionDisplay(initialCode);

  const [entryMode, setEntryMode] = useState<'code' | 'bluetooth'>('code');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [isExitPromptOpen, setIsExitPromptOpen] = useState(false);

  // Real Web Serial Bluetooth SPP / COM receiver state (Chrome/Edge Desktop)
  const [serialSlide, setSerialSlide] = useState<BluetoothSlidePayload | null>(null);
  const [serialConnected, setSerialConnected] = useState(false);
  const [serialError, setSerialError] = useState<string | null>(null);
  const serialPortRef = useRef<SerialPortLike | null>(null);
  const serialReaderRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedAudioUrlRef = useRef<string>('');
  const [audioUnlockNeeded, setAudioUnlockNeeded] = useState(false);

  const hasWebSerial =
    typeof navigator !== 'undefined' &&
    'serial' in navigator &&
    typeof window !== 'undefined' &&
    window.isSecureContext;

  const stopSerialReceiver = async () => {
    try {
      await serialReaderRef.current?.cancel();
    } catch {}
    serialReaderRef.current = null;
    try {
      await serialPortRef.current?.close();
    } catch {}
    serialPortRef.current = null;
    setSerialConnected(false);
    setSerialSlide(null);
  };

  useEffect(() => {
    return () => {
      stopSerialReceiver();
    };
  }, []);

  // Persist active receiver session & URL query so browser refreshes / tablet sleep never drop back to home
  useEffect(() => {
    if (typeof window === 'undefined') return;
    saveActiveReceiverSession(window.sessionStorage, {
      isReceiverMode: true,
      code: connectedCode || '',
      updatedAt: Date.now(),
    });
    try {
      const url = new URL(window.location.href);
      if (connectedCode && isFixedChurchCode(connectedCode)) {
        url.searchParams.set('telao', 'fixo');
        url.searchParams.set('sala', connectedCode);
        url.searchParams.delete('codigo');
      } else if (connectedCode && /^\d{6}$/.test(connectedCode)) {
        url.searchParams.set('telao', '1');
        url.searchParams.set('codigo', connectedCode);
        url.searchParams.delete('sala');
      } else if (!url.searchParams.has('telao')) {
        url.searchParams.set('telao', '1');
      }
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}`);
    } catch {}
  }, [connectedCode]);

  // Warn before accidental browser tab close/refresh while Telão is live or in fixed standby
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const isProtectedLive =
      serialConnected ||
      Boolean(
        roomState &&
          (connectionStatus === 'connected' ||
            connectionStatus === 'reconnecting' ||
            isFixedMode)
      ) ||
      isFixedMode;
    if (!isProtectedLive) return undefined;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [serialConnected, roomState, connectionStatus, isFixedMode]);

  // Respond cleanly when hardware/browser Back triggers while Telão is open
  useEffect(() => {
    if (!exitConfirmNonce) return;
    const isActiveProjectionOrFixed =
      serialConnected ||
      Boolean(
        roomState &&
          (connectionStatus === 'connected' || connectionStatus === 'reconnecting')
      ) ||
      isFixedMode;

    const decision = resolveReceiverBackAction({
      isActiveProjectionOrFixed,
      isExitConfirmAlreadyOpen: isExitPromptOpen,
    });
    if (decision.type === 'prompt-confirm') {
      setIsExitPromptOpen(true);
    } else {
      onExitReceiverMode();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exitConfirmNonce]);

  useEffect(() => {
    const audioEl = audioRef.current;
    const audioState = roomState?.audioState;
    if (!audioEl) return;

    if (!audioState || !audioState.url) {
      audioEl.pause();
      if (loadedAudioUrlRef.current) {
        loadedAudioUrlRef.current = '';
        audioEl.removeAttribute('src');
        audioEl.load();
      }
      setAudioUnlockNeeded(false);
      return;
    }

    if (loadedAudioUrlRef.current !== audioState.url) {
      loadedAudioUrlRef.current = audioState.url;
      audioEl.src = audioState.url;
      audioEl.load();
    }

    audioEl.loop = Boolean(audioState.loop);
    audioEl.volume = clampAudioVolume(audioState.volume);

    if (audioState.isPlaying) {
      if (audioEl.ended && !audioEl.loop) {
        audioEl.currentTime = 0;
      }
      const playPromise = audioEl.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => setAudioUnlockNeeded(false))
          .catch(() => setAudioUnlockNeeded(true));
      } else {
        setAudioUnlockNeeded(false);
      }
    } else {
      audioEl.pause();
      setAudioUnlockNeeded(false);
    }
  }, [
    roomState?.audioState?.url,
    roomState?.audioState?.isPlaying,
    roomState?.audioState?.volume,
    roomState?.audioState?.loop,
    roomState?.audioState?.commandSeq,
  ]);

  const handleStartBluetoothSerial = async () => {
    if (!hasWebSerial) {
      setSerialError(
        'Porta Serial Bluetooth (Web Serial) requer Chrome ou Edge no computador via HTTPS.'
      );
      return;
    }

    setSerialError(null);
    try {
      const serialApi = (
        navigator as unknown as {
          serial: { requestPort: () => Promise<SerialPortLike> };
        }
      ).serial;
      const port = await serialApi.requestPort();
      await port.open({ baudRate: 115200 });
      serialPortRef.current = port;
      setSerialConnected(true);

      if (!port.readable) {
        throw new Error('Porta Bluetooth selecionada não permite leitura.');
      }

      const reader = port.readable.getReader();
      serialReaderRef.current = reader;
      const assembler = new BleFrameAssembler();
      const textDecoder = new TextDecoder();
      let lineBuffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;

        // Support both binary BLE frame chunks (magic 0x49) and newline JSON over Bluetooth SPP
        const assembled = assembler.pushChunk(value);
        if (assembled) {
          setSerialSlide(assembled);
          continue;
        }

        lineBuffer += textDecoder.decode(value, { stream: true });
        const lines = lineBuffer.split('\n');
        lineBuffer = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('{')) continue;
          try {
            const parsed = JSON.parse(trimmed) as BluetoothSlidePayload;
            if (parsed && parsed.v === 1) {
              setSerialSlide(parsed);
            }
          } catch {}
        }
      }
    } catch (err: unknown) {
      const errObj = err as { name?: string; message?: string };
      if (errObj?.name !== 'NotFoundError') {
        setSerialError(
          errObj?.message || 'Não foi possível abrir a porta Bluetooth selecionada.'
        );
      }
      setSerialConnected(false);
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      setIsFullscreen(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    connectWithCode(inputCode);
  };

  // Connected via Bluetooth Serial COM Port
  if (serialConnected) {
    const activeTopics = serialSlide
      ? [
          {
            id: 'bt-live',
            order: serialSlide.topicIndex + 1,
            title: serialSlide.headline,
            slideHeadline: serialSlide.headline,
            scriptureReference: serialSlide.reference,
            scriptureText: serialSlide.text,
            fontScale: serialSlide.fontScale,
            targetMinutes: 5,
            notes: [],
          },
        ]
      : [];

    return (
      <div className="relative h-screen w-screen overflow-hidden bg-black text-white select-none group">
        <SlideCanvas
          sermonTitle={serialSlide?.sermonTitle || 'Receptor Bluetooth YESHUA'}
          mainPassage={serialSlide?.reference || ''}
          topics={activeTopics}
          currentTopicIndex={0}
          isBlackout={serialSlide?.blackout ?? false}
          slideTheme={serialSlide?.theme ?? 'noir'}
          customVerseSlide={serialSlide?.customVerse ?? null}
          fullscreenLayout
        />

        <div className="fixed top-2.5 right-2.5 sm:top-3 sm:right-3 z-40 flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/40 hover:bg-slate-950/85 px-2.5 py-1.5 backdrop-blur-md shadow-lg opacity-30 hover:opacity-100 focus-within:opacity-100 transition-all duration-300 whitespace-nowrap">
          <div className="flex items-center gap-1.5 pr-2 border-r border-white/10 text-[11px] font-mono text-sky-400">
            <BluetoothConnected className="w-3.5 h-3.5" />
            <span>Bluetooth</span>
          </div>

          <button
            onClick={toggleFullscreen}
            className="flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:text-white transition-colors"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{isFullscreen ? 'Sair' : 'Tela Cheia'}</span>
          </button>

          <button
            onClick={stopSerialReceiver}
            className="rounded-lg border border-amber-500/30 bg-amber-500/15 hover:bg-amber-500/25 px-2 py-1 text-[11px] font-semibold text-amber-300 transition-colors"
          >
            Desconectar
          </button>
        </div>
      </div>
    );
  }

  // Connected Live Telão Screen via WebSocket / Code (Internet, Wi-Fi, or Bluetooth PAN)
  if (roomState && (connectionStatus === 'connected' || connectionStatus === 'reconnecting')) {
    return (
      <div className="relative h-screen w-screen overflow-hidden bg-black text-white select-none group">
        <SlideCanvas
          sermonTitle={roomState.sermonTitle}
          mainPassage={roomState.mainPassage}
          topics={roomState.topics}
          currentTopicIndex={roomState.currentTopicIndex}
          isBlackout={roomState.isBlackout}
          slideTheme={roomState.slideTheme}
          aspectRatio={roomState.presentationAspect || '16:9'}
          respectSlideTheme
          customVerseSlide={roomState.customVerseSlide}
          fullscreenLayout
        />

        <audio
          ref={audioRef}
          className="hidden"
          preload="auto"
          data-testid="telao-audio-element"
        />

        {/* Subtle Floating Operator Bar (positioned in top-right corner, discreet & translucent for transmission) */}
        <div
          className={`fixed top-2.5 right-2.5 sm:top-3 sm:right-3 z-40 flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/40 hover:bg-slate-950/85 px-2.5 py-1.5 backdrop-blur-md shadow-lg transition-all duration-300 whitespace-nowrap ${
            isFullscreen
              ? 'opacity-0 hover:opacity-100 focus-within:opacity-100'
              : 'opacity-30 hover:opacity-100 focus-within:opacity-100'
          }`}
        >
          <div className="flex items-center gap-1.5 pr-2 border-r border-white/10 text-[11px] font-mono">
            {connectionStatus === 'connected' ? (
              <Wifi className="w-3 h-3 text-emerald-400" />
            ) : (
              <Loader2 className="w-3 h-3 animate-spin text-amber-400" />
            )}
            <span className="text-slate-300/90">
              {connectionStatus === 'connected'
                ? isFixedMode
                  ? 'Telão Fixo da Igreja'
                  : `Sala ${connectedCode}`
                : 'Reconectando...'}
            </span>
            {roomState.audioState?.isPlaying && (
              <span
                title={`Tocando MP3: ${roomState.audioState.fileName}`}
                className="inline-flex items-center text-emerald-400"
              >
                <Music className="w-3 h-3" />
              </span>
            )}
          </div>

          {audioUnlockNeeded && roomState.audioState?.isPlaying && (
            <button
              type="button"
              data-testid="telao-unlock-audio-btn"
              onClick={() => {
                const el = audioRef.current;
                if (!el) return;
                el.play()
                  .then(() => setAudioUnlockNeeded(false))
                  .catch(() => setAudioUnlockNeeded(true));
              }}
              className="flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/25 hover:bg-amber-500/40 px-2 py-1 text-[11px] font-bold text-amber-200 transition-colors"
            >
              <Volume2 className="w-3 h-3" />
              <span>Liberar Áudio</span>
            </button>
          )}

          <button
            onClick={toggleFullscreen}
            className="flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:text-white transition-colors"
            title="Alternar Tela Cheia no Projetor"
          >
            {isFullscreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
            <span>{isFullscreen ? 'Sair Tela Cheia' : 'Tela Cheia'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined' && connectedCode) {
                const shareUrl = buildReceiverLink(window.location.origin, connectedCode);
                navigator.clipboard?.writeText(shareUrl);
                setCopiedLink(true);
                setTimeout(() => setCopiedLink(false), 2000);
              }
            }}
            className="flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:text-white transition-colors"
            title="Copiar link compartilhado desta sala"
          >
            {copiedLink ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            <span>{copiedLink ? 'Copiado' : 'Copiar Link'}</span>
          </button>

          <button
            onClick={disconnectDisplay}
            data-testid="receiver-switch-pairing"
            className="flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/15 hover:bg-amber-500/25 px-2 py-1 text-[11px] font-semibold text-amber-300 transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Parear Celular / Tablet</span>
          </button>

          <button
            onClick={() => setIsExitPromptOpen(true)}
            data-testid="receiver-live-exit-btn"
            className="rounded-lg px-2 py-1 text-[11px] text-slate-400 hover:text-white transition-colors"
          >
            Sair
          </button>
        </div>

        {/* Warning indicator if tablet controller temporarily went offline */}
        {!roomState.controllerOnline && (
          <div className="fixed bottom-4 left-4 z-30 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-slate-950/85 px-3 py-1.5 text-[11px] font-mono text-amber-300">
            <WifiOff className="w-3.5 h-3.5" />
            <span>Aguardando reconexão do tablet...</span>
          </div>
        )}

        {isExitPromptOpen && (
          <div
            role="dialog"
            aria-modal="true"
            data-testid="receiver-exit-confirm-dialog"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          >
            <div className="max-w-sm w-full rounded-2xl border border-amber-500/40 bg-[#0E131E] p-6 text-center shadow-2xl space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-400">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-lg font-bold text-white">
                  Proteção de Telão ao Vivo
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  O botão voltar foi pressionado. Deseja manter a projeção no ar ou sair do Telão?
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="button"
                  data-testid="receiver-stay-btn"
                  onClick={() => setIsExitPromptOpen(false)}
                  className="flex-1 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2.5 text-xs font-bold text-slate-950 transition-colors cursor-pointer"
                >
                  Manter no Telão
                </button>
                <button
                  type="button"
                  data-testid="receiver-confirm-exit-btn"
                  onClick={() => {
                    setIsExitPromptOpen(false);
                    onExitReceiverMode();
                  }}
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
                >
                  Sair do Telão
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Fixed Local Church Standby Screen (waiting calmly before the pastor opens the sermon)
  if (isFixedMode && (connectionStatus === 'waiting' || connectionStatus === 'connecting')) {
    const waitingBg =
      roomState?.waitingBackgroundUrl ||
      (() => {
        try {
          return localStorage.getItem('ide_app_waiting_photo_url') || '';
        } catch {
          return '';
        }
      })();

    return (
      <div
        data-testid="fixed-church-waiting-screen"
        className="relative min-h-screen text-slate-100 flex flex-col justify-between p-4 sm:p-8 select-none overflow-hidden bg-[#070A10]"
        style={waitingBg ? { backgroundImage: `url(${waitingBg})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
      >
        {waitingBg && <div className="absolute inset-0 bg-black/75 backdrop-blur-[2px] z-0" />}

        <div className="relative z-10 flex items-center justify-between max-w-4xl w-full mx-auto">
          <button
            type="button"
            onClick={() => setIsExitPromptOpen(true)}
            data-testid="receiver-fixed-exit-btn"
            className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar ao App Principal</span>
          </button>

          <span className="font-mono text-xs uppercase tracking-wider text-amber-400">
            YESHUA · Telão Fixo da Igreja Local
          </span>
        </div>

        <div className="relative z-10 my-auto max-w-xl w-full mx-auto rounded-3xl border border-amber-500/30 bg-[#0E131E]/90 backdrop-blur-md p-8 sm:p-10 shadow-2xl text-center space-y-6">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-400">
            <Tv className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-1 text-xs font-semibold text-emerald-300">
              <Wifi className="w-3.5 h-3.5 animate-pulse" />
              <span>Link Permanente Conectado · Sem Código</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white pt-1">
              Aguardando o Pregador Iniciar
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Deixe esta página salva nos favoritos do computador ou Smart TV da igreja. Assim que você abrir a apresentação no celular ou tablet, os slides aparecerão aqui automaticamente.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-5 py-2.5 text-xs font-bold text-slate-950 transition-colors"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              <span>{isFullscreen ? 'Sair da Tela Cheia' : 'Deixar em Tela Cheia'}</span>
            </button>

            <button
              type="button"
              onClick={disconnectDisplay}
              data-testid="fixed-switch-to-guest-code"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-300 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Usar código de 6 dígitos</span>
            </button>
          </div>
        </div>

        <div className="relative z-10 text-center text-xs font-mono text-slate-400">
          Canal Fixo Ativo: {connectedCode}
        </div>

        {isExitPromptOpen && (
          <div
            role="dialog"
            aria-modal="true"
            data-testid="receiver-exit-confirm-dialog"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          >
            <div className="max-w-sm w-full rounded-2xl border border-amber-500/40 bg-[#0E131E] p-6 text-center shadow-2xl space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-400">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-lg font-bold text-white">
                  Sair do Telão Fixo?
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Esta tela está pronta para receber seus slides automaticamente. Deseja realmente sair do Telão Fixo?
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="button"
                  data-testid="receiver-stay-btn"
                  onClick={() => setIsExitPromptOpen(false)}
                  className="flex-1 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2.5 text-xs font-bold text-slate-950 transition-colors cursor-pointer"
                >
                  Manter Telão Ativo
                </button>
                <button
                  type="button"
                  data-testid="receiver-confirm-exit-btn"
                  onClick={() => {
                    setIsExitPromptOpen(false);
                    onExitReceiverMode();
                  }}
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
                >
                  Sair
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Pairing Entry Screen (PC / Projector Operator opens link and types the 6-digit code OR uses Bluetooth)
  return (
    <div className="min-h-screen bg-[#070A10] text-slate-100 flex flex-col justify-between p-4 sm:p-8">
      <div className="flex items-center justify-between max-w-4xl w-full mx-auto">
        <button
          onClick={onExitReceiverMode}
          className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Voltar ao App Principal</span>
        </button>

        <span className="font-mono text-xs uppercase tracking-wider text-amber-400">
          YESHUA · Receptor de Telão
        </span>
      </div>

      <div className="my-auto max-w-lg w-full mx-auto rounded-3xl border border-slate-800 bg-[#0E131E] p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
            {entryMode === 'bluetooth' ? <Bluetooth className="w-7 h-7 text-sky-400" /> : <Tv className="w-7 h-7" />}
          </div>
          <h1 className="font-display text-2xl font-extrabold text-white">
            Parear Telão com Celular ou Tablet
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
            Digite o código de 6 dígitos exibido no Celular ou Tablet do pregador (Internet, Wi-Fi ou Bluetooth PAN) ou receba pacotes via Bluetooth Serial.
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-900 p-1 border border-slate-800 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setEntryMode('code')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition-colors ${
              entryMode === 'code'
                ? 'bg-amber-500 text-slate-950 font-bold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            <span>Código (Celular / Tablet)</span>
          </button>
          <button
            type="button"
            onClick={() => setEntryMode('bluetooth')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition-colors ${
              entryMode === 'bluetooth'
                ? 'bg-sky-500 text-slate-950 font-bold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Bluetooth className="w-3.5 h-3.5" />
            <span>Via Bluetooth</span>
          </button>
        </div>

        {entryMode === 'code' ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="pairing-code-input"
                className="block text-xs font-mono uppercase tracking-wider text-slate-400 mb-2 text-center"
              >
                Código do Celular ou Tablet (6 dígitos)
              </label>
              <input
                id="pairing-code-input"
                type="text"
                inputMode="numeric"
                autoFocus
                maxLength={10}
                value={inputCode}
                onChange={(e) => setInputCode(e.target.value)}
                placeholder="000000"
                className="w-full rounded-2xl border border-slate-700 bg-slate-950 px-4 py-4 text-center font-mono text-3xl sm:text-4xl font-extrabold tracking-[0.25em] text-amber-400 placeholder-slate-700 focus:border-amber-400 focus:outline-none"
              />
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>{errorMessage}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={connectionStatus === 'connecting' || inputCode.length < 6}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 px-6 py-3.5 text-sm font-bold text-slate-950 hover:brightness-110 disabled:opacity-40 transition-all shadow-lg shadow-amber-500/20"
            >
              {connectionStatus === 'connecting' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Pareando com Celular/Tablet...</span>
                </>
              ) : (
                <>
                  <MonitorPlay className="w-4 h-4" />
                  <span>Parear e Projetar Slides</span>
                </>
              )}
            </button>
          </form>
        ) : (
          <div className="space-y-4 text-xs">
            <div className="rounded-2xl border border-sky-500/30 bg-sky-500/5 p-4 space-y-2">
              <p className="font-semibold text-sky-300">
                1. Bluetooth PAN / Ancoragem (Sem Wi-Fi)
              </p>
              <p className="text-slate-300 leading-relaxed">
                Pareie o Tablet e o PC nas configurações Bluetooth do sistema com compartilhamento de rede Bluetooth ativado, e volte na aba <strong>Código</strong> para conectar com os 6 dígitos mesmo sem roteador.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
              <div>
                <p className="font-semibold text-white">
                  2. Receptor Bluetooth Serial (Porta COM)
                </p>
                <p className="text-slate-400 mt-1 leading-relaxed">
                  Para módulos Bluetooth SPP pareados no Windows/macOS ou ponte local, selecione a porta Bluetooth COM abaixo:
                </p>
              </div>

              {serialError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-300">
                  {serialError}
                </div>
              )}

              <button
                type="button"
                onClick={handleStartBluetoothSerial}
                disabled={!hasWebSerial}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-3 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-40 transition-colors"
              >
                <Usb className="w-4 h-4" />
                <span>
                  {hasWebSerial
                    ? 'Selecionar Porta Bluetooth (COM)'
                    : 'Web Serial disponível no Chrome/Edge Desktop'}
                </span>
              </button>

              <div className="border-t border-slate-800 pt-2.5 text-[10.5px] font-mono text-slate-400 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                  <span className="text-slate-500">BLE Service:</span>
                  <code className="text-slate-300 select-all">{IDE_BT_SERVICE_UUID}</code>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                  <span className="text-slate-500">Slide Char:</span>
                  <code className="text-slate-300 select-all">{IDE_BT_SLIDE_CHAR_UUID}</code>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="border-t border-slate-800/80 pt-4 text-center text-[11px] text-slate-400 space-y-1">
          <p>
            Link público sem login: qualquer e-mail, navegador ou aparelho abre com o código de 6 dígitos ou via Bluetooth.
          </p>
          <p className="text-slate-500">
            Suas mensagens ficam salvas somente no aparelho atual; use Exportar / Importar Backup (.json) em Ajustes para fazer cópia de segurança.
          </p>
        </div>
      </div>

      <div className="text-center text-xs font-mono text-slate-500">
        YESHUA · Telão ao Vivo (Link Público com Código, Rede Local e Bluetooth)
      </div>
    </div>
  );
};
