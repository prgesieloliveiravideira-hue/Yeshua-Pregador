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

export function stripFormattingMarkers(input: string): string {
  return (input || '')
    .replace(/==(.+?)==/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .trim();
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
