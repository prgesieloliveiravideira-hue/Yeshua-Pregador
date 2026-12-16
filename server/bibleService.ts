import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import {
  BIBLE_BOOKS,
  BIBLE_VERSIONS,
  BibleBookInfo,
  findBibleBook,
  normalizeText,
  parseScriptureReference,
} from '../src/data/bibleData';
import type { BibleVerse, BibleVersion } from '../src/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BIBLE_DIR = [
  path.resolve(__dirname, '..', 'data', 'bible'),
  path.resolve(process.cwd(), 'data', 'bible'),
].find((dir) => fs.existsSync(dir)) ?? path.resolve(process.cwd(), 'data', 'bible');

function readBibleDatasetText(jsonFileName: string): string {
  const gzPath = path.join(BIBLE_DIR, `${jsonFileName}.gz`);
  if (fs.existsSync(gzPath)) {
    const compressed = fs.readFileSync(gzPath);
    return zlib.gunzipSync(compressed).toString('utf8').replace(/^\uFEFF/, '');
  }
  const jsonPath = path.join(BIBLE_DIR, jsonFileName);
  return fs.readFileSync(jsonPath, 'utf8').replace(/^\uFEFF/, '');
}

interface RawNviBook {
  abbrev: string;
  name: string;
  chapters: string[][];
}

interface RawBollsVerse {
  pk: number;
  translation: string;
  book: number;
  chapter: number;
  verse: number;
  text: string;
}

interface IndexedVerse {
  bookNumber: number;
  book: string;
  testament: 'AT' | 'NT';
  chapter: number;
  verse: number;
  text: string;
  normalizedText: string;
}

interface VersionStore {
  version: BibleVersion;
  // chaptersMap[bookNumber][chapterNumber] -> BibleVerse[]
  chaptersMap: Map<number, Map<number, BibleVerse[]>>;
  allVerses: IndexedVerse[];
}

const versionCache = new Map<BibleVersion, VersionStore>();

export function cleanVerseText(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(?:b|i|em|strong|sup|sub|span|p)[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isValidBibleVersion(v: string): v is BibleVersion {
  return v === 'NVI' || v === 'ARA' || v === 'NVT';
}

function loadVersionStore(version: BibleVersion): VersionStore {
  const cached = versionCache.get(version);
  if (cached) return cached;

  const chaptersMap = new Map<number, Map<number, BibleVerse[]>>();
  const allVerses: IndexedVerse[] = [];

  if (version === 'NVI') {
    const rawContent = readBibleDatasetText('nvi.json');
    const books: RawNviBook[] = JSON.parse(rawContent);

    books.forEach((rawBook, idx) => {
      const bookNumber = idx + 1;
      const meta = BIBLE_BOOKS[idx];
      const bookName = meta ? meta.name : rawBook.name;
      const testament = meta ? meta.testament : bookNumber <= 39 ? 'AT' : 'NT';

      const bookChapters = new Map<number, BibleVerse[]>();
      rawBook.chapters.forEach((versesArr, chIdx) => {
        const chapterNum = chIdx + 1;
        const verseList: BibleVerse[] = versesArr.map((txt, vIdx) => {
          const clean = cleanVerseText(txt);
          const verseNum = vIdx + 1;
          allVerses.push({
            bookNumber,
            book: bookName,
            testament,
            chapter: chapterNum,
            verse: verseNum,
            text: clean,
            normalizedText: normalizeText(clean),
          });
          return {
            book: bookName,
            chapter: chapterNum,
            verse: verseNum,
            text: clean,
            version: 'NVI',
          };
        });
        bookChapters.set(chapterNum, verseList);
      });
      chaptersMap.set(bookNumber, bookChapters);
    });
  } else {
    const fileName = version === 'ARA' ? 'ara.json' : 'nvt.json';
    const rawContent = readBibleDatasetText(fileName);
    const entries: RawBollsVerse[] = JSON.parse(rawContent);

    for (const entry of entries) {
      const bookNumber = entry.book;
      const meta = BIBLE_BOOKS[bookNumber - 1];
      const bookName = meta ? meta.name : `Livro ${bookNumber}`;
      const testament = meta ? meta.testament : bookNumber <= 39 ? 'AT' : 'NT';
      const clean = cleanVerseText(entry.text);

      let bookChapters = chaptersMap.get(bookNumber);
      if (!bookChapters) {
        bookChapters = new Map<number, BibleVerse[]>();
        chaptersMap.set(bookNumber, bookChapters);
      }

      let verseList = bookChapters.get(entry.chapter);
      if (!verseList) {
        verseList = [];
        bookChapters.set(entry.chapter, verseList);
      }

      const verseObj: BibleVerse = {
        book: bookName,
        chapter: entry.chapter,
        verse: entry.verse,
        text: clean,
        version,
      };
      verseList.push(verseObj);

      allVerses.push({
        bookNumber,
        book: bookName,
        testament,
        chapter: entry.chapter,
        verse: entry.verse,
        text: clean,
        normalizedText: normalizeText(clean),
      });
    }
  }

  const store: VersionStore = { version, chaptersMap, allVerses };
  versionCache.set(version, store);
  return store;
}

export function getBooksOverview() {
  return {
    versions: BIBLE_VERSIONS,
    books: BIBLE_BOOKS,
    totalBooks: BIBLE_BOOKS.length,
    totalChapters: BIBLE_BOOKS.reduce((acc, b) => acc + b.chaptersCount, 0),
  };
}

export function getChapterVerses(
  version: BibleVersion,
  bookQuery: string | number,
  chapterNum: number
): { book: BibleBookInfo; chapter: number; version: BibleVersion; verses: BibleVerse[] } | null {
  const bookMeta = findBibleBook(bookQuery);
  if (!bookMeta) return null;

  const safeChapter = Math.min(Math.max(1, chapterNum), bookMeta.chaptersCount);
  const store = loadVersionStore(version);
  const verses = store.chaptersMap.get(bookMeta.number)?.get(safeChapter) || [];

  return {
    book: bookMeta,
    chapter: safeChapter,
    version,
    verses,
  };
}

export interface BibleCompareVerse {
  verse: number;
  NVI: string;
  ARA: string;
  NVT: string;
}

export function getChapterComparison(
  bookQuery: string | number,
  chapterNum: number
): { book: BibleBookInfo; chapter: number; verses: BibleCompareVerse[] } | null {
  const bookMeta = findBibleBook(bookQuery);
  if (!bookMeta) return null;

  const safeChapter = Math.min(Math.max(1, chapterNum), bookMeta.chaptersCount);
  const nviVerses = getChapterVerses('NVI', bookMeta.number, safeChapter)?.verses || [];
  const araVerses = getChapterVerses('ARA', bookMeta.number, safeChapter)?.verses || [];
  const nvtVerses = getChapterVerses('NVT', bookMeta.number, safeChapter)?.verses || [];

  const araMap = new Map(araVerses.map((v) => [v.verse, v.text]));
  const nvtMap = new Map(nvtVerses.map((v) => [v.verse, v.text]));
  const nviMap = new Map(nviVerses.map((v) => [v.verse, v.text]));

  const verseNums = Array.from(
    new Set([
      ...nviVerses.map((v) => v.verse),
      ...araVerses.map((v) => v.verse),
      ...nvtVerses.map((v) => v.verse),
    ])
  ).sort((a, b) => a - b);

  const verses: BibleCompareVerse[] = verseNums.map((num) => ({
    verse: num,
    NVI: nviMap.get(num) || '',
    ARA: araMap.get(num) || '',
    NVT: nvtMap.get(num) || '',
  }));

  return {
    book: bookMeta,
    chapter: safeChapter,
    verses,
  };
}

export interface BibleSearchResult {
  bookNumber: number;
  book: string;
  testament: 'AT' | 'NT';
  chapter: number;
  verse: number;
  text: string;
  version: BibleVersion;
}

export function searchBibleVerses(
  version: BibleVersion,
  query: string,
  options: { testament?: 'ALL' | 'AT' | 'NT'; limit?: number } = {}
): {
  query: string;
  version: BibleVersion;
  directReference: boolean;
  totalMatches: number;
  results: BibleSearchResult[];
} {
  const trimmed = query.trim();
  const limit = Math.min(Math.max(1, options.limit || 60), 150);
  const testament = options.testament || 'ALL';

  if (!trimmed) {
    return { query: trimmed, version, directReference: false, totalMatches: 0, results: [] };
  }

  // First check if query is a scripture reference like "João 3:16", "Salmos 23", "Rm 8:28"
  const parsedRef = parseScriptureReference(trimmed);
  if (parsedRef) {
    const chData = getChapterVerses(version, parsedRef.book.number, parsedRef.chapter);
    if (chData) {
      let matched = chData.verses;
      if (parsedRef.verseStart !== undefined) {
        const end = parsedRef.verseEnd ?? parsedRef.verseStart;
        matched = matched.filter((v) => v.verse >= parsedRef.verseStart! && v.verse <= end);
      }
      if (matched.length > 0) {
        return {
          query: trimmed,
          version,
          directReference: true,
          totalMatches: matched.length,
          results: matched.slice(0, limit).map((v) => ({
            bookNumber: parsedRef.book.number,
            book: parsedRef.book.name,
            testament: parsedRef.book.testament,
            chapter: v.chapter,
            verse: v.verse,
            text: v.text,
            version,
          })),
        };
      }
    }
  }

  const store = loadVersionStore(version);
  const normQuery = normalizeText(trimmed);
  const terms = normQuery.split(/\s+/).filter(Boolean);

  const results: BibleSearchResult[] = [];
  let totalMatches = 0;

  for (const item of store.allVerses) {
    if (testament !== 'ALL' && item.testament !== testament) continue;

    // Match all query words in verse text (accent-insensitive)
    let allMatch = true;
    for (const term of terms) {
      if (!item.normalizedText.includes(term)) {
        allMatch = false;
        break;
      }
    }

    if (allMatch) {
      totalMatches++;
      if (results.length < limit) {
        results.push({
          bookNumber: item.bookNumber,
          book: item.book,
          testament: item.testament,
          chapter: item.chapter,
          verse: item.verse,
          text: item.text,
          version,
        });
      }
    }
  }

  return {
    query: trimmed,
    version,
    directReference: false,
    totalMatches,
    results,
  };
}

export function exportCompactVersionPack(version: BibleVersion): {
  version: BibleVersion;
  booksCount: number;
  versesCount: number;
  chapters: Record<string, string[]>;
} {
  const store = loadVersionStore(version);
  const chapters: Record<string, string[]> = {};
  let versesCount = 0;

  for (const [bookNum, chMap] of store.chaptersMap.entries()) {
    for (const [chNum, verses] of chMap.entries()) {
      chapters[`${bookNum}:${chNum}`] = verses.map((v) => v.text);
      versesCount += verses.length;
    }
  }

  return {
    version,
    booksCount: store.chaptersMap.size,
    versesCount,
    chapters,
  };
}
