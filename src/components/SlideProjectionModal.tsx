import React, { useState } from 'react';
import {
  X,
  Tv,
  Maximize2,
  Minimize2,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Eye,
  Palette,
  Copy,
  Check,
  RefreshCw,
  Wifi,
  Link as LinkIcon,
  ExternalLink,
  Bluetooth,
  BluetoothConnected,
  Download,
  Minus,
  Plus,
  Music,
  Play,
  Pause,
  Volume2,
  Repeat,
} from 'lucide-react';
import {
  CustomVerseSlide,
  ProjectionAudioState,
  Sermon,
  SlideTheme,
  VersesPerTelaoScreen,
} from '../types';
import { BluetoothStatus } from '../utils/bluetoothClient';
import { clampSlideFontScale } from '../utils/versePagination';
import { clampAudioVolume, formatAudioVolumePercent } from '../utils/audioSync';
import { SlideCanvas } from './SlideCanvas';

interface SlideProjectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  sermon: Sermon;
  currentTopicIndex: number;
  onSelectTopicIndex: (index: number) => void;
  pairingCode: string;
  connectedDisplays: number;
  isSocketConnected: boolean;
  isHttpFallbackActive?: boolean;
  cloudRelayActive?: boolean;
  cloudRelayError?: string | null;
  receiverBaseUrl: string;
  receiverDirectUrl: string;
  publicReceiverDirectUrl?: string;
  fixedChurchCode?: string;
  fixedChurchReceiverUrl?: string;
  publicFixedChurchReceiverUrl?: string;
  isDevHost?: boolean;
  publicUrlReachable?: boolean | null;
  onDownloadStandaloneHtml?: (mode?: 'temporary' | 'fixed') => void;
  onRetryCloudSync?: () => void;
  onRegenerateCode: () => void;
  isBlackout: boolean;
  onToggleBlackout: () => void;
  slideTheme: SlideTheme;
  onChangeSlideTheme: (theme: SlideTheme) => void;
  customVerseSlide: CustomVerseSlide | null;
  onClearCustomVerseSlide: () => void;
  btSupported?: boolean;
  btStatus?: BluetoothStatus;
  btDeviceName?: string | null;
  onConnectBluetooth?: () => void;
  onDisconnectBluetooth?: () => void;
  versesPerScreen?: VersesPerTelaoScreen;
  activeFontScale?: number;
  onAdjustActiveFontScale?: (delta: number) => void;
  onOpenSlideStyleModal?: () => void;
  audioState?: ProjectionAudioState | null;
  onToggleAudioPlay?: () => void;
  onAdjustAudioVolume?: (delta: number) => void;
  onSetAudioVolume?: (volume: number) => void;
  onToggleAudioLoop?: () => void;
  onQuickUploadAudio?: (file: File) => void;
}

export const SlideProjectionModal: React.FC<SlideProjectionModalProps> = ({
  isOpen,
  onClose,
  sermon,
  currentTopicIndex,
  onSelectTopicIndex,
  pairingCode,
  connectedDisplays,
  isSocketConnected,
  isHttpFallbackActive = false,
  cloudRelayActive = false,
  cloudRelayError = null,
  receiverBaseUrl,
  receiverDirectUrl,
  publicReceiverDirectUrl,
  fixedChurchCode,
  fixedChurchReceiverUrl,
  publicFixedChurchReceiverUrl,
  isDevHost = false,
  publicUrlReachable = true,
  onDownloadStandaloneHtml,
  onRetryCloudSync,
  onRegenerateCode,
  isBlackout,
  onToggleBlackout,
  slideTheme,
  onChangeSlideTheme,
  customVerseSlide,
  onClearCustomVerseSlide,
  btSupported = false,
  btStatus = 'idle',
  btDeviceName = null,
  onConnectBluetooth,
  onDisconnectBluetooth,
  versesPerScreen = 2,
  activeFontScale,
  onAdjustActiveFontScale,
  onOpenSlideStyleModal,
  audioState = null,
  onToggleAudioPlay,
  onAdjustAudioVolume,
  onSetAudioVolume,
  onToggleAudioLoop,
  onQuickUploadAudio,
}) => {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copiedItem, setCopiedItem] = useState<'code' | 'link' | 'direct' | 'fixed' | null>(null);

  if (!isOpen) return null;

  const sharedRoomLink = publicReceiverDirectUrl || receiverDirectUrl || receiverBaseUrl;
  const fixedChurchLink = publicFixedChurchReceiverUrl || fixedChurchReceiverUrl || '';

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

  const handleCopy = (type: 'code' | 'link' | 'direct' | 'fixed', value: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedItem(type);
    setTimeout(() => setCopiedItem(null), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="projection-title"
    >
      <div className="flex h-full w-full max-w-6xl flex-col rounded-2xl border border-slate-800 bg-[#0B0F17] shadow-2xl overflow-hidden">
        {/* Top Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 bg-slate-900/80 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Tv className="w-4 h-4" />
            </div>
            <div>
              <h2 id="projection-title" className="font-display text-sm font-bold text-white">
                Telão Público Compartilhado · Projeção ao Vivo
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span>Código da Sala:</span>
                <button
                  onClick={() => pairingCode && handleCopy('code', pairingCode)}
                  className="inline-flex items-center gap-1.5 font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/30 hover:bg-amber-500/20 transition-colors"
                  title="Copiar código"
                >
                  <span>{pairingCode || '......'}</span>
                  {copiedItem === 'code' ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
                <span
                  className={`flex items-center gap-1 font-mono text-[11px] ${
                    connectedDisplays > 0 || cloudRelayActive
                      ? 'text-emerald-400'
                      : isSocketConnected || isHttpFallbackActive
                      ? 'text-amber-300'
                      : 'text-amber-400'
                  }`}
                >
                  <Wifi className="w-3 h-3" />
                  {connectedDisplays > 0
                    ? `${connectedDisplays} tela(s) conectada(s)`
                    : cloudRelayActive
                    ? 'Sala Pública Ativa · Qualquer Conta'
                    : isSocketConnected || isHttpFallbackActive
                    ? 'Sala Ativa (Rede Local)'
                    : 'Publicando sala...'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Theme switcher */}
            <div className="flex items-center gap-1 bg-slate-800 p-1 rounded-lg text-xs">
              <Palette className="w-3.5 h-3.5 text-slate-400 ml-1 mr-0.5" />
              {(['noir', 'gold', 'minimal', 'warm'] as const).map((thm) => (
                <button
                  key={thm}
                  onClick={() => onChangeSlideTheme(thm)}
                  className={`px-2 py-1 rounded capitalize transition-colors ${
                    slideTheme === thm
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {thm}
                </button>
              ))}
            </div>

            {onOpenSlideStyleModal && (
              <button
                type="button"
                onClick={onOpenSlideStyleModal}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 text-xs font-semibold text-amber-300 hover:border-amber-500/60 transition-colors"
                title="Trocar fundo do slide atual ou abrir banco de fundos"
              >
                <Palette className="w-3.5 h-3.5" />
                <span>Fundos</span>
              </button>
            )}

            {onAdjustActiveFontScale && (
              <div
                className="flex items-center gap-0.5 rounded-lg border border-slate-700 bg-slate-800 p-0.5 text-xs font-mono text-slate-200 tabular-nums"
                title="Aumentar ou diminuir texto no Telão"
              >
                <button
                  type="button"
                  onClick={() => onAdjustActiveFontScale(-0.05)}
                  className="px-2 py-1 rounded hover:bg-slate-700 text-slate-300"
                  aria-label="Diminuir texto no telão"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="px-1.5 text-[11px] font-bold text-amber-300">
                  {Math.round(clampSlideFontScale(activeFontScale ?? 1.0) * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => onAdjustActiveFontScale(0.05)}
                  className="px-2 py-1 rounded hover:bg-slate-700 text-slate-300"
                  aria-label="Aumentar texto no telão"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {customVerseSlide && (
              <button
                onClick={onClearCustomVerseSlide}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 transition-colors"
              >
                <span>Voltar aos Tópicos</span>
              </button>
            )}

            {/* Blackout button */}
            <button
              onClick={onToggleBlackout}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                isBlackout
                  ? 'bg-red-500/20 border-red-500 text-red-300'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
              }`}
              title="Escurecer tela para oração/ministração"
            >
              {isBlackout ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{isBlackout ? 'Restaurar Slide' : 'Blackout'}</span>
            </button>

            {/* Fullscreen */}
            <button
              onClick={toggleFullscreen}
              className="p-2 rounded-lg border border-slate-700 bg-slate-800 text-slate-300 hover:text-white transition-colors"
              title="Tela Cheia do Telão"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>

            {/* Close */}
            <button
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
              aria-label="Fechar janela de projeção"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Center: The 16:9 Canvas Telão Screen */}
        <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6 bg-[#06080D] overflow-y-auto gap-4">
          <SlideCanvas
            sermonTitle={sermon.title}
            mainPassage={sermon.mainPassage}
            topics={sermon.topics}
            currentTopicIndex={currentTopicIndex}
            isBlackout={isBlackout}
            slideTheme={slideTheme}
            aspectRatio={sermon.presentationAspect || '16:9'}
            respectSlideTheme
            customVerseSlide={customVerseSlide}
            versesPerScreen={versesPerScreen}
          />

          <div
            data-testid="modal-audio-control-bar"
            className="w-full max-w-4xl rounded-xl border border-slate-800 bg-slate-900/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            {audioState && onToggleAudioPlay ? (
              <>
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={onToggleAudioPlay}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition-colors ${
                      audioState.isPlaying
                        ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                        : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                    }`}
                  >
                    {audioState.isPlaying ? (
                      <Pause className="w-3.5 h-3.5 fill-current" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-current" />
                    )}
                    <span>{audioState.isPlaying ? 'Pausar MP3 no Telão' : 'Tocar MP3 no Telão'}</span>
                  </button>
                  <div className="flex items-center gap-1.5 min-w-0 text-slate-200">
                    <Music className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="font-semibold truncate max-w-[180px]">{audioState.fileName}</span>
                    <span className="text-[11px] text-slate-400 hidden sm:inline">
                      · Mantém o slide atual
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {onToggleAudioLoop && (
                    <button
                      type="button"
                      onClick={onToggleAudioLoop}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        audioState.loop
                          ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                          : 'border-slate-700 bg-slate-800 text-slate-300'
                      }`}
                    >
                      <Repeat className="w-3 h-3" />
                      <span>{audioState.loop ? 'Plano de fundo' : 'Tocar 1x'}</span>
                    </button>
                  )}

                  {onAdjustAudioVolume && onSetAudioVolume && (
                    <div className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-slate-200">
                      <Volume2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <button
                        type="button"
                        onClick={() => onAdjustAudioVolume(-0.1)}
                        className="p-0.5 rounded hover:bg-slate-700"
                        aria-label="Diminuir volume no Telão"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        aria-label="Volume do MP3 no Telão"
                        value={Math.round(clampAudioVolume(audioState.volume) * 100)}
                        onChange={(e) => onSetAudioVolume(Number(e.target.value) / 100)}
                        className="w-20 accent-amber-400 cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => onAdjustAudioVolume(0.1)}
                        className="p-0.5 rounded hover:bg-slate-700"
                        aria-label="Aumentar volume no Telão"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <span className="font-mono text-[11px] font-bold text-amber-300 min-w-[34px] text-right tabular-nums">
                        {formatAudioVolumePercent(audioState.volume)}
                      </span>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 w-full">
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 px-3.5 py-1.5 text-xs font-bold cursor-pointer transition-colors">
                    <Music className="w-3.5 h-3.5" />
                    <span>Selecionar MP3 para o Telão</span>
                    <input
                      type="file"
                      accept="audio/mpeg,audio/mp3,audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f && onQuickUploadAudio) onQuickUploadAudio(f);
                      }}
                    />
                  </label>
                  <span className="text-slate-400 text-[11px]">
                    · Toca no telão a qualquer momento mantendo o último slide (fundo/som)
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Public Shared Room Link Strip below preview */}
          <div className="w-full max-w-4xl rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-2.5 flex flex-col gap-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <LinkIcon className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="text-slate-400 shrink-0">Link Compartilhado da Sala:</span>
                <code className="font-mono text-amber-300 truncate max-w-[240px] sm:max-w-sm">
                  {sharedRoomLink}
                </code>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => handleCopy('direct', sharedRoomLink)}
                  className="flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-amber-400 transition-colors"
                >
                  {copiedItem === 'direct' ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedItem === 'direct' ? 'Link Copiado!' : 'Copiar Link da Sala'}</span>
                </button>

                <a
                  href={receiverDirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-amber-300 hover:bg-amber-500/20 transition-colors"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Abrir Sala</span>
                </a>

                {onDownloadStandaloneHtml && (
                  <button
                    type="button"
                    onClick={() => onDownloadStandaloneHtml('temporary')}
                    className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-300 hover:bg-emerald-500/25 transition-colors"
                    title="Arquivo único HTML que abre direto na apresentação em qualquer computador sem conta Google"
                  >
                    <Download className="w-3 h-3" />
                    <span>Telão (.html)</span>
                  </button>
                )}

                {onConnectBluetooth && (
                  <button
                    onClick={() =>
                      btStatus === 'connected' ? onDisconnectBluetooth?.() : onConnectBluetooth()
                    }
                    disabled={!btSupported || btStatus === 'scanning'}
                    className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 transition-colors ${
                      btStatus === 'connected'
                        ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                        : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-sky-300 disabled:opacity-40'
                    }`}
                    title={
                      btSupported
                        ? 'Parear receptor Bluetooth (BLE GATT)'
                        : 'Web Bluetooth requer Chrome/Edge via HTTPS'
                    }
                  >
                    {btStatus === 'connected' ? (
                      <BluetoothConnected className="w-3 h-3 text-sky-400" />
                    ) : (
                      <Bluetooth className="w-3 h-3 text-sky-400" />
                    )}
                    <span>
                      {btStatus === 'connected'
                        ? `BLE: ${btDeviceName || 'Conectado'}`
                        : btStatus === 'scanning'
                        ? 'Buscando BLE...'
                        : 'Bluetooth BLE'}
                    </span>
                  </button>
                )}

                <button
                  onClick={onRegenerateCode}
                  className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-300 hover:text-white transition-colors"
                  title="Gerar um novo código de 6 dígitos"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Novo Código</span>
                </button>
              </div>
            </div>

            {cloudRelayError && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rose-500/30 pt-2 text-[11px] text-rose-300">
                <span>{cloudRelayError}</span>
                {onRetryCloudSync && (
                  <button
                    type="button"
                    onClick={onRetryCloudSync}
                    className="rounded-md bg-rose-500/20 border border-rose-500/40 px-2.5 py-0.5 font-semibold text-rose-200 hover:bg-rose-500/30 transition-colors shrink-0"
                  >
                    Tentar Sala Novamente
                  </button>
                )}
              </div>
            )}

            {fixedChurchLink && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Tv className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-emerald-300 font-semibold shrink-0">
                    Link Fixo da Igreja Local (Sem Código):
                  </span>
                  <code className="font-mono text-slate-300 truncate max-w-[200px] sm:max-w-xs">
                    {fixedChurchLink}
                  </code>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleCopy('fixed', fixedChurchLink)}
                    className="flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-emerald-400 transition-colors"
                  >
                    {copiedItem === 'fixed' ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedItem === 'fixed' ? 'Fixo Copiado!' : 'Copiar Link Fixo'}</span>
                  </button>
                  {fixedChurchReceiverUrl && (
                    <a
                      href={fixedChurchReceiverUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Abrir Fixo</span>
                    </a>
                  )}
                  {onDownloadStandaloneHtml && fixedChurchCode && (
                    <button
                      type="button"
                      onClick={() => onDownloadStandaloneHtml('fixed')}
                      className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                      title="Baixar arquivo permanente para o computador da igreja local"
                    >
                      <Download className="w-3 h-3" />
                      <span>Fixo (.html)</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {isDevHost && publicUrlReachable === false && (
              <div className="border-t border-slate-800/80 pt-2 text-[11px] text-slate-400">
                Dica: no AI Studio, clique em <strong className="text-slate-200">Compartilhar / Share</strong> no topo caso o link público retorne 404 em outra conta, ou use <strong className="text-emerald-300">Telão (.html)</strong>.
              </div>
            )}
          </div>
        </div>

        {/* Bottom Navigation & Pairing Assistance */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 bg-slate-900/80 px-6 py-3.5">
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                if (customVerseSlide) onClearCustomVerseSlide();
                onSelectTopicIndex(Math.max(0, currentTopicIndex - 1));
              }}
              disabled={currentTopicIndex === 0}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 disabled:opacity-40 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Slide Anterior</span>
            </button>

            <span className="font-mono text-xs text-slate-400 px-2">
              Slide {currentTopicIndex + 1} / {sermon.topics.length}
            </span>

            <button
              onClick={() => {
                if (customVerseSlide) onClearCustomVerseSlide();
                onSelectTopicIndex(Math.min(sermon.topics.length - 1, currentTopicIndex + 1));
              }}
              disabled={currentTopicIndex === sermon.topics.length - 1}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 disabled:opacity-40 transition-colors"
            >
              <span>Próximo Slide</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-400">
            <span className="hidden sm:inline">
              Qualquer aparelho ou conta abre direto pelo link compartilhado ou pelo código {pairingCode || '...'}.
            </span>
            <button
              onClick={onClose}
              className="rounded-lg bg-amber-500 px-4 py-1.5 font-bold text-slate-950 hover:bg-amber-400 transition-colors"
            >
              Concluir
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
