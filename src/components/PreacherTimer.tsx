import React, { useEffect, useRef } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Plus,
  Volume2,
  VolumeX,
  Clock,
  AlertTriangle,
  Flame,
  CheckCircle2,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import {
  TimerPhase,
  computeTimerStatus,
  getPhaseVisualConfig,
} from '../utils/timerLogic';
import { soundEffects } from '../utils/soundEffects';

interface PreacherTimerProps {
  elapsedSeconds: number;
  totalSeconds: number;
  isRunning: boolean;
  onTogglePlay: () => void;
  onReset: () => void;
  onAddMinutes: (minutes: number) => void;
  onSetTotalMinutes: (minutes: number) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  compact?: boolean;
  onToggleFullScreen?: () => void;
  isFullScreen?: boolean;
}

export const PreacherTimer: React.FC<PreacherTimerProps> = ({
  elapsedSeconds,
  totalSeconds,
  isRunning,
  onTogglePlay,
  onReset,
  onAddMinutes,
  onSetTotalMinutes,
  soundEnabled,
  onToggleSound,
  compact = false,
  onToggleFullScreen,
  isFullScreen = false,
}) => {
  const status = computeTimerStatus(elapsedSeconds, totalSeconds);
  const visual = getPhaseVisualConfig(status.phase);
  const prevPhaseRef = useRef<TimerPhase>(status.phase);

  // Play audio chime when transitioning between phases
  useEffect(() => {
    if (prevPhaseRef.current !== status.phase && soundEnabled && isRunning) {
      if (status.phase === 'halfway') {
        soundEffects.playHalfwayChime();
      } else if (status.phase === 'warning') {
        soundEffects.playWarningChime();
      } else if (status.phase === 'exceeded') {
        soundEffects.playExceededAlert();
      }
    }
    prevPhaseRef.current = status.phase;
  }, [status.phase, soundEnabled, isRunning]);

  if (compact) {
    return (
      <div className="flex items-center gap-3 bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-2 shadow-lg backdrop-blur-md">
        {/* Status dot / badge */}
        <div
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${visual.badgeBg} ${visual.badgeText} border ${visual.badgeBorder}`}
        >
          {status.phase === 'normal' && <CheckCircle2 className="w-3.5 h-3.5" />}
          {status.phase === 'halfway' && <AlertTriangle className="w-3.5 h-3.5" />}
          {status.phase === 'warning' && <Clock className="w-3.5 h-3.5" />}
          {status.phase === 'exceeded' && <Flame className="w-3.5 h-3.5 animate-bounce" />}
          <span>{visual.label}</span>
        </div>

        {/* Big digits */}
        <div
          className={`font-mono text-2xl font-bold tracking-tight tabular-nums ${
            status.isExceeded ? 'text-red-400 animate-pulse' : visual.badgeText
          }`}
        >
          {status.displayFormatted}
        </div>

        {/* Controls */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={onTogglePlay}
            className={`p-1.5 rounded-lg text-slate-200 transition-colors ${
              isRunning ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30' : 'bg-slate-800 hover:bg-slate-700'
            }`}
            title={isRunning ? 'Pausar' : 'Iniciar'}
            aria-label={isRunning ? 'Pausar cronômetro' : 'Iniciar cronômetro'}
          >
            {isRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>

          <button
            onClick={() => onAddMinutes(2)}
            className="flex items-center px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-mono text-slate-300 transition-colors"
            title="Adicionar 2 minutos extras"
            aria-label="Adicionar 2 minutos"
          >
            <Plus className="w-3 h-3 mr-0.5" /> 2m
          </button>
        </div>
      </div>
    );
  }

  const presets = [15, 25, 30, 35, 40, 45, 60];

  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-gradient-to-b dark:from-slate-900/90 dark:to-[#0F141F] p-6 shadow-sm">
      {/* Top bar inside timer card */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#EFECE4] dark:border-slate-800/80 pb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FDF8EC] dark:bg-amber-500/10 text-[#D99B00]">
            <Clock className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-bold tracking-tight text-stone-900 dark:text-white">
              Cronômetro de Púlpito & Alerta por Cor
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400">
              Transição automática: Verde (0-50%) · Amarelo (&gt;50%) · Vermelho (80%) · Moldura ao estourar
            </p>
          </div>
        </div>

        {/* Phase Pill Badge */}
        <div className="flex items-center gap-3">
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all duration-300 ${visual.badgeBg} ${visual.badgeText} ${visual.badgeBorder}`}
          >
            {status.phase === 'normal' && <CheckCircle2 className="w-4 h-4" />}
            {status.phase === 'halfway' && <AlertTriangle className="w-4 h-4" />}
            {status.phase === 'warning' && <Clock className="w-4 h-4" />}
            {status.phase === 'exceeded' && <Flame className="w-4 h-4 animate-bounce" />}
            <span>{visual.label}</span>
          </div>

          <button
            onClick={onToggleSound}
            className={`p-2 rounded-lg border transition-colors ${
              soundEnabled
                ? 'bg-[#FDF8EC] dark:bg-slate-800 border-[#F5B700]/50 dark:border-slate-700 text-[#B8860B] dark:text-amber-400'
                : 'bg-[#FAF8F4] dark:bg-slate-900 border-[#E5E0D5] dark:border-slate-800 text-stone-400 dark:text-slate-500'
            }`}
            title={soundEnabled ? 'Aviso sonoro ativado' : 'Aviso sonoro mudo'}
            aria-label={soundEnabled ? 'Desativar aviso sonoro' : 'Ativar aviso sonoro'}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          {onToggleFullScreen && (
            <button
              onClick={onToggleFullScreen}
              className="p-2 rounded-lg border border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900 text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white transition-colors"
              title={isFullScreen ? 'Sair da tela cheia' : 'Tela cheia'}
              aria-label="Alternar tela cheia"
            >
              {isFullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>

      {/* Main Timer Display Section */}
      <div className="my-8 flex flex-col items-center justify-center text-center">
        <div className="relative inline-block">
          <div
            className={`font-mono text-7xl sm:text-8xl md:text-9xl font-extrabold tracking-tight tabular-nums transition-colors duration-300 ${
              status.isExceeded
                ? 'text-red-600 dark:text-red-500 animate-pulse'
                : status.phase === 'warning'
                ? 'text-rose-600 dark:text-rose-400'
                : status.phase === 'halfway'
                ? 'text-[#D99B00] dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {status.displayFormatted}
          </div>

          {status.isExceeded && (
            <div className="mt-2 text-xs font-mono font-bold uppercase tracking-widest text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-800/80 px-3 py-1 rounded-full">
              TEMPO ESTOURADO • RECOLHA A CONCLUSÃO
            </div>
          )}
        </div>

        {/* Progress Bar with Color Morphing */}
        <div className="mt-6 w-full max-w-xl">
          <div className="relative h-3 w-full overflow-hidden rounded-full bg-[#EFECE4] dark:bg-slate-800/90 p-0.5">
            <div
              className={`h-full rounded-full transition-all duration-300 ${visual.progressBg}`}
              style={{ width: `${status.percentage}%` }}
            />
          </div>
          <div className="mt-2 flex justify-between text-xs font-mono text-stone-500 dark:text-slate-400 tabular-nums">
            <span>Decorrido: {Math.floor(elapsedSeconds / 60)}m {elapsedSeconds % 60}s</span>
            <span>Meta: {Math.floor(totalSeconds / 60)} min</span>
            <span>{Math.round(status.percentage)}% concluído</span>
          </div>
        </div>
      </div>

      {/* Main Interactive Action Controls */}
      <div className="flex flex-wrap items-center justify-center gap-3 border-t border-[#EFECE4] dark:border-slate-800/80 pt-6">
        <button
          onClick={onTogglePlay}
          className={`flex items-center gap-2 rounded-xl px-7 py-3 text-sm font-bold tracking-wide transition-all duration-150 shadow-sm ${
            isRunning
              ? 'bg-[#F5B700] text-stone-950 hover:bg-[#E5A900] active:scale-95'
              : 'bg-emerald-600 text-white hover:bg-emerald-500 active:scale-95'
          }`}
          aria-label={isRunning ? 'Pausar cronômetro' : 'Iniciar cronômetro'}
        >
          {isRunning ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
          <span>{isRunning ? 'Pausar Tempo' : 'Iniciar Cronômetro'}</span>
        </button>

        <button
          onClick={onReset}
          className="flex items-center gap-2 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800/80 px-4 py-3 text-sm font-medium text-stone-700 dark:text-slate-300 hover:border-[#F5B700] transition-colors"
          title="Zerar cronômetro"
          aria-label="Reiniciar cronômetro"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Zerar</span>
        </button>

        <div className="h-6 w-px bg-[#E5E0D5] dark:bg-slate-800 mx-1 hidden sm:block" />

        <button
          onClick={() => onAddMinutes(2)}
          className="flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800/80 px-3.5 py-3 text-xs font-mono font-semibold text-[#9C6F00] dark:text-amber-300 hover:border-[#F5B700] transition-colors"
          title="Adicionar 2 minutos"
          aria-label="Adicionar 2 minutos"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>+2 min</span>
        </button>

        <button
          onClick={() => onAddMinutes(5)}
          className="flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800/80 px-3.5 py-3 text-xs font-mono font-semibold text-[#9C6F00] dark:text-amber-300 hover:border-[#F5B700] transition-colors"
          title="Adicionar 5 minutos"
          aria-label="Adicionar 5 minutos"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>+5 min</span>
        </button>
      </div>

      {/* Target Time Presets Selector */}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2 pt-2 text-xs text-stone-500 dark:text-slate-400">
        <span className="font-medium mr-1">Duração planejada:</span>
        {presets.map((min) => {
          const isSelected = Math.floor(totalSeconds / 60) === min;
          return (
            <button
              key={min}
              onClick={() => onSetTotalMinutes(min)}
              className={`rounded-lg px-2.5 py-1 font-mono text-xs transition-colors tabular-nums ${
                isSelected
                  ? 'bg-[#FDF8EC] dark:bg-amber-500/20 border border-[#F5B700] text-[#9C6F00] dark:text-amber-300 font-bold'
                  : 'bg-[#FAF8F4] dark:bg-slate-800/60 border border-[#E5E0D5] dark:border-slate-800 text-stone-600 dark:text-slate-400 hover:border-[#F5B700]/60'
              }`}
            >
              {min}m
            </button>
          );
        })}
      </div>
    </div>
  );
};
