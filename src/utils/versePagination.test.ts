import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BIBLE_PROJECTION_FONT_STEP,
  buildVerseChunksFromChapterVerses,
  clampSlideFontScale,
  clampVersesPerScreen,
  formatFontScalePercent,
  paginateRawScriptureText,
  stepVerseFontScale,
} from './versePagination.ts';
import {
  mergeCloudAndLocalBackgrounds,
  parseStoredBackgrounds,
} from './backgroundLibrary.ts';
import type { BibleVerse, SlideBackgroundAsset } from '../types/index.ts';

describe('versePagination & backgroundLibrary helpers', () => {
  it('clamps versesPerScreen strictly to 1 or 2', () => {
    assert.equal(clampVersesPerScreen(1), 1);
    assert.equal(clampVersesPerScreen('1'), 1);
    assert.equal(clampVersesPerScreen(2), 2);
    assert.equal(clampVersesPerScreen(5), 2);
    assert.equal(clampVersesPerScreen(undefined), 2);
  });

  it('clamps fontScale smoothly between 0.75 and 3.00 without integer rounding', () => {
    assert.equal(clampSlideFontScale(0.5), 0.75);
    assert.equal(clampSlideFontScale(0.85), 0.85);
    assert.equal(clampSlideFontScale(1.15), 1.15);
    assert.equal(clampSlideFontScale(2.4), 2.4);
    assert.equal(clampSlideFontScale(4.2), 3.0);
    assert.equal(clampSlideFontScale(NaN), 1.0);
  });

  it('steps Bible projection A+/A- scale cleanly and formats percent labels', () => {
    assert.equal(stepVerseFontScale(1.0, BIBLE_PROJECTION_FONT_STEP), 1.1);
    assert.equal(stepVerseFontScale(1.5, BIBLE_PROJECTION_FONT_STEP), 1.6);
    assert.equal(stepVerseFontScale(2.0, BIBLE_PROJECTION_FONT_STEP), 2.1);
    assert.equal(stepVerseFontScale(1.0, -BIBLE_PROJECTION_FONT_STEP), 0.9);
    assert.equal(stepVerseFontScale(0.8, -BIBLE_PROJECTION_FONT_STEP), 0.75);
    assert.equal(stepVerseFontScale(2.95, BIBLE_PROJECTION_FONT_STEP), 3.0);
    assert.equal(formatFontScalePercent(1.0), '100%');
    assert.equal(formatFontScalePercent(1.2), '120%');
    assert.equal(formatFontScalePercent(0.75), '75%');
    assert.equal(formatFontScalePercent(3.0), '300%');
  });

  it('paginates chapter verses cleanly 1-by-1 or 2-by-2 (max 2) for Telão projection', () => {
    const sampleVerses: BibleVerse[] = [1, 2, 3, 4, 5].map((n) => ({
      book: '2 Crônicas',
      chapter: 33,
      verse: n,
      text: `Texto do versículo ${n}.`,
      version: 'ARA',
    }));

    const byOne = buildVerseChunksFromChapterVerses(sampleVerses, 1, '2 Crônicas 33:1-5');
    assert.equal(byOne.length, 5);
    assert.equal(byOne[0].reference, '2 Crônicas 33:1');
    assert.equal(byOne[0].text, '1 Texto do versículo 1.');
    assert.equal(byOne[4].reference, '2 Crônicas 33:5');

    const byTwo = buildVerseChunksFromChapterVerses(sampleVerses, 2, '2 Crônicas 33:1-5');
    assert.equal(byTwo.length, 3);
    assert.equal(byTwo[0].reference, '2 Crônicas 33:1-2');
    assert.equal(byTwo[0].text, '1 Texto do versículo 1.\n2 Texto do versículo 2.');
    assert.equal(byTwo[2].reference, '2 Crônicas 33:5');
  });

  it('falls back cleanly when paginating raw inline verse strings offline', () => {
    const raw =
      '1 Porque Deus amou o mundo de tal maneira. 2 Porquanto Deus enviou o seu Filho. 3 Quem nele crê não é condenado.';
    const chunks = paginateRawScriptureText(raw, 2, 'João 3:16-18');
    assert.equal(chunks.length, 2);
    assert.equal(chunks[0].verses.length, 2);
    assert.equal(chunks[1].verses.length, 1);
  });

  it('parses and merges cloud and local slide backgrounds without resurrecting deleted ones', () => {
    const bg1: SlideBackgroundAsset = {
      id: 'bg-1',
      name: 'Cruz ao amanhecer',
      dataUrl: 'https://example.com/bg1.jpg',
      mimeType: 'text/uri-list',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    };
    const bg2Local: SlideBackgroundAsset = {
      id: 'bg-2',
      name: 'Culto local',
      dataUrl: 'https://example.com/bg2.jpg',
      mimeType: 'text/uri-list',
      createdAt: '2026-12-11T10:00:00.000Z',
      updatedAt: '2026-12-11T10:00:00.000Z',
    };
    const bg3DeletedOnOtherDevice: SlideBackgroundAsset = {
      id: 'bg-3',
      name: 'Antigo',
      dataUrl: 'https://example.com/bg3.jpg',
      mimeType: 'text/uri-list',
      createdAt: '2026-12-09T10:00:00.000Z',
      updatedAt: '2026-12-09T10:00:00.000Z',
    };

    const parsed = parseStoredBackgrounds(JSON.stringify([bg1, { invalid: true }]));
    assert.equal(parsed.length, 1);

    const merged = mergeCloudAndLocalBackgrounds({
      cloudAssets: [bg1],
      localAssets: [bg1, bg2Local, bg3DeletedOnOtherDevice],
      fromCache: false,
      previouslySyncedIds: new Set(['bg-1', 'bg-3']),
    });
    assert.deepEqual(
      merged.map((b) => b.id),
      ['bg-2', 'bg-1']
    );
  });
});
