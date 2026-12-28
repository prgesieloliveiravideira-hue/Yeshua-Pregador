import { BibleBookInfo, normalizeText } from '../data/bibleData';
import type { BibleVerse } from '../types';

export type QuickBibleStep = 'closed' | 'books' | 'chapters' | 'verses';

export type QuickBibleTestamentFilter = 'ALL' | 'AT' | 'NT';

export function getStepAfterBookSelect(book: Pick<BibleBookInfo, 'chaptersCount'>): 'chapters' | 'verses' {
  return book.chaptersCount <= 1 ? 'verses' : 'chapters';
}

export function filterQuickBibleBooks(
  books: BibleBookInfo[],
  testament: QuickBibleTestamentFilter,
  query: string
): BibleBookInfo[] {
  const cleanQuery = normalizeText(query || '');
  return books.filter((book) => {
    if (testament !== 'ALL' && book.testament !== testament) {
      return false;
    }
    if (!cleanQuery) return true;
    if (normalizeText(book.name).includes(cleanQuery)) return true;
    if (normalizeText(book.id).includes(cleanQuery)) return true;
    if (book.aliases?.some((alias) => normalizeText(alias).includes(cleanQuery))) {
      return true;
    }
    return false;
  });
}

export function findVerseInChapter(
  verses: BibleVerse[],
  verseNumber: number | null | undefined
): BibleVerse | null {
  if (!Array.isArray(verses) || verses.length === 0 || typeof verseNumber !== 'number') {
    return null;
  }
  return verses.find((item) => item.verse === verseNumber) ?? null;
}

export function stepVerseNumber(
  verses: BibleVerse[],
  currentVerse: number | null | undefined,
  delta: -1 | 1
): number | null {
  if (!Array.isArray(verses) || verses.length === 0) return null;
  if (typeof currentVerse !== 'number') {
    return verses[0].verse;
  }
  const idx = verses.findIndex((item) => item.verse === currentVerse);
  if (idx < 0) return verses[0].verse;
  const nextIdx = Math.min(verses.length - 1, Math.max(0, idx + delta));
  return verses[nextIdx].verse;
}
