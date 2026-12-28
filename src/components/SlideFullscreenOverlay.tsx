import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import type {
  CustomVerseSlide,
  Sermon,
  SlideTheme,
  VersesPerTelaoScreen,
} from '../types';
import { SlideCanvas } from './SlideCanvas';
import { useBackButtonHandler } from '../utils/backNavigationRegistry';
import { parseRichInlineStyledRuns } from '../utils/sermonFormatting';
import { clampSlideFontScale } from '../utils/versePagination';
import {
  OUTLINE_STRIP_FONT_SCALE_DEFAULT,
  OUTLINE_STRIP_FONT_SCALE_MAX,
  OUTLINE_STRIP_FONT_SCALE_MIN,
  OUTLINE_STRIP_FONT_SCALE_STEP,
  OUTLINE_STRIP_HEIGHT_DEFAULT_PX,
  OUTLINE_STRIP_MIN_HEIGHT_PX,
  OUTLINE_STRIP_STEP_PX,
  SLIDE_FULLSCREEN_IDLE_MS,
  adjustOutlineFontScale,
  adjustOutlineStripHeight,
  clampOutlineFontScale,
  clampOutlineStripHeight,
  clampSlideIndex,
  classifySlideFullscreenKey,
  computeOutlineStripHeightFromDrag,
  formatSlideCounter,
  getOutlineStripMaxHeight,
  resolveNextSlideIndex,
} from '../utils/slideFullscreen';

const STORAGE_STRIP_HEIGHT_KEY = 'ide_app_fullscreen_outline_height_px';
const STORAGE_STRIP_FONT_KEY = 'ide_app_fullscreen_outline_font_scale';

interface SlideFullscreenOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  sermon: Sermon;
  currentTopicIndex: number;
  onSelectTopicIndex: (index: number) => void;
  isBlackout: boolean;
  onToggleBlackout?: () => void;
  slideTheme: SlideTheme;
  customVerseSlide?: CustomVerseSlide | null;
  onClearCustomVerseSlide?: () => void;
  versesPerScreen?: VersesPerTelaoScreen;
  slideFontScale?: number;
  onAdjustSlideFontScale?: (delta: number) => void;
  isPreviewOnly?: boolean;
}

function renderOutlineRichText(text: string): React.ReactNode {
  const runs = parseRichInlineStyledRuns(text);
  return runs.map((run, i) => {
    const cls = [
      run.bold ? 'font-bold text-white' : '',
      run.underline ? 'underline decoration-amber-400/80 underline-offset-2' : '',
      run.highlight ? 'bg-amber-400/25 text-amber-100 rounded px-1 py-0.5' : '',
    ]
      .filter(Boolean)
      .join(' ');
    return cls ? (
      <span key={i} className={cls}>
        {run.content}
      </span>
    ) : (
      <React.Fragment key={i}>{run.content}</React.Fragment>
    );
  });
}

function readInitialStripHeight(): number {
  if (typeof window === 'undefined') return OUTLINE_STRIP_HEIGHT_DEFAULT_PX;
  try {
    const saved = Number(window.localStorage.getItem(STORAGE_STRIP_HEIGHT_KEY));
    if (Number.isFinite(saved) && saved > 0) {
      return clampOutlineStripHeight(saved, window.innerHeight);
    }
  } catch {}
  return clampOutlineStripHeight(OUTLINE_STRIP_HEIGHT_DEFAULT_PX, window.innerHeight);
}

function readInitialFontScale(): number {
  if (typeof window === 'undefined') return OUTLINE_STRIP_FONT_SCALE_DEFAULT;
  try {
    const saved = Number(window.localStorage.getItem(STORAGE_STRIP_FONT_KEY));
    if (Number.isFinite(saved) && saved > 0) {
      return clampOutlineFontScale(saved);
    }
  } catch {}
  return OUTLINE_STRIP_FONT_SCALE_DEFAULT;
}

export const SlideFullscreenOverlay: React.FC<SlideFullscreenOverlayProps> = ({
  isOpen,
  onClose,
  sermon,
  currentTopicIndex,
  onSelectTopicIndex,
  isBlackout,
  onToggleBlackout,
  slideTheme,
  customVerseSlide = null,
  onClearCustomVerseSlide,
  versesPerScreen = 2,
  slideFontScale,
  onAdjustSlideFontScale,
  isPreviewOnly = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const wasNativeFullscreenRef = useRef(false);
  const ignoreNextNativeExitRef = useRef(false);
  const dragStateRef = useRef<{ startY: number; startHeight: number } | null>(null);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isOutlineOpen, setIsOutlineOpen] = useState(true);
  const [stripHeightPx, setStripHeightPx] = useState<number>(readInitialStripHeight);
  const [outlineFontScale, setOutlineFontScale] = useState<number>(readInitialFontScale);
  const [viewportHeight, setViewportHeight] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerHeight : 900
  );
  const [isDraggingStrip, setIsDraggingStrip] = useState(false);

  const totalTopics = sermon.topics.length;
  const safeIndex = clampSlideIndex(currentTopicIndex, totalTopics);
  const activeTopic = sermon.topics[safeIndex];
  const maxStripHeight = getOutlineStripMaxHeight(viewportHeight);
  const effectiveStripHeight = clampOutlineStripHeight(stripHeightPx, viewportHeight);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const revealControls = useCallback(
    (autoHide = true) => {
      setControlsVisible(true);
      clearIdleTimer();
      if (autoHide) {
        idleTimerRef.current = window.setTimeout(() => {
          setControlsVisible(false);
        }, SLIDE_FULLSCREEN_IDLE_MS);
      }
    },
    [clearIdleTimer]
  );

  const exitNativeIfOwned = useCallback(() => {
    const el = containerRef.current;
    if (typeof document !== 'undefined' && el && document.fullscreenElement === el) {
      ignoreNextNativeExitRef.current = true;
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
  }, []);

  const handleClose = useCallback(() => {
    clearIdleTimer();
    exitNativeIfOwned();
    wasNativeFullscreenRef.current = false;
    onClose();
  }, [clearIdleTimer, exitNativeIfOwned, onClose]);

  const handleToggleNativeFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el || typeof document === 'undefined') return;
    if (document.fullscreenElement === el) {
      ignoreNextNativeExitRef.current = true;
      document.exitFullscreen?.().catch(() => {});
      return;
    }
    if (typeof el.requestFullscreen === 'function') {
      el.requestFullscreen().catch(() => {});
    }
  }, []);

  const handlePrev = useCallback(() => {
    if (customVerseSlide && onClearCustomVerseSlide) {
      onClearCustomVerseSlide();
    }
    onSelectTopicIndex(resolveNextSlideIndex(safeIndex, totalTopics, 'prev'));
    revealControls(true);
  }, [
    customVerseSlide,
    onClearCustomVerseSlide,
    onSelectTopicIndex,
    safeIndex,
    totalTopics,
    revealControls,
  ]);

  const handleNext = useCallback(() => {
    if (customVerseSlide && onClearCustomVerseSlide) {
      onClearCustomVerseSlide();
    }
    onSelectTopicIndex(resolveNextSlideIndex(safeIndex, totalTopics, 'next'));
    revealControls(true);
  }, [
    customVerseSlide,
    onClearCustomVerseSlide,
    onSelectTopicIndex,
    safeIndex,
    totalTopics,
    revealControls,
  ]);

  const handleAdjustStripHeight = useCallback(
    (deltaPx: number) => {
      setIsOutlineOpen(true);
      setStripHeightPx((prev) => {
        const next = adjustOutlineStripHeight(prev, deltaPx, viewportHeight);
        try {
          window.localStorage.setItem(STORAGE_STRIP_HEIGHT_KEY, String(next));
        } catch {}
        return next;
      });
    },
    [viewportHeight]
  );

  const handleAdjustFontScale = useCallback((delta: number) => {
    setOutlineFontScale((prev) => {
      const next = adjustOutlineFontScale(prev, delta);
      try {
        window.localStorage.setItem(STORAGE_STRIP_FONT_KEY, String(next));
      } catch {}
      return next;
    });
  }, []);

  const handleResizePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setIsOutlineOpen(true);
      setIsDraggingStrip(true);
      dragStateRef.current = {
        startY: event.clientY,
        startHeight: effectiveStripHeight,
      };
    },
    [effectiveStripHeight]
  );

  useEffect(() => {
    if (!isDraggingStrip) return;

    const handleMove = (event: PointerEvent) => {
      const state = dragStateRef.current;
      if (!state) return;
      const next = computeOutlineStripHeightFromDrag(
        state.startHeight,
        state.startY,
        event.clientY,
        window.innerHeight
      );
      setStripHeightPx(next);
    };

    const handleUp = () => {
      setIsDraggingStrip(false);
      dragStateRef.current = null;
      setStripHeightPx((curr) => {
        try {
          window.localStorage.setItem(STORAGE_STRIP_HEIGHT_KEY, String(curr));
        } catch {}
        return curr;
      });
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [isDraggingStrip]);

  useEffect(() => {
    if (!isOpen) return;
    const handleResize = () => {
      setViewportHeight(window.innerHeight);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isOpen]);

  useBackButtonHandler(isOpen, handleClose);

  // Attempt native fullscreen on open (best effort; fixed viewport overlay always works)
  useEffect(() => {
    if (!isOpen) {
      clearIdleTimer();
      setIsNativeFullscreen(false);
      wasNativeFullscreenRef.current = false;
      ignoreNextNativeExitRef.current = false;
      setIsDraggingStrip(false);
      dragStateRef.current = null;
      return;
    }

    revealControls(true);

    const el = containerRef.current;
    if (el && typeof el.requestFullscreen === 'function' && !document.fullscreenElement) {
      el.requestFullscreen()
        .then(() => {
          wasNativeFullscreenRef.current = true;
          setIsNativeFullscreen(true);
        })
        .catch(() => {
          // Blocked or unsupported (e.g. iframe / iOS Safari); fixed overlay remains active.
        });
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = prevOverflow;
      clearIdleTimer();
    };
  }, [isOpen, clearIdleTimer, revealControls]);

  // Sync with browser fullscreenchange (e.g. user presses Esc during native fullscreen)
  useEffect(() => {
    if (!isOpen) return;

    const handleFsChange = () => {
      const el = containerRef.current;
      const active = Boolean(el && document.fullscreenElement === el);
      setIsNativeFullscreen(active);

      if (active) {
        wasNativeFullscreenRef.current = true;
        return;
      }

      if (wasNativeFullscreenRef.current) {
        wasNativeFullscreenRef.current = false;
        if (ignoreNextNativeExitRef.current) {
          ignoreNextNativeExitRef.current = false;
          return;
        }
        onClose();
      }
    };

    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, [isOpen, onClose]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const action = classifySlideFullscreenKey(event.key);
      if (!action) return;

      if (action === 'close') {
        event.preventDefault();
        handleClose();
      } else if (action === 'prev') {
        event.preventDefault();
        handlePrev();
      } else if (action === 'next') {
        event.preventDefault();
        handleNext();
      } else if (action === 'blackout' && onToggleBlackout) {
        event.preventDefault();
        onToggleBlackout();
        revealControls(true);
      } else if (action === 'toggleNativeFullscreen') {
        event.preventDefault();
        handleToggleNativeFullscreen();
        revealControls(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    handleClose,
    handlePrev,
    handleNext,
    handleToggleNativeFullscreen,
    onToggleBlackout,
    revealControls,
  ]);

  if (!isOpen || typeof document === 'undefined') return null;

  const canNativeFullscreen =
    typeof document !== 'undefined' &&
    Boolean(document.documentElement?.requestFullscreen);

  const outlineNotes = Array.isArray(activeTopic?.notes)
    ? activeTopic.notes.filter((line) => typeof line === 'string' && line.trim().length > 0)
    : [];

  const outlineBodyFontPx = Math.round(14 * outlineFontScale * 10) / 10;
  const outlineTitleFontPx = Math.round(13 * outlineFontScale * 10) / 10;

  return createPortal(
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Slide atual em tela cheia"
      data-testid="slide-fullscreen-overlay"
      data-controls-visible={controlsVisible ? 'true' : 'false'}
      data-blackout={isBlackout ? 'true' : 'false'}
      data-outline-open={isOutlineOpen ? 'true' : 'false'}
      onMouseMove={() => revealControls(true)}
      onTouchStart={() => revealControls(true)}
      className="fixed inset-0 z-[120] flex flex-col bg-black overflow-hidden select-none"
    >
      {/* Top / Main Area: Large Current Slide (pure slide, no Bible option) */}
      <div className="relative flex-1 min-h-0 w-full flex items-center justify-center bg-black overflow-hidden">
        <button
          type="button"
          onClick={() => {
            if (controlsVisible) {
              clearIdleTimer();
              setControlsVisible(false);
            } else {
              revealControls(true);
            }
          }}
          aria-label={controlsVisible ? 'Ocultar controles do slide' : 'Mostrar controles do slide'}
          className="relative flex h-full w-full items-center justify-center p-0 border-0 bg-black text-left cursor-pointer focus:outline-none"
        >
          <div className="h-full w-full flex items-center justify-center pointer-events-none">
            <SlideCanvas
              sermonTitle={sermon.title}
              mainPassage={sermon.mainPassage}
              topics={sermon.topics}
              currentTopicIndex={safeIndex}
              isBlackout={isBlackout}
              slideTheme={slideTheme}
              aspectRatio={sermon.presentationAspect || '16:9'}
              fullscreenLayout
              respectSlideTheme
              customVerseSlide={customVerseSlide}
              versesPerScreen={versesPerScreen}
            />
          </div>
        </button>

        {/* Discreet Auto-Hiding Top-Right Action Bar (Blackout, Native Fullscreen, Sair) */}
        <div
          className={`absolute top-0 inset-x-0 z-10 flex items-center justify-between gap-2 px-3 py-2.5 sm:px-5 sm:py-3.5 bg-gradient-to-b from-black/75 via-black/30 to-transparent transition-opacity duration-200 ${
            controlsVisible
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/75 px-3 py-1 backdrop-blur-md font-mono text-[11px] font-bold text-amber-400 tabular-nums shrink-0">
              {formatSlideCounter(safeIndex, totalTopics)}
              {isPreviewOnly && (
                <span className="text-[10px] uppercase tracking-wider text-amber-200/90 border-l border-white/20 pl-1.5">
                  Prévia
                </span>
              )}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {customVerseSlide && onClearCustomVerseSlide && (
              <button
                type="button"
                onClick={() => {
                  onClearCustomVerseSlide();
                  revealControls(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-500/25 px-3 py-1 text-xs font-semibold text-amber-100 backdrop-blur-md hover:bg-amber-500/35 transition-colors"
              >
                <span>Voltar aos Tópicos</span>
              </button>
            )}

            {onAdjustSlideFontScale && (() => {
              const effectiveScale = clampSlideFontScale(
                slideFontScale ??
                  (customVerseSlide
                    ? customVerseSlide.fontScale ?? 1.0
                    : activeTopic?.slide?.fontScale ?? activeTopic?.fontScale ?? 1.0)
              );
              return (
                <div
                  role="group"
                  aria-label="Ajustar tamanho da letra no Telão"
                  className="inline-flex items-center rounded-full border border-amber-400/40 bg-black/80 p-0.5 backdrop-blur-md text-[11px] font-bold"
                >
                  <button
                    type="button"
                    data-testid="slide-fullscreen-telao-font-dec-btn"
                    onClick={() => {
                      onAdjustSlideFontScale(-0.05);
                      revealControls(true);
                    }}
                    disabled={effectiveScale <= 0.75}
                    aria-label="Diminuir letra no Telão"
                    title="Diminuir letra no Telão"
                    className="inline-flex h-6 px-1.5 sm:px-2 items-center justify-center rounded-full text-slate-100 hover:bg-white/15 disabled:opacity-30 transition-colors"
                  >
                    A-
                  </button>
                  <span
                    data-testid="slide-fullscreen-telao-font-pct"
                    className="hidden sm:inline px-1 font-mono text-[10px] font-bold text-amber-300 tabular-nums"
                  >
                    Telão {Math.round(effectiveScale * 100)}%
                  </span>
                  <button
                    type="button"
                    data-testid="slide-fullscreen-telao-font-inc-btn"
                    onClick={() => {
                      onAdjustSlideFontScale(0.05);
                      revealControls(true);
                    }}
                    disabled={effectiveScale >= 1.5}
                    aria-label="Aumentar letra no Telão"
                    title="Aumentar letra no Telão"
                    className="inline-flex h-6 px-1.5 sm:px-2 items-center justify-center rounded-full text-amber-300 hover:bg-white/15 disabled:opacity-30 transition-colors"
                  >
                    A+
                  </button>
                </div>
              );
            })()}

            {onToggleBlackout && (
              <button
                type="button"
                data-testid="slide-fullscreen-blackout-btn"
                onClick={() => {
                  onToggleBlackout();
                  revealControls(true);
                }}
                aria-label={isBlackout ? 'Restaurar slide do blackout' : 'Ativar blackout'}
                title={isBlackout ? 'Restaurar slide (B)' : 'Blackout (B)'}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 sm:px-3 py-1 text-xs font-semibold backdrop-blur-md transition-colors ${
                  isBlackout
                    ? 'border-rose-400/70 bg-rose-500/35 text-rose-100 hover:bg-rose-500/45'
                    : 'border-white/20 bg-black/75 text-white hover:bg-white/15'
                }`}
              >
                {isBlackout ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{isBlackout ? 'Restaurar' : 'Blackout'}</span>
              </button>
            )}

            {canNativeFullscreen && (
              <button
                type="button"
                onClick={() => {
                  handleToggleNativeFullscreen();
                  revealControls(true);
                }}
                aria-label={
                  isNativeFullscreen
                    ? 'Sair da tela cheia do navegador'
                    : 'Expandir para tela cheia do navegador'
                }
                title={isNativeFullscreen ? 'Reduzir janela (F)' : 'Tela cheia total (F)'}
                className="inline-flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full border border-white/20 bg-black/75 text-white backdrop-blur-md hover:bg-white/15 transition-colors"
              >
                {isNativeFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            )}

            <button
              type="button"
              data-testid="slide-fullscreen-close-btn"
              onClick={handleClose}
              aria-label="Sair da tela cheia"
              title="Sair (Esc)"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/85 px-3 py-1 text-xs font-bold text-white backdrop-blur-md hover:bg-white/20 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Adjustable Outline Strip ("Tarja do Esboço" — local only, never shown on Telão) */}
      {isOutlineOpen ? (
        <section
          aria-label="Esboço do tópico atual"
          data-testid="slide-fullscreen-outline-strip"
          style={{ height: `${effectiveStripHeight}px` }}
          className="relative shrink-0 w-full flex flex-col border-t border-amber-500/40 bg-[#0B0F17] text-slate-100 select-text"
        >
          {/* Draggable top resize handle */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Arraste para aumentar ou diminuir a tarja do esboço"
            data-testid="slide-fullscreen-resize-handle"
            onPointerDown={handleResizePointerDown}
            className="flex h-3 w-full items-center justify-center cursor-row-resize touch-none bg-[#101622] hover:bg-amber-500/15 transition-colors shrink-0"
          >
            <span
              className={`h-1 w-12 rounded-full transition-colors ${
                isDraggingStrip ? 'bg-amber-400' : 'bg-white/25'
              }`}
            />
          </div>

          {/* Compact Single Header Row: Slide Nav + Strip Height Controls + Text Size + Hide */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0F1521] px-3 py-1.5 sm:px-5 shrink-0">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <button
                type="button"
                data-testid="slide-fullscreen-prev-btn"
                onClick={handlePrev}
                disabled={safeIndex === 0}
                aria-label="Slide anterior"
                title="Slide anterior (←)"
                className="inline-flex h-7 items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 text-[11px] font-bold text-white hover:bg-white/20 disabled:opacity-35 transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Anterior</span>
              </button>

              <span
                data-testid="slide-fullscreen-counter"
                className="font-mono text-[11px] font-bold text-amber-400 tabular-nums shrink-0 px-1"
              >
                {formatSlideCounter(safeIndex, totalTopics)}
              </span>

              <button
                type="button"
                data-testid="slide-fullscreen-next-btn"
                onClick={handleNext}
                disabled={safeIndex >= totalTopics - 1}
                aria-label="Próximo slide"
                title="Próximo slide (→)"
                className="inline-flex h-7 items-center gap-1 rounded-full bg-amber-500 px-2.5 text-[11px] font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-35 transition-colors"
              >
                <span className="hidden sm:inline">Próximo</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>

              <span className="hidden md:inline text-[11px] font-mono uppercase tracking-wider text-slate-400 pl-2 truncate max-w-[240px]">
                Esboço · {activeTopic?.title || sermon.title}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Adjust Strip Height (Diminuir / Aumentar) */}
              <div
                className="inline-flex items-center rounded-full border border-white/15 bg-black/50 p-0.5 text-[11px]"
                role="group"
                aria-label="Ajustar altura da tarja do esboço"
              >
                <button
                  type="button"
                  data-testid="slide-fullscreen-strip-shrink-btn"
                  onClick={() => handleAdjustStripHeight(-OUTLINE_STRIP_STEP_PX)}
                  disabled={effectiveStripHeight <= OUTLINE_STRIP_MIN_HEIGHT_PX}
                  aria-label="Diminuir tarja do esboço"
                  title="Diminuir tarja"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-slate-200 hover:bg-white/15 disabled:opacity-30 transition-colors"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="px-1.5 font-mono text-[10px] font-semibold text-amber-300 tabular-nums">
                  Tarja
                </span>
                <button
                  type="button"
                  data-testid="slide-fullscreen-strip-grow-btn"
                  onClick={() => handleAdjustStripHeight(OUTLINE_STRIP_STEP_PX)}
                  disabled={effectiveStripHeight >= maxStripHeight}
                  aria-label="Aumentar tarja do esboço"
                  title="Aumentar tarja"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-slate-200 hover:bg-white/15 disabled:opacity-30 transition-colors"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              {/* Adjust Outline Text Size (A- / A+) */}
              <div
                className="hidden sm:inline-flex items-center rounded-full border border-white/15 bg-black/50 p-0.5 text-[10px] font-bold"
                role="group"
                aria-label="Ajustar tamanho da letra do esboço"
              >
                <button
                  type="button"
                  data-testid="slide-fullscreen-font-dec-btn"
                  onClick={() => handleAdjustFontScale(-OUTLINE_STRIP_FONT_SCALE_STEP)}
                  disabled={outlineFontScale <= OUTLINE_STRIP_FONT_SCALE_MIN}
                  aria-label="Diminuir letra do esboço"
                  title="Diminuir letra"
                  className="inline-flex h-6 px-1.5 items-center justify-center rounded-full text-slate-200 hover:bg-white/15 disabled:opacity-30 transition-colors"
                >
                  A-
                </button>
                <button
                  type="button"
                  data-testid="slide-fullscreen-font-inc-btn"
                  onClick={() => handleAdjustFontScale(OUTLINE_STRIP_FONT_SCALE_STEP)}
                  disabled={outlineFontScale >= OUTLINE_STRIP_FONT_SCALE_MAX}
                  aria-label="Aumentar letra do esboço"
                  title="Aumentar letra"
                  className="inline-flex h-6 px-1.5 items-center justify-center rounded-full text-amber-300 hover:bg-white/15 disabled:opacity-30 transition-colors"
                >
                  A+
                </button>
              </div>

              {/* Collapse outline strip to give 100% space to slide */}
              <button
                type="button"
                data-testid="slide-fullscreen-strip-collapse-btn"
                onClick={() => setIsOutlineOpen(false)}
                aria-label="Recolher tarja do esboço"
                title="Ocultar esboço"
                className="inline-flex h-7 items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2 text-[11px] font-semibold text-slate-300 hover:bg-white/15 hover:text-white transition-colors"
              >
                <ChevronDown className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Ocultar</span>
              </button>
            </div>
          </div>

          {/* Scrollable Esboço Content (no Bible option) */}
          <div
            data-testid="slide-fullscreen-outline-content"
            className="flex-1 min-h-0 overflow-y-auto px-4 py-2.5 sm:px-6 sm:py-3"
          >
            <div className="mx-auto max-w-5xl space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4
                  style={{ fontSize: `${outlineTitleFontPx}px` }}
                  className="font-display font-bold text-amber-300 leading-snug"
                >
                  {activeTopic?.title || sermon.title}
                </h4>
                {activeTopic?.scriptureReference && (
                  <span className="font-mono text-[11px] font-semibold text-slate-400">
                    {activeTopic.scriptureReference}
                  </span>
                )}
              </div>

              {customVerseSlide && (
                <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-100">
                  <strong className="font-mono text-amber-300">
                    {customVerseSlide.reference} ({customVerseSlide.version}):
                  </strong>{' '}
                  {customVerseSlide.text}
                </div>
              )}

              {activeTopic?.scriptureText && !customVerseSlide && (
                <p
                  style={{ fontSize: `${outlineBodyFontPx}px` }}
                  className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 font-serif italic text-slate-200 leading-relaxed"
                >
                  “{activeTopic.scriptureText.replace(/^["“”']+|["“”']+$/g, '')}”
                </p>
              )}

              {outlineNotes.length > 0 ? (
                <ul className="space-y-1.5 pb-1">
                  {outlineNotes.map((note, idx) => (
                    <li
                      key={idx}
                      style={{ fontSize: `${outlineBodyFontPx}px` }}
                      className="flex items-start gap-2 font-serif text-slate-100 leading-relaxed"
                    >
                      <span className="mt-2 h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0" />
                      <span>{renderOutlineRichText(note)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-400 italic">
                  Nenhuma anotação de esboço cadastrada neste tópico.
                </p>
              )}
            </div>
          </div>
        </section>
      ) : (
        <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 rounded-full border border-white/20 bg-black/85 px-2.5 py-1.5 backdrop-blur-md shadow-2xl">
          <button
            type="button"
            data-testid="slide-fullscreen-prev-btn"
            onClick={handlePrev}
            disabled={safeIndex === 0}
            aria-label="Slide anterior"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-35 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            data-testid="slide-fullscreen-strip-expand-btn"
            onClick={() => setIsOutlineOpen(true)}
            aria-label="Mostrar tarja do esboço"
            className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 border border-amber-400/50 px-3 py-1 text-xs font-bold text-amber-200 hover:bg-amber-500/30 transition-colors"
          >
            <ChevronUp className="w-3.5 h-3.5" />
            <span data-testid="slide-fullscreen-counter" className="tabular-nums">
              Esboço · {formatSlideCounter(safeIndex, totalTopics)}
            </span>
          </button>

          <button
            type="button"
            data-testid="slide-fullscreen-next-btn"
            onClick={handleNext}
            disabled={safeIndex >= totalTopics - 1}
            aria-label="Próximo slide"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-35 transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>,
    document.body
  );
};
