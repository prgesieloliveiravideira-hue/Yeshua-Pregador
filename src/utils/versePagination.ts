import { parseScriptureReference } from '../data/bibleData';
import type { BibleVerse, VersesPerTelaoScreen } from '../types';

export interface VerseScreenChunk {
  index: number;
  total: number;
  reference: string;
  text: string;
  verses: Array<{ verse?: number; text: string }>;
  startVerse?: number;
  endVerse?: number;
}

export function clampVersesPerScreen(raw: unknown): VersesPerTelaoScreen {
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  return parsed === 1 ? 1 : 2;
}

export const SLIDE_FONT_SCALE_MIN = 0.75;
export const SLIDE_FONT_SCALE_MAX = 3.0;
export const BIBLE_PROJECTION_FONT_STEP = 0.1;
export const BIBLE_PROJECTION_FONT_STORAGE_KEY = 'ide_app_verse_font_scale';

export function clampSlideFontScale(raw: unknown): number {
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(parsed)) return 1.0;
  return (
    Math.round(
      Math.min(SLIDE_FONT_SCALE_MAX, Math.max(SLIDE_FONT_SCALE_MIN, parsed)) * 100
    ) / 100
  );
}

export function stepVerseFontScale(current: unknown, delta: number): number {
  return clampSlideFontScale(clampSlideFontScale(current) + delta);
}

export function formatFontScalePercent(scale: unknown): string {
  return `${Math.round(clampSlideFontScale(scale) * 100)}%`;
}

export function formatVerseGroupText(
  verses: Array<{ verse?: number; text: string }>
): string {
  const clean = verses
    .map((v) => ({
      verse: v.verse,
      text: String(v.text || '').trim(),
    }))
    .filter((v) => v.text.length > 0);

  if (clean.length === 0) return '';
  if (clean.length === 1) {
    return clean[0].verse ? `${clean[0].verse} ${clean[0].text}` : clean[0].text;
  }
  return clean
    .map((v) => (v.verse ? `${v.verse} ${v.text}` : v.text))
    .join('\n');
}

export function formatVerseGroupReference(
  baseReference: string,
  bookName: string | undefined,
  chapter: number | undefined,
  verses: Array<{ verse?: number }>
): string {
  const nums = verses
    .map((v) => v.verse)
    .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0);

  if (bookName && chapter && nums.length > 0) {
    const first = nums[0];
    const last = nums[nums.length - 1];
    return first === last
      ? `${bookName} ${chapter}:${first}`
      : `${bookName} ${chapter}:${first}-${last}`;
  }

  return baseReference;
}

/**
 * Splits a list of fetched Bible verses into 1 or 2 verses per Telão screen (max 2).
 */
export function buildVerseChunksFromChapterVerses(
  verses: BibleVerse[],
  versesPerScreen: VersesPerTelaoScreen,
  baseReference: string
): VerseScreenChunk[] {
  const step = clampVersesPerScreen(versesPerScreen);
  if (!Array.isArray(verses) || verses.length === 0) return [];

  const parsed = parseScriptureReference(baseReference);
  const bookName = verses[0]?.book || parsed?.book.name;
  const chapter = verses[0]?.chapter || parsed?.chapter;

  const total = Math.ceil(verses.length / step);
  const chunks: VerseScreenChunk[] = [];

  for (let i = 0; i < total; i++) {
    const group = verses.slice(i * step, i * step + step);
    const startVerse = group[0]?.verse;
    const endVerse = group[group.length - 1]?.verse;
    chunks.push({
      index: i,
      total,
      reference: formatVerseGroupReference(baseReference, bookName, chapter, group),
      text: formatVerseGroupText(group),
      verses: group.map((v) => ({ verse: v.verse, text: v.text })),
      startVerse,
      endVerse,
    });
  }

  return chunks;
}

/**
 * Fallback parser/paginator when only raw scripture text is available (e.g. offline/standalone slide),
 * splitting numbered verses ("1 ... 2 ...") or long passages into 1 or 2 segments per screen.
 */
export function paginateRawScriptureText(
  rawText: string,
  versesPerScreen: VersesPerTelaoScreen,
  baseReference = ''
): VerseScreenChunk[] {
  const cleaned = String(rawText || '').trim();
  if (!cleaned) return [];

  const step = clampVersesPerScreen(versesPerScreen);
  const parsedRef = baseReference ? parseScriptureReference(baseReference) : null;

  // First try explicit newline-separated or verse-numbered chunks
  const byLines = cleaned
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  let units: Array<{ verse?: number; text: string }> = [];

  if (byLines.length > 1) {
    units = byLines.map((line, idx) => {
      const m = line.match(/^(\d{1,3})\s+(.+)$/);
      if (m) {
        return { verse: parseInt(m[1], 10), text: m[2].trim() };
      }
      const inferredStart = parsedRef?.verseStart ? parsedRef.verseStart + idx : undefined;
      return { verse: inferredStart, text: line };
    });
  } else {
    // Check inline verse numbering like "1 Tinha... 2 E fez..."
    const inlineMatches = Array.from(
      cleaned.matchAll(/(?:^|\s)(\d{1,3})\s+([^\d][^]*?)(?=(?:\s\d{1,3}\s+)|$)/g)
    );
    if (inlineMatches.length > 1) {
      units = inlineMatches.map((m) => ({
        verse: parseInt(m[1], 10),
        text: m[2].trim(),
      }));
    } else if (cleaned.length <= 210) {
      units = [{ verse: parsedRef?.verseStart, text: cleaned }];
    } else {
      // Split long single block cleanly by sentences
      const sentences = cleaned
        .split(/(?<=[.!?;:])\s+/)
        .map((s) => s.trim())
        .filter(Boolean);

      if (sentences.length <= 1) {
        units = [{ verse: parsedRef?.verseStart, text: cleaned }];
      } else {
        const grouped: string[] = [];
        let acc = '';
        for (const s of sentences) {
          if ((acc + ' ' + s).trim().length > 190 && acc) {
            grouped.push(acc);
            acc = s;
          } else {
            acc = (acc ? acc + ' ' : '') + s;
          }
        }
        if (acc) grouped.push(acc);
        units = grouped.map((text) => ({ text }));
      }
    }
  }

  const total = Math.ceil(units.length / step);
  const chunks: VerseScreenChunk[] = [];
  for (let i = 0; i < total; i++) {
    const group = units.slice(i * step, i * step + step);
    chunks.push({
      index: i,
      total,
      reference: formatVerseGroupReference(
        baseReference,
        parsedRef?.book.name,
        parsedRef?.chapter,
        group
      ),
      text: formatVerseGroupText(group),
      verses: group,
      startVerse: group[0]?.verse,
      endVerse: group[group.length - 1]?.verse,
    });
  }

  return chunks;
}
