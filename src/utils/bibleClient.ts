import { BibleVerse, BibleVersion } from '../types';
import {
  BIBLE_BOOKS,
  BibleBookInfo,
  findBibleBook,
  getBibleVerses,
  normalizeText,
  parseScriptureReference,
} from '../data/bibleData';
import { apiUrl } from './apiConfig';

export interface BibleChapterResponse {
  book: BibleBookInfo;
  chapter: number;
  version: BibleVersion;
  verses: BibleVerse[];
}

export interface BibleCompareVerse {
  verse: number;
  NVI: string;
  ARA: string;
  NVT: string;
}

export interface BibleCompareResponse {
  book: BibleBookInfo;
  chapter: number;
  verses: BibleCompareVerse[];
}

export interface BibleSearchHit {
  bookNumber: number;
  book: string;
  testament: 'AT' | 'NT';
  chapter: number;
  verse: number;
  text: string;
  version: BibleVersion;
}

export interface BibleSearchResponse {
  query: string;
  version: BibleVersion;
  directReference: boolean;
  totalMatches: number;
  results: BibleSearchHit[];
}

interface OfflineVersionPack {
  version: BibleVersion;
  booksCount: number;
  versesCount: number;
  downloadedAt: string;
  chapters: Record<string, string[]>;
}

const chapterMemoryCache = new Map<string, BibleVerse[]>();
const DB_NAME = 'ide-app-bible-offline';
const DB_VERSION = 1;
const STORE_PACKS = 'version_packs';

function openBibleDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PACKS)) {
          db.createObjectStore(STORE_PACKS, { keyPath: 'version' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function getOfflinePack(version: BibleVersion): Promise<OfflineVersionPack | null> {
  const db = await openBibleDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PACKS, 'readonly');
      const store = tx.objectStore(STORE_PACKS);
      const req = store.get(version);
      req.onsuccess = () => resolve((req.result as OfflineVersionPack) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveOfflinePack(pack: OfflineVersionPack): Promise<boolean> {
  const db = await openBibleDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PACKS, 'readwrite');
      const store = tx.objectStore(STORE_PACKS);
      const req = store.put(pack);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function removeOfflinePack(version: BibleVersion): Promise<boolean> {
  const db = await openBibleDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PACKS, 'readwrite');
      const store = tx.objectStore(STORE_PACKS);
      const req = store.delete(version);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function getDownloadedOfflineVersions(): Promise<Record<BibleVersion, boolean>> {
  const result: Record<BibleVersion, boolean> = { NVI: false, ARA: false, NVT: false };
  const db = await openBibleDb();
  if (!db) return result;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PACKS, 'readonly');
      const store = tx.objectStore(STORE_PACKS);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        const keys = req.result as string[];
        for (const k of keys) {
          if (k === 'NVI' || k === 'ARA' || k === 'NVT') {
            result[k] = true;
          }
        }
        resolve(result);
      };
      req.onerror = () => resolve(result);
    } catch {
      resolve(result);
    }
  });
}

export async function downloadVersionForOffline(
  version: BibleVersion
): Promise<{ ok: boolean; versesCount: number }> {
  const res = await fetch(
    apiUrl(`/api/bible/version-pack?version=${encodeURIComponent(version)}`)
  );
  if (!res.ok) {
    throw new Error('Falha ao baixar versão bíblica para modo offline.');
  }
  const data = await res.json();
  const pack: OfflineVersionPack = {
    version,
    booksCount: data.booksCount,
    versesCount: data.versesCount,
    downloadedAt: new Date().toISOString(),
    chapters: data.chapters,
  };
  const saved = await saveOfflinePack(pack);
  return { ok: saved, versesCount: data.versesCount || 0 };
}

export async function fetchBibleChapter(
  version: BibleVersion,
  bookQuery: string | number,
  chapterNum: number
): Promise<BibleChapterResponse> {
  const bookMeta = findBibleBook(bookQuery) || BIBLE_BOOKS[44]; // Default Romanos
  const safeChapter = Math.min(Math.max(1, chapterNum), bookMeta.chaptersCount);
  const cacheKey = `${version}:${bookMeta.number}:${safeChapter}`;

  const memCached = chapterMemoryCache.get(cacheKey);
  if (memCached) {
    return {
      book: bookMeta,
      chapter: safeChapter,
      version,
      verses: memCached,
    };
  }

  // Try offline IndexedDB pack first if already downloaded
  const offlinePack = await getOfflinePack(version);
  if (offlinePack) {
    const arr = offlinePack.chapters[`${bookMeta.number}:${safeChapter}`];
    if (arr && arr.length > 0) {
      const verses: BibleVerse[] = arr.map((text, idx) => ({
        book: bookMeta.name,
        chapter: safeChapter,
        verse: idx + 1,
        text,
        version,
      }));
      chapterMemoryCache.set(cacheKey, verses);
      return { book: bookMeta, chapter: safeChapter, version, verses };
    }
  }

  // Fetch from server API
  try {
    const res = await fetch(
      apiUrl(
        `/api/bible/chapter?version=${encodeURIComponent(version)}&book=${encodeURIComponent(
          String(bookMeta.number)
        )}&chapter=${safeChapter}`
      )
    );
    if (res.ok) {
      const data: BibleChapterResponse = await res.json();
      chapterMemoryCache.set(cacheKey, data.verses);
      return data;
    }
  } catch {
    // Fallback below if offline without pack
  }

  return {
    book: bookMeta,
    chapter: safeChapter,
    version,
    verses: getBibleVerses(bookMeta.name, safeChapter, version),
  };
}

export async function fetchBibleComparison(
  bookQuery: string | number,
  chapterNum: number
): Promise<BibleCompareResponse> {
  const bookMeta = findBibleBook(bookQuery) || BIBLE_BOOKS[44];
  const safeChapter = Math.min(Math.max(1, chapterNum), bookMeta.chaptersCount);

  try {
    const res = await fetch(
      apiUrl(
        `/api/bible/compare?book=${encodeURIComponent(String(bookMeta.number))}&chapter=${safeChapter}`
      )
    );
    if (res.ok) {
      return await res.json();
    }
  } catch {
    // Try assembling from offline packs if downloaded
  }

  const [nvi, ara, nvt] = await Promise.all([
    fetchBibleChapter('NVI', bookMeta.number, safeChapter),
    fetchBibleChapter('ARA', bookMeta.number, safeChapter),
    fetchBibleChapter('NVT', bookMeta.number, safeChapter),
  ]);

  const nviMap = new Map(nvi.verses.map((v) => [v.verse, v.text]));
  const araMap = new Map(ara.verses.map((v) => [v.verse, v.text]));
  const nvtMap = new Map(nvt.verses.map((v) => [v.verse, v.text]));
  const nums = Array.from(
    new Set([...nviMap.keys(), ...araMap.keys(), ...nvtMap.keys()])
  ).sort((a, b) => a - b);

  return {
    book: bookMeta,
    chapter: safeChapter,
    verses: nums.map((num) => ({
      verse: num,
      NVI: nviMap.get(num) || '',
      ARA: araMap.get(num) || '',
      NVT: nvtMap.get(num) || '',
    })),
  };
}

export async function searchFullBible(
  version: BibleVersion,
  query: string,
  testament: 'ALL' | 'AT' | 'NT' = 'ALL',
  limit = 60
): Promise<BibleSearchResponse> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { query: trimmed, version, directReference: false, totalMatches: 0, results: [] };
  }

  try {
    const res = await fetch(
      apiUrl(
        `/api/bible/search?version=${encodeURIComponent(version)}&q=${encodeURIComponent(
          trimmed
        )}&testament=${testament}&limit=${limit}`
      )
    );
    if (res.ok) {
      return await res.json();
    }
  } catch {
    // Offline fallback search inside IndexedDB pack if downloaded
  }

  const offlinePack = await getOfflinePack(version);
  if (offlinePack) {
    const parsedRef = parseScriptureReference(trimmed);
    if (parsedRef) {
      const arr = offlinePack.chapters[`${parsedRef.book.number}:${parsedRef.chapter}`] || [];
      const results: BibleSearchHit[] = arr
        .map((text, idx) => ({
          bookNumber: parsedRef.book.number,
          book: parsedRef.book.name,
          testament: parsedRef.book.testament,
          chapter: parsedRef.chapter,
          verse: idx + 1,
          text,
          version,
        }))
        .filter((v) => {
          if (parsedRef.verseStart === undefined) return true;
          const end = parsedRef.verseEnd ?? parsedRef.verseStart;
          return v.verse >= parsedRef.verseStart && v.verse <= end;
        });

      return {
        query: trimmed,
        version,
        directReference: true,
        totalMatches: results.length,
        results: results.slice(0, limit),
      };
    }

    const terms = normalizeText(trimmed).split(/\s+/).filter(Boolean);
    const results: BibleSearchHit[] = [];
    let totalMatches = 0;

    for (const bookMeta of BIBLE_BOOKS) {
      if (testament !== 'ALL' && bookMeta.testament !== testament) continue;
      for (let ch = 1; ch <= bookMeta.chaptersCount; ch++) {
        const verses = offlinePack.chapters[`${bookMeta.number}:${ch}`] || [];
        for (let i = 0; i < verses.length; i++) {
          const norm = normalizeText(verses[i]);
          if (terms.every((t) => norm.includes(t))) {
            totalMatches++;
            if (results.length < limit) {
              results.push({
                bookNumber: bookMeta.number,
                book: bookMeta.name,
                testament: bookMeta.testament,
                chapter: ch,
                verse: i + 1,
                text: verses[i],
                version,
              });
            }
          }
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

  return { query: trimmed, version, directReference: false, totalMatches: 0, results: [] };
}
