export type SlideFullscreenAction =
  | 'close'
  | 'prev'
  | 'next'
  | 'blackout'
  | 'toggleNativeFullscreen'
  | null;

export const SLIDE_FULLSCREEN_IDLE_MS = 3200;

export const OUTLINE_STRIP_HEIGHT_DEFAULT_PX = 148;
export const OUTLINE_STRIP_MIN_HEIGHT_PX = 88;
export const OUTLINE_STRIP_STEP_PX = 40;
export const OUTLINE_STRIP_MAX_VIEWPORT_RATIO = 0.55;
export const OUTLINE_STRIP_ABSOLUTE_MAX_PX = 520;

export const OUTLINE_STRIP_FONT_SCALE_DEFAULT = 1.0;
export const OUTLINE_STRIP_FONT_SCALE_MIN = 0.85;
export const OUTLINE_STRIP_FONT_SCALE_MAX = 1.6;
export const OUTLINE_STRIP_FONT_SCALE_STEP = 0.1;

export function clampSlideIndex(index: number, totalTopics: number): number {
  if (!Number.isFinite(totalTopics) || totalTopics <= 0) return 0;
  const maxIndex = Math.floor(totalTopics) - 1;
  if (!Number.isFinite(index)) return 0;
  return Math.min(maxIndex, Math.max(0, Math.floor(index)));
}

export function resolveNextSlideIndex(
  currentIndex: number,
  totalTopics: number,
  direction: 'prev' | 'next'
): number {
  const safeCurrent = clampSlideIndex(currentIndex, totalTopics);
  if (direction === 'prev') {
    return clampSlideIndex(safeCurrent - 1, totalTopics);
  }
  return clampSlideIndex(safeCurrent + 1, totalTopics);
}

export function formatSlideCounter(index: number, totalTopics: number): string {
  if (!Number.isFinite(totalTopics) || totalTopics <= 0) return 'Slide 0 / 0';
  const safeTotal = Math.floor(totalTopics);
  const safeCurrent = clampSlideIndex(index, safeTotal);
  return `Slide ${safeCurrent + 1} / ${safeTotal}`;
}

export function classifySlideFullscreenKey(key: string): SlideFullscreenAction {
  switch (key) {
    case 'Escape':
      return 'close';
    case 'ArrowLeft':
    case 'PageUp':
      return 'prev';
    case 'ArrowRight':
    case 'PageDown':
    case ' ':
      return 'next';
    case 'b':
    case 'B':
      return 'blackout';
    case 'f':
    case 'F':
      return 'toggleNativeFullscreen';
    default:
      return null;
  }
}

export function resolveSlideOverlayTopicIndex(params: {
  mode: 'live' | 'preview';
  liveTopicIndex: number;
  previewTopicIndex: number;
  totalTopics: number;
}): number {
  const chosen =
    params.mode === 'preview' ? params.previewTopicIndex : params.liveTopicIndex;
  return clampSlideIndex(chosen, params.totalTopics);
}

export function getOutlineStripMaxHeight(viewportHeight: number): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return OUTLINE_STRIP_ABSOLUTE_MAX_PX;
  }
  const ratioMax = Math.floor(viewportHeight * OUTLINE_STRIP_MAX_VIEWPORT_RATIO);
  return Math.max(
    OUTLINE_STRIP_MIN_HEIGHT_PX,
    Math.min(OUTLINE_STRIP_ABSOLUTE_MAX_PX, ratioMax)
  );
}

export function clampOutlineStripHeight(
  heightPx: number,
  viewportHeight: number
): number {
  const maxPx = getOutlineStripMaxHeight(viewportHeight);
  if (!Number.isFinite(heightPx)) {
    return Math.min(maxPx, OUTLINE_STRIP_HEIGHT_DEFAULT_PX);
  }
  return Math.round(
    Math.min(maxPx, Math.max(OUTLINE_STRIP_MIN_HEIGHT_PX, heightPx))
  );
}

export function adjustOutlineStripHeight(
  currentPx: number,
  deltaPx: number,
  viewportHeight: number
): number {
  const base = clampOutlineStripHeight(currentPx, viewportHeight);
  const delta = Number.isFinite(deltaPx) ? deltaPx : 0;
  return clampOutlineStripHeight(base + delta, viewportHeight);
}

export function computeOutlineStripHeightFromDrag(
  startHeightPx: number,
  startClientY: number,
  currentClientY: number,
  viewportHeight: number
): number {
  const deltaY = startClientY - currentClientY;
  return adjustOutlineStripHeight(startHeightPx, deltaY, viewportHeight);
}

export function clampOutlineFontScale(scale: number): number {
  if (!Number.isFinite(scale)) return OUTLINE_STRIP_FONT_SCALE_DEFAULT;
  const clamped = Math.min(
    OUTLINE_STRIP_FONT_SCALE_MAX,
    Math.max(OUTLINE_STRIP_FONT_SCALE_MIN, scale)
  );
  return Math.round(clamped * 100) / 100;
}

export function adjustOutlineFontScale(current: number, delta: number): number {
  const base = clampOutlineFontScale(current);
  const step = Number.isFinite(delta) ? delta : 0;
  return clampOutlineFontScale(base + step);
}
