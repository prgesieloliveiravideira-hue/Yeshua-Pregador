import type { Sermon } from '../types/index.ts';

export type DuplicateMatchReason = 'title' | 'file' | 'both';

export interface DuplicateSermonMatch {
  existing: Sermon;
  reason: DuplicateMatchReason;
  matchedFileName?: string;
  nextVersionTitle: string;
  nextVersionNumber: number;
}

const VERSION_SUFFIX_REGEX = /\s+vers[aã]o\s+(\d+)\s*$/i;

function normalizeBaseText(value?: string | null): string {
  return String(value || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function stripVersionSuffix(title: string): string {
  const trimmed = String(title || '').trim();
  return trimmed.replace(VERSION_SUFFIX_REGEX, '').trim() || trimmed;
}

export function parseVersionNumber(title: string): number {
  const match = String(title || '').trim().match(VERSION_SUFFIX_REGEX);
  if (!match || !match[1]) return 1;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

export function normalizeSermonTitleKey(title?: string | null): string {
  return normalizeBaseText(title);
}

export function normalizeSermonBaseTitleKey(title?: string | null): string {
  return normalizeBaseText(stripVersionSuffix(String(title || '')));
}

export function normalizeSermonFileNameKey(fileName?: string | null): string {
  return normalizeBaseText(fileName);
}

/**
 * Computes the next sequential version title ("Nome versão 2", "Nome versão 3", ...)
 * while avoiding collisions with any existing sermon title.
 */
export function computeNextVersionTitle(
  existingSermons: Sermon[],
  desiredTitle: string
): { title: string; versionNumber: number } {
  const baseTitle = stripVersionSuffix(
    desiredTitle.trim().replace(/\s+/g, ' ') || 'Nova Mensagem'
  );
  const baseKey = normalizeBaseText(baseTitle);
  const existingKeys = new Set(existingSermons.map((s) => normalizeSermonTitleKey(s.title)));

  let maxVersion = 1;
  for (const sermon of existingSermons) {
    const sermonBaseKey = normalizeSermonBaseTitleKey(sermon.title);
    if (sermonBaseKey === baseKey) {
      const num = parseVersionNumber(sermon.title);
      if (num > maxVersion) {
        maxVersion = num;
      }
    }
  }

  let nextNum = Math.max(2, maxVersion + 1);
  let candidate = `${baseTitle} versão ${nextNum}`;
  while (existingKeys.has(normalizeSermonTitleKey(candidate))) {
    nextNum += 1;
    candidate = `${baseTitle} versão ${nextNum}`;
  }

  return { title: candidate, versionNumber: nextNum };
}

/**
 * Detects if a new or imported sermon collides with an existing sermon by title or source fileName.
 * Ignores accents, casing, and extra whitespace.
 */
export function findDuplicateSermon(
  existingSermons: Sermon[],
  candidate: Pick<Sermon, 'title' | 'importAudit'>
): DuplicateSermonMatch | null {
  if (!Array.isArray(existingSermons) || existingSermons.length === 0) return null;

  const candidateTitle = String(candidate.title || '').trim();
  const candidateTitleKey = normalizeSermonTitleKey(candidateTitle);
  const candidateFileName = candidate.importAudit?.fileName?.trim() || '';
  const candidateFileKey = normalizeSermonFileNameKey(candidateFileName);

  if (!candidateTitleKey && !candidateFileKey) return null;

  let titleMatch: Sermon | null = null;
  let fileMatch: Sermon | null = null;
  let bothMatch: Sermon | null = null;

  for (const existing of existingSermons) {
    const existingTitleKey = normalizeSermonTitleKey(existing.title);
    const existingFileKey = normalizeSermonFileNameKey(existing.importAudit?.fileName);

    const sameTitle = Boolean(candidateTitleKey && existingTitleKey && candidateTitleKey === existingTitleKey);
    const sameFile = Boolean(candidateFileKey && existingFileKey && candidateFileKey === existingFileKey);

    if (sameTitle && sameFile) {
      bothMatch = existing;
      break;
    }
    if (sameTitle && !titleMatch) {
      titleMatch = existing;
    }
    if (sameFile && !fileMatch) {
      fileMatch = existing;
    }
  }

  const matched = bothMatch || titleMatch || fileMatch;
  if (!matched) return null;

  const reason: DuplicateMatchReason = bothMatch
    ? 'both'
    : titleMatch && fileMatch
    ? 'both'
    : titleMatch
    ? 'title'
    : 'file';

  const { title: nextVersionTitle, versionNumber: nextVersionNumber } = computeNextVersionTitle(
    existingSermons,
    candidateTitle || matched.title
  );

  return {
    existing: matched,
    reason,
    matchedFileName:
      reason === 'file' || reason === 'both'
        ? candidateFileName || matched.importAudit?.fileName
        : undefined,
    nextVersionTitle,
    nextVersionNumber,
  };
}

/**
 * Produces a 100% fresh, clean sermon copy with a guaranteed unique sermon ID and topic IDs,
 * carrying zero state or metadata from any previous sermon.
 */
export function buildFreshSermonCopy(
  incoming: Sermon,
  existingSermons: Sermon[],
  options?: {
    overrideTitle?: string;
    nowIso?: string;
  }
): Sermon {
  const nowIso = options?.nowIso || new Date().toISOString();
  const datePart = nowIso.split('T')[0];
  const existingSermonIds = new Set(existingSermons.map((s) => s.id));
  const existingTopicIds = new Set<string>();
  for (const s of existingSermons) {
    for (const t of s.topics || []) {
      existingTopicIds.add(t.id);
    }
  }

  let freshId = incoming.id?.trim() || `sermon-${Date.now()}`;
  const stamp = Date.now();
  let attempt = 0;
  while (!freshId || existingSermonIds.has(freshId)) {
    attempt += 1;
    freshId = `sermon-${stamp}-${Math.random().toString(36).slice(2, 6)}-${attempt}`;
  }

  const usedTopicIds = new Set<string>(existingTopicIds);
  const freshTopics = (incoming.topics || []).map((topic, idx) => {
    let topicId = topic.id?.trim() || `top-${stamp}-${idx + 1}`;
    if (usedTopicIds.has(topicId)) {
      topicId = `top-${stamp}-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`;
    }
    usedTopicIds.add(topicId);

    const freshSlide = topic.slide
      ? {
          ...topic.slide,
          topicId,
          ...(Array.isArray(topic.slide.keyPoints)
            ? { keyPoints: [...topic.slide.keyPoints] }
            : {}),
        }
      : undefined;

    return {
      ...topic,
      id: topicId,
      notes: Array.isArray(topic.notes) ? [...topic.notes] : [],
      ...(Array.isArray(topic.supportingScriptures)
        ? { supportingScriptures: topic.supportingScriptures.map((sp) => ({ ...sp })) }
        : {}),
      ...(Array.isArray(topic.slideKeyPoints)
        ? { slideKeyPoints: [...topic.slideKeyPoints] }
        : {}),
      ...(freshSlide ? { slide: freshSlide } : {}),
      completed: false,
    };
  });

  const finalTitle = (options?.overrideTitle ?? incoming.title).trim();

  return {
    ...incoming,
    id: freshId,
    title: finalTitle,
    createdAt: datePart,
    updatedAt: nowIso,
    isFavorite: Boolean(incoming.isFavorite),
    topics: freshTopics,
    ...(Array.isArray(incoming.tags) ? { tags: [...incoming.tags] } : {}),
    ...(incoming.preachedRecords
      ? { preachedRecords: incoming.preachedRecords.map((r) => ({ ...r })) }
      : {}),
    ...(incoming.importAudit
      ? {
          importAudit: {
            ...incoming.importAudit,
            verses: (incoming.importAudit.verses || []).map((v) => ({ ...v })),
          },
        }
      : {}),
    ...(incoming.audioTrack ? { audioTrack: { ...incoming.audioTrack } } : {}),
    ...(Array.isArray(incoming.audioTracks) && incoming.audioTracks.length > 0
      ? { audioTracks: incoming.audioTracks.map((t) => ({ ...t })) }
      : {}),
  };
}
