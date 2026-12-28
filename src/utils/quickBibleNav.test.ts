import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BIBLE_BOOKS } from '../data/bibleData';
import type { BibleVerse } from '../types';
import {
  filterQuickBibleBooks,
  findVerseInChapter,
  getStepAfterBookSelect,
  stepVerseNumber,
} from './quickBibleNav';

describe('quickBibleNav fast Book -> Chapter -> Verse helpers', () => {
  it('skips chapter selection for 1-chapter books and goes to chapters for multi-chapter books', () => {
    const john = BIBLE_BOOKS.find((b) => b.id === 'jo')!;
    const jude = BIBLE_BOOKS.find((b) => b.id === 'jd')!;
    const philemon = BIBLE_BOOKS.find((b) => b.id === 'fm')!;

    assert.equal(getStepAfterBookSelect(john), 'chapters');
    assert.equal(getStepAfterBookSelect(jude), 'verses');
    assert.equal(getStepAfterBookSelect(philemon), 'verses');
  });

  it('filters Bible books by testament and accent-insensitive name/alias query', () => {
    const atCount = filterQuickBibleBooks(BIBLE_BOOKS, 'AT', '').length;
    const ntCount = filterQuickBibleBooks(BIBLE_BOOKS, 'NT', '').length;
    assert.equal(atCount, 39);
    assert.equal(ntCount, 27);

    const joaoMatches = filterQuickBibleBooks(BIBLE_BOOKS, 'NT', 'joao');
    assert.equal(joaoMatches.some((b) => b.name === 'João'), true);
    assert.equal(joaoMatches.some((b) => b.name === '1 João'), true);

    const canticos = filterQuickBibleBooks(BIBLE_BOOKS, 'AT', 'cantares');
    assert.equal(canticos.some((b) => b.name === 'Cânticos'), true);
  });

  it('finds selected verse and steps safely between verse numbers', () => {
    const sampleVerses: BibleVerse[] = [
      { book: 'Salmos', chapter: 23, verse: 1, text: 'O Senhor é o meu pastor...', version: 'NVI' },
      { book: 'Salmos', chapter: 23, verse: 2, text: 'Em verdes pastos...', version: 'NVI' },
      { book: 'Salmos', chapter: 23, verse: 3, text: 'Refrigera a minha alma...', version: 'NVI' },
    ];

    assert.equal(findVerseInChapter(sampleVerses, 2)?.text, 'Em verdes pastos...');
    assert.equal(findVerseInChapter(sampleVerses, 99), null);
    assert.equal(stepVerseNumber(sampleVerses, 1, 1), 2);
    assert.equal(stepVerseNumber(sampleVerses, 1, -1), 1);
    assert.equal(stepVerseNumber(sampleVerses, 3, 1), 3);
    assert.equal(stepVerseNumber(sampleVerses, null, 1), 1);
  });
});
