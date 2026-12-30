import React, { useEffect, useState } from 'react';
import {
  CustomVerseSlide,
  SermonSlide,
  SermonTopic,
  SlideAspectRatio,
  SlideBackgroundPreset,
  SlideTheme,
  SlideVisualStyle,
  VersesPerTelaoScreen,
} from '../types';
import { stripOuterQuotes } from '../utils/sermonFormatting';
import { resolveBackgroundImageSrc } from '../utils/slideArt';
import {
  getSlideLayoutLabel,
  isLightVisualStyle,
  resolveSlideAspectClass,
  resolveTopicSlide,
} from '../utils/slideUtils';
import {
  clampSlideFontScale,
  clampVersesPerScreen,
  paginateRawScriptureText,
} from '../utils/versePagination';
import { getAdjacentSlideImageUrls } from '../utils/projectionDelta';

export const DEFAULT_BIBLE_BACKGROUND_IMAGE =
  '/assets/aistudio/Gemini_Generated_Image_7l3dsm7l3dsm7l3d_2058cbf8.jpeg';

const retainedSlideImageCache = new Map<string, HTMLImageElement>();

function retainAndDecodeImageUrl(url: string): void {
  if (!url || typeof Image === 'undefined') return;
  const existing = retainedSlideImageCache.get(url);
  if (existing) {
    // Refresh LRU order
    retainedSlideImageCache.delete(url);
    retainedSlideImageCache.set(url, existing);
    return;
  }
  const img = new Image();
  img.referrerPolicy = 'no-referrer';
  img.decoding = 'async';
  img.src = url;
  if (typeof img.decode === 'function') {
    img.decode().catch(() => {});
  }
  retainedSlideImageCache.set(url, img);
  if (retainedSlideImageCache.size > 60) {
    const oldestKey = retainedSlideImageCache.keys().next().value;
    if (oldestKey) {
      retainedSlideImageCache.delete(oldestKey);
    }
  }
}

interface SlideCanvasProps {
  sermonTitle: string;
  mainPassage?: string;
  topics: SermonTopic[];
  currentTopicIndex: number;
  isBlackout: boolean;
  slideTheme: SlideTheme;
  aspectRatio?: SlideAspectRatio;
  visualStyleOverride?: SlideVisualStyle;
  backgroundPresetOverride?: SlideBackgroundPreset;
  customVerseSlide?: CustomVerseSlide | null;
  fullscreenLayout?: boolean;
  compact?: boolean;
  respectSlideTheme?: boolean;
  versePaginationIndex?: number;
  onVersePaginationChange?: (index: number) => void;
  versesPerScreen?: VersesPerTelaoScreen;
}

export function getSlideThemeClasses(slideTheme: SlideTheme): string {
  switch (slideTheme) {
    case 'gold':
      return 'bg-gradient-to-br from-[#23190B] via-[#120D06] to-[#070503] text-amber-50 border-amber-500/45';
    case 'minimal':
      return 'bg-gradient-to-br from-[#0F172A] via-[#09101E] to-[#04070E] text-slate-50 border-sky-400/25';
    case 'warm':
      return 'bg-gradient-to-br from-[#241814] via-[#140D0B] to-[#080504] text-amber-50 border-orange-400/30';
    case 'noir':
    default:
      return 'bg-gradient-to-br from-[#0B1019] via-[#06090F] to-[#020306] text-slate-100 border-slate-800';
  }
}

function getScrimClasses(
  visualStyle: SlideVisualStyle | undefined,
  hasBackgroundImage: boolean
): string {
  if (!hasBackgroundImage) return '';
  switch (visualStyle) {
    case 'airy':
      return 'bg-gradient-to-br from-[#FFFDF9]/82 via-[#FAF5EA]/72 to-[#F5EEDB]/68';
    case 'minimal_editorial':
      return 'bg-gradient-to-br from-[#FCFBF8]/84 via-[#F8F5EE]/74 to-[#EFEAE0]/68';
    case 'dramatic':
      return 'bg-gradient-to-t from-black/82 via-black/58 to-black/68';
    case 'documentary':
      return 'bg-gradient-to-t from-[#110D0A]/80 via-[#15110E]/54 to-[#0C0A08]/62';
    case 'cinematic':
    default:
      return 'bg-gradient-to-t from-[#05080F]/82 via-[#070B14]/56 to-[#05080F]/62';
  }
}

function getPreviewWidthConstraint(
  aspectRatio: SlideAspectRatio,
  compact: boolean
): string {
  if (compact) return 'w-full';
  switch (aspectRatio) {
    case '9:16':
      return 'w-full max-w-xs mx-auto';
    case '1:1':
      return 'w-full max-w-xl mx-auto';
    case '4:3':
      return 'w-full max-w-2xl mx-auto';
    case '21:9':
      return 'w-full max-w-5xl mx-auto';
    case '16:10':
    case '16:9':
    default:
      return 'w-full max-w-4xl mx-auto';
  }
}

function scaledClampStyle(
  scale: number,
  fullscreenLayout: boolean,
  compact: boolean,
  specs: {
    compactPx: number;
    previewMin: number;
    previewVw: number;
    previewMax: number;
    fullMin: number;
    fullVw: number;
    fullMax: number;
  }
): React.CSSProperties | undefined {
  if (scale === 1.0 && !fullscreenLayout && !compact) return undefined;
  if (compact) {
    const compScale = 1 + (scale - 1) * 0.65;
    return { fontSize: `${Math.round(specs.compactPx * compScale * 10) / 10}px` };
  }
  if (fullscreenLayout) {
    const min = Math.round(specs.fullMin * scale * 10) / 10;
    const vw = Math.round(specs.fullVw * scale * 100) / 100;
    const max = Math.round(specs.fullMax * scale * 10) / 10;
    return { fontSize: `clamp(${min}px, ${vw}vw, ${max}px)` };
  }
  const min = Math.round(specs.previewMin * scale * 10) / 10;
  const vw = Math.round(specs.previewVw * scale * 100) / 100;
  const max = Math.round(specs.previewMax * scale * 10) / 10;
  return { fontSize: `clamp(${min}px, ${vw}vw, ${max}px)` };
}

function parseVerseDisplayLines(raw: string): Array<{ num?: string; body: string }> {
  const cleaned = stripOuterQuotes(raw).trim();
  if (!cleaned) return [];
  return cleaned
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^(\d{1,3})\s+(.+)$/);
      if (m) {
        return { num: m[1], body: m[2].trim() };
      }
      return { body: line };
    });
}

export const SlideCanvas: React.FC<SlideCanvasProps> = ({
  sermonTitle,
  mainPassage,
  topics,
  currentTopicIndex,
  isBlackout,
  slideTheme,
  aspectRatio = '16:9',
  visualStyleOverride,
  backgroundPresetOverride,
  customVerseSlide,
  fullscreenLayout = false,
  compact = false,
  respectSlideTheme = false,
  versePaginationIndex,
  onVersePaginationChange,
  versesPerScreen = 2,
}) => {
  const safeIndex = Math.min(Math.max(0, currentTopicIndex), Math.max(0, topics.length - 1));
  const currentTopic = topics[safeIndex];
  const resolvedSlide: SermonSlide | null = currentTopic
    ? resolveTopicSlide(currentTopic, safeIndex, slideTheme)
    : null;

  const [internalVersePage, setInternalVersePage] = useState(0);
  const [failedBgSrc, setFailedBgSrc] = useState<string | null>(null);

  useEffect(() => {
    setInternalVersePage(0);
  }, [safeIndex, resolvedSlide?.scriptureReference, versesPerScreen]);

  useEffect(() => {
    if (compact || typeof Image === 'undefined') return;
    const urls = getAdjacentSlideImageUrls(topics, safeIndex);
    const thirdAhead = topics[safeIndex + 3];
    const thirdUrl = String(
      thirdAhead?.customBackgroundUrl ?? thirdAhead?.slide?.customBackgroundUrl ?? ''
    ).trim();
    if (thirdUrl && thirdUrl !== 'none' && thirdUrl !== 'solid' && !urls.includes(thirdUrl)) {
      urls.push(thirdUrl);
    }
    if (fullscreenLayout) {
      urls.push(DEFAULT_BIBLE_BACKGROUND_IMAGE);
    }
    for (const url of urls) {
      retainAndDecodeImageUrl(url);
    }
  }, [topics, safeIndex, compact, fullscreenLayout]);

  const activeTheme: SlideTheme =
    respectSlideTheme && resolvedSlide ? resolvedSlide.theme : slideTheme;

  const activeVisualStyle =
    visualStyleOverride && visualStyleOverride !== 'ai'
      ? visualStyleOverride
      : resolvedSlide?.visualStyle;

  const isOriginalSlide = Boolean(
    !isBlackout &&
      !customVerseSlide &&
      resolvedSlide &&
      (resolvedSlide.preserveOriginalVisual || activeVisualStyle === 'original')
  );

  const activePreset = backgroundPresetOverride || resolvedSlide?.backgroundPreset;
  const activeCustomBg = currentTopic?.customBackgroundUrl ?? resolvedSlide?.customBackgroundUrl;
  const hasExplicitNoPhoto = activeCustomBg === 'none' || activeCustomBg === 'solid';
  const presetFallbackSrc =
    !isOriginalSlide && !hasExplicitNoPhoto
      ? resolveBackgroundImageSrc(activePreset, activeVisualStyle)
      : null;
  const customBibleBannerImageUrl = customVerseSlide?.backgroundImageUrl?.trim() || null;
  const customBibleBannerColor =
    !customBibleBannerImageUrl && customVerseSlide?.backgroundColor?.trim()
      ? customVerseSlide.backgroundColor.trim()
      : null;
  const hasCustomBibleBanner = Boolean(customBibleBannerImageUrl || customBibleBannerColor);
  const isBibleLightInk = hasCustomBibleBanner && customVerseSlide?.textMode !== 'dark';

  const primaryBgImageSrc = isBlackout
    ? null
    : customVerseSlide
    ? customBibleBannerImageUrl
      ? customBibleBannerImageUrl
      : customBibleBannerColor
      ? null
      : DEFAULT_BIBLE_BACKGROUND_IMAGE
    : !hasExplicitNoPhoto
    ? (activeCustomBg && activeCustomBg.trim()) || presetFallbackSrc
    : null;

  useEffect(() => {
    setFailedBgSrc(null);
  }, [primaryBgImageSrc]);

  const bgImageSrc =
    primaryBgImageSrc && primaryBgImageSrc !== failedBgSrc
      ? primaryBgImageSrc
      : !isBlackout &&
        customVerseSlide &&
        customBibleBannerImageUrl &&
        primaryBgImageSrc === failedBgSrc
      ? DEFAULT_BIBLE_BACKGROUND_IMAGE
      : !isBlackout &&
        !customVerseSlide &&
        !isOriginalSlide &&
        presetFallbackSrc &&
        presetFallbackSrc !== primaryBgImageSrc &&
        presetFallbackSrc !== failedBgSrc
      ? presetFallbackSrc
      : null;

  const hasPureOriginalImage = Boolean(
    isOriginalSlide &&
      bgImageSrc &&
      !resolvedSlide?.headline &&
      (resolvedSlide?.keyPoints?.length || 0) === 0
  );

  const slideFontScale = clampSlideFontScale(
    currentTopic?.fontScale ?? resolvedSlide?.fontScale ?? 1.0
  );
  const verseFontScale = clampSlideFontScale(
    customVerseSlide?.fontScale ?? slideFontScale
  );

  const isLightMode =
    !isBlackout &&
    !isOriginalSlide &&
    (customVerseSlide ? !isBibleLightInk : isLightVisualStyle(activeVisualStyle));
  const aspectClass = resolveSlideAspectClass(aspectRatio);

  const containerPadding = hasPureOriginalImage
    ? fullscreenLayout
      ? aspectRatio === '16:9'
        ? 'h-full w-full p-0'
        : `${aspectClass} max-h-full max-w-full w-full m-auto p-0`
      : compact
      ? `${aspectClass} w-full rounded-xl border border-slate-800 p-0`
      : `${aspectClass} ${getPreviewWidthConstraint(aspectRatio, false)} rounded-2xl border border-slate-800 shadow-2xl p-0`
    : fullscreenLayout
    ? aspectRatio === '16:9'
      ? 'h-full w-full p-8 sm:p-16'
      : `${aspectClass} max-h-full max-w-full w-full m-auto p-6 sm:p-12`
    : compact
    ? `${aspectClass} w-full rounded-xl border p-3.5`
    : `${aspectClass} ${getPreviewWidthConstraint(
        aspectRatio,
        false
      )} rounded-2xl border shadow-2xl p-6 sm:p-10`;

  const surfaceClasses = isBlackout
    ? 'bg-black border-black text-black select-none'
    : customVerseSlide
    ? isBibleLightInk
      ? 'bg-[#0B1D3A] text-white border-transparent select-none'
      : hasCustomBibleBanner
      ? 'bg-[#F6F1E3] text-[#1C1917] border-transparent select-none'
      : 'bg-white text-[#0B2545] border-transparent select-none'
    : isOriginalSlide
    ? 'bg-[#080B11] text-white border-slate-800'
    : isLightMode
    ? 'bg-[#FAF6EC] text-stone-900 border-[#DED7C8]'
    : getSlideThemeClasses(activeTheme);

  const biblePrimaryInk = isBibleLightInk
    ? 'text-white'
    : hasCustomBibleBanner
    ? 'text-[#1C1917]'
    : 'text-[#0B2545]';
  const bibleSecondaryInk = isBibleLightInk
    ? 'text-amber-300'
    : hasCustomBibleBanner
    ? 'text-[#8C5B00]'
    : 'text-[#103D87]';
  const bibleMutedInk = isBibleLightInk
    ? 'text-white/80'
    : hasCustomBibleBanner
    ? 'text-[#1C1917]/75'
    : 'text-[#0B2545]/85';

  const inkPrimary = customVerseSlide
    ? biblePrimaryInk
    : isLightMode
    ? 'text-stone-950'
    : 'text-white';
  const inkSecondary = customVerseSlide
    ? bibleSecondaryInk
    : isLightMode
    ? 'text-stone-700'
    : 'text-amber-100/85';
  const inkMuted = customVerseSlide
    ? bibleMutedInk
    : isLightMode
    ? 'text-stone-500'
    : 'text-slate-300/85';
  const inkEyebrow = customVerseSlide
    ? biblePrimaryInk
    : isLightMode
    ? 'text-[#8C5B00]'
    : 'text-amber-400';
  const dividerClass = customVerseSlide
    ? isBibleLightInk
      ? 'border-white/20'
      : hasCustomBibleBanner
      ? 'border-[#1C1917]/15'
      : 'border-[#0B2545]/20'
    : isLightMode
    ? 'border-stone-900/12'
    : 'border-white/10';
  const accentLineClass = customVerseSlide
    ? isBibleLightInk
      ? 'via-amber-300/75'
      : 'via-[#103D87]/70'
    : isLightMode
    ? 'via-[#D99B00]/80'
    : 'via-amber-400/80';
  const cardSurfaceClass = isLightMode
    ? 'border-[#D8D0C0] bg-white/75 backdrop-blur-[2px] text-stone-900'
    : 'border-white/12 bg-black/35 backdrop-blur-[2px] text-slate-100';
  const pointTextClass = isLightMode ? 'text-stone-900' : 'text-slate-100';
  const quoteBoxClass = isLightMode
    ? 'border-[#D99B00]/35 bg-white/78 backdrop-blur-[2px]'
    : 'border-amber-400/25 bg-black/40 backdrop-blur-[2px]';
  const quoteTextClass = isLightMode ? 'text-stone-900' : 'text-white';

  const isMinimalEditorial = activeVisualStyle === 'minimal_editorial';
  const isNarrowRatio =
    aspectRatio === '1:1' || aspectRatio === '9:16' || aspectRatio === '4:3';

  const headlineStyle = scaledClampStyle(slideFontScale, fullscreenLayout, compact, {
    compactPx: 12,
    previewMin: isNarrowRatio ? 20 : 22,
    previewVw: isNarrowRatio ? 2.6 : 2.8,
    previewMax: isNarrowRatio ? 28 : 34,
    fullMin: 32,
    fullVw: 3.6,
    fullMax: 56,
  });

  const subtitleStyle = scaledClampStyle(slideFontScale, fullscreenLayout, compact, {
    compactPx: 9,
    previewMin: 12,
    previewVw: 1.35,
    previewMax: 16,
    fullMin: 18,
    fullVw: 1.7,
    fullMax: 24,
  });

  const pointStyle = scaledClampStyle(slideFontScale, fullscreenLayout, compact, {
    compactPx: 8,
    previewMin: 12,
    previewVw: 1.25,
    previewMax: 14.5,
    fullMin: 16,
    fullVw: 1.35,
    fullMax: 20,
  });

  const quoteStyle = scaledClampStyle(slideFontScale, fullscreenLayout, compact, {
    compactPx: 10,
    previewMin: 15,
    previewVw: 1.75,
    previewMax: 23,
    fullMin: 22,
    fullVw: 2.3,
    fullMax: 34,
  });

  const stepCount = clampVersesPerScreen(versesPerScreen);

  const renderSlideBody = (slide: SermonSlide) => {
    const keyPoints = slide.keyPoints.slice(
      0,
      aspectRatio === '1:1' || aspectRatio === '9:16' ? 2 : 3
    );
    const hasPoints = keyPoints.length > 0;
    const hasScripture = Boolean(slide.scriptureReference);
    const quoteBody = stripOuterQuotes(
      slide.scriptureText || slide.scriptureReference || ''
    );

    // 1. HERO LAYOUT
    if (slide.layout === 'hero') {
      return (
        <div
          className={`relative z-10 my-auto w-full mx-auto text-center ${
            compact ? 'px-1 space-y-1.5' : 'px-2 sm:px-6 max-w-4xl space-y-4'
          }`}
        >
          {slide.eyebrow && (
            <span
              className={`inline-block font-mono font-bold uppercase tracking-[0.24em] ${inkEyebrow} ${
                compact ? 'text-[8px]' : 'text-[11px]'
              }`}
            >
              {slide.eyebrow}
            </span>
          )}

          <h3
            style={headlineStyle}
            className={`font-display font-extrabold tracking-tight leading-[1.08] ${inkPrimary} text-balance ${
              compact ? 'font-bold line-clamp-2' : ''
            }`}
          >
            {slide.headline}
          </h3>

          {!compact && (
            <div
              className={`mx-auto h-0.5 w-16 bg-gradient-to-r from-transparent ${accentLineClass} to-transparent`}
            />
          )}

          {slide.subtitle && !compact && (
            <p
              style={subtitleStyle}
              className={`mx-auto max-w-2xl font-sans font-medium ${inkSecondary} leading-snug`}
            >
              {slide.subtitle}
            </p>
          )}

          {hasPoints && !isMinimalEditorial && (
            <div
              className={`mx-auto grid gap-2 ${
                compact
                  ? 'grid-cols-1 gap-1'
                  : isNarrowRatio
                  ? 'grid-cols-1 max-w-md'
                  : keyPoints.length >= 3
                  ? 'grid-cols-1 sm:grid-cols-3 max-w-4xl'
                  : keyPoints.length === 2
                  ? 'grid-cols-1 sm:grid-cols-2 max-w-3xl'
                  : 'grid-cols-1 max-w-xl'
              }`}
            >
              {keyPoints.map((pt, idx) => (
                <div
                  key={idx}
                  className={`rounded-lg border ${cardSurfaceClass} ${
                    compact ? 'px-2 py-0.5 truncate' : 'px-3.5 py-2 text-center'
                  }`}
                >
                  <p
                    style={pointStyle}
                    className={`font-sans font-semibold ${pointTextClass} leading-snug ${
                      compact ? 'truncate' : ''
                    }`}
                  >
                    {pt}
                  </p>
                </div>
              ))}
            </div>
          )}

          {hasScripture && !compact && (
            <div className={`mx-auto max-w-3xl border-t ${dividerClass} pt-3`}>
              <p
                style={subtitleStyle}
                className={`font-serif italic ${inkSecondary} leading-relaxed line-clamp-2`}
              >
                “{quoteBody}”
              </p>
              <span
                className={`mt-1 block font-mono text-xs font-bold tracking-wider ${inkEyebrow}`}
              >
                — {slide.scriptureReference}
              </span>
            </div>
          )}

          {hasScripture && compact && (
            <p className={`text-[9px] font-serif italic ${inkEyebrow} truncate`}>
              {slide.scriptureReference}
            </p>
          )}
        </div>
      );
    }

    // 2. SCRIPTURE LAYOUT
    if (slide.layout === 'scripture') {
      return (
        <div
          className={`relative z-10 my-auto w-full mx-auto text-center ${
            compact ? 'px-1 space-y-1.5' : 'px-2 sm:px-6 max-w-4xl space-y-4'
          }`}
        >
          <div className="space-y-1">
            {slide.eyebrow && !compact && (
              <span
                className={`inline-block font-mono text-[10px] sm:text-xs font-bold uppercase tracking-[0.2em] ${inkEyebrow}`}
              >
                {slide.eyebrow}
              </span>
            )}
            <h3
              style={scaledClampStyle(slideFontScale, fullscreenLayout, compact, {
                compactPx: 11,
                previewMin: 16,
                previewVw: 1.9,
                previewMax: 24,
                fullMin: 22,
                fullVw: 2.3,
                fullMax: 32,
              })}
              className={`font-display font-bold tracking-tight ${inkPrimary} ${
                compact ? 'line-clamp-1' : ''
              }`}
            >
              {slide.headline}
            </h3>
          </div>

          {hasScripture ? (
            (() => {
              const rawScriptureText =
                slide.scriptureText || slide.scriptureReference || '';
              const verseChunks = paginateRawScriptureText(
                rawScriptureText,
                stepCount,
                slide.scriptureReference
              );
              const activeVerseIdx = Math.min(
                Math.max(0, versePaginationIndex ?? internalVersePage),
                Math.max(0, verseChunks.length - 1)
              );
              const currentChunk = verseChunks[activeVerseIdx];
              const chunkLines = parseVerseDisplayLines(
                currentChunk?.text || quoteBody
              );
              const displayReference =
                currentChunk?.reference || slide.scriptureReference;

              return (
                <div
                  className={`rounded-2xl border ${quoteBoxClass} mx-auto ${
                    compact ? 'p-2' : 'px-5 py-4 sm:px-7 sm:py-5'
                  }`}
                >
                  <div className={`space-y-2 ${compact ? 'line-clamp-3' : ''}`}>
                    {chunkLines.length > 0 ? (
                      chunkLines.map((ln, lIdx) => (
                        <p
                          key={lIdx}
                          style={quoteStyle}
                          className={`font-serif italic ${quoteTextClass} leading-relaxed`}
                        >
                          {ln.num && (
                            <sup
                              className={`mr-1.5 font-mono not-italic font-bold ${inkEyebrow}`}
                            >
                              {ln.num}
                            </sup>
                          )}
                          {chunkLines.length === 1 && !ln.num
                            ? `“${ln.body}”`
                            : ln.body}
                        </p>
                      ))
                    ) : (
                      <p
                        style={quoteStyle}
                        className={`font-serif italic ${quoteTextClass} leading-relaxed`}
                      >
                        “{quoteBody}”
                      </p>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span
                      className={`font-mono font-bold tracking-wider ${inkEyebrow} ${
                        fullscreenLayout
                          ? 'text-lg sm:text-xl'
                          : compact
                          ? 'text-[9px]'
                          : 'text-xs sm:text-sm'
                      }`}
                    >
                      — {displayReference}
                    </span>

                    {verseChunks.length > 1 && !compact && (
                      <div
                        className={`flex items-center gap-1.5 font-mono text-xs font-bold px-2.5 py-1 rounded-lg border tabular-nums ${
                          isLightMode
                            ? 'bg-amber-100/90 text-stone-900 border-amber-300'
                            : 'bg-black/60 text-amber-300 border-amber-400/30'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const next = Math.max(0, activeVerseIdx - 1);
                            setInternalVersePage(next);
                            onVersePaginationChange?.(next);
                          }}
                          disabled={activeVerseIdx === 0}
                          aria-label="Versículo anterior no slide"
                          className="hover:opacity-100 opacity-75 disabled:opacity-30 cursor-pointer px-1"
                        >
                          &lt;
                        </button>
                        <span>
                          {activeVerseIdx + 1}/{verseChunks.length}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const next = Math.min(
                              verseChunks.length - 1,
                              activeVerseIdx + 1
                            );
                            setInternalVersePage(next);
                            onVersePaginationChange?.(next);
                          }}
                          disabled={activeVerseIdx === verseChunks.length - 1}
                          aria-label="Próximo versículo no slide"
                          className="hover:opacity-100 opacity-75 disabled:opacity-30 cursor-pointer px-1"
                        >
                          &gt;
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()
          ) : (
            slide.subtitle && (
              <p
                style={subtitleStyle}
                className={`font-serif italic ${inkSecondary} leading-relaxed`}
              >
                {slide.subtitle}
              </p>
            )
          )}

          {hasPoints && !compact && !isMinimalEditorial && (
            <div
              className={`grid gap-2 pt-1 ${
                keyPoints.length >= 2 && !isNarrowRatio
                  ? 'grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-1 max-w-xl mx-auto'
              }`}
            >
              {keyPoints.slice(0, 2).map((pt, idx) => (
                <div
                  key={idx}
                  className={`rounded-lg border ${cardSurfaceClass} px-3.5 py-2 text-left flex items-center gap-2.5`}
                >
                  <span
                    className={`font-mono text-xs font-bold ${inkEyebrow} tabular-nums shrink-0`}
                  >
                    0{idx + 1}
                  </span>
                  <span
                    style={pointStyle}
                    className={`font-sans font-medium ${pointTextClass} leading-snug`}
                  >
                    {pt}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    // 3. APPEAL LAYOUT
    if (slide.layout === 'appeal') {
      return (
        <div
          className={`relative z-10 my-auto w-full mx-auto ${
            compact ? 'px-1 space-y-1.5' : 'px-2 sm:px-5 max-w-4xl space-y-4'
          }`}
        >
          <div
            className={`rounded-2xl border ${quoteBoxClass} text-center ${
              compact ? 'p-2.5 space-y-1' : 'p-5 sm:p-7 space-y-3.5'
            }`}
          >
            <span
              className={`inline-block font-mono font-bold uppercase tracking-[0.22em] ${inkEyebrow} ${
                compact ? 'text-[8px]' : 'text-[11px]'
              }`}
            >
              {slide.eyebrow || 'APLICAÇÃO & ORAÇÃO'}
            </span>

            <h3
              style={headlineStyle}
              className={`font-display font-extrabold tracking-tight leading-tight ${inkPrimary} text-balance ${
                compact ? 'line-clamp-2' : ''
              }`}
            >
              {slide.headline}
            </h3>

            {slide.subtitle && !compact && (
              <p
                style={subtitleStyle}
                className={`mx-auto max-w-2xl font-sans font-medium ${inkSecondary}`}
              >
                {slide.subtitle}
              </p>
            )}

            {hasPoints && (
              <div
                className={`grid gap-2 pt-1 ${
                  compact
                    ? 'grid-cols-1 gap-1'
                    : isNarrowRatio
                    ? 'grid-cols-1 max-w-md mx-auto'
                    : keyPoints.length === 3
                    ? 'grid-cols-1 sm:grid-cols-3'
                    : keyPoints.length === 2
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : 'grid-cols-1 max-w-lg mx-auto'
                }`}
              >
                {keyPoints.map((pt, idx) => (
                  <div
                    key={idx}
                    className={`rounded-xl border ${cardSurfaceClass} text-left ${
                      compact ? 'px-2 py-0.5 truncate' : 'px-3 py-2'
                    }`}
                  >
                    <p
                      style={pointStyle}
                      className={`font-sans font-semibold ${pointTextClass} leading-snug ${
                        compact ? 'truncate' : ''
                      }`}
                    >
                      {compact ? `• ${pt}` : pt}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {hasScripture && !compact && (
              <p
                style={subtitleStyle}
                className={`font-serif italic ${inkSecondary} pt-1`}
              >
                “{quoteBody}” —{' '}
                <span className={`font-mono not-italic font-bold ${inkEyebrow}`}>
                  {slide.scriptureReference}
                </span>
              </p>
            )}
          </div>
        </div>
      );
    }

    // 4. POINTS LAYOUT (Default)
    return (
      <div
        className={`relative z-10 my-auto w-full mx-auto ${
          compact ? 'px-0.5 space-y-1.5' : 'px-1 sm:px-5 max-w-5xl space-y-4'
        }`}
      >
        <div className="text-left space-y-1">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className={`${compact ? 'w-4 h-0.5' : 'w-8 h-0.5'} ${
                isLightMode ? 'bg-[#D99B00]' : 'bg-amber-400'
              } rounded-full shrink-0`}
            />
            {slide.eyebrow && !compact && (
              <span
                className={`font-mono text-[10px] sm:text-xs font-bold uppercase tracking-[0.2em] ${inkEyebrow}`}
              >
                {slide.eyebrow}
              </span>
            )}
          </div>
          <h3
            style={headlineStyle}
            className={`font-display font-extrabold tracking-tight leading-tight ${inkPrimary} text-balance ${
              compact ? 'line-clamp-2' : ''
            }`}
          >
            {slide.headline}
          </h3>
          {slide.subtitle && !compact && (
            <p
              style={subtitleStyle}
              className={`mt-1 font-sans ${inkSecondary} font-medium`}
            >
              {slide.subtitle}
            </p>
          )}
        </div>

        {hasPoints && (
          <div
            className={`grid gap-2 ${
              compact
                ? 'grid-cols-1 gap-1'
                : isNarrowRatio
                ? 'grid-cols-1'
                : keyPoints.length === 3
                ? 'grid-cols-1 sm:grid-cols-3'
                : keyPoints.length === 2
                ? 'grid-cols-1 sm:grid-cols-2'
                : 'grid-cols-1'
            }`}
          >
            {keyPoints.map((pt, pIdx) => (
              <div
                key={pIdx}
                className={`rounded-xl border ${cardSurfaceClass} border-t-2 ${
                  isLightMode ? 'border-t-[#D99B00]' : 'border-t-amber-400/70'
                } text-left ${compact ? 'px-2 py-1 truncate' : 'px-3.5 py-3'}`}
              >
                {!compact && (
                  <span
                    className={`block font-mono text-[10px] font-bold uppercase tracking-wider ${inkEyebrow} mb-1 tabular-nums`}
                  >
                    0{pIdx + 1}
                  </span>
                )}
                <p
                  style={pointStyle}
                  className={`font-sans font-medium ${pointTextClass} leading-snug ${
                    compact ? 'truncate' : ''
                  }`}
                >
                  {compact ? `${pIdx + 1}. ${pt}` : pt}
                </p>
              </div>
            ))}
          </div>
        )}

        {hasScripture && !compact && (
          <div
            className={`border-t ${dividerClass} pt-3 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2`}
          >
            <p
              style={subtitleStyle}
              className={`font-serif italic ${inkSecondary} leading-relaxed line-clamp-2`}
            >
              “{quoteBody}”
            </p>
            <span
              className={`font-mono font-bold tracking-wide ${inkEyebrow} shrink-0 text-xs sm:text-sm`}
            >
              — {slide.scriptureReference}
            </span>
          </div>
        )}

        {hasScripture && compact && (
          <p className={`text-[9px] ${inkEyebrow} font-serif italic truncate`}>
            {slide.scriptureReference}
          </p>
        )}
      </div>
    );
  };

  const customVerseLines = customVerseSlide
    ? parseVerseDisplayLines(customVerseSlide.text)
    : [];

  const customVerseTextStyle = scaledClampStyle(
    verseFontScale,
    fullscreenLayout,
    compact,
    {
      compactPx: 11,
      previewMin: 18,
      previewVw: 2.3,
      previewMax: 32,
      fullMin: 24,
      fullVw: 3.1,
      fullMax: 48,
    }
  );

  const renderOriginalTextSlideBody = (slide: SermonSlide) => {
    const keyPoints = slide.keyPoints.slice(0, compact ? 3 : 6);
    const hasPoints = keyPoints.length > 0;
    const hasScripture = Boolean(slide.scriptureReference);
    const quoteBody = stripOuterQuotes(
      slide.scriptureText || slide.scriptureReference || ''
    );

    return (
      <div
        className={`relative z-10 my-auto w-full mx-auto ${
          compact ? 'px-1 space-y-1' : 'px-2 sm:px-6 max-w-5xl space-y-4'
        }`}
      >
        {slide.headline && (
          <h3
            style={headlineStyle}
            className={`font-sans font-bold tracking-tight leading-tight text-white ${
              hasPoints ? 'text-left' : 'text-center'
            } ${compact ? 'line-clamp-2' : ''}`}
          >
            {slide.headline}
          </h3>
        )}

        {slide.subtitle && !compact && (
          <p
            style={subtitleStyle}
            className={`font-sans text-slate-200 leading-snug ${
              hasPoints ? 'text-left' : 'text-center'
            }`}
          >
            {slide.subtitle}
          </p>
        )}

        {hasPoints && (
          <ul className={compact ? 'space-y-0.5' : 'space-y-2.5 pt-1'}>
            {keyPoints.map((pt, pIdx) => (
              <li
                key={pIdx}
                style={pointStyle}
                className={`flex items-start gap-2.5 font-sans text-slate-100 leading-snug ${
                  compact ? 'truncate' : ''
                }`}
              >
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-slate-300 shrink-0" />
                <span className={compact ? 'truncate' : ''}>{pt}</span>
              </li>
            ))}
          </ul>
        )}

        {hasScripture && !compact && (
          <div className="pt-3 border-t border-white/10 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
            <p
              style={subtitleStyle}
              className="font-serif italic text-slate-200 leading-relaxed line-clamp-2"
            >
              “{quoteBody}”
            </p>
            <span className="font-mono font-semibold text-slate-300 shrink-0 text-xs sm:text-sm">
              — {slide.scriptureReference}
            </span>
          </div>
        )}
      </div>
    );
  };

  const surfaceStyle: React.CSSProperties | undefined =
    !isBlackout && customBibleBannerColor
      ? { backgroundColor: customBibleBannerColor }
      : undefined;

  return (
    <div
      style={surfaceStyle}
      className={`relative overflow-hidden flex flex-col justify-between ${
        fullscreenLayout ? 'transition-none' : 'transition-colors duration-150'
      } ${containerPadding} ${surfaceClasses}`}
    >
      {/* Background artwork photo + visual style scrim when present */}
      {!isBlackout && bgImageSrc && (
        <>
          <img
            src={bgImageSrc}
            alt={
              customVerseSlide
                ? hasCustomBibleBanner
                  ? 'Banner de Fundo da Bíblia'
                  : 'Fundo Padrão Bíblia Videira'
                : isOriginalSlide
                ? resolvedSlide?.headline || currentTopic?.title || 'Slide PowerPoint'
                : ''
            }
            aria-hidden={!isOriginalSlide && !customVerseSlide}
            referrerPolicy="no-referrer"
            decoding={fullscreenLayout ? 'sync' : 'async'}
            onError={() => setFailedBgSrc(bgImageSrc)}
            className={`pointer-events-none absolute inset-0 h-full w-full ${
              isOriginalSlide
                ? 'object-contain object-center bg-black'
                : 'object-cover object-center'
            }`}
          />
          {!hasPureOriginalImage && (!customVerseSlide || hasCustomBibleBanner) && (
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 ${
                customVerseSlide
                  ? isBibleLightInk
                    ? 'bg-gradient-to-t from-black/68 via-black/48 to-black/58'
                    : 'bg-gradient-to-br from-[#FFFDF9]/80 via-[#FAF5EA]/70 to-[#F5EEDB]/66'
                  : isOriginalSlide
                  ? 'bg-black/55'
                  : getScrimClasses(activeVisualStyle, true)
              }`}
            />
          )}
        </>
      )}

      {/* Subtle lighting texture for custom solid color Bible banners */}
      {!isBlackout && customBibleBannerColor && (
        <>
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 ${
              isBibleLightInk
                ? 'bg-[radial-gradient(circle_at_88%_12%,rgba(251,191,36,0.14),transparent_48%),radial-gradient(circle_at_12%_90%,rgba(255,255,255,0.06),transparent_48%)]'
                : 'bg-[radial-gradient(circle_at_88%_12%,rgba(217,155,0,0.10),transparent_48%),radial-gradient(circle_at_12%_90%,rgba(11,37,69,0.05),transparent_48%)]'
            }`}
          />
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 top-0 ${
              compact ? 'h-0.5' : 'h-1'
            } bg-gradient-to-r from-transparent ${accentLineClass} to-transparent`}
          />
        </>
      )}

      {/* Subtle architectural PowerPoint lighting & framing */}
      {!isBlackout && !isOriginalSlide && !customVerseSlide && (
        <>
          {!bgImageSrc && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_90%_8%,rgba(245,158,11,0.13),transparent_45%),radial-gradient(circle_at_10%_95%,rgba(245,158,11,0.06),transparent_45%)]"
            />
          )}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 top-0 ${
              compact ? 'h-0.5' : 'h-1'
            } bg-gradient-to-r from-transparent ${accentLineClass} to-transparent`}
          />
        </>
      )}

      {isBlackout ? (
        <div className="m-auto text-center text-slate-800/70 font-mono text-xs sm:text-sm">
          {fullscreenLayout ? '' : '[TELÃO EM BLACKOUT — MINISTRAÇÃO OU ORAÇÃO]'}
        </div>
      ) : customVerseSlide ? (
        <>
          <div
            className={`relative z-10 flex items-center justify-between uppercase tracking-widest border-b ${dividerClass} ${
              compact ? 'text-[9px] pb-1.5' : 'text-[11px] sm:text-xs pb-3'
            }`}
          >
            <span className={`font-bold ${bibleMutedInk} truncate max-w-[65%]`}>
              {sermonTitle}
            </span>
            <span className={`font-mono ${biblePrimaryInk} font-extrabold shrink-0`}>
              Palavra no Telão · {customVerseSlide.version}
            </span>
          </div>

          <div
            className={`relative z-10 my-auto text-center mx-auto ${
              compact
                ? 'px-2 max-w-full space-y-1'
                : verseFontScale > 1.4
                ? 'px-4 sm:px-8 max-w-[94%] space-y-3'
                : 'px-4 sm:px-12 max-w-5xl space-y-3.5'
            }`}
          >
            <div className={compact ? 'line-clamp-4 space-y-1' : 'space-y-3.5'}>
              {customVerseLines.length > 0 ? (
                customVerseLines.map((ln, idx) => (
                  <p
                    key={idx}
                    style={customVerseTextStyle}
                    className={`font-serif italic ${biblePrimaryInk} font-semibold ${
                      verseFontScale >= 1.8
                        ? 'leading-tight'
                        : verseFontScale >= 1.4
                        ? 'leading-snug'
                        : 'leading-relaxed'
                    }`}
                  >
                    {ln.num && (
                      <sup
                        className={`mr-2.5 font-mono not-italic font-black ${bibleSecondaryInk} text-[0.8em]`}
                      >
                        {ln.num}
                      </sup>
                    )}
                    {customVerseLines.length === 1 && !ln.num
                      ? `“${ln.body}”`
                      : ln.body}
                  </p>
                ))
              ) : (
                <p
                  style={customVerseTextStyle}
                  className={`font-serif italic ${biblePrimaryInk} font-semibold ${
                    verseFontScale >= 1.8
                      ? 'leading-tight'
                      : verseFontScale >= 1.4
                      ? 'leading-snug'
                      : 'leading-relaxed'
                  }`}
                >
                  “{stripOuterQuotes(customVerseSlide.text)}”
                </p>
              )}
            </div>

            <span
              className={`block font-mono font-black tracking-wider ${biblePrimaryInk} ${
                fullscreenLayout
                  ? 'mt-7 text-xl sm:text-3xl'
                  : compact
                  ? 'mt-2 text-[10px]'
                  : 'mt-5 text-base sm:text-xl'
              }`}
            >
              — {customVerseSlide.reference} ({customVerseSlide.version})
            </span>
          </div>

          <div
            className={`relative z-10 flex items-center justify-between ${bibleMutedInk} border-t ${dividerClass} ${
              compact ? 'text-[8px] pt-1.5' : 'text-[11px] sm:text-xs pt-3'
            }`}
          >
            <span className="font-bold">YESHUA · Bíblia Sagrada no Telão</span>
            <span className="truncate max-w-[45%] font-bold">
              {mainPassage || customVerseSlide.reference}
            </span>
          </div>
        </>
      ) : resolvedSlide && hasPureOriginalImage ? null : resolvedSlide && isOriginalSlide ? (
        renderOriginalTextSlideBody(resolvedSlide)
      ) : resolvedSlide ? (
        <>
          {/* Top Slide Header Bar */}
          <div
            className={`relative z-10 flex items-center justify-between uppercase tracking-widest border-b ${dividerClass} ${
              compact ? 'text-[8px] pb-1' : 'text-[11px] sm:text-xs pb-2.5'
            }`}
          >
            <span className={`font-semibold ${inkMuted} truncate max-w-[60%]`}>
              {sermonTitle}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {!compact && (
                <span className={`font-mono text-[10px] ${inkMuted}`}>
                  {getSlideLayoutLabel(resolvedSlide.layout)}
                </span>
              )}
              <span className={`font-mono ${inkEyebrow} font-bold tabular-nums`}>
                Slide {safeIndex + 1} / {topics.length}
              </span>
            </div>
          </div>

          {/* Layout-specific Center PowerPoint Composition */}
          {renderSlideBody(resolvedSlide)}

          {/* Bottom Slide Footer */}
          <div
            className={`relative z-10 flex items-center justify-between opacity-85 border-t ${dividerClass} ${
              compact ? 'text-[8px] pt-1' : 'text-[11px] sm:text-xs pt-2.5'
            }`}
          >
            <span className={`truncate max-w-[62%] ${inkSecondary} font-medium`}>
              {resolvedSlide.footerCallout || 'YESHUA · Projeção PowerPoint'}
            </span>
            <span className={`truncate max-w-[35%] ${inkMuted}`}>{mainPassage}</span>
          </div>
        </>
      ) : (
        <div className={`m-auto text-center ${inkMuted} font-mono text-sm`}>
          Aguardando slide do pregador...
        </div>
      )}
    </div>
  );
};
