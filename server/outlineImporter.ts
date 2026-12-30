import path from 'path';
import zlib from 'node:zlib';
import mammoth from 'mammoth';
import WordExtractor from 'word-extractor';
import { extractText, getDocumentProxy } from 'unpdf';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { BIBLE_BOOKS, BibleBookInfo, normalizeText } from '../src/data/bibleData';
import type {
  BibleVersion,
  OutlineImportAudit,
  Sermon,
  SermonSlide,
  SermonTopic,
  SupportingScripture,
} from '../src/types';
import { getChapterVerses } from './bibleService';
import {
  applyGeneratedSlidesToTopics,
  generateSlidesWithAI,
  normalizeSlideLayout,
  normalizeSlideTheme,
  stripMarkupForSlidePrompt,
} from './slideGenerator';
import { executeGeminiWithFallback, type GeminiAttemptConfig } from './geminiTimeout';
import {
  alignVerbatimParagraphsToTopics,
  groupVerbatimLinesIntoSections,
  splitVerbatimLines,
} from './verbatimOutline';

export type SupportedDocumentFormat = 'pdf' | 'docx' | 'doc' | 'txt';

export interface ExtractedBibleReference {
  canonicalRef: string;
  bookNumber: number;
  bookName: string;
  chapter: number;
  verseStart?: number;
  verseEnd?: number;
  verseText: string;
  matchedInSource: string;
}

export interface DocumentExtractionResult {
  format: SupportedDocumentFormat;
  fileName: string;
  text: string;
  structuredText?: string;
  pageCount?: number;
}

export interface ImportOutlineResult {
  sermon: Sermon;
  audit: OutlineImportAudit;
}

const BOOK_ALIAS_ENTRIES: Array<{ pattern: string; bookNumber: number; requireVerse: boolean; exactCaseAccented?: string }> = [];

function buildBookAliasCatalog() {
  if (BOOK_ALIAS_ENTRIES.length > 0) return BOOK_ALIAS_ENTRIES;

  const extraAliases: Record<number, { aliases: string[]; short?: string[] }> = {
    1: { aliases: ['genesis', 'gen'], short: ['gn'] },
    2: { aliases: ['exodo', 'exod'], short: ['ex'] },
    3: { aliases: ['levitico', 'lev'], short: ['lv'] },
    4: { aliases: ['numeros', 'num'], short: ['nm'] },
    5: { aliases: ['deuteronomio', 'deut'], short: ['dt'] },
    6: { aliases: ['josue', 'jos'], short: ['js'] },
    7: { aliases: ['juizes', 'juiz'], short: ['jz'] },
    8: { aliases: ['rute', 'rut'], short: ['rt'] },
    9: { aliases: ['1 samuel', 'i samuel', '1samuel', '1 sam', 'i sam'], short: ['1sm', '1 sm', 'i sm'] },
    10: { aliases: ['2 samuel', 'ii samuel', '2samuel', '2 sam', 'ii sam'], short: ['2sm', '2 sm', 'ii sm'] },
    11: { aliases: ['1 reis', 'i reis', '1reis'], short: ['1rs', '1 rs', 'i rs'] },
    12: { aliases: ['2 reis', 'ii reis', '2reis'], short: ['2rs', '2 rs', 'ii rs'] },
    13: { aliases: ['1 cronicas', 'i cronicas', '1cronicas', '1 cron', 'i cron'], short: ['1cr', '1 cr', 'i cr'] },
    14: { aliases: ['2 cronicas', 'ii cronicas', '2cronicas', '2 cron', 'ii cron'], short: ['2cr', '2 cr', 'ii cr'] },
    15: { aliases: ['esdras', 'esd'], short: ['ed'] },
    16: { aliases: ['neemias', 'neem'], short: ['ne'] },
    17: { aliases: ['ester', 'est'], short: ['et'] },
    18: { aliases: ['job'], short: ['jó'] },
    19: { aliases: ['salmos', 'salmo', 'sal', 'slm'], short: ['sl'] },
    20: { aliases: ['proverbios', 'prov'], short: ['pv'] },
    21: { aliases: ['eclesiastes', 'ecles', 'ecl'], short: ['ec'] },
    22: { aliases: ['canticos dos canticos', 'canticos', 'cantares', 'cant'], short: ['ct'] },
    23: { aliases: ['isaias', 'isa', 'isai'], short: ['is'] },
    24: { aliases: ['jeremias', 'jer'], short: ['jr'] },
    25: { aliases: ['lamentacoes de jeremias', 'lamentacoes', 'lam'], short: ['lm'] },
    26: { aliases: ['ezequiel', 'ezeq', 'eze'], short: ['ez'] },
    27: { aliases: ['daniel', 'dan'], short: ['dn'] },
    28: { aliases: ['oseias', 'ose'], short: ['os'] },
    29: { aliases: ['joel'], short: ['jl'] },
    30: { aliases: ['amos'], short: ['am'] },
    31: { aliases: ['obadias', 'obad'], short: ['ob'] },
    32: { aliases: ['jonas', 'jon'], short: ['jn'] },
    33: { aliases: ['miqueias', 'miq'], short: ['mq'] },
    34: { aliases: ['naum'], short: ['na'] },
    35: { aliases: ['habacuque', 'hab'], short: ['hc'] },
    36: { aliases: ['sofonias', 'sof'], short: ['sf'] },
    37: { aliases: ['ageu'], short: ['ag'] },
    38: { aliases: ['zacarias', 'zac'], short: ['zc'] },
    39: { aliases: ['malaquias', 'mal'], short: ['ml'] },
    40: { aliases: ['mateus', 'mat'], short: ['mt'] },
    41: { aliases: ['marcos', 'mar'], short: ['mc'] },
    42: { aliases: ['lucas', 'luc'], short: ['lc'] },
    43: { aliases: ['joao'], short: ['jo'] },
    44: { aliases: ['atos dos apostolos', 'atos'], short: ['at'] },
    45: { aliases: ['romanos', 'rom'], short: ['rm'] },
    46: { aliases: ['1 corintios', 'i corintios', '1corintios', '1 cor', 'i cor'], short: ['1co', '1 co', 'i co'] },
    47: { aliases: ['2 corintios', 'ii corintios', '2corintios', '2 cor', 'ii cor'], short: ['2co', '2 co', 'ii co'] },
    48: { aliases: ['galatas', 'gal'], short: ['gl'] },
    49: { aliases: ['efesios', 'efe'], short: ['ef'] },
    50: { aliases: ['filipenses', 'fil', 'flp', 'fpl'], short: ['fp'] },
    51: { aliases: ['colossenses', 'col'], short: ['cl'] },
    52: { aliases: ['1 tessalonicenses', 'i tessalonicenses', '1tessalonicenses', '1 tess', '1 tes'], short: ['1ts', '1 ts', 'i ts'] },
    53: { aliases: ['2 tessalonicenses', 'ii tessalonicenses', '2tessalonicenses', '2 tess', '2 tes'], short: ['2ts', '2 ts', 'ii ts'] },
    54: { aliases: ['1 timoteo', 'i timoteo', '1timoteo', '1 tim'], short: ['1tm', '1 tm', 'i tm'] },
    55: { aliases: ['2 timoteo', 'ii timoteo', '2timoteo', '2 tim'], short: ['2tm', '2 tm', 'ii tm'] },
    56: { aliases: ['tito', 'tit'], short: ['tt'] },
    57: { aliases: ['filemom', 'filemon', 'flm'], short: ['fm'] },
    58: { aliases: ['hebreus', 'heb'], short: ['hb'] },
    59: { aliases: ['tiago', 'tgo'], short: ['tg'] },
    60: { aliases: ['1 pedro', 'i pedro', '1pedro', '1 ped'], short: ['1pe', '1 pe', 'i pe'] },
    61: { aliases: ['2 pedro', 'ii pedro', '2pedro', '2 ped'], short: ['2pe', '2 pe', 'ii pe'] },
    62: { aliases: ['1 joao', 'i joao', '1joao'], short: ['1jo', '1 jo', 'i jo'] },
    63: { aliases: ['2 joao', 'ii joao', '2joao'], short: ['2jo', '2 jo', 'ii jo'] },
    64: { aliases: ['3 joao', 'iii joao', '3joao'], short: ['3jo', '3 jo', 'iii jo'] },
    65: { aliases: ['judas', 'jud'], short: ['jd'] },
    66: { aliases: ['apocalipse', 'apoc'], short: ['ap'] },
  };

  for (const book of BIBLE_BOOKS) {
    const spec = extraAliases[book.number];
    const normName = normalizeText(book.name);
    if (book.number !== 18) {
      BOOK_ALIAS_ENTRIES.push({ pattern: normName, bookNumber: book.number, requireVerse: false });
    } else {
      BOOK_ALIAS_ENTRIES.push({
        pattern: 'jo',
        bookNumber: 18,
        requireVerse: true,
        exactCaseAccented: 'jó',
      });
    }

    if (spec) {
      for (const a of spec.aliases) {
        BOOK_ALIAS_ENTRIES.push({
          pattern: normalizeText(a),
          bookNumber: book.number,
          requireVerse: a.length <= 3,
        });
      }
      for (const s of spec.short || []) {
        BOOK_ALIAS_ENTRIES.push({
          pattern: normalizeText(s),
          bookNumber: book.number,
          requireVerse: true,
          exactCaseAccented: s === 'jó' ? 'jó' : undefined,
        });
      }
    }
  }

  // Sort longest patterns first so "1 corintios" / "2 joao" match before "joao"
  BOOK_ALIAS_ENTRIES.sort((a, b) => b.pattern.length - a.pattern.length);
  return BOOK_ALIAS_ENTRIES;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildCanonicalReferenceString(
  book: BibleBookInfo,
  chapter: number,
  verseStart?: number,
  verseEnd?: number
): string {
  if (!verseStart) return `${book.name} ${chapter}`;
  if (verseEnd && verseEnd > verseStart) {
    return `${book.name} ${chapter}:${verseStart}-${verseEnd}`;
  }
  return `${book.name} ${chapter}:${verseStart}`;
}

export function lookupBiblePassageText(
  version: BibleVersion,
  bookNumber: number,
  chapter: number,
  verseStart?: number,
  verseEnd?: number
): { valid: boolean; text: string; maxVerse: number } {
  const chapterData = getChapterVerses(version, bookNumber, chapter);
  if (!chapterData || chapterData.verses.length === 0) {
    return { valid: false, text: '', maxVerse: 0 };
  }

  const maxVerse = chapterData.verses[chapterData.verses.length - 1]?.verse || chapterData.verses.length;
  if (!verseStart) {
    // Chapter-level reference: provide opening verses summary cleanly
    const preview = chapterData.verses
      .slice(0, 3)
      .map((v) => `${v.verse} ${v.text}`)
      .join(' ');
    return { valid: true, text: preview, maxVerse };
  }

  if (verseStart < 1 || verseStart > maxVerse) {
    return { valid: false, text: '', maxVerse };
  }

  const safeEnd = verseEnd && verseEnd >= verseStart ? Math.min(verseEnd, maxVerse) : verseStart;
  const selected = chapterData.verses.filter(
    (v) => v.verse >= verseStart && v.verse <= safeEnd
  );

  if (selected.length === 0) {
    return { valid: false, text: '', maxVerse };
  }

  const text =
    selected.length === 1
      ? selected[0].text
      : selected.map((v) => `${v.verse} ${v.text}`).join(' ');

  return { valid: true, text, maxVerse };
}

/**
 * Deterministically scans Portuguese sermon text for all biblical citations,
 * handling full book names, abbreviations, Roman numerals, ":" and "." separators,
 * verse ranges, and comma-separated verse lists ("Rm 8:28, 31-32").
 */
export function extractBibleReferencesFromText(
  rawText: string,
  version: BibleVersion = 'NVI'
): ExtractedBibleReference[] {
  if (!rawText || !rawText.trim()) return [];

  const catalog = buildBookAliasCatalog();
  const normalizedOriginal = rawText.normalize('NFC');
  const results: ExtractedBibleReference[] = [];
  const seenKeys = new Set<string>();

  // Build combined book pattern ordered longest-first
  const uniquePatterns = Array.from(new Set(catalog.map((c) => c.pattern))).sort(
    (a, b) => b.length - a.length
  );

  // Create accent-insensitive searchable copy keeping 1:1 character indices per NFD stripping
  // Instead of index-drifting NFD, build accent-folding map per char for reliable index alignment.
  const chars = Array.from(normalizedOriginal);
  const foldedChars: string[] = [];
  const origOffsets: number[] = [];
  let byteCursor = 0;
  for (const ch of chars) {
    const folded = ch
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    for (let i = 0; i < folded.length; i++) {
      foldedChars.push(folded[i]);
      origOffsets.push(byteCursor);
    }
    byteCursor += ch.length;
  }
  const foldedText = foldedChars.join('');

  const booksAlt = uniquePatterns.map((p) => escapeRegExp(p).replace(/\s+/g, '\\s+')).join('|');
  // Match: <boundary>(book)(optional ".") <chapter>(?:[:.]<verse>(?:[-–—]<verseEnd>)?(?:,\s*<extraVerse>(?:[-–—]<extraEnd>)?)*)?
  const refRegex = new RegExp(
    `(?:^|[^\\p{L}\\p{N}])(${booksAlt})\\.?\\s+(\\d{1,3})(?:\\s*[:.]\\s*(\\d{1,3})(?:\\s*[-–—]\\s*(\\d{1,3}))?((?:\\s*,\\s*\\d{1,3}(?:\\s*[-–—]\\s*\\d{1,3})?)*))?(?=$|[^\\p{L}\\p{N}])`,
    'giu'
  );

  let match: RegExpExecArray | null;
  while ((match = refRegex.exec(foldedText)) !== null) {
    const fullStart = match.index + (match[0].length - match[0].trimStart().length);
    const rawBookToken = match[1].replace(/\s+/g, ' ').trim();
    const chapterNum = parseInt(match[2], 10);
    const verseStart = match[3] ? parseInt(match[3], 10) : undefined;
    const verseEnd = match[4] ? parseInt(match[4], 10) : undefined;
    const commaTail = match[5] || '';

    // Resolve book while distinguishing Jó (accented) vs Jo (João)
    const origSliceStart = origOffsets[Math.max(0, fullStart)] ?? 0;
    const origSnippet = normalizedOriginal
      .slice(Math.max(0, origSliceStart - 1), origSliceStart + rawBookToken.length + 2)
      .toLowerCase();

    let resolvedEntry = catalog.find((e) => e.pattern === rawBookToken);
    if (rawBookToken === 'jo') {
      const hasAccentedJó = /(?:^|[^\p{L}\p{N}])jó(?=$|[^\p{L}\p{N}])/iu.test(origSnippet);
      resolvedEntry = catalog.find(
        (e) => e.pattern === 'jo' && e.bookNumber === (hasAccentedJó ? 18 : 43)
      );
    }

    if (!resolvedEntry) continue;
    if (resolvedEntry.requireVerse && verseStart === undefined) continue;

    const bookMeta = BIBLE_BOOKS.find((b) => b.number === resolvedEntry!.bookNumber);
    if (!bookMeta) continue;
    if (chapterNum < 1 || chapterNum > bookMeta.chaptersCount) continue;

    const primaryLookup = lookupBiblePassageText(
      version,
      bookMeta.number,
      chapterNum,
      verseStart,
      verseEnd
    );
    if (!primaryLookup.valid) continue;

    const canonicalRef = buildCanonicalReferenceString(
      bookMeta,
      chapterNum,
      verseStart,
      verseEnd
    );
    const dedupKey = `${bookMeta.number}:${chapterNum}:${verseStart || 0}-${verseEnd || verseStart || 0}`;

    if (!seenKeys.has(dedupKey)) {
      seenKeys.add(dedupKey);
      results.push({
        canonicalRef,
        bookNumber: bookMeta.number,
        bookName: bookMeta.name,
        chapter: chapterNum,
        verseStart,
        verseEnd: verseEnd && verseStart && verseEnd > verseStart ? verseEnd : undefined,
        verseText: primaryLookup.text,
        matchedInSource: match[0].trim(),
      });
    }

    // Parse comma-separated extra verses on the same chapter (e.g. "Romanos 8:28, 31-32")
    if (commaTail && verseStart !== undefined) {
      const extraRegex = /(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?/g;
      let extraMatch: RegExpExecArray | null;
      while ((extraMatch = extraRegex.exec(commaTail)) !== null) {
        const eStart = parseInt(extraMatch[1], 10);
        const eEnd = extraMatch[2] ? parseInt(extraMatch[2], 10) : undefined;
        const extraLookup = lookupBiblePassageText(version, bookMeta.number, chapterNum, eStart, eEnd);
        if (!extraLookup.valid) continue;

        const extraCanonical = buildCanonicalReferenceString(bookMeta, chapterNum, eStart, eEnd);
        const extraKey = `${bookMeta.number}:${chapterNum}:${eStart}-${eEnd || eStart}`;
        if (!seenKeys.has(extraKey)) {
          seenKeys.add(extraKey);
          results.push({
            canonicalRef: extraCanonical,
            bookNumber: bookMeta.number,
            bookName: bookMeta.name,
            chapter: chapterNum,
            verseStart: eStart,
            verseEnd: eEnd && eEnd > eStart ? eEnd : undefined,
            verseText: extraLookup.text,
            matchedInSource: `${rawBookToken} ${chapterNum}:${extraMatch[0].trim()}`,
          });
        }
      }
    }
  }

  return results;
}

function stripRtfMarkup(raw: string): string {
  return raw
    .replace(
      /\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object|header|footer|title|author|\*)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi,
      ' '
    )
    .replace(/\\par[d]?/gi, '\n')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[a-z]+-?\d*\s?/gi, '')
    .replace(/[{}]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function detectDocumentFormat(fileName: string, mimeType = ''): SupportedDocumentFormat | null {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.pdf' || mimeType === 'application/pdf') return 'pdf';
  if (
    ext === '.docx' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (ext === '.doc' || mimeType === 'application/msword') return 'doc';
  if (ext === '.txt' || ext === '.md' || mimeType.startsWith('text/')) return 'txt';
  return null;
}

function extractReadableHtmlText(raw: string): string {
  return raw
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

interface ZipExtractedEntry {
  name: string;
  data: Buffer;
}

function extractMatchingZipEntries(
  buffer: Buffer,
  matcher: (entryName: string) => boolean
): ZipExtractedEntry[] {
  // Locate End of Central Directory (0x06054b50) to handle desktop Office files with bit-3 data descriptors
  const minEocd = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minEocd; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return [];

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (cdOffset >= buffer.length) return [];

  const results: ZipExtractedEntry[] = [];
  let cursor = cdOffset;
  for (let entry = 0; entry < totalEntries && cursor + 46 <= buffer.length; entry++) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) break;
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const entryName = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLen);
    cursor += 46 + nameLen + extraLen + commentLen;

    if (!matcher(entryName)) {
      continue;
    }
    if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      continue;
    }
    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) continue;

    try {
      const compressedSlice = buffer.subarray(dataStart, dataEnd);
      const dataBuf =
        compressionMethod === 0
          ? Buffer.from(compressedSlice)
          : compressionMethod === 8
          ? zlib.inflateRawSync(compressedSlice)
          : null;
      if (dataBuf) {
        results.push({ name: entryName, data: dataBuf });
      }
    } catch {
      // Ignore malformed individual ZIP entry
    }
  }

  return results;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractParagraphsFromOoxml(xmlStr: string): string[] {
  const paragraphs: string[] = [];
  const pRegex = /<(?:w:p|a:p)(?:\s[^>]*)?>([\s\S]*?)<\/(?:w:p|a:p)>/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pRegex.exec(xmlStr)) !== null) {
    const inner = pm[1];
    const parts: string[] = [];
    const tRegex = /<(?:w:t|a:t)(?:\s[^>]*)?>([\s\S]*?)<\/(?:w:t|a:t)>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tRegex.exec(inner)) !== null) {
      parts.push(decodeXmlEntities(tm[1]));
    }
    const line = parts.join('').replace(/\s+/g, ' ').trim();
    if (line) paragraphs.push(line);
  }
  return paragraphs;
}

function extractDocxXmlFallback(buffer: Buffer): string {
  const entries = extractMatchingZipEntries(buffer, (name) =>
    /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes)\.xml$/i.test(name)
  );
  const chunks: string[] = [];
  for (const entry of entries) {
    const lines = extractParagraphsFromOoxml(entry.data.toString('utf8'));
    if (lines.length > 0) {
      chunks.push(lines.join('\n'));
    }
  }
  return chunks.join('\n\n').trim();
}

export interface PptxExtractedSlide {
  slideNumber: number;
  title: string;
  bodyLines: string[];
  notesText: string;
  fullText: string;
  imagePart?: DualPdfRenderedPageImage;
}

export interface PptxDeckExtractionResult {
  slideCount: number;
  slides: PptxExtractedSlide[];
  combinedText: string;
  summaryForPrompt: string;
  slideImages: DualPdfRenderedPageImage[];
}

export function extractPptxSlidesFromBuffer(buffer: Buffer): PptxDeckExtractionResult {
  const isZip = buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  if (!isZip) {
    throw new Error('O arquivo PowerPoint (.pptx) não possui estrutura válida.');
  }

  const entries = extractMatchingZipEntries(buffer, (name) =>
    /^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|slides\/(?:slide\d+\.xml|_rels\/slide\d+\.xml\.rels)|notesSlides\/notesSlide\d+\.xml|media\/[^/]+\.(?:png|jpe?g|webp))$/i.test(
      name
    )
  );

  const entryMap = new Map<string, Buffer>();
  for (const e of entries) {
    entryMap.set(e.name, e.data);
  }

  // Follow PowerPoint's canonical slide order from presentation.xml + presentation.xml.rels when present
  const unorderedSlides = entries
    .map((e) => {
      const m = /^ppt\/slides\/slide(\d+)\.xml$/i.exec(e.name);
      return m ? { slideNumber: parseInt(m[1], 10), name: e.name, data: e.data } : null;
    })
    .filter((item): item is { slideNumber: number; name: string; data: Buffer } => item !== null)
    .sort((a, b) => a.slideNumber - b.slideNumber);

  let slideFiles = unorderedSlides;
  const presXmlBuf = entryMap.get('ppt/presentation.xml');
  const presRelsBuf = entryMap.get('ppt/_rels/presentation.xml.rels');
  if (presXmlBuf && presRelsBuf) {
    const presXml = presXmlBuf.toString('utf8');
    const presRelsXml = presRelsBuf.toString('utf8');
    const relTargets = new Map<string, string>();
    const relRegex = /<Relationship\b[^>]*>/gi;
    let rm: RegExpExecArray | null;
    while ((rm = relRegex.exec(presRelsXml)) !== null) {
      const tag = rm[0];
      const idMatch = /\bId="([^"]+)"/i.exec(tag);
      const targetMatch = /\bTarget="([^"]+)"/i.exec(tag);
      if (idMatch && targetMatch) {
        const cleanTarget = targetMatch[1].replace(/^\/+/, '').replace(/^(?:\.\.\/)+/, '');
        const resolved = cleanTarget.startsWith('ppt/') ? cleanTarget : `ppt/${cleanTarget}`;
        relTargets.set(idMatch[1], resolved);
      }
    }
    const ordered: Array<{ slideNumber: number; name: string; data: Buffer }> = [];
    const seenNames = new Set<string>();
    const sldIdRegex = /<p:sldId\b[^>]*r:id="([^"]+)"/gi;
    let sm: RegExpExecArray | null;
    while ((sm = sldIdRegex.exec(presXml)) !== null) {
      const targetName = relTargets.get(sm[1]);
      if (!targetName || seenNames.has(targetName)) continue;
      const found = unorderedSlides.find((s) => s.name === targetName);
      if (found) {
        ordered.push(found);
        seenNames.add(found.name);
      }
    }
    if (ordered.length > 0) {
      for (const s of unorderedSlides) {
        if (!seenNames.has(s.name)) ordered.push(s);
      }
      slideFiles = ordered;
    }
  }

  if (slideFiles.length === 0) {
    throw new Error('Nenhum slide encontrado dentro do arquivo PowerPoint (.pptx).');
  }

  const mimeForExt = (filePath: string): string => {
    const lower = filePath.toLowerCase();
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.webp')) return 'image/webp';
    return 'image/jpeg';
  };

  const slides: PptxExtractedSlide[] = [];
  const slideImages: DualPdfRenderedPageImage[] = [];

  for (let idx = 0; idx < slideFiles.length; idx++) {
    const sf = slideFiles[idx];
    const orderNum = idx + 1;
    const xmlStr = sf.data.toString('utf8');

    // Detect explicit title shape first if present (<p:ph type="title"/> or ctrTitle)
    let title = '';
    const spRegex = /<p:sp\b[^>]*>([\s\S]*?)<\/p:sp>/gi;
    let spMatch: RegExpExecArray | null;
    const bodyLines: string[] = [];

    while ((spMatch = spRegex.exec(xmlStr)) !== null) {
      const spXml = spMatch[1];
      const isTitlePlaceholder = /<p:ph[^>]*type="(?:title|ctrTitle)"/i.test(spXml);
      const isSlideNum = /<p:ph[^>]*type="sldNum"/i.test(spXml);
      if (isSlideNum) continue;

      const paras = extractParagraphsFromOoxml(spXml);
      if (paras.length === 0) continue;
      if (isTitlePlaceholder && !title) {
        title = paras.join(' ').trim();
      } else {
        bodyLines.push(...paras);
      }
    }

    // Fallback to all paragraphs in slide if <p:sp> missed grouped shapes (<p:grpSp> / tables)
    if (!title && bodyLines.length === 0) {
      const allParas = extractParagraphsFromOoxml(xmlStr);
      if (allParas.length > 0) {
        title = allParas[0];
        bodyLines.push(...allParas.slice(1));
      }
    } else if (!title && bodyLines.length > 0) {
      title = bodyLines.shift() || '';
    }

    // Read slide relationships for speaker notes & embedded images
    const relsName = `ppt/slides/_rels/slide${sf.slideNumber}.xml.rels`;
    const relsBuf = entryMap.get(relsName);
    let notesText = '';
    let imagePart: DualPdfRenderedPageImage | undefined;

    if (relsBuf) {
      const relsXml = relsBuf.toString('utf8');
      const notesMatch = /Target="[^"]*?(notesSlide\d+\.xml)"/i.exec(relsXml);
      if (notesMatch) {
        const notesBuf = entryMap.get(`ppt/notesSlides/${notesMatch[1]}`);
        if (notesBuf) {
          const noteParas = extractParagraphsFromOoxml(notesBuf.toString('utf8')).filter(
            (line) => !/^\d{1,3}$/.test(line.trim())
          );
          notesText = noteParas.join('\n').trim();
        }
      }

      if (slideImages.length < 50) {
        const imgMatch = /Target="[^"]*?(media\/[^"]+\.(?:png|jpe?g|webp))"/i.exec(relsXml);
        if (imgMatch) {
          const imgBuf = entryMap.get(`ppt/${imgMatch[1]}`);
          if (imgBuf && imgBuf.length > 0 && imgBuf.length <= 25 * 1024 * 1024) {
            imagePart = {
              pageNumber: orderNum,
              mimeType: mimeForExt(imgMatch[1]),
              dataBase64: imgBuf.toString('base64'),
            };
            slideImages.push(imagePart);
          }
        }
      }
    }

    const fullText = [title, ...bodyLines, notesText].filter(Boolean).join('\n').trim();
    slides.push({
      slideNumber: orderNum,
      title: title || `Slide ${orderNum}`,
      bodyLines,
      notesText,
      fullText,
      imagePart,
    });
  }

  const combinedText = slides
    .map((s) => `[Slide ${s.slideNumber}] ${s.fullText}`)
    .join('\n\n')
    .trim();

  const summaryForPrompt = slides
    .map((s) => {
      const lines: string[] = [`[Slide ${s.slideNumber} de ${slides.length}] Título: ${s.title}`];
      if (s.bodyLines.length > 0) {
        lines.push(`  Pontos no slide: ${s.bodyLines.join(' | ')}`);
      }
      if (s.notesText) {
        lines.push(`  Notas do apresentador no PowerPoint: ${s.notesText}`);
      }
      if (s.imagePart) {
        lines.push('  (Slide visual com imagem anexa para leitura complementar)');
      }
      return lines.join('\n');
    })
    .join('\n\n');

  return {
    slideCount: slides.length,
    slides,
    combinedText,
    summaryForPrompt,
    slideImages,
  };
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

export function convertDocxHtmlToStructuredOutline(html: string): string {
  if (!html || !html.trim()) return '';
  let processed = html
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '@@STRONG_START@@$1@@STRONG_END@@')
    .replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, '@@STRONG_START@@$1@@STRONG_END@@')
    .replace(/<mark[^>]*>([\s\S]*?)<\/mark>/gi, '@@MARK_START@@$1@@MARK_END@@')
    .replace(/<span[^>]*style="[^"]*(?:background|color|highlight)[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '@@MARK_START@@$1@@MARK_END@@');

  let formatted = processed
    .replace(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/gi, (_m, inner) => {
      const clean = decodeHtmlEntities(String(inner).replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
      return clean ? `\n\n## [SEÇÃO] ${clean}\n` : '\n';
    })
    .replace(/<p[^>]*>\s*@@STRONG_START@@([\s\S]*?)@@STRONG_END@@\s*<\/p>/gi, (_m, inner) => {
      const clean = String(inner).trim();
      if (clean && clean.length <= 120 && !clean.endsWith(',')) {
        return `\n\n### [SUBTÍTULO] **${clean}**\n`;
      }
      return clean ? `\n**${clean}**\n` : '\n';
    })
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner) => {
      const clean = decodeHtmlEntities(String(inner))
        .replace(/\s+/g, ' ')
        .trim();
      return clean ? `\n• ${clean}` : '';
    })
    .replace(/<\/(?:p|div|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  formatted = decodeHtmlEntities(formatted)
    .replace(/@@STRONG_START@@/g, '**')
    .replace(/@@STRONG_END@@/g, '**')
    .replace(/@@MARK_START@@/g, '==')
    .replace(/@@MARK_END@@/g, '==')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return formatted;
}

async function extractDocxTextResilient(
  buffer: Buffer
): Promise<{ text: string; structuredText?: string }> {
  let mammothText = '';
  let mammothErr: unknown = null;
  try {
    const result = await mammoth.extractRawText({ buffer });
    mammothText = (result.value || '').trim();
  } catch (err) {
    mammothErr = err;
  }

  let structuredText = '';
  try {
    const htmlResult = await mammoth.convertToHtml({ buffer });
    structuredText = convertDocxHtmlToStructuredOutline(htmlResult.value || '');
  } catch {
    structuredText = '';
  }

  if (mammothText) {
    return {
      text: mammothText,
      structuredText: structuredText || undefined,
    };
  }

  // Fallback for desktop Word documents using TextBoxes (<w:txbxContent>), Shapes (<a:t>), or headers/footers
  const xmlFallback = extractDocxXmlFallback(buffer);
  if (xmlFallback) {
    return {
      text: xmlFallback,
      structuredText: structuredText || undefined,
    };
  }

  if (mammothErr instanceof Error) {
    throw mammothErr;
  }
  return { text: '' };
}

export async function extractTextFromDocumentBuffer(
  buffer: Buffer,
  fileName: string,
  mimeType = ''
): Promise<DocumentExtractionResult> {
  const safeName = path.basename(fileName || 'esboco');
  const format = detectDocumentFormat(safeName, mimeType);
  if (!format) {
    throw new Error(
      'Formato de arquivo não suportado. Envie um arquivo Word (.docx ou .doc), PDF (.pdf) ou texto (.txt).'
    );
  }

  if (!buffer || buffer.length === 0) {
    throw new Error('O arquivo enviado está vazio.');
  }

  const pdfHeaderIdx = buffer.subarray(0, 1024).indexOf(Buffer.from('%PDF-'));
  const isPdfHeader = pdfHeaderIdx !== -1;
  const isZip = buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  const isOle2 =
    buffer.length >= 4 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0;
  const headText = buffer.subarray(0, 64).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  const isRtf = headText.startsWith('{\\rtf');
  const isHtmlOrXml = /^<(?:!doctype|html|xml|\?xml)/i.test(headText);

  if (format === 'pdf') {
    if (!isPdfHeader) {
      throw new Error('O arquivo PDF enviado parece inválido ou corrompido.');
    }
    try {
      const alignedPdf = pdfHeaderIdx > 0 ? buffer.subarray(pdfHeaderIdx) : buffer;
      const pdf = await getDocumentProxy(new Uint8Array(alignedPdf));
      const { totalPages, text } = await extractText(pdf, { mergePages: true });
      return {
        format: 'pdf',
        fileName: safeName,
        text: (text || '').trim(),
        pageCount: totalPages,
      };
    } catch {
      // Valid %PDF- header but local text extraction failed (e.g. encrypted/XFA/complex PDF):
      // return empty text so Gemini can read the PDF natively via inlineData.
      return {
        format: 'pdf',
        fileName: safeName,
        text: '',
      };
    }
  }

  if (format === 'docx') {
    if (isZip) {
      const extracted = await extractDocxTextResilient(buffer);
      if (!extracted.text) {
        throw new Error('Não foi possível encontrar texto legível dentro do arquivo Word (.docx).');
      }
      return {
        format: 'docx',
        fileName: safeName,
        text: extracted.text,
        structuredText: extracted.structuredText,
      };
    }
    if (isOle2) {
      const extractor = new WordExtractor();
      const extracted = await extractor.extract(buffer);
      const body = [extracted.getBody(), extracted.getFootnotes(), extracted.getEndnotes()]
        .filter(Boolean)
        .join('\n')
        .trim();
      if (!body) {
        throw new Error('Não foi possível extrair texto do arquivo Word (.docx/.doc).');
      }
      return { format: 'doc', fileName: safeName, text: body };
    }
    if (isRtf) {
      const text = stripRtfMarkup(buffer.toString('latin1'));
      if (!text) throw new Error('O documento RTF/Word está vazio.');
      return { format: 'doc', fileName: safeName, text };
    }
    if (isHtmlOrXml) {
      const text = extractReadableHtmlText(buffer.toString('utf8'));
      if (!text) throw new Error('O documento Word HTML está vazio.');
      return { format: 'docx', fileName: safeName, text };
    }
    throw new Error('O arquivo .docx não possui uma estrutura Word válida.');
  }

  if (format === 'doc') {
    if (isZip) {
      const extracted = await extractDocxTextResilient(buffer);
      if (!extracted.text) {
        throw new Error('Não foi possível encontrar texto legível dentro do arquivo Word (.doc).');
      }
      return {
        format: 'docx',
        fileName: safeName,
        text: extracted.text,
        structuredText: extracted.structuredText,
      };
    }
    if (isRtf) {
      const text = stripRtfMarkup(buffer.toString('latin1'));
      if (!text) throw new Error('O documento RTF/.doc está vazio.');
      return { format: 'doc', fileName: safeName, text };
    }
    if (isOle2) {
      const extractor = new WordExtractor();
      const extracted = await extractor.extract(buffer);
      const body = [extracted.getBody(), extracted.getFootnotes(), extracted.getEndnotes()]
        .filter(Boolean)
        .join('\n')
        .trim();
      if (!body) {
        throw new Error('Não foi possível extrair texto do arquivo Word (.doc).');
      }
      return { format: 'doc', fileName: safeName, text: body };
    }

    const fallbackPlain = extractReadableHtmlText(buffer.toString('utf8'));
    if (!fallbackPlain) {
      throw new Error('Arquivo .doc inválido ou sem texto legível.');
    }
    return { format: 'doc', fileName: safeName, text: fallbackPlain };
  }

  // .txt / .md
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '').trim();
  if (!text) {
    throw new Error('O arquivo de texto enviado está vazio.');
  }
  return { format: 'txt', fileName: safeName, text };
}

function buildRefKey(bookNumber: number, chapter: number, verseStart?: number, verseEnd?: number): string {
  return `${bookNumber}:${chapter}:${verseStart || 0}-${verseEnd || verseStart || 0}`;
}

function collectTopicNormalizedKeys(topics: SermonTopic[], version: BibleVersion): Set<string> {
  const foundKeys = new Set<string>();

  for (const topic of topics) {
    const combinedText = [
      topic.title || '',
      topic.scriptureReference || '',
      topic.slideVerse || '',
      ...(topic.supportingScriptures?.map((s) => s.reference) || []),
      ...(topic.notes || []),
    ].join(' ; ');

    const extracted = extractBibleReferencesFromText(combinedText, version);
    for (const ref of extracted) {
      foundKeys.add(buildRefKey(ref.bookNumber, ref.chapter, ref.verseStart, ref.verseEnd));
      // Also mark chapter-level or single-verse coverage when range encompasses it
      if (ref.verseStart && ref.verseEnd) {
        for (let v = ref.verseStart; v <= ref.verseEnd; v++) {
          foundKeys.add(buildRefKey(ref.bookNumber, ref.chapter, v, v));
        }
      }
    }
  }

  return foundKeys;
}

/**
 * Guarantees 100% verse fidelity: every Bible reference extracted from the uploaded
 * document is checked against the structured topics; any omitted verse is attached
 * deterministically with its canonical Bible text in the chosen translation.
 */
export function reconcileBibleVersesWithTopics(
  topics: SermonTopic[],
  detectedRefs: ExtractedBibleReference[],
  version: BibleVersion = 'NVI'
): {
  topics: SermonTopic[];
  reconciledCount: number;
  preservedReferences: SupportingScripture[];
} {
  const safeTopics: SermonTopic[] = topics.map((t, idx) => ({
    ...t,
    id: t.id || `top-import-${idx + 1}`,
    order: idx + 1,
    notes: Array.isArray(t.notes) ? [...t.notes] : [],
    supportingScriptures: Array.isArray(t.supportingScriptures)
      ? [...t.supportingScriptures]
      : [],
  }));

  if (safeTopics.length === 0) {
    return { topics: safeTopics, reconciledCount: 0, preservedReferences: [] };
  }

  // Enrich any topic missing scriptureText when it has a valid scriptureReference
  for (const topic of safeTopics) {
    if (topic.scriptureReference && !topic.scriptureText) {
      const parsed = extractBibleReferencesFromText(topic.scriptureReference, version)[0];
      if (parsed) {
        topic.scriptureReference = parsed.canonicalRef;
        topic.scriptureText = parsed.verseText;
      }
    }
    if (topic.supportingScriptures) {
      topic.supportingScriptures = topic.supportingScriptures.map((sup) => {
        if (sup.text && sup.text.trim()) return sup;
        const parsed = extractBibleReferencesFromText(sup.reference, version)[0];
        return parsed
          ? { reference: parsed.canonicalRef, text: parsed.verseText }
          : sup;
      });
    }
  }

  const coveredKeys = collectTopicNormalizedKeys(safeTopics, version);
  let reconciledCount = 0;
  let roundRobinCursor = 0;

  for (const ref of detectedRefs) {
    const key = buildRefKey(ref.bookNumber, ref.chapter, ref.verseStart, ref.verseEnd);
    const singleKey =
      ref.verseStart && !ref.verseEnd
        ? buildRefKey(ref.bookNumber, ref.chapter, ref.verseStart, ref.verseStart)
        : key;

    if (coveredKeys.has(key) || coveredKeys.has(singleKey)) {
      continue;
    }

    // Choose best topic: first topic without a primary scriptureReference, else matching book name in notes, else round-robin
    let targetTopic = safeTopics.find((t) => !t.scriptureReference);
    if (!targetTopic) {
      const bookNorm = normalizeText(ref.bookName);
      targetTopic =
        safeTopics.find((t) =>
          normalizeText(`${t.title} ${t.notes.join(' ')}`).includes(bookNorm)
        ) || safeTopics[roundRobinCursor % safeTopics.length];
      roundRobinCursor++;
    }

    if (!targetTopic.scriptureReference) {
      targetTopic.scriptureReference = ref.canonicalRef;
      targetTopic.scriptureText = ref.verseText;
      if (!targetTopic.slideVerse) {
        targetTopic.slideVerse = ref.canonicalRef;
      }
    } else {
      targetTopic.supportingScriptures = targetTopic.supportingScriptures || [];
      if (
        !targetTopic.supportingScriptures.some(
          (s) => normalizeText(s.reference) === normalizeText(ref.canonicalRef)
        )
      ) {
        targetTopic.supportingScriptures.push({
          reference: ref.canonicalRef,
          text: ref.verseText,
        });
      }
    }

    coveredKeys.add(key);
    reconciledCount++;
  }

  const preservedReferences: SupportingScripture[] = detectedRefs.map((r) => ({
    reference: r.canonicalRef,
    text: r.verseText,
  }));

  return {
    topics: safeTopics,
    reconciledCount,
    preservedReferences,
  };
}

function rebalanceTopicMinutes(topics: SermonTopic[], targetTotalMinutes: number): SermonTopic[] {
  if (topics.length === 0) return topics;
  const currentSum = topics.reduce((sum, t) => sum + Math.max(1, Math.round(t.targetMinutes || 0)), 0);
  if (currentSum === targetTotalMinutes) {
    return topics.map((t) => ({ ...t, targetMinutes: Math.max(1, Math.round(t.targetMinutes || 1)) }));
  }

  const scaled = topics.map((t) =>
    Math.max(2, Math.round(((t.targetMinutes || 5) / Math.max(1, currentSum)) * targetTotalMinutes))
  );
  let diff = targetTotalMinutes - scaled.reduce((a, b) => a + b, 0);
  let idx = 0;
  while (diff !== 0 && idx < 200) {
    const slot = idx % scaled.length;
    if (diff > 0) {
      scaled[slot]++;
      diff--;
    } else if (scaled[slot] > 2) {
      scaled[slot]--;
      diff++;
    }
    idx++;
  }

  return topics.map((t, i) => ({ ...t, targetMinutes: scaled[i] }));
}

function deriveChunkHeading(notes: string[], index: number, totalChunks: number): string {
  const firstLine = stripMarkupForSlidePrompt(notes[0] || '');
  const cleaned = firstLine
    .replace(/^(?:##\s*\[SEÇÃO\]|###\s*\[SUBTÍTULO\]|•)\s*/i, '')
    .trim();
  const shortSentence = cleaned.split(/[.!?;:\n]/)[0]?.trim() || '';
  if (index === 0) {
    return shortSentence && shortSentence.length <= 54
      ? `Introdução: ${shortSentence}`
      : 'Introdução e Fundamento Bíblico';
  }
  if (index === totalChunks - 1 && totalChunks >= 3) {
    return shortSentence && shortSentence.length <= 54
      ? `Conclusão e Apelo: ${shortSentence}`
      : 'Conclusão, Aplicação e Apelo';
  }
  if (shortSentence && shortSentence.length >= 6 && shortSentence.length <= 58) {
    return `${index}. ${shortSentence}`;
  }
  const words = cleaned.split(/\s+/).filter(Boolean).slice(0, 7).join(' ');
  return words ? `${index}. ${words}` : `${index}. Desenvolvimento da Mensagem`;
}

/**
 * Ensures multi-paragraph uploaded sermons are segmented into cohesive, intelligent preaching topics
 * (typically 3–5+) instead of collapsing an entire Word document into 1–2 monolithic blocks.
 */
export function ensureMultiTopicOutline(
  topics: SermonTopic[],
  targetMinutes: number,
  sourceText: string
): SermonTopic[] {
  if (topics.length >= 3) {
    return topics;
  }

  const normalizedSource = (sourceText || '').trim();
  const totalNoteBlocks = topics.reduce(
    (sum, t) => sum + (Array.isArray(t.notes) ? t.notes.filter((n) => n.trim().length > 0).length : 0),
    0
  );

  // Only keep <3 topics if the source document itself is truly short (under ~240 chars and <=2 blocks)
  if (normalizedSource.length < 240 && totalNoteBlocks <= 2) {
    return topics;
  }

  // Gather granular content blocks from existing topic notes or fall back to source paragraphs/sentences
  let candidateBlocks: string[] = [];
  for (const t of topics) {
    const cleanNotes = (t.notes || []).map((n) => n.trim()).filter(Boolean);
    for (const note of cleanNotes) {
      const subParts = note
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean);
      candidateBlocks.push(...subParts);
    }
  }

  if (candidateBlocks.length < 3) {
    const sourceParagraphs = normalizedSource
      .split(/\n{2,}|\n(?=(?:\d+[.)]\s|##|###))/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter((p) => p.length > 20);
    if (sourceParagraphs.length >= 3) {
      candidateBlocks = sourceParagraphs;
    } else {
      // Split continuous single-paragraph prose along sentence boundaries
      const flatText = candidateBlocks.join(' ') || normalizedSource;
      const sentences = flatText
        .split(/(?<=[.!?])\s+(?=[A-ZÁÀÂÃÉÈÊÍÏÓÔÕÖÚÇ0-9])/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (sentences.length >= 4) {
        candidateBlocks = sentences;
      }
    }
  }

  if (candidateBlocks.length < 3) {
    return topics;
  }

  const desiredCount =
    candidateBlocks.length >= 8 ? 5 : candidateBlocks.length >= 5 ? 4 : 3;
  const bucketCount = Math.min(desiredCount, candidateBlocks.length);
  const groupedChunks: string[][] = Array.from({ length: bucketCount }, () => []);
  candidateBlocks.forEach((block, i) => {
    const bucketIdx = Math.min(
      bucketCount - 1,
      Math.floor((i * bucketCount) / candidateBlocks.length)
    );
    groupedChunks[bucketIdx].push(block);
  });

  if (groupedChunks.length < 3) {
    return topics;
  }

  const allExistingSupporting = topics.flatMap((t) => [
    ...(t.scriptureReference
      ? [{ reference: t.scriptureReference, text: t.scriptureText || '' }]
      : []),
    ...(t.supportingScriptures || []),
  ]);

  const now = Date.now();
  const expanded: SermonTopic[] = groupedChunks.map((chunkNotes, idx) => {
    const layout = normalizeSlideLayout(undefined, idx, groupedChunks.length, 2);
    const theme = normalizeSlideTheme(undefined, idx === groupedChunks.length - 1 ? 'gold' : 'noir');
    const title = deriveChunkHeading(chunkNotes, idx + 1, groupedChunks.length);
    const headline = stripMarkupForSlidePrompt(title).slice(0, 68);
    const keyPoints = chunkNotes
      .slice(0, 3)
      .map((n) => stripMarkupForSlidePrompt(n).split(/[.!?]/)[0]?.trim() || '')
      .filter(Boolean)
      .map((pt) => (pt.length > 64 ? `${pt.slice(0, 61)}...` : pt));

    const topicId = `top-imp-${now}-${idx + 1}`;
    const matchedSupport = allExistingSupporting[idx];

    const slideObj: SermonSlide = {
      topicId,
      layout,
      theme,
      eyebrow:
        idx === 0
          ? 'ABERTURA'
          : idx === groupedChunks.length - 1
          ? 'APLICAÇÃO & APELO'
          : `PONTO ${String(idx).padStart(2, '0')}`,
      headline,
      keyPoints,
      scriptureReference: matchedSupport?.reference,
      scriptureText: matchedSupport?.text,
      footerCallout: 'YESHUA · PowerPoint Inteligente',
    };

    return {
      id: topicId,
      order: idx + 1,
      title,
      scriptureReference: matchedSupport?.reference,
      scriptureText: matchedSupport?.text,
      supportingScriptures:
        idx === 0 && allExistingSupporting.length > groupedChunks.length
          ? allExistingSupporting.slice(groupedChunks.length)
          : [],
      targetMinutes: Math.max(3, Math.round(targetMinutes / groupedChunks.length)),
      notes: chunkNotes,
      slide: slideObj,
      slideHeadline: slideObj.headline,
      slideKeyPoints: slideObj.keyPoints,
      slideVerse: matchedSupport?.reference || '',
      slideLayout: layout,
      slideTheme: theme === 'minimal' || theme === 'warm' ? 'noir' : theme,
      completed: false,
    };
  });

  return rebalanceTopicMinutes(expanded, targetMinutes);
}

export async function finalizeImportedTopicsWithSlides(params: {
  topics: SermonTopic[];
  rawSourceText: string;
  detectedRefs: ExtractedBibleReference[];
  targetMinutes: number;
  bibleVersion: BibleVersion;
  sermonTitle: string;
  sermonTheme: string;
  mainScripture?: string;
  apiKey?: string;
  generateSlidesFn?: typeof generateSlidesWithAI;
  preserveStage1Slides?: boolean;
}): Promise<{
  topics: SermonTopic[];
  reconciledCount: number;
  preservedReferences: SupportingScripture[];
  allRefs: ExtractedBibleReference[];
}> {
  const segmentedTopics = ensureMultiTopicOutline(
    params.topics,
    params.targetMinutes,
    params.rawSourceText
  );

  // Merge Bible refs extracted from raw document text + any extra Bible refs spotted by AI (e.g. from scanned PDFs)
  const aiDiscoveredRefs = extractBibleReferencesFromText(
    segmentedTopics
      .map((t) =>
        [
          t.scriptureReference,
          ...(t.supportingScriptures?.map((s) => s.reference) || []),
          ...t.notes,
        ].join(' ')
      )
      .join(' '),
    params.bibleVersion
  );

  const combinedRefMap = new Map<string, ExtractedBibleReference>();
  for (const r of params.detectedRefs) {
    combinedRefMap.set(buildRefKey(r.bookNumber, r.chapter, r.verseStart, r.verseEnd), r);
  }
  for (const r of aiDiscoveredRefs) {
    const k = buildRefKey(r.bookNumber, r.chapter, r.verseStart, r.verseEnd);
    if (!combinedRefMap.has(k)) {
      combinedRefMap.set(k, r);
    }
  }
  const allRefs = Array.from(combinedRefMap.values());

  const reconciled = reconcileBibleVersesWithTopics(
    segmentedTopics,
    allRefs,
    params.bibleVersion
  );
  let timedTopics = rebalanceTopicMinutes(reconciled.topics, params.targetMinutes);

  const resolvedMainPassage =
    params.mainScripture ||
    timedTopics.find((t) => t.scriptureReference)?.scriptureReference ||
    allRefs[0]?.canonicalRef ||
    'Escrituras Sagradas';

  // Sync reconciled scripture onto existing Stage 1 slides
  timedTopics = timedTopics.map((topic) => {
    if (!topic.slide) return topic;
    const scriptureReference = topic.slide.scriptureReference || topic.scriptureReference;
    const scriptureText = topic.slide.scriptureText || topic.scriptureText;
    if (
      scriptureReference === topic.slide.scriptureReference &&
      scriptureText === topic.slide.scriptureText
    ) {
      return topic;
    }
    return {
      ...topic,
      slide: {
        ...topic.slide,
        scriptureReference,
        scriptureText,
      },
      slideVerse: topic.slideVerse || scriptureReference || '',
    };
  });

  const hasCompleteSlide = (t: SermonTopic): boolean =>
    Boolean(
      t.slide &&
        t.slide.eyebrow?.trim() &&
        t.slide.headline?.trim() &&
        Array.isArray(t.slide.keyPoints) &&
        t.slide.keyPoints.length >= 2 &&
        t.slide.footerCallout?.trim()
    );

  const wasExpandedBySegmenter =
    segmentedTopics.length !== params.topics.length ||
    segmentedTopics.some((t, idx) => t.id !== params.topics[idx]?.id);

  // Stage 2: Run dedicated Modern PowerPoint Creative Director AI only when caller injected
  // a custom generator, topics were expanded locally, or Stage 1 left incomplete slides
  // (skipped when preserveStage1Slides is true, e.g., dual-PDF cross-referenced slides).
  const shouldRunStage2 =
    Boolean(params.generateSlidesFn) ||
    (!params.preserveStage1Slides &&
      (wasExpandedBySegmenter || !timedTopics.every(hasCompleteSlide)));

  const slideFn = params.generateSlidesFn || generateSlidesWithAI;
  if (shouldRunStage2 && params.apiKey && params.apiKey.trim()) {
    try {
      const generatedSlides = await slideFn({
        request: {
          sermonTitle: params.sermonTitle,
          theme: params.sermonTheme,
          mainPassage: resolvedMainPassage,
          bibleVersion: params.bibleVersion,
          preferredTheme: 'noir',
          topics: timedTopics.map((t, idx) => ({
            id: t.id,
            order: t.order || idx + 1,
            title: t.title,
            scriptureReference: t.scriptureReference,
            scriptureText: t.scriptureText,
            supportingScriptures: t.supportingScriptures,
            notes: t.notes,
          })),
        },
        apiKey: params.apiKey,
      });
      timedTopics = applyGeneratedSlidesToTopics(timedTopics, generatedSlides);
    } catch (slideErr) {
      console.warn(
        '[IDE APP][OutlineImport] Aviso ao refinar slides PowerPoint na etapa 2 (mantendo slides da etapa 1):',
        slideErr instanceof Error ? slideErr.message : String(slideErr)
      );
    }
  }

  return {
    topics: timedTopics,
    reconciledCount: reconciled.reconciledCount,
    preservedReferences: reconciled.preservedReferences,
    allRefs,
  };
}

export async function structureUploadedOutlineWithAI(params: {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  targetMinutes: number;
  bibleVersion: BibleVersion;
  fidelityMode: 'integral' | 'pulpit';
  apiKey: string | undefined;
}): Promise<ImportOutlineResult> {
  if (!params.apiKey || !params.apiKey.trim()) {
    throw new Error(
      'Chave GEMINI_API_KEY não configurada no servidor. Configure a chave em Settings > Secrets para estruturar esboços Word e PDF com IA.'
    );
  }

  const extraction = await extractTextFromDocumentBuffer(
    params.buffer,
    params.fileName,
    params.mimeType
  );

  const detectedRefs = extractBibleReferencesFromText(extraction.text, params.bibleVersion);
  const documentContentForPrompt = extraction.structuredText || extraction.text;

  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const bibleRefChecklist =
    detectedRefs.length > 0
      ? detectedRefs
          .map((r, i) => `${i + 1}. ${r.canonicalRef} — "${r.verseText}"`)
          .join('\n')
      : 'Identifique e preserve todos os versículos bíblicos eventualmente presentes no documento (inclusive em páginas escaneadas).';

  const fidelityInstruction =
    params.fidelityMode === 'integral'
      ? 'PRESERVAÇÃO 100% LITERAL (INEGOCIÁVEL): mantenha 100% das palavras, frases e parágrafos originais do Word/PDF dentro de "notes", na ordem exata, SEM retirar uma única palavra, SEM resumir e SEM acrescentar nenhuma palavra nova ou comentário.'
      : 'Adaptação para púlpito e telão: organize os blocos originais com clareza visual, notas diretas de oratória e manchetes curtas para projeção, sem perder nenhum argumento nem versículo.';

  const notesFormattingRule =
    params.fidelityMode === 'integral'
      ? '3. TEXTO 100% FIEL AO ORIGINAL: Em "notes", copie LITERALMENTE cada parágrafo do arquivo anexado, sem adicionar marcações (como == ou __), sem alterar palavras, sem resumir e sem acrescentar frases.'
      : '3. FORMATAÇÃO EDITORIAL PARA LEITURA NO PÚLPITO: Em "notes", escreva parágrafos fluidos e legíveis para o pregador no púlpito, destacando frases-chave de impacto com ==frase importante== (marcador amarelo) e conclusões práticas com __frase sublinhada__.';

  const systemInstruction = `Você é um mentor sênior especialista em homilética cristã, arquitetura de sermões expositivos e design de apresentações PowerPoint modernas de alta qualidade para igrejas no aplicativo YESHUA.
Sua missão é ler o documento original anexado (Word ou PDF) e estruturá-lo com FIDELIDADE ABSOLUTA em VÁRIOS TÓPICOS INTELIGENTES prontos para o púlpito e para slides PowerPoint modernos no telão.

REGRAS INVIOLÁVEIS:
1. SEGMENTAÇÃO INTELIGENTE EM MÚLTIPLOS TÓPICOS (OBRIGATÓRIO):
   - Divida a mensagem em uma sequência lógica de **4 a 7 tópicos inteligentes** (ou pelo menos 3 tópicos sempre que o texto tiver múltiplos parágrafos ou ideias): ex. Abertura/Contexto, Pontos Expositivos/Argumentos Centrais (1, 2, 3...), Aplicação Prática e Conclusão/Apelo.
   - NUNCA junte todo o esboço em apenas 1 ou 2 tópicos gigantes, mesmo se o documento Word estiver escrito em texto corrido sem subtítulos numerados. Analise as transições teológicas, marcadores [SEÇÃO]/[SUBTÍTULO] e mudanças de versículo para criar tópicos distintos, claros e bem cronometrados.
2. FIDELIDADE AO CONTEÚDO: Não invente teologia estranha ao texto nem descarte pontos importantes do esboço enviado. Preserve título, tema, argumentos, ilustrações e apelo final do documento.
${notesFormattingRule}
4. NENHUM VERSÍCULO BÍBLICO DE FORA: Todos os versículos e citações bíblicas presentes no arquivo DEVEM ser preservados. Cada tópico deve trazer sua referência bíblica principal em "scripture" (com o texto completo em "scriptureText" na versão ${params.bibleVersion}) e TODOS os versículos secundários daquele tópico em "supportingScriptures".
5. ${fidelityInstruction}
6. TEMPO DO CRONÔMETRO: Distribua os tempos estimados de cada tópico somando exatamente ${params.targetMinutes} minutos.
7. BASE PARA POWERPOINT MODERNO: Para cada tópico gere:
   - "slideEyebrow": etiqueta curta (2 a 3 palavras, ex: "FUNDAMENTO", "PILAR 01", "APLICAÇÃO").
   - "slideHeadline": manchete curta e memorável de palco (4 a 8 palavras, sem ponto final).
   - "slideSubtitle": frase-ponte executiva clara (máx. 12 palavras).
   - "slideKeyPoints": 2 a 3 insights curtos, paralelos e escaneáveis (máx. 8 palavras cada).
   - "slideVerse": referência bíblica ou frase-âncora para o slide.
   - "slideFooterCallout": frase de fechamento memorável (máx. 10 palavras).
   - "slideLayout": varie intencionalmente ("hero" na abertura, "points" ou "scripture" nos pontos centrais, "appeal" na conclusão).
   - "slideTheme": escolha entre "noir", "gold", "minimal" ou "warm".`;

  const promptText = `Arquivo enviado: ${extraction.fileName} (${extraction.format.toUpperCase()})
Versão bíblica preferencial: ${params.bibleVersion}
Tempo total desejado no cronômetro: ${params.targetMinutes} minutos

VERSÍCULOS BÍBLICOS DETECTADOS NO DOCUMENTO (INCLUIR TODOS OBRIGATORIAMENTE):
${bibleRefChecklist}

${
  documentContentForPrompt
    ? `CONTEÚDO EXTRAÍDO DO DOCUMENTO (COM MARCADORES ESTRUTURAIS QUANDO DISPONÍVEIS):\n"""\n${documentContentForPrompt}\n"""`
    : 'O documento PDF pode conter páginas digitalizadas/imagem. Leia integralmente o PDF anexo e extraia todo o esboço e todos os versículos bíblicos.'
}`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (extraction.format === 'pdf') {
    parts.push({
      inlineData: {
        mimeType: 'application/pdf',
        data: params.buffer.toString('base64'),
      },
    });
  }
  parts.push({ text: promptText });

  const invokeModel = async (modelId: string, signal: AbortSignal) =>
    ai.models.generateContent({
      model: modelId,
      contents: { parts },
      config: {
        abortSignal: signal,
        systemInstruction,
        ...(modelId === 'gemini-4-hydrogen'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: {
              type: Type.STRING,
              description: 'Título fiel da mensagem extraído ou preservado do esboço.',
            },
            theme: {
              type: Type.STRING,
              description: 'Resumo fiel do tema central da mensagem.',
            },
            mainScripture: {
              type: Type.STRING,
              description: 'Passagem bíblica principal do esboço.',
            },
            speakerNotes: {
              type: Type.STRING,
              description: 'Conclusão, apelo final ou observações gerais do pregador presentes no documento.',
            },
            topics: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: {
                    type: Type.STRING,
                    description: 'Título fiel e inteligente deste tópico da mensagem.',
                  },
                  scripture: {
                    type: Type.STRING,
                    description: 'Referência bíblica principal deste tópico.',
                  },
                  scriptureText: {
                    type: Type.STRING,
                    description: `Texto bíblico completo da referência principal na versão ${params.bibleVersion}.`,
                  },
                  supportingScriptures: {
                    type: Type.ARRAY,
                    description: 'Todos os demais versículos bíblicos citados dentro deste tópico.',
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        reference: { type: Type.STRING },
                        text: { type: Type.STRING },
                      },
                      required: ['reference', 'text'],
                    },
                  },
                  estimatedMinutes: {
                    type: Type.INTEGER,
                    description: 'Tempo estimado deste tópico em minutos.',
                  },
                  notes: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: 'Parágrafos e pontos fiéis deste tópico para leitura no púlpito (pode usar ==destaque== e __sublinhado__).',
                  },
                  slideEyebrow: {
                    type: Type.STRING,
                    description: 'Etiqueta curta de contexto no topo do slide.',
                  },
                  slideHeadline: {
                    type: Type.STRING,
                    description: 'Manchete curta e forte para o slide PowerPoint do telão.',
                  },
                  slideSubtitle: {
                    type: Type.STRING,
                    description: 'Subtítulo executivo complementar para o slide.',
                  },
                  slideKeyPoints: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: '2 a 3 bullets curtos e escaneáveis para o slide do telão.',
                  },
                  slideVerse: {
                    type: Type.STRING,
                    description: 'Referência ou frase bíblica para exibição no slide.',
                  },
                  slideFooterCallout: {
                    type: Type.STRING,
                    description: 'Frase-âncora memorável no rodapé do slide.',
                  },
                  slideLayout: {
                    type: Type.STRING,
                    description: 'Layout visual sugerido: hero, scripture, points ou appeal.',
                  },
                  slideTheme: {
                    type: Type.STRING,
                    description: 'Tema visual sugerido: noir, gold, minimal ou warm.',
                  },
                },
                required: ['title', 'estimatedMinutes', 'notes', 'slideHeadline', 'slideKeyPoints'],
              },
            },
          },
          required: ['title', 'theme', 'mainScripture', 'topics'],
        },
      },
    });

  let response;
  try {
    response = await executeGeminiWithFallback({
      invoke: invokeModel,
    });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (/403|PERMISSION_DENIED|API_KEY_INVALID|400/i.test(rawMsg) && /key|permission/i.test(rawMsg)) {
      throw new Error(
        'Chave GEMINI_API_KEY inválida ou sem permissão. Verifique sua chave no painel Settings > Secrets.'
      );
    }
    if (/429|RESOURCE_EXHAUSTED/i.test(rawMsg)) {
      throw new Error(
        'Limite de requisições da IA atingido no momento. Aguarde alguns instantes ou verifique a cota em Settings > Secrets.'
      );
    }
    if (/TIMEOUT|DEADLINE_EXCEEDED/i.test(rawMsg)) {
      throw new Error(
        'A análise pela IA demorou mais que o esperado no servidor. Tente novamente em instantes.'
      );
    }
    if (/503|UNAVAILABLE|high demand/i.test(rawMsg)) {
      throw new Error(
        'O servidor de IA está com alta demanda temporária. Tente novamente em alguns segundos.'
      );
    }
    throw new Error('Não foi possível concluir a estruturação pela IA no momento. Tente novamente.');
  }

  const rawJson = (response.text ?? '').trim();
  if (!rawJson) {
    throw new Error('O modelo de IA retornou uma resposta vazia ao estruturar o esboço.');
  }

  let parsed: {
    title?: string;
    theme?: string;
    mainScripture?: string;
    speakerNotes?: string;
    topics?: Array<{
      title?: string;
      scripture?: string;
      scriptureText?: string;
      supportingScriptures?: Array<{ reference?: string; text?: string }>;
      estimatedMinutes?: number;
      notes?: string[];
      slideEyebrow?: string;
      slideHeadline?: string;
      slideSubtitle?: string;
      slideKeyPoints?: string[];
      slideVerse?: string;
      slideFooterCallout?: string;
      slideLayout?: string;
      slideTheme?: string;
    }>;
  };

  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Não foi possível interpretar a estrutura JSON retornada pela IA.');
  }

  const parsedList = parsed.topics || [];
  const rawTopics: SermonTopic[] = parsedList.map((t, index) => {
    const slideKeyPoints = Array.isArray(t.slideKeyPoints)
      ? t.slideKeyPoints.map((kp) => stripMarkupForSlidePrompt(String(kp))).filter(Boolean).slice(0, 3)
      : [];
    const slideLayout = normalizeSlideLayout(
      t.slideLayout,
      index,
      parsedList.length,
      slideKeyPoints.length
    );
    const topicId = `top-imp-${Date.now()}-${index + 1}`;
    const slideThemeValue = normalizeSlideTheme(
      t.slideTheme,
      index === parsedList.length - 1 && parsedList.length > 2 ? 'gold' : 'noir'
    );
    const slideObj: SermonSlide = {
      topicId,
      layout: slideLayout,
      theme: slideThemeValue,
      eyebrow:
        (t.slideEyebrow ? stripMarkupForSlidePrompt(String(t.slideEyebrow)) : '') ||
        `TÓPICO ${String(index + 1).padStart(2, '0')}`,
      headline: stripMarkupForSlidePrompt(t.slideHeadline || t.title || `Slide ${index + 1}`),
      subtitle: t.slideSubtitle ? stripMarkupForSlidePrompt(String(t.slideSubtitle)) : undefined,
      keyPoints: slideKeyPoints,
      scriptureReference: t.scripture || undefined,
      scriptureText: t.scriptureText || undefined,
      footerCallout: t.slideFooterCallout
        ? stripMarkupForSlidePrompt(String(t.slideFooterCallout))
        : undefined,
    };

    return {
      id: topicId,
      order: index + 1,
      title: t.title || `Tópico ${index + 1}`,
      scriptureReference: t.scripture || undefined,
      scriptureText: t.scriptureText || undefined,
      supportingScriptures: (t.supportingScriptures || [])
        .filter((s) => Boolean(s?.reference))
        .map((s) => ({
          reference: String(s.reference).trim(),
          text: String(s.text || '').trim(),
        })),
      targetMinutes: Number(t.estimatedMinutes) || Math.max(3, Math.floor(params.targetMinutes / 4)),
      notes: Array.isArray(t.notes) && t.notes.length > 0 ? t.notes : [t.title || ''],
      slide: slideObj,
      slideHeadline: slideObj.headline,
      slideSubtitle: slideObj.subtitle,
      slideKeyPoints: slideObj.keyPoints,
      slideVerse: t.slideVerse || t.scripture || '',
      slideLayout,
      slideTheme: slideThemeValue === 'gold' ? 'gold' : 'noir',
      completed: false,
    };
  });

  if (rawTopics.length === 0) {
    throw new Error('A IA não conseguiu identificar tópicos válidos no arquivo enviado.');
  }

  // Deterministic 100% verbatim guarantee in integral mode:
  // Every single line/word of the attached Word/PDF is placed in exact order
  // with zero words removed, summarized, truncated, or added by the AI.
  if (params.fidelityMode === 'integral' && extraction.text.trim().length > 0) {
    const verbatimBuckets = alignVerbatimParagraphsToTopics(
      extraction.text,
      rawTopics.map((topic) => ({ title: topic.title, notes: topic.notes }))
    );
    rawTopics.forEach((topic, idx) => {
      topic.notes = verbatimBuckets[idx] || [];
    });
  }

  const sermonTitle = parsed.title || extraction.fileName.replace(/\.[^.]+$/, '');
  const sermonTheme = parsed.theme || 'Esboço estruturado a partir de documento anexo';

  const finalized = await finalizeImportedTopicsWithSlides({
    topics: rawTopics,
    rawSourceText: extraction.text,
    detectedRefs,
    targetMinutes: params.targetMinutes,
    bibleVersion: params.bibleVersion,
    sermonTitle,
    sermonTheme,
    mainScripture: parsed.mainScripture,
    apiKey: params.apiKey,
  });

  const today = new Date().toISOString().split('T')[0];
  const mainPassage =
    parsed.mainScripture ||
    finalized.topics.find((t) => t.scriptureReference)?.scriptureReference ||
    finalized.allRefs[0]?.canonicalRef ||
    'Passagem Bíblica';

  const audit: OutlineImportAudit = {
    fileName: extraction.fileName,
    fileFormat: extraction.format,
    extractedCharacters: extraction.text.length,
    totalBibleVersesDetected: finalized.allRefs.length,
    totalBibleVersesPreserved: finalized.allRefs.length,
    reconciledCount: finalized.reconciledCount,
    verses: finalized.preservedReferences,
  };

  const sermon: Sermon = {
    id: `sermon-doc-${Date.now()}`,
    title: sermonTitle,
    theme: sermonTheme,
    mainPassage,
    targetTotalMinutes: params.targetMinutes,
    createdAt: today,
    updatedAt: today,
    speakerNotes: parsed.speakerNotes || `Importado de ${extraction.fileName}`,
    tags: ['Importado (IA)', 'PowerPoint IA', extraction.format.toUpperCase()],
    topics: finalized.topics,
    importAudit: audit,
  };

  return { sermon, audit };
}

export async function structureUploadedOutlineManually(params: {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  targetMinutes: number;
  bibleVersion: BibleVersion;
  fidelityMode: 'integral' | 'pulpit';
}): Promise<ImportOutlineResult> {
  const extraction = await extractTextFromDocumentBuffer(
    params.buffer,
    params.fileName,
    params.mimeType
  );

  const verbatimText = (extraction.text || extraction.structuredText || '').trim();
  if (!verbatimText) {
    throw new Error(
      'Este PDF parece ser composto apenas por imagens escaneadas. Use a opção "Criar Apresentação por IA" para leitura visual completa.'
    );
  }

  const detectedRefs = extractBibleReferencesFromText(extraction.text, params.bibleVersion);
  const baseTitle = extraction.fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();

  const { sermonTitle, sections: nonEmptySections } = groupVerbatimLinesIntoSections(
    verbatimText,
    baseTitle || 'Esboço Importado'
  );
  const rawLines = splitVerbatimLines(verbatimText);

  const stamp = Date.now();
  const initialTopics: SermonTopic[] = (
    nonEmptySections.length > 0
      ? nonEmptySections
      : [{ title: sermonTitle, notes: rawLines }]
  ).map((sec, idx, arr) => {
    const cleanTitle = sec.title || `Tópico ${idx + 1}`;
    const secNotes = sec.notes;
    const topicRefs = extractBibleReferencesFromText(
      `${cleanTitle} ${secNotes.join(' ')}`,
      params.bibleVersion
    );
    const primaryRef = topicRefs[0];
    const supporting = topicRefs.slice(1).map((r) => ({
      reference: r.canonicalRef,
      text: r.verseText,
    }));
    const keyPoints = secNotes
      .slice(0, 3)
      .map((n) => {
        const sentence = stripMarkupForSlidePrompt(n).split(/[.!?]/)[0]?.trim() || n;
        return sentence.length > 68 ? `${sentence.slice(0, 65).trim()}...` : sentence;
      })
      .filter(Boolean);
    const slideLayout = normalizeSlideLayout(undefined, idx, arr.length, keyPoints.length);
    const topicId = `top-man-${stamp}-${idx + 1}`;

    const slideObj: SermonSlide = {
      topicId,
      layout: slideLayout,
      theme: idx === arr.length - 1 && arr.length > 2 ? 'gold' : 'noir',
      eyebrow:
        idx === 0
          ? 'ABERTURA'
          : idx === arr.length - 1 && arr.length > 2
          ? 'APLICAÇÃO & ORAÇÃO'
          : `TÓPICO ${String(idx + 1).padStart(2, '0')}`,
      headline: cleanTitle.replace(/^\d+[\.\)]\s*/, '').slice(0, 80),
      keyPoints,
      scriptureReference: primaryRef?.canonicalRef,
      scriptureText: primaryRef?.verseText,
      footerCallout: sermonTitle,
    };

    return {
      id: topicId,
      order: idx + 1,
      title: cleanTitle,
      scriptureReference: primaryRef?.canonicalRef,
      scriptureText: primaryRef?.verseText,
      supportingScriptures: supporting,
      targetMinutes: Math.max(3, Math.floor(params.targetMinutes / Math.max(1, arr.length))),
      notes: secNotes,
      slide: slideObj,
      slideHeadline: slideObj.headline,
      slideKeyPoints: slideObj.keyPoints,
      slideVerse: primaryRef?.canonicalRef || '',
      slideLayout,
      slideTheme: slideObj.theme === 'gold' ? 'gold' : 'noir',
      completed: false,
    };
  });

  const finalized = await finalizeImportedTopicsWithSlides({
    topics: initialTopics,
    rawSourceText: extraction.text,
    detectedRefs,
    targetMinutes: params.targetMinutes,
    bibleVersion: params.bibleVersion,
    sermonTitle,
    sermonTheme: 'Esboço importado para edição manual',
  });

  const today = new Date().toISOString().split('T')[0];
  const mainPassage =
    finalized.topics.find((t) => t.scriptureReference)?.scriptureReference ||
    finalized.allRefs[0]?.canonicalRef ||
    'Passagem Bíblica';

  const audit: OutlineImportAudit = {
    fileName: extraction.fileName,
    fileFormat: extraction.format,
    extractedCharacters: extraction.text.length,
    totalBibleVersesDetected: finalized.allRefs.length,
    totalBibleVersesPreserved: finalized.allRefs.length,
    reconciledCount: finalized.reconciledCount,
    verses: finalized.preservedReferences,
  };

  const sermon: Sermon = {
    id: `sermon-doc-${stamp}`,
    title: sermonTitle,
    theme: `Importado de ${extraction.fileName} (${params.bibleVersion})`,
    mainPassage,
    targetTotalMinutes: params.targetMinutes,
    createdAt: today,
    updatedAt: today,
    speakerNotes: `Importado manualmente de ${extraction.fileName}`,
    tags: ['Importado (Manual)', extraction.format.toUpperCase()],
    topics: finalized.topics,
    importAudit: audit,
  };

  return { sermon, audit };
}

export async function structureUploadedPhotosWithAI(params: {
  images: Array<{ buffer: Buffer; mimeType: string; fileName: string }>;
  targetMinutes: number;
  bibleVersion: BibleVersion;
  optionalIdea?: string;
  apiKey: string;
}): Promise<ImportOutlineResult> {
  if (!params.apiKey || !params.apiKey.trim()) {
    throw new Error('Chave GEMINI_API_KEY não configurada no servidor.');
  }
  if (!params.images || params.images.length === 0) {
    throw new Error('Nenhuma foto foi anexada.');
  }

  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const systemInstruction = `Você é um mentor sênior de homilética cristã e design de slides PowerPoint para igrejas no aplicativo YESHUA.
Sua missão é analisar as fotografias enviadas (anotações de caderno, folhas manuscritas, slides, quadros ou livros, até 10 fotos) e estruturar um sermão expositivo completo e fiel, dividido em 4 a 7 tópicos inteligentes, com notas de púlpito e slides PowerPoint no telão.
REGRAS:
1. Leia todas as fotos minuciosamente (OCR visual avançado).
2. Extraia todos os versículos bíblicos e referências presentes nas fotos.
3. Organize em tópicos estruturados com estimativa de tempo somando ${params.targetMinutes} minutos.
4. Para cada tópico, forneça título, referência bíblica principal ("scripture"), texto completo na versão ${params.bibleVersion} ("scriptureText"), notas pastorais para leitura ("notes" com ==destaque== e __sublinhado__), e slide PowerPoint completo.`;

  const promptText = `Analise estas ${params.images.length} foto(s) de esboço/anotações e estruture uma mensagem completa no formato JSON.
Instrução adicional do pregador: ${params.optionalIdea || 'Estruturar sermão completo a partir das fotos anexadas'}.
Versão da Bíblia: ${params.bibleVersion}
Tempo total: ${params.targetMinutes} minutos`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  for (const img of params.images) {
    parts.push({
      inlineData: {
        mimeType: img.mimeType || 'image/jpeg',
        data: img.buffer.toString('base64'),
      },
    });
  }
  parts.push({ text: promptText });

  const invokeModel = async (modelId: string, signal: AbortSignal) =>
    ai.models.generateContent({
      model: modelId,
      contents: { parts },
      config: {
        abortSignal: signal,
        systemInstruction,
        ...(modelId === 'gemini-4-hydrogen'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            theme: { type: Type.STRING },
            mainScripture: { type: Type.STRING },
            speakerNotes: { type: Type.STRING },
            topics: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  scripture: { type: Type.STRING },
                  scriptureText: { type: Type.STRING },
                  supportingScriptures: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: { reference: { type: Type.STRING }, text: { type: Type.STRING } },
                      required: ['reference'],
                    },
                  },
                  estimatedMinutes: { type: Type.INTEGER },
                  notes: { type: Type.ARRAY, items: { type: Type.STRING } },
                  slideEyebrow: { type: Type.STRING },
                  slideHeadline: { type: Type.STRING },
                  slideSubtitle: { type: Type.STRING },
                  slideKeyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                  slideVerse: { type: Type.STRING },
                  slideFooterCallout: { type: Type.STRING },
                  slideLayout: { type: Type.STRING },
                  slideTheme: { type: Type.STRING },
                },
                required: ['title', 'estimatedMinutes', 'notes', 'slideHeadline', 'slideKeyPoints'],
              },
            },
          },
          required: ['title', 'theme', 'mainScripture', 'topics'],
        },
      },
    });

  const response = await executeGeminiWithFallback({
    attempts: [
      { model: 'gemini-4-hydrogen', timeoutMs: 36_000, delayBeforeMs: 0 },
      { model: 'gemini-3.5-flash-lite', timeoutMs: 28_000, delayBeforeMs: 300 },
    ],
    invoke: invokeModel,
  });
  const rawJson = (response.text ?? '').trim();
  const parsed = JSON.parse(rawJson);

  const rawTopics: SermonTopic[] = (parsed.topics || []).map((t: any, index: number) => {
    const slideKeyPoints = Array.isArray(t.slideKeyPoints)
      ? t.slideKeyPoints.map((kp: any) => String(kp)).slice(0, 3)
      : [];
    const slideLayout = normalizeSlideLayout(t.slideLayout, index, parsed.topics.length, slideKeyPoints.length);
    const topicId = `top-photo-${Date.now()}-${index + 1}`;
    const slideThemeValue = normalizeSlideTheme(t.slideTheme, index === parsed.topics.length - 1 ? 'gold' : 'noir');
    const slideObj: SermonSlide = {
      topicId,
      layout: slideLayout,
      theme: slideThemeValue,
      eyebrow: t.slideEyebrow || `TÓPICO ${String(index + 1).padStart(2, '0')}`,
      headline: t.slideHeadline || t.title,
      subtitle: t.slideSubtitle,
      keyPoints: slideKeyPoints,
      scriptureReference: t.scripture,
      scriptureText: t.scriptureText,
      footerCallout: t.slideFooterCallout,
    };

    return {
      id: topicId,
      order: index + 1,
      title: t.title || `Tópico ${index + 1}`,
      scriptureReference: t.scripture,
      scriptureText: t.scriptureText,
      supportingScriptures: t.supportingScriptures || [],
      targetMinutes: Number(t.estimatedMinutes) || 5,
      notes: t.notes || [t.title],
      slide: slideObj,
      slideHeadline: slideObj.headline,
      slideKeyPoints: slideObj.keyPoints,
      slideVerse: t.slideVerse || t.scripture || '',
      slideLayout,
      slideTheme: slideThemeValue === 'gold' ? 'gold' : 'noir',
      completed: false,
    };
  });

  const allText = rawTopics.map((t) => t.notes.join(' ')).join(' ');
  const detectedRefs = extractBibleReferencesFromText(allText, params.bibleVersion);
  const finalized = await finalizeImportedTopicsWithSlides({
    topics: rawTopics,
    rawSourceText: allText,
    detectedRefs,
    targetMinutes: params.targetMinutes,
    bibleVersion: params.bibleVersion,
    sermonTitle: parsed.title || 'Mensagem das Fotos',
    sermonTheme: parsed.theme || 'Criado a partir de fotografias de esboços',
    mainScripture: parsed.mainScripture,
    apiKey: params.apiKey,
  });

  const today = new Date().toISOString().split('T')[0];
  const mainPassage = parsed.mainScripture || finalized.topics.find((t) => t.scriptureReference)?.scriptureReference || 'Escrituras Sagradas';

  const audit: OutlineImportAudit = {
    fileName: `Fotos Anexadas (${params.images.length})`,
    fileFormat: 'txt',
    extractedCharacters: allText.length,
    totalBibleVersesDetected: finalized.allRefs.length,
    totalBibleVersesPreserved: finalized.allRefs.length,
    reconciledCount: finalized.reconciledCount,
    verses: finalized.preservedReferences,
  };

  const sermon: Sermon = {
    id: `sermon-photo-${Date.now()}`,
    title: parsed.title || 'Mensagem por Fotos',
    theme: parsed.theme || 'Gerado via IA por fotografias',
    mainPassage,
    targetTotalMinutes: params.targetMinutes,
    createdAt: today,
    updatedAt: today,
    speakerNotes: parsed.speakerNotes || 'Gerado por fotos de anotações e esboços.',
    tags: ['Fotos (IA)', 'PowerPoint IA'],
    topics: finalized.topics,
    importAudit: audit,
  };

  return { sermon, audit };
}

export interface DualPdfAiRawTopic {
  title?: string;
  scripture?: string;
  scriptureText?: string;
  supportingScriptures?: Array<{ reference?: string; text?: string }>;
  estimatedMinutes?: number;
  notes?: string[];
  slideEyebrow?: string;
  slideHeadline?: string;
  slideSubtitle?: string;
  slideKeyPoints?: string[];
  slideVerse?: string;
  slideFooterCallout?: string;
  slideLayout?: string;
  slideTheme?: string;
}

export interface DualPdfAiRawPayload {
  title?: string;
  theme?: string;
  mainScripture?: string;
  speakerNotes?: string;
  topics?: DualPdfAiRawTopic[];
}

export function validatePdfBuffer(buffer: Buffer, label: string): void {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error(`O arquivo ${label} está vazio ou ilegível.`);
  }
  const head = buffer.subarray(0, Math.min(buffer.length, 1024)).toString('latin1');
  if (!head.includes('%PDF-')) {
    throw new Error(`O arquivo ${label} não é um PDF válido (assinatura %PDF- ausente).`);
  }
}

export function buildDualPdfCrossReferencePrompt(params: {
  slidesFileName: string;
  slidesFileFormat?: 'pptx' | 'pdf';
  slidesPageCount?: number;
  slidesExtractedText: string;
  pptxSlidesBreakdown?: string;
  messageFileName: string;
  messageFileFormat?: SupportedDocumentFormat;
  messagePageCount?: number;
  messageExtractedText: string;
  detectedRefs: ExtractedBibleReference[];
  targetMinutes: number;
  bibleVersion: BibleVersion;
  fidelityMode: 'integral' | 'pulpit';
  preserveOriginalDeck?: boolean;
  optionalInstruction?: string;
}): { systemInstruction: string; promptText: string } {
  const isPptx = params.slidesFileFormat === 'pptx';
  const preserveOriginal = Boolean(params.preserveOriginalDeck);
  const expectedSlideCount = params.slidesPageCount || 0;
  const bibleRefChecklist =
    params.detectedRefs.length > 0
      ? params.detectedRefs
          .map((r, i) => `${i + 1}. ${r.canonicalRef} — "${r.verseText}"`)
          .join('\n')
      : 'Extraia e preserve 100% dos versículos e citações bíblicas exibidos nos slides e no texto do esboço.';

  const fidelityInstruction =
    params.fidelityMode === 'integral'
      ? 'PRESERVAÇÃO 100% LITERAL DO WORD/PDF: mantenha 100% das palavras, frases e parágrafos originais do esboço em "notes", SEM retirar uma única palavra, SEM resumir e SEM acrescentar nenhuma palavra nova ou comentário.'
      : 'Púlpito & Telão ao vivo: organize os parágrafos do esboço com leitura ágil para o púlpito e manchetes/bullets limpos extraídos dos slides.';

  const slideCountRule =
    expectedSlideCount > 0
      ? `   - O arquivo de slides possui **${expectedSlideCount} slide(s)** na sequência original (${isPptx ? 'PowerPoint .pptx' : 'PDF de slides'}). Gere **EXATAMENTE ${expectedSlideCount} tópico(s)** (1 tópico para cada slide, de 1 a ${expectedSlideCount}), mantendo rigorosamente a mesma ordem do primeiro ao último slide!`
      : '   - Gere entre **5 e 25 tópicos** (ou tantos tópicos quantos forem os slides distintos do Arquivo 1, respeitando o máximo de 40 tópicos), mantendo a sequência lógica da capa até o apelo final.';

  const originalDeckLockInstruction = preserveOriginal
    ? `\nREGRA INEGOCIÁVEL — POWERPOINT ANEXADO 100% ORIGINAL:
   - O usuário escolheu MANTER OS SLIDES ANEXADOS 100% ORIGINAIS.
   - NÃO crie novos slides, NÃO divida um slide em dois, NÃO funda slides e NÃO altere a ordem de 1 até o fim.
   - NÃO invente headlines, subtítulos, eyebrows, rodapés ou novos textos visuais para o slide: copie literalmente o título/pontos já existentes no slide para referência e dedique toda a inteligência da IA a **ler os slides um a um em ordem** e distribuir o conteúdo do Word/esboço em "notes" + referências bíblicas ("scripture", "scriptureText", "supportingScriptures").\n`
    : '';

  const dualNotesMarkupInstruction =
    params.fidelityMode === 'integral'
      ? '   - NÃO adicione marcações (como == ou __) e NÃO altere, resuma, corte ou acrescente nenhuma palavra ao texto do Arquivo 2; copie os parágrafos exatamente como estão.'
      : '   - Use ==destaque== para enfatizar expressões-chave/marcadas do esboço e __sublinhado__ para afirmações conclusivas ou chamadas de atenção (como frases sublinhadas/em vermelho).';

  const systemInstruction = `Você é um mentor sênior de homilética cristã, exegese bíblica e arquitetura de apresentações para igrejas no aplicativo YESHUA.

Sua tarefa exclusiva é **CRUZAR AS INFORMAÇÕES** de dois arquivos complementares enviados juntos:
- **ARQUIVO 1 (${isPptx ? 'PowerPoint .pptx pronto' : 'PDF de Imagens / Slides Visuais'})**: contém os slides da apresentação na ordem em que serão projetados no telão (capa, títulos, comparações, fluxos progressivos, citações e apelo).
- **ARQUIVO 2 (${params.messageFileFormat === 'docx' || params.messageFileFormat === 'doc' ? 'Word do Esboço' : 'Esboço Completo da Mensagem'})**: contém o texto corrido ou estruturado da pregação (introdução, explicações, ilustrações, subpontos, frases em destaque/sublinhadas e referências bíblicas).
${originalDeckLockInstruction}
MODELO DE CRUZAMENTO OBRIGATÓRIO:
1. **ALINHAMENTO SLIDE A SLIDE (SEQUÊNCIA FIEL DO POWERPOINT/SLIDES)**:
   - Percorra o Arquivo 1 (slides) na ordem exata de 1 até o fim e leia o Arquivo 2 (Word/PDF da mensagem) identificando com precisão qual trecho da pregação se encaixa em cada slide.
${slideCountRule}
   - Para cada tópico, o conteúdo do slide ("slideEyebrow", "slideHeadline", "slideSubtitle", "slideKeyPoints", "slideFooterCallout", "slideVerse", "slideLayout", "slideTheme") DEVE espelhar fielmente o slide correspondente do Arquivo 1.
2. **ENCAIXE EXATO DO TEXTO DO WORD/ESBOÇO EM CADA SLIDE ("notes")**:
   - Em "notes" de cada tópico/slide, coloque o trecho exato do Word/PDF que explica, fundamenta ou ilustra aquele slide específico, pronto para leitura no púlpito.
   - Se o esboço tiver parágrafos introdutórios, aplicações ou conclusões entre um slide e outro, encaixe-os nos slides correspondentes para que NENHUM argumento ou história do esboço original fique de fora.
${dualNotesMarkupInstruction}
3. **100% DOS VERSÍCULOS PRESERVADOS (RESPOSTA ENXUTA E RÁPIDA)**:
   - Todos os versículos citados nos slides (Arquivo 1) E no Word/esboço (Arquivo 2) DEVEM constar com sua referência canônica exata em "scripture" e "supportingScriptures[].reference" (ex: "João 3:16").
   - Para acelerar o processamento, deixe "scriptureText" e "supportingScriptures[].text" breves ou vazios ("") sempre que informar a referência canônica oficial — o aplicativo preenche 100% do texto bíblico na versão ${params.bibleVersion} automaticamente.
4. **CRONÔMETRO & ESTILO**:
   - ${fidelityInstruction}
   - Distribua "estimatedMinutes" somando exatamente ${params.targetMinutes} minutos.
   - Varie "slideLayout" estrategicamente: "hero" na capa/abertura, "scripture" quando o slide focar um versículo bíblico, "points" em comparações/etapas/quadros, e "appeal" na conclusão/colheita final.`;

  const slidesSection = params.pptxSlidesBreakdown?.trim()
    ? `ESTRUTURA SLIDE POR SLIDE DO POWERPOINT (ARQUIVO 1):\n"""\n${params.pptxSlidesBreakdown}\n"""\n`
    : params.slidesExtractedText.trim()
    ? `TEXTO AUXILIAR EXTRAÍDO DO ARQUIVO 1 (SLIDES):\n"""\n${params.slidesExtractedText.slice(0, 12000)}\n"""\n`
    : 'OBSERVAÇÃO SOBRE O ARQUIVO 1: Este PDF de slides é composto principalmente por imagens visuais. Leia visualmente todas as páginas anexadas do Arquivo 1 em ordem.';

  const promptText = `CRUZAMENTO ENTRE APRESENTAÇÃO (SLIDES) E ESBOÇO DA MENSAGEM:
1) Slides (${isPptx ? 'PowerPoint' : 'PDF'}): ${params.slidesFileName}${
    params.slidesPageCount
      ? ` (${params.slidesPageCount} ${isPptx ? 'slide(s)' : 'página(s)'})`
      : ''
  }
2) Esboço da Mensagem (${(params.messageFileFormat || 'pdf').toUpperCase()}): ${params.messageFileName}${
    params.messagePageCount ? ` (${params.messagePageCount} página(s))` : ''
  }
Versão bíblica solicitada: ${params.bibleVersion}
Tempo total da mensagem: ${params.targetMinutes} minutos
${params.optionalInstruction?.trim() ? `Orientação do pregador: ${params.optionalInstruction.trim()}\n` : ''}
VERSÍCULOS BÍBLICOS DETECTADOS (GARANTIR 100% NA MENSAGEM):
${bibleRefChecklist}

${slidesSection}

${
  params.messageExtractedText.trim()
    ? `TEXTO COMPLETO DO ARQUIVO 2 (MENSAGEM / WORD):\n"""\n${params.messageExtractedText}\n"""`
    : 'OBSERVAÇÃO SOBRE O ARQUIVO 2: Leia visualmente todo o conteúdo do Arquivo 2 anexo.'
}`;

  return { systemInstruction, promptText };
}

export async function mergeDualPdfAiPayloadToSermon(params: {
  parsed: DualPdfAiRawPayload;
  slidesFileName: string;
  slidesFileFormat?: 'pptx' | 'pdf';
  slidesExtractedText: string;
  messageFileName: string;
  messageExtractedText: string;
  detectedRefs: ExtractedBibleReference[];
  targetMinutes: number;
  bibleVersion: BibleVersion;
  fidelityMode?: 'integral' | 'pulpit';
  verbatimMessageText?: string;
  preserveOriginalDeck?: boolean;
  apiKey?: string;
}): Promise<ImportOutlineResult> {
  const parsedList = Array.isArray(params.parsed.topics) ? params.parsed.topics.slice(0, 50) : [];
  if (parsedList.length === 0) {
    throw new Error('A IA não conseguiu identificar tópicos ao cruzar os dois arquivos enviados.');
  }

  const preserveOriginal = Boolean(params.preserveOriginalDeck);
  const stamp = Date.now();
  const rawTopics: SermonTopic[] = parsedList.map((t, index) => {
    const slideKeyPoints = Array.isArray(t.slideKeyPoints)
      ? t.slideKeyPoints
          .map((kp) => stripMarkupForSlidePrompt(String(kp)))
          .filter(Boolean)
          .slice(0, preserveOriginal ? 6 : 4)
      : [];
    const slideLayout = normalizeSlideLayout(
      t.slideLayout,
      index,
      parsedList.length,
      slideKeyPoints.length
    );
    const topicId = `top-dualpdf-${stamp}-${index + 1}`;
    const slideThemeValue = preserveOriginal
      ? 'noir'
      : normalizeSlideTheme(
          t.slideTheme,
          index === parsedList.length - 1 && parsedList.length > 2 ? 'gold' : 'noir'
        );
    const headline = stripMarkupForSlidePrompt(t.slideHeadline || t.title || `Slide ${index + 1}`);

    const slideObj: SermonSlide = {
      topicId,
      layout: slideLayout,
      theme: slideThemeValue,
      ...(preserveOriginal
        ? {}
        : {
            eyebrow:
              (t.slideEyebrow ? stripMarkupForSlidePrompt(String(t.slideEyebrow)) : '') ||
              (index === 0
                ? 'ABERTURA'
                : index === parsedList.length - 1 && parsedList.length > 2
                ? 'CONCLUSÃO'
                : `SLIDE ${String(index + 1).padStart(2, '0')}`),
          }),
      headline,
      subtitle: t.slideSubtitle ? stripMarkupForSlidePrompt(String(t.slideSubtitle)) : undefined,
      keyPoints: slideKeyPoints,
      scriptureReference: t.scripture ? String(t.scripture).trim() : undefined,
      scriptureText: t.scriptureText ? String(t.scriptureText).trim() : undefined,
      ...(preserveOriginal
        ? {
            visualStyle: 'original' as const,
            preserveOriginalVisual: true,
          }
        : {
            footerCallout: t.slideFooterCallout
              ? stripMarkupForSlidePrompt(String(t.slideFooterCallout))
              : undefined,
          }),
    };

    const notes =
      Array.isArray(t.notes) && t.notes.filter((n) => String(n || '').trim()).length > 0
        ? t.notes.map((n) => String(n).trim()).filter(Boolean)
        : [headline || `Tópico ${index + 1}`];

    return {
      id: topicId,
      order: index + 1,
      title: (t.title ? String(t.title).trim() : '') || headline || `Tópico ${index + 1}`,
      scriptureReference: t.scripture ? String(t.scripture).trim() : undefined,
      scriptureText: t.scriptureText ? String(t.scriptureText).trim() : undefined,
      supportingScriptures: (t.supportingScriptures || [])
        .filter((s) => Boolean(s?.reference && String(s.reference).trim()))
        .map((s) => ({
          reference: String(s.reference).trim(),
          text: String(s.text || '').trim(),
        })),
      targetMinutes: Number(t.estimatedMinutes) || Math.max(2, Math.floor(params.targetMinutes / parsedList.length)),
      notes,
      slide: slideObj,
      slideHeadline: slideObj.headline,
      slideSubtitle: slideObj.subtitle,
      slideKeyPoints: slideObj.keyPoints,
      slideVerse: (t.slideVerse ? String(t.slideVerse).trim() : '') || slideObj.scriptureReference || '',
      slideLayout,
      slideTheme: slideThemeValue === 'gold' ? 'gold' : 'noir',
      completed: false,
    };
  });

  // Deterministic 100% verbatim guarantee when integral Word/PDF text is supplied:
  // Every paragraph/word of the attached Word/PDF is placed in exact order onto the
  // best-matching slide topic, discarding any AI paraphrase, summary, or added commentary.
  if (params.verbatimMessageText && params.verbatimMessageText.trim().length > 0) {
    const verbatimBuckets = alignVerbatimParagraphsToTopics(
      params.verbatimMessageText,
      rawTopics.map((topic) => ({ title: topic.title, notes: topic.notes }))
    );
    rawTopics.forEach((topic, idx) => {
      topic.notes = verbatimBuckets[idx] || [];
    });
  }

  const combinedSourceText = [params.messageExtractedText, params.slidesExtractedText]
    .filter(Boolean)
    .join('\n\n');

  const sermonTitle =
    (params.parsed.title && params.parsed.title.trim()) ||
    params.messageFileName.replace(/\.[^.]+$/, '') ||
    params.slidesFileName.replace(/\.[^.]+$/, '');
  const sermonTheme =
    (params.parsed.theme && params.parsed.theme.trim()) ||
    'Mensagem estruturada por cruzamento entre PDF de Slides e PDF do Esboço';

  const finalized = await finalizeImportedTopicsWithSlides({
    topics: rawTopics,
    rawSourceText: combinedSourceText,
    detectedRefs: params.detectedRefs,
    targetMinutes: params.targetMinutes,
    bibleVersion: params.bibleVersion,
    sermonTitle,
    sermonTheme,
    mainScripture: params.parsed.mainScripture,
    apiKey: params.apiKey,
    preserveStage1Slides: true,
  });

  const today = new Date().toISOString().split('T')[0];
  const mainPassage =
    (params.parsed.mainScripture && params.parsed.mainScripture.trim()) ||
    finalized.topics.find((t) => t.scriptureReference)?.scriptureReference ||
    finalized.allRefs[0]?.canonicalRef ||
    'Escrituras Sagradas';

  const combinedFileName = `${params.slidesFileName} + ${params.messageFileName}`.slice(0, 200);

  const audit: OutlineImportAudit = {
    fileName: combinedFileName,
    fileFormat: 'pdf',
    extractedCharacters: combinedSourceText.length,
    totalBibleVersesDetected: finalized.allRefs.length,
    totalBibleVersesPreserved: finalized.allRefs.length,
    reconciledCount: finalized.reconciledCount,
    verses: finalized.preservedReferences,
  };

  const tags =
    params.slidesFileFormat === 'pptx'
      ? ['PowerPoint + Word', 'PDF Imagens + Mensagem', 'PowerPoint IA']
      : ['PDF Imagens + Mensagem', 'PowerPoint IA'];

  const sermon: Sermon = {
    id: `sermon-dualpdf-${stamp}`,
    title: sermonTitle,
    theme: sermonTheme,
    mainPassage,
    targetTotalMinutes: params.targetMinutes,
    createdAt: today,
    updatedAt: today,
    speakerNotes:
      (params.parsed.speakerNotes && params.parsed.speakerNotes.trim()) ||
      `Cruzado a partir de ${params.slidesFileName} e ${params.messageFileName}`,
    tags,
    ...(preserveOriginal
      ? {
          presentationBackgroundMode: 'single' as const,
          presentationVisualStyle: 'original' as const,
        }
      : {}),
    topics: finalized.topics,
    importAudit: audit,
  };

  return { sermon, audit };
}

export interface DualPdfRenderedPageImage {
  pageNumber: number;
  mimeType: string;
  dataBase64: string;
}

async function extractCompressedSlideImagesServerFallback(
  pdfBuffer: Buffer,
  maxPages = 28
): Promise<DualPdfRenderedPageImage[]> {
  const { getDocumentProxy, extractImages } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(pdfBuffer));
  const pageLimit = Math.min(pdf.numPages || 0, maxPages);
  const results: DualPdfRenderedPageImage[] = [];

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (b: Buffer): number => {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const pngChunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(typeAndData), 0);
    return Buffer.concat([len, typeAndData, crc]);
  };
  const encodeDownscaledPng = (
    rgba: Uint8Array,
    width: number,
    height: number,
    targetWidth = 720
  ): Buffer => {
    const step = Math.max(1, Math.ceil(width / targetWidth));
    const w = Math.max(1, Math.floor(width / step));
    const h = Math.max(1, Math.floor(height / step));
    const raw = Buffer.alloc(h * (1 + w * 4));
    for (let y = 0; y < h; y++) {
      const rowStart = y * (1 + w * 4);
      raw[rowStart] = 0;
      const sy = y * step;
      for (let x = 0; x < w; x++) {
        const sx = x * step;
        const srcIdx = (sy * width + sx) * 4;
        const dstIdx = rowStart + 1 + x * 4;
        raw[dstIdx] = rgba[srcIdx];
        raw[dstIdx + 1] = rgba[srcIdx + 1];
        raw[dstIdx + 2] = rgba[srcIdx + 2];
        raw[dstIdx + 3] = rgba[srcIdx + 3];
      }
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;
    const idat = zlib.deflateSync(raw, { level: 6 });
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      pngChunk('IHDR', ihdr),
      pngChunk('IDAT', idat),
      pngChunk('IEND', Buffer.alloc(0)),
    ]);
  };

  try {
    for (let pageNum = 1; pageNum <= pageLimit; pageNum++) {
      const pageImages = await extractImages(pdf, pageNum, { format: 'rgba' });
      const largest = pageImages.sort((a, b) => b.width * b.height - a.width * a.height)[0];
      if (!largest || !largest.data || largest.width <= 0 || largest.height <= 0) continue;
      const pngBuf = encodeDownscaledPng(largest.data, largest.width, largest.height, 680);
      results.push({
        pageNumber: pageNum,
        mimeType: 'image/png',
        dataBase64: pngBuf.toString('base64'),
      });
    }
  } finally {
    await pdf.loadingTask?.destroy?.().catch(() => {});
  }
  return results;
}

function detectSlidesDeckKind(fileName: string, mimeType = ''): 'pptx' | 'pdf' {
  const lower = fileName.toLowerCase();
  const mime = mimeType.toLowerCase();
  if (
    lower.endsWith('.pptx') ||
    mime.includes('presentationml') ||
    mime.includes('powerpoint')
  ) {
    return 'pptx';
  }
  return 'pdf';
}

export function selectAiPromptImages<T extends { pageNumber: number; dataBase64: string }>(params: {
  images: T[];
  extractedText?: string;
  pageCount?: number;
  maxWhenTextRich?: number;
  maxWhenVisualOnly?: number;
}): T[] {
  const images = Array.isArray(params.images) ? params.images : [];
  if (images.length === 0) return [];

  const totalPages = Math.max(1, params.pageCount || images.length);
  const textLen = (params.extractedText || '').trim().length;
  const isTextRich = textLen >= Math.max(220, totalPages * 32);
  const maxImages = isTextRich
    ? Math.max(2, params.maxWhenTextRich ?? 8)
    : Math.max(4, params.maxWhenVisualOnly ?? 20);

  if (images.length <= maxImages) {
    return images;
  }

  const picked: T[] = [];
  const used = new Set<number>();
  for (let slot = 0; slot < maxImages; slot++) {
    const idx =
      slot === maxImages - 1
        ? images.length - 1
        : Math.round((slot / Math.max(1, maxImages - 1)) * (images.length - 1));
    if (!used.has(idx)) {
      used.add(idx);
      picked.push(images[idx]);
    }
  }
  return picked;
}

export async function structureDualPdfMessageWithAI(params: {
  slidesPdfBuffer?: Buffer;
  slidesFileName: string;
  slidesMimeType?: string;
  slidesPageCount?: number;
  slidesExtractedText?: string;
  pptxSlidesBreakdown?: string;
  slidePageImages?: DualPdfRenderedPageImage[];
  messagePdfBuffer?: Buffer;
  messageFileName: string;
  messageMimeType?: string;
  messagePageCount?: number;
  messageExtractedText?: string;
  messagePageImages?: DualPdfRenderedPageImage[];
  targetMinutes: number;
  bibleVersion: BibleVersion;
  fidelityMode: 'integral' | 'pulpit';
  preserveOriginalDeck?: boolean;
  optionalInstruction?: string;
  apiKey: string | undefined;
  onStageChange?: (stageLabel: string) => void;
  runModelForTest?: (args: {
    model: string;
    signal: AbortSignal;
    parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
  }) => Promise<string>;
  attemptTimeoutsMs?: { primary?: number; fallback?: number };
  attempts?: GeminiAttemptConfig[];
}): Promise<ImportOutlineResult> {
  if (!params.apiKey || !params.apiKey.trim()) {
    throw new Error(
      'Chave GEMINI_API_KEY não configurada no servidor. Configure sua chave em Settings > Secrets para cruzar a apresentação com o esboço.'
    );
  }
  params.onStageChange?.('Extraindo texto dos arquivos enviados...');

  const slidesLower = (params.slidesFileName || '').toLowerCase();
  if (slidesLower.endsWith('.ppt')) {
    throw new Error(
      'O formato PowerPoint antigo (.ppt) não é suportado diretamente. Salve como .pptx ou PDF no PowerPoint e envie novamente.'
    );
  }

  const slidesKind = detectSlidesDeckKind(params.slidesFileName || '', params.slidesMimeType);
  const hasSlideImages = Array.isArray(params.slidePageImages) && params.slidePageImages.length > 0;
  const hasPptxBreakdown = Boolean(params.pptxSlidesBreakdown?.trim());
  const hasSlidesBuffer = Boolean(params.slidesPdfBuffer && params.slidesPdfBuffer.length > 0);
  const hasMessageImages =
    Array.isArray(params.messagePageImages) && params.messagePageImages.length > 0;
  const hasMessageText = Boolean(params.messageExtractedText?.trim());
  const hasMessageBuffer = Boolean(params.messagePdfBuffer && params.messagePdfBuffer.length > 0);

  if (!hasSlidesBuffer && !hasSlideImages && !hasPptxBreakdown && !params.slidesExtractedText?.trim()) {
    throw new Error('O arquivo de Apresentação (PowerPoint ou PDF de Slides) está vazio ou ausente.');
  }

  if (!hasMessageBuffer && !hasMessageImages && !hasMessageText) {
    throw new Error('O arquivo do Esboço (Word ou PDF da Mensagem) está vazio ou ausente.');
  }

  let pptxExtraction: PptxDeckExtractionResult | null = null;
  let slidesExtraction: DocumentExtractionResult;

  if (slidesKind === 'pptx') {
    if (hasSlidesBuffer && params.slidesPdfBuffer) {
      const isOle2 =
        params.slidesPdfBuffer.length >= 4 &&
        params.slidesPdfBuffer[0] === 0xd0 &&
        params.slidesPdfBuffer[1] === 0xcf;
      if (isOle2) {
        throw new Error(
          'Arquivo PowerPoint binário antigo (.ppt) detectado. Salve-o como .pptx ou PDF antes de enviar.'
        );
      }
      pptxExtraction = extractPptxSlidesFromBuffer(params.slidesPdfBuffer);
      slidesExtraction = {
        format: 'pdf',
        fileName: params.slidesFileName || 'apresentacao.pptx',
        pageCount: pptxExtraction.slideCount,
        text: pptxExtraction.combinedText,
        structuredText: pptxExtraction.summaryForPrompt,
      };
    } else {
      slidesExtraction = {
        format: 'pdf',
        fileName: params.slidesFileName || 'apresentacao.pptx',
        pageCount: params.slidesPageCount,
        text: params.slidesExtractedText || '',
        structuredText: params.pptxSlidesBreakdown || params.slidesExtractedText || '',
      };
    }
  } else {
    if (hasSlidesBuffer && params.slidesPdfBuffer) {
      validatePdfBuffer(params.slidesPdfBuffer, 'PDF de Imagens (Slides)');
      slidesExtraction = await extractTextFromDocumentBuffer(
        params.slidesPdfBuffer,
        params.slidesFileName || 'slides.pdf',
        params.slidesMimeType || 'application/pdf'
      );
    } else {
      slidesExtraction = {
        format: 'pdf',
        fileName: params.slidesFileName || 'slides.pdf',
        pageCount: params.slidesPageCount || params.slidePageImages?.length || undefined,
        text: params.slidesExtractedText || '',
        structuredText: params.slidesExtractedText || '',
      };
    }
  }

  const messageFormat =
    detectDocumentFormat(params.messageFileName || 'mensagem.pdf', params.messageMimeType) || 'pdf';

  let messageExtraction: DocumentExtractionResult;
  if (hasMessageBuffer && params.messagePdfBuffer) {
    if (messageFormat === 'pdf') {
      validatePdfBuffer(params.messagePdfBuffer, 'PDF da Mensagem');
    }
    messageExtraction = await extractTextFromDocumentBuffer(
      params.messagePdfBuffer,
      params.messageFileName || 'mensagem',
      params.messageMimeType || ''
    );
  } else {
    messageExtraction = {
      format: messageFormat,
      fileName: params.messageFileName || 'mensagem',
      pageCount: params.messagePageCount || params.messagePageImages?.length || undefined,
      text: params.messageExtractedText || '',
      structuredText: params.messageExtractedText || '',
    };
  }

  const slidesTextForRefs = [slidesExtraction.text, params.slidesExtractedText]
    .filter(Boolean)
    .join('\n');
  const messageTextForRefs = [
    messageExtraction.text,
    messageExtraction.structuredText,
    params.messageExtractedText,
  ]
    .filter(Boolean)
    .join('\n');

  const combinedRefMap = new Map<string, ExtractedBibleReference>();
  for (const r of [
    ...extractBibleReferencesFromText(messageTextForRefs, params.bibleVersion),
    ...extractBibleReferencesFromText(slidesTextForRefs, params.bibleVersion),
  ]) {
    const key = buildRefKey(r.bookNumber, r.chapter, r.verseStart, r.verseEnd);
    if (!combinedRefMap.has(key)) {
      combinedRefMap.set(key, r);
    }
  }
  const detectedRefs = Array.from(combinedRefMap.values());

  const resolvedSlidesPageCount =
    pptxExtraction?.slideCount ||
    slidesExtraction.pageCount ||
    params.slidesPageCount ||
    params.slidePageImages?.length;

  const { systemInstruction, promptText } = buildDualPdfCrossReferencePrompt({
    slidesFileName: slidesExtraction.fileName,
    slidesFileFormat: slidesKind,
    slidesPageCount: resolvedSlidesPageCount,
    slidesExtractedText: slidesExtraction.text || params.slidesExtractedText || '',
    pptxSlidesBreakdown: pptxExtraction?.summaryForPrompt || params.pptxSlidesBreakdown,
    messageFileName: messageExtraction.fileName,
    messageFileFormat: messageExtraction.format,
    messagePageCount: messageExtraction.pageCount || params.messagePageCount || params.messagePageImages?.length,
    messageExtractedText:
      params.fidelityMode === 'integral'
        ? messageExtraction.text ||
          params.messageExtractedText ||
          messageExtraction.structuredText ||
          ''
        : messageExtraction.structuredText ||
          messageExtraction.text ||
          params.messageExtractedText ||
          '',
    detectedRefs,
    targetMinutes: params.targetMinutes,
    bibleVersion: params.bibleVersion,
    fidelityMode: params.fidelityMode,
    preserveOriginalDeck: params.preserveOriginalDeck,
    optionalInstruction: params.optionalInstruction,
  });

  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  type ContentPart =
    | { text: string }
    | { inlineData: { mimeType: string; data: string } };

  const MAX_INLINE_PDF_BYTES = 8 * 1024 * 1024;
  const slidesCombinedText = (
    pptxExtraction?.summaryForPrompt ||
    params.pptxSlidesBreakdown ||
    slidesExtraction.text ||
    params.slidesExtractedText ||
    ''
  ).trim();
  const messageCombinedText = (
    messageExtraction.structuredText ||
    messageExtraction.text ||
    params.messageExtractedText ||
    ''
  ).trim();
  const hasRichMessageText = messageCombinedText.length >= 300;
  const hasRichSlidesText =
    slidesCombinedText.length >= Math.max(220, (resolvedSlidesPageCount || 1) * 32);

  try {
    const parts: ContentPart[] = [];

    // 1) Arquivo 1 (PowerPoint .pptx ou PDF de Slides):
    //    When rich text is already extracted, send at most 8 compact slide previews;
    //    when visual/scanned, cap at 20 compact images so multimodal call completes quickly.
    let rawSlideImages =
      (params.slidePageImages && params.slidePageImages.length > 0
        ? params.slidePageImages
        : pptxExtraction?.slideImages) || [];

    if (
      slidesKind === 'pdf' &&
      rawSlideImages.length === 0 &&
      !hasRichSlidesText &&
      params.slidesPdfBuffer &&
      params.slidesPdfBuffer.length > MAX_INLINE_PDF_BYTES
    ) {
      rawSlideImages = await extractCompressedSlideImagesServerFallback(params.slidesPdfBuffer, 20);
    }

    const slideImagesToSend = selectAiPromptImages({
      images: rawSlideImages,
      extractedText: slidesCombinedText,
      pageCount: resolvedSlidesPageCount,
      maxWhenTextRich: 8,
      maxWhenVisualOnly: 20,
    });

    if (slideImagesToSend.length > 0) {
      parts.push({
        text: `ARQUIVO 1 — ${
          slidesKind === 'pptx' ? 'IMAGENS DOS SLIDES DO POWERPOINT' : 'PDF DE IMAGENS / SLIDES VISUAIS'
        } (${slideImagesToSend.length} amostra(s) visual(is) de ${resolvedSlidesPageCount || slideImagesToSend.length} slide(s)):`,
      });
      for (const pageImg of slideImagesToSend) {
        const cleanB64 = pageImg.dataBase64.includes(',')
          ? pageImg.dataBase64.split(',').pop() || ''
          : pageImg.dataBase64;
        if (!cleanB64) continue;
        parts.push({ text: `[Slide ${pageImg.pageNumber}]` });
        parts.push({
          inlineData: {
            mimeType: pageImg.mimeType || 'image/jpeg',
            data: cleanB64,
          },
        });
      }
    } else if (
      slidesKind === 'pdf' &&
      !hasRichSlidesText &&
      params.slidesPdfBuffer &&
      params.slidesPdfBuffer.length <= MAX_INLINE_PDF_BYTES
    ) {
      parts.push({ text: 'ARQUIVO 1 — PDF DE IMAGENS / SLIDES VISUAIS:' });
      parts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: params.slidesPdfBuffer.toString('base64'),
        },
      });
    } else if (slidesKind === 'pdf' && !hasRichSlidesText) {
      throw new Error(
        'O PDF de Imagens é muito grande para leitura direta sem páginas renderizadas. Reenvie o arquivo pelo navegador.'
      );
    }

    // 2) Arquivo 2 (Word .docx/.doc/.txt ou PDF da Mensagem):
    //    If text extraction already captured the message cleanly (>= 300 chars), avoid sending raw PDF bytes/images!
    if (messageExtraction.format === 'pdf' && !hasRichMessageText) {
      if (hasMessageImages) {
        const compactMsgImgs = selectAiPromptImages({
          images: params.messagePageImages!,
          extractedText: messageCombinedText,
          pageCount: messageExtraction.pageCount,
          maxWhenTextRich: 6,
          maxWhenVisualOnly: 14,
        });
        parts.push({
          text: `ARQUIVO 2 — PDF DA MENSAGEM / ESBOÇO (${compactMsgImgs.length} página(s)):`,
        });
        for (const msgImg of compactMsgImgs) {
          const cleanB64 = msgImg.dataBase64.includes(',')
            ? msgImg.dataBase64.split(',').pop() || ''
            : msgImg.dataBase64;
          if (!cleanB64) continue;
          parts.push({ text: `[Mensagem Página ${msgImg.pageNumber}]` });
          parts.push({
            inlineData: {
              mimeType: msgImg.mimeType || 'image/jpeg',
              data: cleanB64,
            },
          });
        }
      } else if (params.messagePdfBuffer && params.messagePdfBuffer.length <= MAX_INLINE_PDF_BYTES) {
        parts.push({ text: 'ARQUIVO 2 — PDF DA MENSAGEM / ESBOÇO:' });
        parts.push({
          inlineData: {
            mimeType: 'application/pdf',
            data: params.messagePdfBuffer.toString('base64'),
          },
        });
      } else if (params.messagePdfBuffer && params.messagePdfBuffer.length > MAX_INLINE_PDF_BYTES) {
        const fallbackMsgImages = await extractCompressedSlideImagesServerFallback(
          params.messagePdfBuffer,
          14
        );
        if (fallbackMsgImages.length > 0) {
          parts.push({
            text: `ARQUIVO 2 — PDF DA MENSAGEM / ESBOÇO (${fallbackMsgImages.length} página(s)):`,
          });
          for (const msgImg of fallbackMsgImages) {
            parts.push({ text: `[Mensagem Página ${msgImg.pageNumber}]` });
            parts.push({
              inlineData: {
                mimeType: msgImg.mimeType,
                data: msgImg.dataBase64,
              },
            });
          }
        }
      }
    }

    parts.push({ text: promptText });
    params.onStageChange?.('Analisando e cruzando slides com o esboço...');

    const invokeModel = async (modelId: string, signal: AbortSignal): Promise<string> => {
      if (params.runModelForTest) {
        return await params.runModelForTest({ model: modelId, signal, parts });
      }
      const res = await ai.models.generateContent({
        model: modelId,
        contents: { parts },
        config: {
          abortSignal: signal,
          systemInstruction,
          ...(modelId === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: {
                type: Type.STRING,
                description: 'Título fiel da mensagem cruzada entre slides e esboço.',
              },
              theme: {
                type: Type.STRING,
                description: 'Subtítulo ou tema central da série/mensagem.',
              },
              mainScripture: {
                type: Type.STRING,
                description: 'Passagem bíblica principal da mensagem.',
              },
              speakerNotes: {
                type: Type.STRING,
                description: 'Observações pastorais gerais ou conclusão da mensagem.',
              },
              topics: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: {
                      type: Type.STRING,
                      description: 'Título claro do tópico correlacionado ao slide.',
                    },
                    scripture: {
                      type: Type.STRING,
                      description: 'Referência bíblica principal do slide/tópico.',
                    },
                    scriptureText: {
                      type: Type.STRING,
                      description: `Opcional: deixe vazio para preenchimento automático na versão ${params.bibleVersion}.`,
                    },
                    supportingScriptures: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          reference: { type: Type.STRING },
                          text: { type: Type.STRING },
                        },
                        required: ['reference'],
                      },
                    },
                    estimatedMinutes: {
                      type: Type.INTEGER,
                      description: 'Tempo estimado deste tópico em minutos.',
                    },
                    notes: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description:
                        'Notas de púlpito extraídas do esboço para este slide (usando ==destaque== e __sublinhado__).',
                    },
                    slideEyebrow: { type: Type.STRING },
                    slideHeadline: { type: Type.STRING },
                    slideSubtitle: { type: Type.STRING },
                    slideKeyPoints: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    slideVerse: { type: Type.STRING },
                    slideFooterCallout: { type: Type.STRING },
                    slideLayout: { type: Type.STRING },
                    slideTheme: { type: Type.STRING },
                  },
                  required: [
                    'title',
                    'estimatedMinutes',
                    'notes',
                    'slideHeadline',
                    'slideKeyPoints',
                  ],
                },
              },
            },
            required: ['title', 'theme', 'mainScripture', 'topics'],
          },
        },
      });
      return (res.text ?? '').trim();
    };

    const rawJson = await executeGeminiWithFallback({
      attempts: params.attempts || [
        { model: 'gemini-4-hydrogen', timeoutMs: params.attemptTimeoutsMs?.primary ?? 36_000, delayBeforeMs: 0 },
        { model: 'gemini-3.5-flash-lite', timeoutMs: params.attemptTimeoutsMs?.fallback ?? 30_000, delayBeforeMs: 250 },
      ],
      invoke: invokeModel,
      onFallback: () => {
        params.onStageChange?.('Reprocessando cruzamento em modo rápido...');
      },
    });

    if (!rawJson) {
      throw new Error('O modelo de IA retornou uma resposta vazia ao cruzar os dois arquivos.');
    }

    let parsed: DualPdfAiRawPayload;
    try {
      parsed = JSON.parse(rawJson) as DualPdfAiRawPayload;
    } catch {
      throw new Error('Não foi possível interpretar o resultado JSON do cruzamento dos arquivos.');
    }

    params.onStageChange?.('Reconciliando versículos bíblicos e finalizando...');

    return await mergeDualPdfAiPayloadToSermon({
      parsed,
      slidesFileName: slidesExtraction.fileName,
      slidesFileFormat: slidesKind,
      slidesExtractedText: slidesExtraction.text || params.slidesExtractedText || '',
      messageFileName: messageExtraction.fileName,
      messageExtractedText: messageExtraction.text || params.messageExtractedText || '',
      verbatimMessageText:
        params.fidelityMode === 'integral'
          ? messageExtraction.text || params.messageExtractedText || ''
          : undefined,
      detectedRefs,
      targetMinutes: params.targetMinutes,
      bibleVersion: params.bibleVersion,
      fidelityMode: params.fidelityMode,
      preserveOriginalDeck: params.preserveOriginalDeck,
      apiKey: params.apiKey,
    });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (
      /não é um PDF válido|não possui estrutura válida|PowerPoint|vazio|ausente|tópicos|interpretar|vazia|muito grande|encontrar texto legível/i.test(
        rawMsg
      )
    ) {
      throw err;
    }
    if (
      /401|403|UNAUTHENTICATED|ACCESS_TOKEN_TYPE_UNSUPPORTED|PERMISSION_DENIED|API_KEY_INVALID/i.test(
        rawMsg
      )
    ) {
      throw new Error(
        'Chave GEMINI_API_KEY inválida, ausente ou sem permissão no servidor. Verifique sua chave no painel Settings > Secrets.'
      );
    }
    if (/429|RESOURCE_EXHAUSTED/i.test(rawMsg)) {
      throw new Error(
        'Limite de requisições da IA atingido no momento. Aguarde alguns instantes e tente novamente.'
      );
    }
    if (/TIMEOUT|DEADLINE_EXCEEDED/i.test(rawMsg)) {
      throw new Error(
        'O cruzamento dos arquivos excedeu o tempo limite da IA. Tente novamente em instantes ou com menos páginas visuais.'
      );
    }
    if (/503|UNAVAILABLE|high demand/i.test(rawMsg)) {
      throw new Error(
        'O servidor de IA está com alta demanda temporária. Tente novamente em alguns segundos.'
      );
    }
    throw new Error(rawMsg || 'Não foi possível cruzar os dois arquivos com a IA no momento.');
  }
}


