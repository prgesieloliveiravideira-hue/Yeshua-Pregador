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
  Hash,
  Power,
  MoreHorizontal,
} from 'lucide-react';
import {
  CustomVerseSlide,
  ProjectionAudioState,
  Sermon,
  SlideTheme,
  VersesPerTelaoScreen,
} from '../types';
import type {
  FixedRoomOccupancyInfo,
  TransmissionTarget,
} from '../utils/projectionSessionRules';
import { BluetoothStatus } from '../utils/bluetoothClient';
import { clampSlideFontScale } from '../utils/versePagination';
import {
  MAX_MP3_TRACKS_PER_SERMON,
  clampAudioVolume,
  findAudioTrackIndex,
  formatAudioVolumePercent,
  getSermonAudioTracks,
} from '../utils/audioSync';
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
  onOpenSlideFullscreen?: () => void;
  audioState?: ProjectionAudioState | null;
  onToggleAudioPlay?: (trackIndex?: number) => void;
  onAdjustAudioVolume?: (delta: number) => void;
  onSetAudioVolume?: (volume: number) => void;
  onToggleAudioLoop?: () => void;
  onQuickUploadAudio?: (file: File) => void;
  transmissionTarget?: TransmissionTarget;
  fixedRoomOccupancy?: FixedRoomOccupancyInfo;
  onStartFixedTransmission?: () => void;
  onStartCodeTransmission?: () => void;
  onStopTransmission?: () => void;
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
  onOpenSlideFullscreen,
  audioState = null,
  onToggleAudioPlay,
  onAdjustAudioVolume,
  onSetAudioVolume,
  onToggleAudioLoop,
  onQuickUploadAudio,
  transmissionTarget = 'none',
  fixedRoomOccupancy,
  onStartFixedTransmission,
  onStartCodeTransmission,
  onStopTransmission,
}) => {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copiedItem, setCopiedItem] = useState<'code' | 'link' | 'direct' | 'fixed' | null>(null);
  const [showMoreOptions, setShowMoreOptions] = useState(false);

  if (!isOpen) return null;

  const sharedRoomLink = publicReceiverDirectUrl || receiverDirectUrl || receiverBaseUrl;
  const fixedChurchLink = publicFixedChurchReceiverUrl || fixedChurchReceiverUrl || '';
  const isLiveConnected = connectedDisplays > 0 || cloudRelayActive || isSocketConnected || isHttpFallbackActive;
  const sermonAudioTracks = getSermonAudioTracks(sermon);
  const activeAudioTrackIndex = findAudioTrackIndex(sermonAudioTracks, audioState?.url);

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
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 bg-slate-900/80 px-5 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Tv className="w-4 h-4" />
            </div>
            <div>
              <h2 id="projection-title" className="font-display text-sm font-bold text-white">
                Projeção ao Vivo
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                {transmissionTarget === 'code' && pairingCode ? (
                  <>
                    <button
                      type="button"
                      data-testid="modal-discreet-code"
                      onClick={() => handleCopy('code', pairingCode)}
                      className="inline-flex items-center gap-1.5 font-mono font-bold text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/30 hover:bg-amber-500/20 transition-colors"
                      title="Copiar código desta apresentação"
                    >
                      <span>Cód. {pairingCode}</span>
                      {copiedItem === 'code' ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                    <span
                      className={`flex items-center gap-1 font-mono text-[11px] ${
                        isLiveConnected ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      <Wifi className="w-3 h-3" />
                      {connectedDisplays > 0
                        ? `${connectedDisplays} tela(s)`
                        : cloudRelayActive
                        ? 'Ativa'
                        : isSocketConnected || isHttpFallbackActive
                        ? 'Local'
                        : 'Conectando...'}
                    </span>
                  </>
                ) : transmissionTarget === 'fixed' ? (
                  <span
                    data-testid="modal-fixed-badge"
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-400"
                  >
                    <Wifi className="w-3 h-3" />
                    <span>
                      Telão Fixo{connectedDisplays > 0 ? ` · ${connectedDisplays} tela(s)` : ' ativo'}
                    </span>
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-400">
                    Escolha abaixo para transmitir
                  </span>
                )}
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

            {/* Fullscreen current slide */}
            <button
              type="button"
              data-testid="modal-slide-fullscreen-btn"
              onClick={onOpenSlideFullscreen || toggleFullscreen}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 transition-colors"
              title="Abrir slide atual em tela cheia"
              aria-label="Abrir slide atual em tela cheia"
            >
              {isFullscreen && !onOpenSlideFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">Tela cheia</span>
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
            className="w-full max-w-4xl rounded-xl border border-slate-800 bg-slate-900/90 px-4 py-2.5 space-y-2.5 text-xs"
          >
            {audioState && onToggleAudioPlay ? (
              <>
                {sermonAudioTracks.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-slate-800">
                    {sermonAudioTracks.map((track, idx) => {
                      const isSelected = idx === activeAudioTrackIndex;
                      const isThisPlaying = isSelected && audioState.isPlaying;
                      return (
                        <button
                          key={`${track.id || track.url}-${idx}`}
                          type="button"
                          data-testid={`modal-audio-slot-${idx}`}
                          onClick={() => onToggleAudioPlay(idx)}
                          title={track.fileName}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors max-w-[200px] ${
                            isThisPlaying
                              ? 'border-emerald-500 bg-emerald-600 text-white'
                              : isSelected
                              ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                              : 'border-slate-700 bg-slate-800 text-slate-300 hover:border-amber-400/50'
                          }`}
                        >
                          {isThisPlaying ? (
                            <Pause className="w-3 h-3 fill-current shrink-0" />
                          ) : (
                            <Play className="w-3 h-3 fill-current shrink-0" />
                          )}
                          <span className="truncate">
                            Opção {idx + 1}: {track.fileName}
                          </span>
                        </button>
                      );
                    })}
                    {onQuickUploadAudio && sermonAudioTracks.length < MAX_MP3_TRACKS_PER_SERMON && (
                      <label className="inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-600 hover:border-amber-400 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:text-amber-300 cursor-pointer transition-colors">
                        <Plus className="w-3 h-3" />
                        <span>+ MP3 ({sermonAudioTracks.length}/{MAX_MP3_TRACKS_PER_SERMON})</span>
                        <input
                          type="file"
                          accept="audio/mpeg,audio/mp3,audio/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) onQuickUploadAudio(f);
                          }}
                        />
                      </label>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => onToggleAudioPlay()}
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
                        · 1 MP3 por vez
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onQuickUploadAudio &&
                      sermonAudioTracks.length === 1 &&
                      sermonAudioTracks.length < MAX_MP3_TRACKS_PER_SERMON && (
                        <label className="inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-600 hover:border-amber-400 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:text-amber-300 cursor-pointer transition-colors">
                          <Plus className="w-3 h-3" />
                          <span>+ MP3 (1/{MAX_MP3_TRACKS_PER_SERMON})</span>
                          <input
                            type="file"
                            accept="audio/mpeg,audio/mp3,audio/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              if (f) onQuickUploadAudio(f);
                            }}
                          />
                        </label>
                      )}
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

          {/* Single, Clean Active-Mode Strip below preview */}
          <div className="w-full max-w-4xl rounded-xl border border-slate-800 bg-slate-900/75 px-4 py-2.5 flex flex-col gap-2.5 text-xs">
            {transmissionTarget === 'none' ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <span className="text-slate-300">
                  {fixedRoomOccupancy?.occupiedByOtherDevice
                    ? 'Telão Fixo em uso em outro aparelho. Assuma aqui ou gere um código:'
                    : 'Nenhuma transmissão ativa no momento. Escolha como projetar:'}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {onStartFixedTransmission && (
                    <button
                      type="button"
                      onClick={onStartFixedTransmission}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold text-white transition-colors ${
                        fixedRoomOccupancy?.occupiedByOtherDevice
                          ? 'bg-amber-600 hover:bg-amber-500'
                          : 'bg-emerald-600 hover:bg-emerald-500'
                      }`}
                    >
                      <Tv className="w-3.5 h-3.5" />
                      <span>
                        {fixedRoomOccupancy?.occupiedByOtherDevice
                          ? 'Assumir Telão Fixo'
                          : 'Conectar ao Telão Fixo'}
                      </span>
                    </button>
                  )}
                  {onStartCodeTransmission && (
                    <button
                      type="button"
                      onClick={onStartCodeTransmission}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 px-3 py-1.5 font-bold text-slate-950 transition-colors"
                    >
                      <Hash className="w-3.5 h-3.5" />
                      <span>Gerar Código</span>
                    </button>
                  )}
                </div>
              </div>
            ) : transmissionTarget === 'fixed' ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Tv className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-emerald-300 font-semibold shrink-0">
                    Telão Fixo conectado (1/1):
                  </span>
                  <code className="font-mono text-slate-300 truncate max-w-[200px] sm:max-w-sm">
                    {fixedChurchLink}
                  </code>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {fixedChurchLink && (
                    <button
                      type="button"
                      onClick={() => handleCopy('fixed', fixedChurchLink)}
                      className="flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-emerald-400 transition-colors"
                    >
                      {copiedItem === 'fixed' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedItem === 'fixed' ? 'Copiado!' : 'Copiar Link'}</span>
                    </button>
                  )}
                  {fixedChurchReceiverUrl && (
                    <a
                      href={fixedChurchReceiverUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Abrir</span>
                    </a>
                  )}
                  {onStopTransmission && (
                    <button
                      type="button"
                      onClick={onStopTransmission}
                      className="flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 font-semibold text-rose-300 hover:bg-rose-500/20 transition-colors"
                    >
                      <Power className="w-3 h-3" />
                      <span>Desconectar</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowMoreOptions((prev) => !prev)}
                    className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-300 hover:text-white transition-colors"
                  >
                    <MoreHorizontal className="w-3.5 h-3.5" />
                    <span>Opções</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <LinkIcon className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="text-slate-300 shrink-0">
                    Sala <strong className="font-mono text-amber-300">{pairingCode}</strong>:
                  </span>
                  <code className="font-mono text-slate-300 truncate max-w-[200px] sm:max-w-sm">
                    {sharedRoomLink}
                  </code>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleCopy('direct', sharedRoomLink)}
                    className="flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-amber-400 transition-colors"
                  >
                    {copiedItem === 'direct' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedItem === 'direct' ? 'Copiado!' : 'Copiar Link'}</span>
                  </button>
                  <a
                    href={receiverDirectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-amber-300 hover:bg-amber-500/20 transition-colors"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Abrir</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setShowMoreOptions((prev) => !prev)}
                    className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-300 hover:text-white transition-colors"
                  >
                    <MoreHorizontal className="w-3.5 h-3.5" />
                    <span>Opções</span>
                  </button>
                </div>
              </div>
            )}

            {showMoreOptions && transmissionTarget !== 'none' && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {onDownloadStandaloneHtml && (
                    <button
                      type="button"
                      onClick={() =>
                        onDownloadStandaloneHtml(transmissionTarget === 'fixed' ? 'fixed' : 'temporary')
                      }
                      className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                    >
                      <Download className="w-3 h-3" />
                      <span>{transmissionTarget === 'fixed' ? 'Fixo (.html)' : 'Telão (.html)'}</span>
                    </button>
                  )}

                  {onConnectBluetooth && (
                    <button
                      type="button"
                      onClick={() =>
                        btStatus === 'connected' ? onDisconnectBluetooth?.() : onConnectBluetooth()
                      }
                      disabled={!btSupported || btStatus === 'scanning'}
                      className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 transition-colors ${
                        btStatus === 'connected'
                          ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                          : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-sky-300 disabled:opacity-40'
                      }`}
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
                          ? 'Buscando...'
                          : 'Bluetooth BLE'}
                      </span>
                    </button>
                  )}

                  {transmissionTarget === 'code' && (
                    <button
                      type="button"
                      onClick={onRegenerateCode}
                      className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-300 hover:text-white transition-colors"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Novo Código</span>
                    </button>
                  )}

                  {transmissionTarget === 'code' && onStartFixedTransmission && (
                    <button
                      type="button"
                      onClick={onStartFixedTransmission}
                      className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                    >
                      <Tv className="w-3 h-3" />
                      <span>Mudar p/ Telão Fixo</span>
                    </button>
                  )}

                  {transmissionTarget === 'fixed' && onStartCodeTransmission && (
                    <button
                      type="button"
                      onClick={onStartCodeTransmission}
                      className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-amber-300 hover:bg-amber-500/20 transition-colors"
                    >
                      <Hash className="w-3 h-3" />
                      <span>Mudar p/ Código</span>
                    </button>
                  )}
                </div>

                {onStopTransmission && (
                  <button
                    type="button"
                    onClick={onStopTransmission}
                    className="flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 font-semibold text-rose-300 hover:bg-rose-500/20 transition-colors"
                  >
                    <Power className="w-3 h-3" />
                    <span>
                      {transmissionTarget === 'fixed'
                        ? 'Desconectar Telão Fixo'
                        : 'Encerrar Telão'}
                    </span>
                  </button>
                )}
              </div>
            )}

            {cloudRelayError && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rose-500/30 pt-2 text-[11px] text-rose-300">
                <span>{cloudRelayError}</span>
                {onRetryCloudSync && (
                  <button
                    type="button"
                    onClick={onRetryCloudSync}
                    className="rounded-md bg-rose-500/20 border border-rose-500/40 px-2.5 py-0.5 font-semibold text-rose-200 hover:bg-rose-500/30 transition-colors shrink-0"
                  >
                    Tentar Novamente
                  </button>
                )}
              </div>
            )}

            {isDevHost && publicUrlReachable === false && (
              <div className="border-t border-slate-800/80 pt-2 text-[11px] text-slate-400">
                Se o link de prévia não abrir fora desta rede, clique em <strong className="text-slate-200">Compartilhar</strong> ou baixe em <strong className="text-emerald-300">Opções &gt; .html</strong>.
              </div>
            )}
          </div>
        </div>

        {/* Bottom Navigation — Fixed Centered Slide Cursor */}
        <div
          data-testid="modal-slide-cursor-bar"
          className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-t border-slate-800 bg-slate-900/90 px-4 sm:px-6 py-3.5"
        >
          <div />

          <div className="flex items-center justify-center gap-2 sm:gap-3">
            <button
              type="button"
              data-testid="modal-slide-prev-btn"
              onClick={() => {
                if (customVerseSlide) onClearCustomVerseSlide();
                onSelectTopicIndex(Math.max(0, currentTopicIndex - 1));
              }}
              disabled={currentTopicIndex === 0}
              aria-label="Voltar um slide"
              className="flex items-center gap-1 rounded-full border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700 active:scale-95 disabled:opacity-40 transition-all"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Anterior</span>
            </button>

            <span className="font-mono text-xs font-bold text-slate-200 tabular-nums px-2 min-w-[92px] text-center">
              Slide {currentTopicIndex + 1} / {sermon.topics.length}
            </span>

            <button
              type="button"
              data-testid="modal-slide-next-btn"
              onClick={() => {
                if (customVerseSlide) onClearCustomVerseSlide();
                onSelectTopicIndex(Math.min(sermon.topics.length - 1, currentTopicIndex + 1));
              }}
              disabled={currentTopicIndex === sermon.topics.length - 1}
              aria-label="Avançar um slide"
              className="flex items-center gap-1 rounded-full bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 active:scale-95 disabled:opacity-40 transition-all shadow-sm"
            >
              <span className="hidden sm:inline">Próximo</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-slate-800 border border-slate-700 px-4 py-1.5 text-xs font-bold text-slate-100 hover:bg-slate-700 transition-colors"
            >
              Concluir
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
