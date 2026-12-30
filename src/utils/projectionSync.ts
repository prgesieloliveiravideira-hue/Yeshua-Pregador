import type {
  CustomVerseSlide,
  ProjectionAudioState,
  ProjectionRoomSnapshot,
  Sermon,
  SermonTopic,
  SlideTheme,
} from '../types';
import {
  clampNumber,
  clampString,
  estimateUtf8Bytes,
  normalizeSlideTheme,
  sanitizeId,
  sanitizeTopic,
} from './sermonSync';
import { normalizeSlideAspectRatio } from './slideUtils';
import { clampSlideFontScale } from './versePagination';
import { sanitizeProjectionAudioState } from './audioSync';
import {
  sanitizeBibleBannerHexColor,
  sanitizeBibleBannerImageUrl,
  sanitizeBibleBannerTextMode,
} from './bibleBanners';

const TEMP_ROOM_CODE_PATTERN = /^\d{6}$/;
export const FIXED_CHURCH_CODE_PATTERN = /^FIXO_[a-zA-Z0-9_-]{4,64}$/;
const ROOM_CODE_PATTERN = /^(\d{6}|FIXO_[a-zA-Z0-9_-]{4,64})$/;

export function isFixedChurchCode(code?: string | null): boolean {
  const trimmed = String(code || '').trim();
  return trimmed === 'FIXO' || FIXED_CHURCH_CODE_PATTERN.test(trimmed);
}

export function isValidProjectionRoomCode(code?: string | null): boolean {
  const trimmed = String(code || '').trim();
  return ROOM_CODE_PATTERN.test(trimmed);
}

export function normalizeProjectionCode(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^fixo$/i.test(trimmed)) return 'FIXO';
  if (/^fixo_/i.test(trimmed)) {
    const cleanSuffix = trimmed
      .slice(5)
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 64);
    return cleanSuffix.length >= 4 ? `FIXO_${cleanSuffix}` : '';
  }
  return trimmed
    .toUpperCase()
    .replace(/^IDE-?/i, '')
    .replace(/[^0-9]/g, '')
    .slice(0, 6);
}

export function buildFixedChurchRoomCode(identityUid: string): string {
  const cleaned = String(identityUid || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .replace(/^host_/, '');
  const base = cleaned.slice(0, 32);
  const safeSuffix = base.length >= 4 ? base : `${base}igreja_local`.slice(0, 16);
  return `FIXO_${safeSuffix}`;
}

export function buildFixedChurchHostUid(identityUid: string): string {
  const cleaned = String(identityUid || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleaned) return 'host_igreja_local_fixo';
  const prefixed = cleaned.startsWith('host_') ? cleaned : `host_${cleaned}`;
  const trimmed = prefixed.slice(0, 48);
  return trimmed.length >= 12 ? trimmed : `${trimmed}_igreja_local`.slice(0, 48);
}

/**
 * Resolves the public/shared origin for Telão receiver links when running
 * inside an owner-restricted `ais-dev-*` preview URL so another PC or Google
 * account can open the link without hitting developer-only access gates.
 */
export function resolvePublicReceiverOrigin(origin: string): string {
  const cleaned = String(origin || '').trim().replace(/\/+$/, '');
  if (!cleaned) return '';

  try {
    const parsed = new URL(cleaned);
    if (parsed.hostname.toLowerCase().startsWith('ais-dev-')) {
      parsed.hostname = `ais-pre-${parsed.hostname.slice('ais-dev-'.length)}`;
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return cleaned;
  }
}

export function isDevPreviewOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return parsed.hostname.toLowerCase().startsWith('ais-dev-');
  } catch {
    return false;
  }
}

export function buildFixedChurchReceiverLink(
  origin: string,
  fixedCode?: string,
  options?: { preferPublicOrigin?: boolean }
): string {
  const cleanedOrigin = String(origin || '').trim();
  if (!cleanedOrigin) return '';
  const preferPublic = options?.preferPublicOrigin ?? true;
  const resolvedOrigin = preferPublic
    ? resolvePublicReceiverOrigin(cleanedOrigin)
    : cleanedOrigin.replace(/\/+$/, '');

  const trimmedCode = String(fixedCode || '').trim();
  if (trimmedCode && isFixedChurchCode(trimmedCode) && trimmedCode !== 'FIXO') {
    return `${resolvedOrigin}/?telao=fixo&sala=${encodeURIComponent(trimmedCode)}`;
  }
  return `${resolvedOrigin}/?telao=fixo`;
}

export function buildReceiverLink(
  origin: string,
  code?: string,
  options?: { preferPublicOrigin?: boolean }
): string {
  const cleanedOrigin = String(origin || '').trim();
  if (!cleanedOrigin) return '';
  const trimmedCode = String(code || '').trim();
  if (trimmedCode && isFixedChurchCode(trimmedCode)) {
    return buildFixedChurchReceiverLink(cleanedOrigin, trimmedCode, options);
  }

  const preferPublic = options?.preferPublicOrigin ?? true;
  const resolvedOrigin = preferPublic
    ? resolvePublicReceiverOrigin(cleanedOrigin)
    : cleanedOrigin.replace(/\/+$/, '');

  const base = `${resolvedOrigin}/?telao=1`;
  return trimmedCode ? `${base}&codigo=${encodeURIComponent(trimmedCode)}` : base;
}

export function sanitizeCustomVerseSlide(
  verse: CustomVerseSlide | null | undefined
): CustomVerseSlide | null {
  if (!verse || typeof verse !== 'object') return null;
  const reference = clampString(verse.reference?.trim(), 120, '');
  const text = clampString(verse.text?.trim(), 2000, '');
  if (!reference || !text) return null;
  const version = clampString(verse.version?.trim(), 20, 'NVI');
  const fontScale =
    typeof verse.fontScale === 'number' && Number.isFinite(verse.fontScale)
      ? clampSlideFontScale(verse.fontScale)
      : undefined;
  const backgroundColor = sanitizeBibleBannerHexColor(verse.backgroundColor);
  const backgroundImageUrl = sanitizeBibleBannerImageUrl(verse.backgroundImageUrl);
  const textMode = sanitizeBibleBannerTextMode(verse.textMode);
  return {
    reference,
    text,
    version,
    ...(fontScale !== undefined ? { fontScale } : {}),
    ...(backgroundImageUrl
      ? { backgroundImageUrl, ...(textMode ? { textMode } : {}) }
      : backgroundColor
      ? { backgroundColor, ...(textMode ? { textMode } : {}) }
      : {}),
  };
}

export function generateLocalHostId(): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, '').slice(0, 20)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `host_${randomPart}`.slice(0, 48);
}

export interface SanitizedProjectionRoomResult {
  payload: Record<string, unknown>;
  hadIndexDependentTrim: boolean;
  strippedInlineTopicIndices: number[];
}

export function sanitizeProjectionRoomForFirestoreDetailed(
  input: {
    code: string;
    hostUid: string;
    sermon: Sermon;
    currentTopicIndex: number;
    isBlackout: boolean;
    slideTheme: SlideTheme;
    customVerseSlide: CustomVerseSlide | null;
    audioState?: ProjectionAudioState | null;
    activeDeviceId?: string;
    controllerOnline?: boolean;
    waitingBackgroundUrl?: string;
    syncSeq?: number;
  },
  timestamps: { createdAt: unknown; updatedAt: unknown }
): SanitizedProjectionRoomResult {
  const code = String(input.code || '').trim();
  if (!ROOM_CODE_PATTERN.test(code)) {
    throw new Error(`Código de sala inválido para Firestore: ${code}`);
  }

  const rawTopics = Array.isArray(input.sermon?.topics)
    ? input.sermon.topics.slice(0, 50)
    : [];
  const strippedSet = new Set<number>();
  let hadIndexDependentTrim = false;

  // 0. Detect any raw topic/slide background that exceeded the 215 KB Firestore field limit
  // and was therefore omitted by sanitizeTopic so the host can send a compressed `liveSlideBg`.
  for (let i = 0; i < rawTopics.length; i++) {
    const rawTopic = rawTopics[i];
    const rawBg = String(
      rawTopic?.customBackgroundUrl ?? rawTopic?.slide?.customBackgroundUrl ?? ''
    ).trim();
    if (rawBg && rawBg.startsWith('data:') && rawBg.length > 215_000) {
      strippedSet.add(i);
    }
  }

  const sanitizedTopics = rawTopics.map((t, idx) =>
    sanitizeTopic(t, idx, { omitNotes: true })
  );
  const maxIdx = Math.max(0, sanitizedTopics.length - 1);
  const safeCurrentIdx = clampNumber(input.currentTopicIndex, 0, Math.min(50, maxIdx), 0);
  const cleanHostId = sanitizeId(input.hostUid, 'host_presenter_local');
  const validHostId =
    cleanHostId.length >= 12 ? cleanHostId : `${cleanHostId}_presenter_local`.slice(0, 48);

  const buildPayload = (topicsList: Record<string, unknown>[]) => ({
    code,
    hostUid: validHostId,
    sermonId: sanitizeId(input.sermon?.id, 'sermon-live'),
    sermonTitle: clampString(
      input.sermon?.title?.trim(),
      200,
      'Mensagem no Púlpito'
    ),
    mainPassage: clampString(input.sermon?.mainPassage?.trim(), 120, ''),
    topics: topicsList,
    currentTopicIndex: safeCurrentIdx,
    isBlackout: Boolean(input.isBlackout),
    slideTheme: normalizeSlideTheme(input.slideTheme),
    presentationAspect: normalizeSlideAspectRatio(input.sermon?.presentationAspect),
    customVerseSlide: sanitizeCustomVerseSlide(input.customVerseSlide),
    audioState: sanitizeProjectionAudioState(input.audioState),
    ...(typeof input.activeDeviceId === 'string' && input.activeDeviceId.trim()
      ? { activeDeviceId: clampString(input.activeDeviceId.trim(), 64, '') }
      : {}),
    ...(typeof input.controllerOnline === 'boolean'
      ? { controllerOnline: input.controllerOnline }
      : {}),
    ...(typeof input.waitingBackgroundUrl === 'string' && input.waitingBackgroundUrl.trim()
      ? { waitingBackgroundUrl: clampString(input.waitingBackgroundUrl.trim(), 500, '') }
      : {}),
    ...(typeof input.syncSeq === 'number' && Number.isFinite(input.syncSeq) && input.syncSeq >= 0
      ? { syncSeq: Math.floor(input.syncSeq) }
      : {}),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });

  // Ensure inline custom backgrounds never bloat initial Firestore publish or exceed 1 MiB limit.
  // Keep initial payload fast (<= 240 KB target when non-active inline data URIs exist) and
  // deliver distant slide data URIs on-demand via `liveSlideBg` in delta updates.
  const workingTopics = sanitizedTopics;
  const topicByteSizes = workingTopics.map((t) => estimateUtf8Bytes(t));
  let totalTopicBytes = topicByteSizes.reduce((sum, n) => sum + n, 2);
  const fastInitialBytes = 240_000;
  const hardMaxRoomBytes = 820_000;

  if (totalTopicBytes > fastInitialBytes) {
    // 1. Deduplicate identical topic/slide inline dataUrls first (zero visual loss)
    for (let i = 0; i < workingTopics.length; i++) {
      const t = workingTopics[i];
      const slideObj =
        t.slide && typeof t.slide === 'object' ? (t.slide as Record<string, unknown>) : null;
      if (
        slideObj &&
        typeof t.customBackgroundUrl === 'string' &&
        typeof slideObj.customBackgroundUrl === 'string'
      ) {
        totalTopicBytes -= estimateUtf8Bytes(t.customBackgroundUrl) + 24;
        delete t.customBackgroundUrl;
      }
    }
  }

  if (totalTopicBytes > fastInitialBytes) {
    // 2. Strip inline data: backgrounds from non-priority slides (keep active + next slide)
    for (let i = 0; i < workingTopics.length; i++) {
      if (i === safeCurrentIdx || i === safeCurrentIdx + 1) continue;
      const t = workingTopics[i];
      const slideObj =
        t.slide && typeof t.slide === 'object' ? (t.slide as Record<string, unknown>) : null;
      let strippedHere = false;
      if (typeof t.customBackgroundUrl === 'string' && t.customBackgroundUrl.startsWith('data:')) {
        totalTopicBytes -= estimateUtf8Bytes(t.customBackgroundUrl) + 24;
        delete t.customBackgroundUrl;
        strippedHere = true;
      }
      if (
        slideObj &&
        typeof slideObj.customBackgroundUrl === 'string' &&
        slideObj.customBackgroundUrl.startsWith('data:')
      ) {
        totalTopicBytes -= estimateUtf8Bytes(slideObj.customBackgroundUrl) + 24;
        delete slideObj.customBackgroundUrl;
        strippedHere = true;
      }
      if (strippedHere) {
        hadIndexDependentTrim = true;
        strippedSet.add(i);
      }
      if (totalTopicBytes <= fastInitialBytes) break;
    }
  }

  if (totalTopicBytes > hardMaxRoomBytes) {
    // 3. Last-resort guard: if even next slide's inline data URI exceeds hard doc limit, keep only active
    for (const i of [safeCurrentIdx + 1, safeCurrentIdx]) {
      const t = workingTopics[i];
      if (!t) continue;
      const slideObj =
        t.slide && typeof t.slide === 'object' ? (t.slide as Record<string, unknown>) : null;
      let strippedHere = false;
      if (typeof t.customBackgroundUrl === 'string' && t.customBackgroundUrl.startsWith('data:')) {
        totalTopicBytes -= estimateUtf8Bytes(t.customBackgroundUrl) + 24;
        delete t.customBackgroundUrl;
        strippedHere = true;
      }
      if (
        slideObj &&
        typeof slideObj.customBackgroundUrl === 'string' &&
        slideObj.customBackgroundUrl.startsWith('data:')
      ) {
        totalTopicBytes -= estimateUtf8Bytes(slideObj.customBackgroundUrl) + 24;
        delete slideObj.customBackgroundUrl;
        strippedHere = true;
      }
      if (strippedHere) {
        hadIndexDependentTrim = true;
        strippedSet.add(i);
      }
      if (totalTopicBytes <= hardMaxRoomBytes) break;
    }
  }

  return {
    payload: buildPayload(workingTopics),
    hadIndexDependentTrim,
    strippedInlineTopicIndices: Array.from(strippedSet),
  };
}

export function sanitizeProjectionRoomForFirestore(
  input: {
    code: string;
    hostUid: string;
    sermon: Sermon;
    currentTopicIndex: number;
    isBlackout: boolean;
    slideTheme: SlideTheme;
    customVerseSlide: CustomVerseSlide | null;
    audioState?: ProjectionAudioState | null;
    activeDeviceId?: string;
    controllerOnline?: boolean;
    waitingBackgroundUrl?: string;
  },
  timestamps: { createdAt: unknown; updatedAt: unknown }
): Record<string, unknown> {
  return sanitizeProjectionRoomForFirestoreDetailed(input, timestamps).payload;
}

function extractTimestampMs(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object') {
    const withToMillis = val as { toMillis?: () => number; seconds?: number };
    if (typeof withToMillis.toMillis === 'function') {
      return withToMillis.toMillis();
    }
    if (typeof withToMillis.seconds === 'number') {
      return withToMillis.seconds * 1000;
    }
  }
  return Date.now();
}

export function firestoreDocToProjectionRoom(
  data: Record<string, unknown>
): ProjectionRoomSnapshot | null {
  if (!data || typeof data.code !== 'string' || !ROOM_CODE_PATTERN.test(data.code)) {
    return null;
  }

  const rawTopics = Array.isArray(data.topics) ? (data.topics as SermonTopic[]) : [];
  const topics: SermonTopic[] = rawTopics.map((t, idx) => ({
    ...t,
    id: typeof t.id === 'string' ? t.id : `top-${idx + 1}`,
    order: typeof t.order === 'number' ? t.order : idx + 1,
    title: typeof t.title === 'string' ? t.title : `Tópico ${idx + 1}`,
    targetMinutes: typeof t.targetMinutes === 'number' ? t.targetMinutes : 5,
    notes: Array.isArray(t.notes) ? t.notes : [],
  }));

  const maxIdx = Math.max(0, topics.length - 1);
  const rawIdx =
    typeof data.currentTopicIndex === 'number' && Number.isFinite(data.currentTopicIndex)
      ? Math.floor(data.currentTopicIndex)
      : 0;
  const safeCurrentIdx = Math.min(Math.max(0, rawIdx), maxIdx);

  const liveBg =
    typeof data.liveSlideBg === 'string' && data.liveSlideBg.trim()
      ? data.liveSlideBg.trim()
      : '';
  const liveBgIdx =
    typeof data.liveSlideBgIndex === 'number' && Number.isFinite(data.liveSlideBgIndex)
      ? Math.floor(data.liveSlideBgIndex)
      : -1;
  if (liveBg && liveBgIdx === safeCurrentIdx && topics[safeCurrentIdx]) {
    const targetTopic = topics[safeCurrentIdx];
    topics[safeCurrentIdx] = {
      ...targetTopic,
      customBackgroundUrl: liveBg,
      ...(targetTopic.slide
        ? { slide: { ...targetTopic.slide, customBackgroundUrl: liveBg } }
        : {}),
    };
  }

  return {
    code: data.code,
    sermonId: typeof data.sermonId === 'string' ? data.sermonId : 'sermon-live',
    sermonTitle:
      typeof data.sermonTitle === 'string' && data.sermonTitle.trim()
        ? data.sermonTitle
        : 'Mensagem no Púlpito',
    mainPassage: typeof data.mainPassage === 'string' ? data.mainPassage : '',
    topics,
    currentTopicIndex: safeCurrentIdx,
    isBlackout: Boolean(data.isBlackout),
    slideTheme: normalizeSlideTheme(data.slideTheme),
    presentationAspect: normalizeSlideAspectRatio(data.presentationAspect),
    customVerseSlide: sanitizeCustomVerseSlide(
      (data.customVerseSlide as CustomVerseSlide | null | undefined) ?? null
    ),
    audioState: sanitizeProjectionAudioState(
      (data.audioState as ProjectionAudioState | null | undefined) ?? null
    ),
    connectedDisplays: 1,
    controllerOnline:
      typeof data.controllerOnline === 'boolean' ? data.controllerOnline : true,
    ...(typeof data.activeDeviceId === 'string' && data.activeDeviceId.trim()
      ? { activeDeviceId: data.activeDeviceId.trim() }
      : {}),
    ...(typeof data.waitingBackgroundUrl === 'string' && data.waitingBackgroundUrl.trim()
      ? { waitingBackgroundUrl: data.waitingBackgroundUrl.trim() }
      : {}),
    ...(typeof data.syncSeq === 'number' && Number.isFinite(data.syncSeq) && data.syncSeq >= 0
      ? { syncSeq: Math.floor(data.syncSeq) }
      : {}),
    updatedAt: extractTimestampMs(data.updatedAt),
  };
}

const PROJECTION_ROOM_ALLOWED_KEYS = new Set([
  'code',
  'hostUid',
  'sermonId',
  'sermonTitle',
  'mainPassage',
  'topics',
  'currentTopicIndex',
  'isBlackout',
  'slideTheme',
  'presentationAspect',
  'customVerseSlide',
  'audioState',
  'activeDeviceId',
  'controllerOnline',
  'waitingBackgroundUrl',
  'syncSeq',
  'liveSlideBg',
  'liveSlideBgIndex',
  'createdAt',
  'updatedAt',
]);

export function isLegacyOrInvalidProjectionRoomDoc(
  data: Record<string, unknown> | undefined,
  hostUid: string,
  roomCode: string
): boolean {
  if (!data || typeof data !== 'object') return true;
  if (data.hostUid !== hostUid || data.code !== roomCode) return true;
  const ts = data.createdAt as { toMillis?: unknown; seconds?: unknown } | null | undefined;
  const hasTimestamp =
    Boolean(ts && typeof ts === 'object' && (typeof ts.toMillis === 'function' || typeof ts.seconds === 'number'));
  if (!hasTimestamp) return true;
  return Object.keys(data).some((key) => !PROJECTION_ROOM_ALLOWED_KEYS.has(key));
}

export function pickFreshRoomCode(
  excludedCodes: Set<string>,
  randomFn: () => number = Math.random
): string {
  for (let attempt = 0; attempt < 25; attempt++) {
    const candidate = String(Math.floor(100000 + randomFn() * 900000));
    if (TEMP_ROOM_CODE_PATTERN.test(candidate) && !excludedCodes.has(candidate)) {
      return candidate;
    }
  }
  return String(Math.floor(100000 + (Date.now() % 900000)));
}

