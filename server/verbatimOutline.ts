export interface VerbatimTopicHint {
  title?: string;
  notes?: string[];
}

export interface VerbatimAuditResult {
  totalSourceWords: number;
  totalOutputWords: number;
  missingWords: number;
  addedWords: number;
  isExact: boolean;
}

export interface VerbatimGroupedSection {
  title: string;
  notes: string[];
}

/**
 * Splits extracted document text into non-empty lines/paragraphs verbatim.
 * Preserves every single word, punctuation mark, number, and line order.
 * Does NOT inject markdown (** / == / •) or drop any line.
 */
export function splitVerbatimLines(rawText: string): string[] {
  if (!rawText) return [];
  return String(rawText)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * Splits a string into normalized lowercase word tokens for matching/auditing only.
 * Original text is NEVER mutated by this helper.
 */
export function tokenizeWordsForComparison(text: string): string[] {
  if (!text) return [];
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/==|__|\*\*|`+/g, ' ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function tokenizeWordsRaw(text: string): string[] {
  if (!text) return [];
  return String(text)
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function isLikelyHeadingLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 120) return false;
  if (/^(?:\d{1,2}|[IVX]{1,4})[.)\-–]\s+\S/u.test(trimmed)) {
    return true;
  }
  return false;
}

function deriveSafeTitleFromLine(line: string, fallback: string): string {
  const cleaned = line.trim().replace(/\s+/g, ' ');
  if (!cleaned) return fallback;
  return cleaned.length > 100 ? cleaned.slice(0, 100).trim() : cleaned;
}

/**
 * Groups raw verbatim lines from a Word/PDF document into sections WITHOUT
 * removing a single line (including the first line / title line) and WITHOUT
 * adding a single word to `notes`.
 *
 * Joining all `section.notes` across all returned sections yields the exact
 * same sequence of lines as `splitVerbatimLines(rawText)`.
 */
export function groupVerbatimLinesIntoSections(
  rawText: string,
  fallbackTitle = 'Esboço Importado'
): {
  sermonTitle: string;
  sections: VerbatimGroupedSection[];
} {
  const lines = splitVerbatimLines(rawText);
  if (lines.length === 0) {
    return {
      sermonTitle: fallbackTitle,
      sections: [],
    };
  }

  let sermonTitle = fallbackTitle;
  const firstLine = lines[0];
  if (firstLine.length >= 3 && firstLine.length <= 100 && !/[.!?]$/.test(firstLine)) {
    sermonTitle = firstLine;
  }

  const sections: VerbatimGroupedSection[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isLikelyHeadingLine(line)) {
      sections.push({
        title: deriveSafeTitleFromLine(line, `Tópico ${sections.length + 1}`),
        notes: [line],
      });
    } else {
      if (sections.length === 0) {
        sections.push({
          title:
            i === 0 && line.length <= 100
              ? deriveSafeTitleFromLine(line, 'Introdução')
              : 'Introdução e Contexto',
          notes: [line],
        });
      } else {
        sections[sections.length - 1].notes.push(line);
      }
    }
  }

  return { sermonTitle, sections };
}

function buildTokenCountMap(tokens: string[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const t of tokens) {
    map.set(t, (map.get(t) || 0) + 1);
  }
  return map;
}

function computeOverlapScore(
  paragraphTokens: string[],
  topicTokenMap: Map<string, number>,
  topicTokenSet: Set<string>
): number {
  if (paragraphTokens.length === 0 || topicTokenSet.size === 0) return 0;
  let hits = 0;
  let weightedHits = 0;
  const seen = new Set<string>();
  for (const tok of paragraphTokens) {
    const weight = tok.length >= 5 ? 2 : tok.length >= 3 ? 1 : 0.4;
    if (topicTokenSet.has(tok)) {
      weightedHits += weight;
      if (!seen.has(tok)) {
        hits += weight;
        seen.add(tok);
      }
      // Slight bonus for matching distinctive words
      const freq = topicTokenMap.get(tok) || 1;
      if (freq === 1 && tok.length >= 6) {
        weightedHits += 0.6;
      }
    }
  }
  const denom = Math.sqrt(Math.max(1, paragraphTokens.length));
  return (weightedHits * 0.7 + hits * 0.3) / denom;
}

/**
 * Aligns 100% of the exact verbatim paragraphs/lines from an attached Word/PDF
 * document onto the given topic slots (e.g., AI-generated topics or PowerPoint slides).
 *
 * Guarantees:
 * - Every single non-empty line of `sourceText` appears EXACTLY ONCE.
 * - Original line order is strictly preserved (monotonic assignment).
 * - Zero words are removed, truncated, summarized, or invented.
 */
export function alignVerbatimParagraphsToTopics(
  sourceText: string,
  topics: VerbatimTopicHint[]
): string[][] {
  const sourceLines = splitVerbatimLines(sourceText);
  const topicCount = topics.length;
  if (topicCount === 0) return [];

  const buckets: string[][] = Array.from({ length: topicCount }, () => []);
  if (sourceLines.length === 0) {
    return buckets;
  }
  if (topicCount === 1) {
    buckets[0] = [...sourceLines];
    return buckets;
  }

  // Build comparison token indices for each AI topic (using AI notes + title only as hints!)
  const topicTokenData = topics.map((t) => {
    const hintText = [t.title || '', ...(Array.isArray(t.notes) ? t.notes : [])].join(' ');
    const tokens = tokenizeWordsForComparison(hintText);
    return {
      map: buildTokenCountMap(tokens),
      set: new Set(tokens),
    };
  });

  // Compute raw similarity score matrix [lineIdx][topicIdx]
  const P = sourceLines.length;
  const K = topicCount;
  const scores: number[][] = Array.from({ length: P }, (_, pIdx) => {
    const lineTokens = tokenizeWordsForComparison(sourceLines[pIdx]);
    return topicTokenData.map((td, kIdx) => {
      const overlap = computeOverlapScore(lineTokens, td.map, td.set);
      // Small positional prior so ambiguous/short lines follow the document flow
      const expectedRatio = P === 1 ? 0 : pIdx / (P - 1);
      const topicRatio = K === 1 ? 0 : kIdx / (K - 1);
      const positionBonus = 0.15 * (1 - Math.abs(expectedRatio - topicRatio));
      return overlap + positionBonus;
    });
  });

  // Dynamic programming for globally optimal monotonic assignment:
  // assigned[0] <= assigned[1] <= ... <= assigned[P - 1]
  const dp: number[][] = Array.from({ length: P }, () => Array(K).fill(-Infinity));
  const back: number[][] = Array.from({ length: P }, () => Array(K).fill(0));

  for (let k = 0; k < K; k++) {
    dp[0][k] = scores[0][k];
    back[0][k] = k;
  }

  for (let p = 1; p < P; p++) {
    let bestPrevScore = -Infinity;
    let bestPrevK = 0;
    for (let k = 0; k < K; k++) {
      if (dp[p - 1][k] > bestPrevScore) {
        bestPrevScore = dp[p - 1][k];
        bestPrevK = k;
      }
      dp[p][k] = bestPrevScore + scores[p][k];
      back[p][k] = bestPrevK;
    }
  }

  let bestLastK = 0;
  for (let k = 1; k < K; k++) {
    if (dp[P - 1][k] > dp[P - 1][bestLastK]) {
      bestLastK = k;
    }
  }

  const assignment: number[] = Array(P).fill(0);
  assignment[P - 1] = bestLastK;
  for (let p = P - 2; p >= 0; p--) {
    assignment[p] = back[p + 1][assignment[p + 1]];
  }

  for (let p = 0; p < P; p++) {
    buckets[assignment[p]].push(sourceLines[p]);
  }

  return buckets;
}

/**
 * Verifies multiset word equality and exact word counts between the raw attached
 * document and the assembled sermon `topics[].notes`.
 */
export function auditVerbatimCoverage(
  sourceText: string,
  topicNotes: string[][]
): VerbatimAuditResult {
  const sourceWords = tokenizeWordsRaw(splitVerbatimLines(sourceText).join('\n'));
  const outputWords = tokenizeWordsRaw(
    topicNotes
      .flatMap((notes) => notes || [])
      .join('\n')
  );

  const sourceCounts = buildTokenCountMap(sourceWords);
  const outputCounts = buildTokenCountMap(outputWords);

  let missingWords = 0;
  for (const [word, count] of sourceCounts.entries()) {
    const outCount = outputCounts.get(word) || 0;
    if (count > outCount) missingWords += count - outCount;
  }

  let addedWords = 0;
  for (const [word, count] of outputCounts.entries()) {
    const srcCount = sourceCounts.get(word) || 0;
    if (count > srcCount) addedWords += count - srcCount;
  }

  const isExact =
    missingWords === 0 &&
    addedWords === 0 &&
    sourceWords.length === outputWords.length &&
    sourceWords.every((w, i) => w === outputWords[i]);

  return {
    totalSourceWords: sourceWords.length,
    totalOutputWords: outputWords.length,
    missingWords,
    addedWords,
    isExact,
  };
}
