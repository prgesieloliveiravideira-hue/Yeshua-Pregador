import React from 'react';
import { RotateCcw, Type, X } from 'lucide-react';
import type { BibleBannerItem } from '../utils/bibleBanners';
import {
  BIBLE_PROJECTION_FONT_STEP,
  clampSlideFontScale,
  formatFontScalePercent,
  SLIDE_FONT_SCALE_MAX,
  SLIDE_FONT_SCALE_MIN,
  stepVerseFontScale,
} from '../utils/versePagination';
import { DEFAULT_BIBLE_BACKGROUND_IMAGE } from './SlideCanvas';

interface BibleProjectionSizeControlProps {
  fontScale: number;
  onChangeFontScale: (nextScale: number) => void;
  onStepFontScale?: (delta: number) => void;
  activeBanner?: BibleBannerItem | null;
  variant?: 'full' | 'compact';
  onClose?: () => void;
}

export const BibleProjectionSizeControl: React.FC<BibleProjectionSizeControlProps> = ({
  fontScale,
  onChangeFontScale,
  onStepFontScale,
  activeBanner = null,
  variant = 'full',
  onClose,
}) => {
  const clampedScale = clampSlideFontScale(fontScale);
  const latestScaleRef = React.useRef(clampedScale);
  latestScaleRef.current = clampedScale;
  const percentLabel = formatFontScalePercent(clampedScale);
  const isAtMin = clampedScale <= SLIDE_FONT_SCALE_MIN + 0.001;
  const isAtMax = clampedScale >= SLIDE_FONT_SCALE_MAX - 0.001;
  const isDefault = Math.abs(clampedScale - 1.0) < 0.005;

  const previewIsLightInk = Boolean(activeBanner && activeBanner.textMode !== 'dark');
  const previewIsCustomDarkInk = Boolean(activeBanner && activeBanner.textMode === 'dark');

  const handleDecrease = () => {
    if (onStepFontScale) {
      onStepFontScale(-BIBLE_PROJECTION_FONT_STEP);
      return;
    }
    const next = stepVerseFontScale(latestScaleRef.current, -BIBLE_PROJECTION_FONT_STEP);
    latestScaleRef.current = next;
    onChangeFontScale(next);
  };

  const handleIncrease = () => {
    if (onStepFontScale) {
      onStepFontScale(BIBLE_PROJECTION_FONT_STEP);
      return;
    }
    const next = stepVerseFontScale(latestScaleRef.current, BIBLE_PROJECTION_FONT_STEP);
    latestScaleRef.current = next;
    onChangeFontScale(next);
  };

  const handleReset = () => {
    onChangeFontScale(1.0);
  };

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChangeFontScale(clampSlideFontScale(Number(e.target.value)));
  };

  const previewTextFontSizePx =
    variant === 'compact'
      ? `${Math.min(32, Math.round(8.5 * clampedScale * 10) / 10)}px`
      : `${Math.min(40, Math.round(10 * clampedScale * 10) / 10)}px`;
  const previewLeadingClass =
    clampedScale >= 1.8 ? 'leading-tight' : clampedScale >= 1.4 ? 'leading-snug' : 'leading-snug';

  if (variant === 'compact') {
    return (
      <div
        data-testid="drawer-projection-size-panel"
        className="rounded-xl border border-slate-700/80 bg-[#0A0E17] p-3.5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Type className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-white leading-tight">
                Tamanho da Projeção no Telão
              </p>
              <p className="text-[11px] text-slate-400 truncate">
                Ajuste A- ou A+ para os versículos projetados
              </p>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar ajuste de tamanho"
              className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="drawer-font-decrease-btn"
            onClick={handleDecrease}
            disabled={isAtMin}
            aria-label="Diminuir tamanho da projeção da Bíblia"
            className="inline-flex h-10 min-w-[56px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800 px-3 text-sm font-extrabold text-white hover:border-amber-400 hover:text-amber-300 disabled:opacity-35 transition-colors"
          >
            A-
          </button>

          <div
            data-testid="drawer-font-scale-value"
            aria-live="polite"
            className="flex h-10 min-w-[68px] items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 font-mono text-sm font-bold text-amber-300 tabular-nums"
          >
            {percentLabel}
          </div>

          <button
            type="button"
            data-testid="drawer-font-increase-btn"
            onClick={handleIncrease}
            disabled={isAtMax}
            aria-label="Aumentar tamanho da projeção da Bíblia"
            className="inline-flex h-10 min-w-[56px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800 px-3 text-sm font-extrabold text-white hover:border-amber-400 hover:text-amber-300 disabled:opacity-35 transition-colors"
          >
            A+
          </button>

          {!isDefault && (
            <button
              type="button"
              data-testid="drawer-font-reset-btn"
              onClick={handleReset}
              className="ml-auto inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-semibold text-slate-300 hover:border-amber-400 hover:text-white transition-colors"
              title="Restaurar tamanho padrão (100%)"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>100%</span>
            </button>
          )}
        </div>

        <input
          type="range"
          min={SLIDE_FONT_SCALE_MIN}
          max={SLIDE_FONT_SCALE_MAX}
          step={0.05}
          value={clampedScale}
          onChange={handleSliderChange}
          aria-label="Escala da fonte na projeção da Bíblia"
          className="w-full accent-amber-500 cursor-pointer"
        />

        {/* Compact Live 16:9 Preview */}
        <div
          style={
            activeBanner?.kind === 'color'
              ? { backgroundColor: activeBanner.value }
              : undefined
          }
          className={`relative aspect-video w-full max-w-[300px] mx-auto overflow-hidden rounded-lg border border-slate-700 flex flex-col justify-between p-2.5 select-none ${
            !activeBanner
              ? 'bg-white text-[#0B2545]'
              : previewIsLightInk
              ? 'bg-[#0B1D3A] text-white'
              : 'bg-[#F6F1E3] text-[#1C1917]'
          }`}
        >
          {(!activeBanner || activeBanner.kind === 'image') && (
            <>
              <img
                src={activeBanner?.value || DEFAULT_BIBLE_BACKGROUND_IMAGE}
                alt="Prévia do tamanho da Bíblia no Telão"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              />
              {activeBanner?.kind === 'image' && (
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 ${
                    previewIsLightInk
                      ? 'bg-gradient-to-t from-black/68 via-black/48 to-black/58'
                      : 'bg-gradient-to-br from-[#FFFDF9]/80 via-[#FAF5EA]/70 to-[#F5EEDB]/66'
                  }`}
                />
              )}
            </>
          )}

          <div
            className={`relative z-10 flex items-center justify-between text-[7px] font-mono uppercase tracking-widest border-b pb-0.5 ${
              previewIsLightInk
                ? 'border-white/20 text-white/80'
                : previewIsCustomDarkInk
                ? 'border-[#1C1917]/15 text-[#1C1917]/75'
                : 'border-[#0B2545]/20 text-[#0B2545]/80'
            }`}
          >
            <span>Prévia no Telão</span>
            <span>{percentLabel}</span>
          </div>

          <div className="relative z-10 my-auto text-center px-1 space-y-1 overflow-hidden">
            <p
              style={{ fontSize: previewTextFontSizePx }}
              className={`font-serif italic font-semibold ${previewLeadingClass} line-clamp-3 transition-all`}
            >
              “Porque Deus amou o mundo de tal maneira que deu o seu Filho unigênito...”
            </p>
            <span
              className={`block font-mono text-[8px] font-bold tracking-wider ${
                previewIsLightInk
                  ? 'text-amber-300'
                  : previewIsCustomDarkInk
                  ? 'text-[#8C5B00]'
                  : 'text-[#103D87]'
              }`}
            >
              — João 3:16
            </span>
          </div>

          <div className="relative z-10 h-1" />
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="bible-projection-size-control"
      className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center"
    >
      <div className="md:col-span-7 space-y-4">
        <div className="space-y-1">
          <p className="text-[11px] font-mono font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
            Tamanho da Letra na Projeção
          </p>
          <p className="text-xs text-stone-600 dark:text-slate-300">
            Clique em A+ várias vezes para aumentar a letra até o máximo no Telão (75% a 300%). Salvo automaticamente neste aparelho.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-testid="bible-projection-font-decrease"
            onClick={handleDecrease}
            disabled={isAtMin}
            aria-label="Diminuir tamanho da projeção da Bíblia"
            className="inline-flex h-12 min-w-[72px] items-center justify-center rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-4 text-base font-extrabold text-stone-900 dark:text-white hover:border-[#F5B700] hover:bg-[#FDF8EC] dark:hover:bg-amber-500/15 disabled:opacity-40 transition-colors shadow-2xs"
          >
            A-
          </button>

          <div
            data-testid="bible-projection-font-value"
            aria-live="polite"
            className="flex h-12 min-w-[84px] items-center justify-center rounded-xl border border-[#F5B700]/60 bg-[#FDF8EC] dark:bg-amber-500/15 px-4 font-mono text-base font-bold text-[#9C6F00] dark:text-[#F5B700] tabular-nums"
          >
            {percentLabel}
          </div>

          <button
            type="button"
            data-testid="bible-projection-font-increase"
            onClick={handleIncrease}
            disabled={isAtMax}
            aria-label="Aumentar tamanho da projeção da Bíblia"
            className="inline-flex h-12 min-w-[72px] items-center justify-center rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-4 text-base font-extrabold text-stone-900 dark:text-white hover:border-[#F5B700] hover:bg-[#FDF8EC] dark:hover:bg-amber-500/15 disabled:opacity-40 transition-colors shadow-2xs"
          >
            A+
          </button>

          <button
            type="button"
            data-testid="bible-projection-font-reset"
            onClick={handleReset}
            disabled={isDefault}
            className="inline-flex h-12 items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-xs font-semibold text-stone-600 dark:text-slate-300 hover:border-[#F5B700] hover:text-stone-900 dark:hover:text-white disabled:opacity-40 transition-colors"
            title="Restaurar tamanho padrão (100%)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar 100%</span>
          </button>
        </div>

        <div className="space-y-1.5 pt-1">
          <input
            type="range"
            min={SLIDE_FONT_SCALE_MIN}
            max={SLIDE_FONT_SCALE_MAX}
            step={0.05}
            value={clampedScale}
            onChange={handleSliderChange}
            aria-label="Ajustar escala da projeção da Bíblia"
            data-testid="bible-projection-font-slider"
            className="w-full accent-[#F5B700] cursor-pointer"
          />
          <div className="flex items-center justify-between text-[10px] font-mono text-stone-500 dark:text-slate-400 tabular-nums">
            <span>75% (Menor)</span>
            <span>150%</span>
            <span>300% (Máximo)</span>
          </div>
        </div>
      </div>

      {/* Live 16:9 Mini Preview */}
      <div className="md:col-span-5 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-mono text-stone-500 dark:text-slate-400">
          <span className="font-bold uppercase tracking-wider">Prévia no Telão</span>
          <span className="tabular-nums font-bold text-[#9C6F00] dark:text-[#F5B700]">
            {percentLabel}
          </span>
        </div>
        <div
          data-testid="bible-projection-size-preview"
          style={
            activeBanner?.kind === 'color'
              ? { backgroundColor: activeBanner.value }
              : undefined
          }
          className={`relative aspect-video w-full overflow-hidden rounded-lg border border-[#E5E0D5] dark:border-slate-700 shadow-xs flex flex-col justify-between p-3 select-none ${
            !activeBanner
              ? 'bg-white text-[#0B2545]'
              : previewIsLightInk
              ? 'bg-[#0B1D3A] text-white'
              : 'bg-[#F6F1E3] text-[#1C1917]'
          }`}
        >
          {(!activeBanner || activeBanner.kind === 'image') && (
            <>
              <img
                src={activeBanner?.value || DEFAULT_BIBLE_BACKGROUND_IMAGE}
                alt="Prévia da projeção da Bíblia"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              />
              {activeBanner?.kind === 'image' && (
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 ${
                    previewIsLightInk
                      ? 'bg-gradient-to-t from-black/68 via-black/48 to-black/58'
                      : 'bg-gradient-to-br from-[#FFFDF9]/80 via-[#FAF5EA]/70 to-[#F5EEDB]/66'
                  }`}
                />
              )}
            </>
          )}

          <div
            className={`relative z-10 flex items-center justify-between text-[8px] font-mono uppercase tracking-widest border-b pb-1 ${
              previewIsLightInk
                ? 'border-white/20 text-white/80'
                : previewIsCustomDarkInk
                ? 'border-[#1C1917]/15 text-[#1C1917]/75'
                : 'border-[#0B2545]/20 text-[#0B2545]/80'
            }`}
          >
            <span>Palavra no Telão</span>
            <span>{percentLabel}</span>
          </div>

          <div className="relative z-10 my-auto text-center px-1 space-y-1 overflow-hidden">
            <p
              style={{ fontSize: previewTextFontSizePx }}
              className={`font-serif italic font-semibold ${previewLeadingClass} line-clamp-3 transition-all`}
            >
              “Porque Deus amou o mundo de tal maneira que deu o seu Filho unigênito...”
            </p>
            <span
              className={`block font-mono text-[9px] font-bold tracking-wider ${
                previewIsLightInk
                  ? 'text-amber-300'
                  : previewIsCustomDarkInk
                  ? 'text-[#8C5B00]'
                  : 'text-[#103D87]'
              }`}
            >
              — João 3:16
            </span>
          </div>

          <div
            className={`relative z-10 text-[7px] font-mono border-t pt-1 flex items-center justify-between ${
              previewIsLightInk
                ? 'border-white/20 text-white/75'
                : previewIsCustomDarkInk
                ? 'border-[#1C1917]/15 text-[#1C1917]/70'
                : 'border-[#0B2545]/20 text-[#0B2545]/75'
            }`}
          >
            <span>{activeBanner ? 'Bíblia Sagrada' : ''}</span>
            <span>16:9</span>
          </div>
        </div>
      </div>
    </div>
  );
};
