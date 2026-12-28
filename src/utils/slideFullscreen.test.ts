import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OUTLINE_STRIP_HEIGHT_DEFAULT_PX,
  OUTLINE_STRIP_MIN_HEIGHT_PX,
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
  resolveSlideOverlayTopicIndex,
} from './slideFullscreen';

test('clampSlideIndex keeps indices safely within bounds', () => {
  assert.equal(clampSlideIndex(-3, 5), 0);
  assert.equal(clampSlideIndex(2, 5), 2);
  assert.equal(clampSlideIndex(9, 5), 4);
  assert.equal(clampSlideIndex(3, 0), 0);
  assert.equal(clampSlideIndex(Number.NaN, 4), 0);
});

test('resolveNextSlideIndex advances and retreats without overflowing', () => {
  assert.equal(resolveNextSlideIndex(0, 4, 'prev'), 0);
  assert.equal(resolveNextSlideIndex(0, 4, 'next'), 1);
  assert.equal(resolveNextSlideIndex(2, 4, 'prev'), 1);
  assert.equal(resolveNextSlideIndex(3, 4, 'next'), 3);
  assert.equal(resolveNextSlideIndex(0, 1, 'next'), 0);
});

test('formatSlideCounter formats 1-based slide counter', () => {
  assert.equal(formatSlideCounter(0, 5), 'Slide 1 / 5');
  assert.equal(formatSlideCounter(4, 5), 'Slide 5 / 5');
  assert.equal(formatSlideCounter(10, 5), 'Slide 5 / 5');
  assert.equal(formatSlideCounter(0, 0), 'Slide 0 / 0');
});

test('classifySlideFullscreenKey maps keyboard shortcuts accurately', () => {
  assert.equal(classifySlideFullscreenKey('Escape'), 'close');
  assert.equal(classifySlideFullscreenKey('ArrowLeft'), 'prev');
  assert.equal(classifySlideFullscreenKey('PageUp'), 'prev');
  assert.equal(classifySlideFullscreenKey('ArrowRight'), 'next');
  assert.equal(classifySlideFullscreenKey('PageDown'), 'next');
  assert.equal(classifySlideFullscreenKey(' '), 'next');
  assert.equal(classifySlideFullscreenKey('b'), 'blackout');
  assert.equal(classifySlideFullscreenKey('B'), 'blackout');
  assert.equal(classifySlideFullscreenKey('f'), 'toggleNativeFullscreen');
  assert.equal(classifySlideFullscreenKey('F'), 'toggleNativeFullscreen');
  assert.equal(classifySlideFullscreenKey('Enter'), null);
});

test('resolveSlideOverlayTopicIndex separates live and preview modes', () => {
  assert.equal(
    resolveSlideOverlayTopicIndex({
      mode: 'live',
      liveTopicIndex: 2,
      previewTopicIndex: 0,
      totalTopics: 6,
    }),
    2
  );
  assert.equal(
    resolveSlideOverlayTopicIndex({
      mode: 'preview',
      liveTopicIndex: 2,
      previewTopicIndex: 4,
      totalTopics: 6,
    }),
    4
  );
  assert.equal(
    resolveSlideOverlayTopicIndex({
      mode: 'preview',
      liveTopicIndex: 1,
      previewTopicIndex: 99,
      totalTopics: 3,
    }),
    2
  );
});

test('clampOutlineStripHeight and adjustOutlineStripHeight respect min and viewport ratio max', () => {
  assert.equal(getOutlineStripMaxHeight(900), 495);
  assert.equal(getOutlineStripMaxHeight(1200), 520);
  assert.equal(clampOutlineStripHeight(20, 900), OUTLINE_STRIP_MIN_HEIGHT_PX);
  assert.equal(clampOutlineStripHeight(800, 900), 495);
  assert.equal(
    clampOutlineStripHeight(Number.NaN, 900),
    OUTLINE_STRIP_HEIGHT_DEFAULT_PX
  );
  assert.equal(adjustOutlineStripHeight(148, 40, 900), 188);
  assert.equal(adjustOutlineStripHeight(100, -50, 900), OUTLINE_STRIP_MIN_HEIGHT_PX);
});

test('computeOutlineStripHeightFromDrag expands upward and shrinks downward', () => {
  assert.equal(computeOutlineStripHeightFromDrag(148, 700, 600, 900), 248);
  assert.equal(computeOutlineStripHeightFromDrag(200, 650, 720, 900), 130);
  assert.equal(computeOutlineStripHeightFromDrag(148, 700, 0, 900), 495);
});

test('clampOutlineFontScale and adjustOutlineFontScale stay within readable bounds', () => {
  assert.equal(clampOutlineFontScale(0.2), 0.85);
  assert.equal(clampOutlineFontScale(2.5), 1.6);
  assert.equal(clampOutlineFontScale(Number.NaN), 1.0);
  assert.equal(adjustOutlineFontScale(1.0, 0.1), 1.1);
  assert.equal(adjustOutlineFontScale(1.55, 0.1), 1.6);
  assert.equal(adjustOutlineFontScale(0.9, -0.1), 0.85);
});
