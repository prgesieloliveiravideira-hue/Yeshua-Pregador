import { parseScriptureReference } from '../data/bibleData';
import type { BibleVerse, BibleVersion, Sermon } from '../types';

export type InlineTokenType = 'text' | 'highlight' | 'underline' | 'bold';

export interface InlineToken {
  type: InlineTokenType;
  content: string;
}

/**
 * Safely parses editorial markup tokens without using HTML injection:
 * - ==destaque== -> yellow marker highlight
 * - __sublinhado__ -> underlined insight
 * - **negrito** -> bold emphasis
 */
export function parseRichInlineTokens(input: string): InlineToken[] {
  if (!input) return [];

  const tokens: InlineToken[] = [];
  const regex = /(==.+?==|__.+?__|\*\*.+?\*\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        type: 'text',
        content: input.slice(lastIndex, match.index),
      });
    }

    const raw = match[0];
    if (raw.startsWith('==') && raw.endsWith('==')) {
      tokens.push({ type: 'highlight', content: raw.slice(2, -2) });
    } else if (raw.startsWith('__') && raw.endsWith('__')) {
      tokens.push({ type: 'underline', content: raw.slice(2, -2) });
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push({ type: 'bold', content: raw.slice(2, -2) });
    } else {
      tokens.push({ type: 'text', content: raw });
    }

    lastIndex = match.index + raw.length;
  }

  if (lastIndex < input.length) {
    tokens.push({
      type: 'text',
      content: input.slice(lastIndex),
    });
  }

  return tokens;
}

export type FormattingStyle = 'bold' | 'highlight' | 'underline';

export interface InlineFormatResult {
  nextText: string;
  nextSelectionStart: number;
  nextSelectionEnd: number;
}

const FORMAT_MARKERS: Record<FormattingStyle, { marker: string; placeholder: string }> = {
  bold: { marker: '**', placeholder: 'texto em negrito' },
  highlight: { marker: '==', placeholder: 'destaque importante' },
  underline: { marker: '__', placeholder: 'texto sublinhado' },
};

export function hasFormattingMarkers(input: string): boolean {
  return /(==.+?==|__.+?__|\*\*.+?\*\*)/.test(input || '');
}

/**
 * Applies or toggles inline editorial formatting (**bold**, ==highlight==, __underline__)
 * on a textarea selection, safely handling collapsed cursors, leading/trailing spaces,
 * toggle-off (inner or outer selection), and multi-line selections.
 */
export function applyInlineFormattingToSelection(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  style: FormattingStyle
): InlineFormatResult {
  const { marker, placeholder } = FORMAT_MARKERS[style];
  const mLen = marker.length;
  const start = Math.max(0, Math.min(text.length, Math.min(selectionStart, selectionEnd)));
  const end = Math.max(start, Math.min(text.length, Math.max(selectionStart, selectionEnd)));

  const rawSelected = text.slice(start, end);
  const wsMatch = rawSelected.match(/^(\s*)([\s\S]*?)(\s*)$/);
  const leadingWs = wsMatch ? wsMatch[1] : '';
  const core = wsMatch ? wsMatch[2] : rawSelected;
  const trailingWs = wsMatch ? wsMatch[3] : '';

  // Collapsed cursor or whitespace-only selection: insert placeholder and select it
  if (start === end || core.length === 0) {
    const insertAt = end;
    const inserted = `${marker}${placeholder}${marker}`;
    return {
      nextText: text.slice(0, insertAt) + inserted + text.slice(insertAt),
      nextSelectionStart: insertAt + mLen,
      nextSelectionEnd: insertAt + mLen + placeholder.length,
    };
  }

  const coreStart = start + leadingWs.length;
  const coreEnd = end - trailingWs.length;

  // Toggle off if selection itself includes the matching markers (e.g. **palavra**)
  if (
    !core.includes('\n') &&
    core.length > mLen * 2 &&
    core.startsWith(marker) &&
    core.endsWith(marker)
  ) {
    const unwrapped = core.slice(mLen, -mLen);
    return {
      nextText: text.slice(0, coreStart) + unwrapped + text.slice(coreEnd),
      nextSelectionStart: coreStart,
      nextSelectionEnd: coreStart + unwrapped.length,
    };
  }

  // Toggle off if matching markers immediately wrap the selection (e.g. cursor selected "palavra" inside **palavra**)
  if (
    !core.includes('\n') &&
    coreStart >= mLen &&
    text.slice(coreStart - mLen, coreStart) === marker &&
    text.slice(coreEnd, coreEnd + mLen) === marker
  ) {
    return {
      nextText: text.slice(0, coreStart - mLen) + core + text.slice(coreEnd + mLen),
      nextSelectionStart: coreStart - mLen,
      nextSelectionEnd: coreStart - mLen + core.length,
    };
  }

  // Multi-line selection: wrap each non-empty line independently so notes.split('\n') stays valid
  if (core.includes('\n')) {
    const wrapped = core
      .split('\n')
      .map((line) => {
        const lineMatch = line.match(/^(\s*)(.*?)(\s*)$/);
        if (!lineMatch || !lineMatch[2]) return line;
        const inner = lineMatch[2];
        if (inner.length > mLen * 2 && inner.startsWith(marker) && inner.endsWith(marker)) {
          return `${lineMatch[1]}${inner.slice(mLen, -mLen)}${lineMatch[3]}`;
        }
        return `${lineMatch[1]}${marker}${inner}${marker}${lineMatch[3]}`;
      })
      .join('\n');

    return {
      nextText: text.slice(0, coreStart) + wrapped + text.slice(coreEnd),
      nextSelectionStart: coreStart,
      nextSelectionEnd: coreStart + wrapped.length,
    };
  }

  // Single-line selection: wrap core and keep inner text selected for easy toggle or stacking
  const wrapped = `${marker}${core}${marker}`;
  return {
    nextText: text.slice(0, coreStart) + wrapped + text.slice(coreEnd),
    nextSelectionStart: coreStart + mLen,
    nextSelectionEnd: coreStart + mLen + core.length,
  };
}

export interface RichStyledRun {
  content: string;
  bold: boolean;
  highlight: boolean;
  underline: boolean;
}

/**
 * Parses nested/combined inline markers (**bold**, ==highlight==, __underline__) into flat styled runs
 * without HTML injection.
 */
export function parseRichInlineStyledRuns(
  input: string,
  inherited: { bold: boolean; highlight: boolean; underline: boolean } = {
    bold: false,
    highlight: false,
    underline: false,
  }
): RichStyledRun[] {
  if (!input) return [];
  const runs: RichStyledRun[] = [];
  const regex = /(==.+?==|__.+?__|\*\*.+?\*\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      runs.push({
        content: input.slice(lastIndex, match.index),
        ...inherited,
      });
    }

    const raw = match[0];
    const inner = raw.slice(2, -2);
    const nextFlags = { ...inherited };
    if (raw.startsWith('==') && raw.endsWith('==')) {
      nextFlags.highlight = true;
    } else if (raw.startsWith('__') && raw.endsWith('__')) {
      nextFlags.underline = true;
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      nextFlags.bold = true;
    }

    runs.push(...parseRichInlineStyledRuns(inner, nextFlags));
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < input.length) {
    runs.push({
      content: input.slice(lastIndex),
      ...inherited,
    });
  }

  return runs;
}

export interface StyledChar {
  ch: string;
  bold: boolean;
  highlight: boolean;
  underline: boolean;
}

export function notesToStyledChars(notes: string[]): StyledChar[] {
  const safeNotes = Array.isArray(notes) && notes.length > 0 ? notes : [''];
  const chars: StyledChar[] = [];
  safeNotes.forEach((line, lineIdx) => {
    if (lineIdx > 0) {
      chars.push({ ch: '\n', bold: false, highlight: false, underline: false });
    }
    const runs = parseRichInlineStyledRuns(line || '');
    for (const run of runs) {
      for (let i = 0; i < run.content.length; i++) {
        chars.push({
          ch: run.content[i],
          bold: run.bold,
          highlight: run.highlight,
          underline: run.underline,
        });
      }
    }
  });
  return chars;
}

export function mergeRuns(runs: RichStyledRun[]): RichStyledRun[] {
  const merged: RichStyledRun[] = [];
  for (const run of runs) {
    if (!run.content) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.bold === run.bold &&
      prev.highlight === run.highlight &&
      prev.underline === run.underline
    ) {
      prev.content += run.content;
    } else {
      merged.push({ ...run });
    }
  }
  return merged;
}

export function serializeStyledRunsToMarkup(runs: RichStyledRun[]): string {
  const normalized = mergeRuns(runs);
  if (normalized.length === 0) return '';

  const first = normalized[0];
  if (!first.bold && !first.underline && !first.highlight) {
    return first.content + serializeStyledRunsToMarkup(normalized.slice(1));
  }

  const candidateStyles: Array<{ key: FormattingStyle; marker: string }> = [
    { key: 'bold', marker: '**' },
    { key: 'underline', marker: '__' },
    { key: 'highlight', marker: '==' },
  ];

  let chosen = candidateStyles[0];
  let bestSpan = 0;

  for (const cand of candidateStyles) {
    if (!first[cand.key]) continue;
    let span = 0;
    while (span < normalized.length && normalized[span][cand.key]) {
      span++;
    }
    if (span > bestSpan) {
      bestSpan = span;
      chosen = cand;
    }
  }

  const innerRuns = normalized.slice(0, bestSpan).map((r) => ({
    ...r,
    [chosen.key]: false,
  }));
  const restRuns = normalized.slice(bestSpan);

  return (
    chosen.marker +
    serializeStyledRunsToMarkup(innerRuns) +
    chosen.marker +
    serializeStyledRunsToMarkup(restRuns)
  );
}

export function styledCharsToNotes(chars: StyledChar[]): string[] {
  const lines: string[] = [];
  let currentRuns: RichStyledRun[] = [];

  for (const item of chars) {
    if (item.ch === '\n') {
      lines.push(serializeStyledRunsToMarkup(currentRuns));
      currentRuns = [];
      continue;
    }
    const last = currentRuns[currentRuns.length - 1];
    if (
      last &&
      last.bold === item.bold &&
      last.highlight === item.highlight &&
      last.underline === item.underline
    ) {
      last.content += item.ch;
    } else {
      currentRuns.push({
        content: item.ch,
        bold: item.bold,
        highlight: item.highlight,
        underline: item.underline,
      });
    }
  }
  lines.push(serializeStyledRunsToMarkup(currentRuns));
  return lines;
}

export function toggleRichStyleOnRange(
  chars: StyledChar[],
  selectionStart: number,
  selectionEnd: number,
  style: FormattingStyle
): { nextChars: StyledChar[]; applied: boolean } {
  const start = Math.max(0, Math.min(chars.length, Math.min(selectionStart, selectionEnd)));
  const end = Math.max(start, Math.min(chars.length, Math.max(selectionStart, selectionEnd)));

  const targetIndices: number[] = [];
  for (let i = start; i < end; i++) {
    if (chars[i].ch !== '\n') {
      targetIndices.push(i);
    }
  }

  if (targetIndices.length === 0) {
    return { nextChars: chars, applied: false };
  }

  const allAlreadyStyled = targetIndices.every((idx) => chars[idx][style]);
  const nextVal = !allAlreadyStyled;
  const nextChars = chars.map((c, idx) =>
    idx >= start && idx < end && c.ch !== '\n' ? { ...c, [style]: nextVal } : c
  );

  return { nextChars, applied: nextVal };
}

export function getFormatsAtRange(
  chars: StyledChar[],
  selectionStart: number,
  selectionEnd: number
): Record<FormattingStyle, boolean> {
  const start = Math.max(0, Math.min(chars.length, Math.min(selectionStart, selectionEnd)));
  const end = Math.max(start, Math.min(chars.length, Math.max(selectionStart, selectionEnd)));

  if (start === end) {
    if (start > 0 && chars[start - 1]?.ch !== '\n') {
      const prev = chars[start - 1];
      return { bold: prev.bold, highlight: prev.highlight, underline: prev.underline };
    }
    return { bold: false, highlight: false, underline: false };
  }

  let hasAny = false;
  let allBold = true;
  let allHighlight = true;
  let allUnderline = true;

  for (let i = start; i < end; i++) {
    const c = chars[i];
    if (!c || c.ch === '\n') continue;
    hasAny = true;
    if (!c.bold) allBold = false;
    if (!c.highlight) allHighlight = false;
    if (!c.underline) allUnderline = false;
  }

  return hasAny
    ? { bold: allBold, highlight: allHighlight, underline: allUnderline }
    : { bold: false, highlight: false, underline: false };
}

export function stripFormattingMarkers(input: string): string {
  let out = input || '';
  for (let pass = 0; pass < 3; pass++) {
    const next = out
      .replace(/==(.+?)==/g, '$1')
      .replace(/__(.+?)__/g, '$1')
      .replace(/\*\*(.+?)\*\*/g, '$1');
    if (next === out) break;
    out = next;
  }
  return out.trim();
}

export function stripOuterQuotes(input: string): string {
  return (input || '').trim().replace(/^[“"']+|[”"']+$/g, '').trim();
}

export interface OutlineVerseItem {
  id: string;
  reference: string;
  text: string;
  version: BibleVersion;
  topicIndex: number;
  topicOrder: number;
  topicTitle: string;
  isCurrentTopic: boolean;
  source: 'primary' | 'supporting' | 'main' | 'audit';
  bookName?: string;
  chapter?: number;
  verseStart?: number;
  verseEnd?: number;
}

function normalizeRefKey(ref: string): string {
  return ref
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[–—]/g, '-')
    .replace(/\./g, ':')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Collects every Scripture verse selected within the sermon outline in clear priority order
 * (current topic first, then remaining topics, main passage, and document import audit).
 */
export function collectOutlineVerses(
  sermon: Sermon | undefined,
  currentTopicIndex: number,
  bibleVersion: BibleVersion
): OutlineVerseItem[] {
  if (!sermon) return [];

  const items: OutlineVerseItem[] = [];
  const seenKeys = new Set<string>();

  const pushVerse = (
    reference: string | undefined,
    text: string | undefined,
    topicIndex: number,
    topicOrder: number,
    topicTitle: string,
    source: OutlineVerseItem['source']
  ) => {
    const cleanRef = (reference || '').trim();
    if (!cleanRef) return;

    const key = normalizeRefKey(cleanRef);
    if (seenKeys.has(key)) return;
    seenKeys.add(key);

    const parsed = parseScriptureReference(cleanRef);
    const canonicalRef = parsed
      ? `${parsed.book.name} ${parsed.chapter}${
          parsed.verseStart
            ? `:${parsed.verseStart}${
                parsed.verseEnd && parsed.verseEnd !== parsed.verseStart ? `-${parsed.verseEnd}` : ''
              }`
            : ''
        }`
      : cleanRef;
    items.push({
      id: `${source}-${topicOrder}-${items.length + 1}`,
      reference: canonicalRef,
      text: (text || '').trim(),
      version: bibleVersion,
      topicIndex,
      topicOrder,
      topicTitle,
      isCurrentTopic: topicIndex === currentTopicIndex,
      source,
      bookName: parsed?.book.name,
      chapter: parsed?.chapter,
      verseStart: parsed?.verseStart,
      verseEnd: parsed?.verseEnd,
    });
  };

  // 1. Prioritize active topic first so the primary outline verse is top-of-list
  const orderedIndices: number[] = [];
  if (currentTopicIndex >= 0 && currentTopicIndex < sermon.topics.length) {
    orderedIndices.push(currentTopicIndex);
  }
  for (let i = 0; i < sermon.topics.length; i++) {
    if (i !== currentTopicIndex) orderedIndices.push(i);
  }

  for (const idx of orderedIndices) {
    const topic = sermon.topics[idx];
    if (!topic) continue;
    pushVerse(
      topic.scriptureReference,
      topic.scriptureText,
      idx,
      topic.order || idx + 1,
      topic.title,
      'primary'
    );
    if (topic.supportingScriptures) {
      for (const sup of topic.supportingScriptures) {
        pushVerse(
          sup.reference,
          sup.text,
          idx,
          topic.order || idx + 1,
          topic.title,
          'supporting'
        );
      }
    }
  }

  // 2. Include main passage if distinct
  if (sermon.mainPassage) {
    pushVerse(
      sermon.mainPassage,
      '',
      Math.max(0, currentTopicIndex),
      0,
      'Passagem Base da Mensagem',
      'main'
    );
  }

  // 3. Include any remaining verses preserved from Word/PDF audit
  if (sermon.importAudit?.verses) {
    for (const v of sermon.importAudit.verses) {
      pushVerse(
        v.reference,
        v.text,
        Math.max(0, currentTopicIndex),
        0,
        'Versículo do Esboço Importado',
        'audit'
      );
    }
  }

  return items;
}

export function outlineVerseToBibleVerse(item: OutlineVerseItem): BibleVerse {
  const parsed = parseScriptureReference(item.reference);
  const book = item.bookName || parsed?.book.name || item.reference;
  const chapter = item.chapter || parsed?.chapter || 1;
  const verse = item.verseStart || parsed?.verseStart || 1;
  return {
    book,
    chapter,
    verse,
    text: item.text || `Leitura bíblica de ${item.reference}`,
    version: item.version,
    reference: item.reference,
  };
}
