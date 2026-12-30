import type {
  CustomVerseSlide,
  ProjectionAudioState,
  ProjectionRoomSnapshot,
  Sermon,
  SermonTopic,
  SlideAspectRatio,
  SlideTheme,
} from '../types';
import { clampAudioVolume, sanitizeProjectionAudioState } from './audioSync';

export interface ProjectionControlFields {
  currentTopicIndex: number;
  isBlackout: boolean;
  slideTheme: SlideTheme;
  presentationAspect: SlideAspectRatio;
  customVerseSlide: CustomVerseSlide | null;
  audioState: ProjectionAudioState | null;
}

export interface ProjectionDeltaPayload extends ProjectionControlFields {
  code: string;
  connectedDisplays: number;
  controllerOnline: boolean;
  updatedAt: number;
  syncSeq: number;
  topicsSignature?: string;
}

export interface ProjectionIncomingMeta {
  transport: 'bc' | 'ws' | 'http' | 'firestore';
  syncSeq?: number;
}

function fastStringHash(input: string): string {
  // FNV-1a 32-bit hash — O(n) single pass, zero allocations, great for detecting image/text changes
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Computes a fast deterministic signature for a sermon's projected slides/metadata
 * (excluding preacher-only notes) so host & display can skip re-sending megabytes of `topics`
 * on slide transitions, blackout toggles, verse projections, or audio commands.
 */
export function computeProjectedTopicsSignature(input: {
  sermonId: string;
  sermonTitle: string;
  mainPassage?: string;
  topics: SermonTopic[];
}): string {
  const topics = Array.isArray(input.topics) ? input.topics : [];
  const topicHashes = topics.map((t) => {
    const s = t.slide;
    const topicBg = typeof t.customBackgroundUrl === 'string' ? t.customBackgroundUrl : '';
    const slideBg = typeof s?.customBackgroundUrl === 'string' ? s.customBackgroundUrl : '';
    const core = [
      t.id,
      t.order,
      t.title,
      t.scriptureReference || '',
      t.scriptureText || '',
      t.slideHeadline || '',
      t.slideSubtitle || '',
      (t.slideKeyPoints || []).join('|'),
      t.slideVerse || '',
      t.slideLayout || '',
      t.slideTheme || '',
      t.fontScale ?? '',
      topicBg.length > 96 ? `${topicBg.length}:${fastStringHash(topicBg)}` : topicBg,
      s
        ? [
            s.layout,
            s.theme,
            s.eyebrow || '',
            s.headline,
            s.subtitle || '',
            (s.keyPoints || []).join('|'),
            s.scriptureReference || '',
            s.scriptureText || '',
            s.footerCallout || '',
            s.visualStyle || '',
            s.backgroundPreset || '',
            s.fontScale ?? '',
            s.preserveOriginalVisual ? '1' : '0',
            slideBg.length > 96 ? `${slideBg.length}:${fastStringHash(slideBg)}` : slideBg,
          ].join('\u0002')
        : '',
    ].join('\u0001');
    return fastStringHash(core);
  });

  return `${input.sermonId}|${fastStringHash(
    `${input.sermonTitle}\u0003${input.mainPassage || ''}\u0003${topics.length}\u0003${topicHashes.join(',')}`
  )}`;
}

/**
 * Builds the smallest possible WebSocket / HTTP patch to send from the tablet to the server.
 * When `lastSentTopicsSignature` matches `nextTopicsSignature`, omits `sermonTitle`, `mainPassage`,
 * and the potentially multi-megabyte `topics` array completely (< 300 bytes JSON).
 */
export function buildServerSyncPatch(input: {
  fixedCode?: string;
  sermon: Sermon;
  currentTopicIndex: number;
  isBlackout: boolean;
  slideTheme: SlideTheme;
  customVerseSlide: CustomVerseSlide | null;
  audioState: ProjectionAudioState | null;
  topicsSignature: string;
  lastSentTopicsSignature: string;
  syncSeq: number;
}): { isDeltaOnly: boolean; patch: Record<string, unknown> } {
  const isDeltaOnly =
    Boolean(input.lastSentTopicsSignature) &&
    input.lastSentTopicsSignature === input.topicsSignature;

  const baseControl: Record<string, unknown> = {
    fixedCode: input.fixedCode,
    currentTopicIndex: input.currentTopicIndex,
    isBlackout: input.isBlackout,
    slideTheme: input.slideTheme,
    presentationAspect: input.sermon.presentationAspect || '16:9',
    customVerseSlide: input.customVerseSlide,
    audioState: input.audioState,
    topicsSignature: input.topicsSignature,
    syncSeq: input.syncSeq,
  };

  if (isDeltaOnly) {
    return { isDeltaOnly: true, patch: baseControl };
  }

  return {
    isDeltaOnly: false,
    patch: {
      ...baseControl,
      sermonId: input.sermon.id,
      sermonTitle: input.sermon.title,
      mainPassage: input.sermon.mainPassage,
      topics: input.sermon.topics,
    },
  };
}

/**
 * Builds a minimal delta object for Firestore `updateDoc` when the room's `topics`
 * array has already been synced and did not depend on `currentTopicIndex` trimming.
 */
export function buildFirestoreDeltaFields(input: {
  currentTopicIndex: number;
  isBlackout: boolean;
  slideTheme: SlideTheme;
  presentationAspect: SlideAspectRatio;
  customVerseSlide: CustomVerseSlide | null;
  audioState: ProjectionAudioState | null;
  updatedAt: unknown;
  syncSeq?: number;
  liveSlideBg?: string | null;
  liveSlideBgIndex?: number | null;
}): Record<string, unknown> {
  return {
    currentTopicIndex: input.currentTopicIndex,
    isBlackout: Boolean(input.isBlackout),
    slideTheme: input.slideTheme,
    presentationAspect: input.presentationAspect,
    customVerseSlide: input.customVerseSlide,
    audioState: sanitizeProjectionAudioState(input.audioState),
    updatedAt: input.updatedAt,
    ...(typeof input.syncSeq === 'number' && Number.isFinite(input.syncSeq) && input.syncSeq >= 0
      ? { syncSeq: Math.floor(input.syncSeq) }
      : {}),
    ...(input.liveSlideBg !== undefined ? { liveSlideBg: input.liveSlideBg } : {}),
    ...(input.liveSlideBgIndex !== undefined ? { liveSlideBgIndex: input.liveSlideBgIndex } : {}),
  };
}

export function extractProjectionControlSignature(
  state: Pick<
    ProjectionRoomSnapshot,
    | 'sermonId'
    | 'currentTopicIndex'
    | 'isBlackout'
    | 'slideTheme'
    | 'presentationAspect'
    | 'customVerseSlide'
    | 'audioState'
    | 'connectedDisplays'
    | 'controllerOnline'
  >
): string {
  const cv = state.customVerseSlide;
  const audio = state.audioState;
  return JSON.stringify([
    state.sermonId,
    state.currentTopicIndex,
    Boolean(state.isBlackout),
    state.slideTheme,
    state.presentationAspect || '16:9',
    cv
      ? [
          cv.reference,
          cv.text,
          cv.version,
          cv.fontScale ?? 1,
          cv.backgroundColor || '',
          cv.backgroundImageUrl
            ? cv.backgroundImageUrl.length > 120
              ? `len:${cv.backgroundImageUrl.length}:${cv.backgroundImageUrl.slice(-24)}`
              : cv.backgroundImageUrl
            : '',
          cv.textMode || '',
        ]
      : null,
    audio
      ? [
          audio.url,
          audio.isPlaying,
          clampAudioVolume(audio.volume),
          audio.loop,
          audio.commandSeq ?? 0,
        ]
      : null,
    state.connectedDisplays,
    state.controllerOnline,
  ]);
}

/**
 * Merges a lightweight `session:delta` (or `topicsOmitted` REST response) onto the
 * receiver's cached full `ProjectionRoomSnapshot`, preserving `topics`, `sermonId`,
 * `sermonTitle`, and `mainPassage` in O(1) time.
 */
export function applyProjectionDelta(
  current: ProjectionRoomSnapshot,
  delta: Partial<ProjectionDeltaPayload>
): ProjectionRoomSnapshot {
  const maxIdx = Math.max(0, current.topics.length - 1);
  const rawIdx =
    typeof delta.currentTopicIndex === 'number' && Number.isFinite(delta.currentTopicIndex)
      ? Math.floor(delta.currentTopicIndex)
      : current.currentTopicIndex;
  const clampedIdx = current.topics.length > 0 ? Math.min(Math.max(0, rawIdx), maxIdx) : 0;

  return {
    ...current,
    code: delta.code || current.code,
    currentTopicIndex: clampedIdx,
    isBlackout:
      delta.isBlackout !== undefined ? Boolean(delta.isBlackout) : current.isBlackout,
    slideTheme: delta.slideTheme ?? current.slideTheme,
    presentationAspect: delta.presentationAspect ?? current.presentationAspect,
    customVerseSlide:
      delta.customVerseSlide !== undefined ? delta.customVerseSlide : current.customVerseSlide,
    audioState:
      delta.audioState !== undefined
        ? sanitizeProjectionAudioState(delta.audioState)
        : current.audioState ?? null,
    connectedDisplays:
      typeof delta.connectedDisplays === 'number'
        ? delta.connectedDisplays
        : current.connectedDisplays,
    controllerOnline:
      typeof delta.controllerOnline === 'boolean'
        ? delta.controllerOnline
        : current.controllerOnline,
    updatedAt:
      typeof delta.updatedAt === 'number' && Number.isFinite(delta.updatedAt)
        ? delta.updatedAt
        : Date.now(),
    ...(typeof delta.syncSeq === 'number' ? { syncSeq: delta.syncSeq } : {}),
    ...(typeof delta.topicsSignature === 'string'
      ? { topicsSignature: delta.topicsSignature }
      : {}),
  };
}

/**
 * Monotonic out-of-order protection + deduplication across WebSocket, HTTP, and Firestore.
 * Prevents a slower Firestore snapshot from an earlier tap from reverting a slide that
 * already arrived instantaneously over WebSocket, while always accepting updates when
 * `sermonId` / `topicsSignature` changed or `syncSeq` advanced.
 */
export function shouldAcceptIncomingRoomState(
  current: ProjectionRoomSnapshot | null,
  incoming: ProjectionRoomSnapshot,
  meta: ProjectionIncomingMeta,
  lastFastTransportAtMs: number,
  nowMs = Date.now()
): boolean {
  if (!current) return true;

  // Switching to or from fixed standby always applies cleanly (unless standby would wipe live state right after fast WS)
  if (incoming.sermonId === 'waiting-fixed' && current.sermonId !== 'waiting-fixed') {
    return false;
  }
  if (current.sermonId === 'waiting-fixed' && incoming.sermonId !== 'waiting-fixed') {
    return true;
  }

  // If WS or HTTP fast-lane delivered an update within the last 1800ms, ignore a stale
  // Firestore snapshot whose visual control state + topics already differ in favor of the
  // newer fast-lane state (Wait: what if user ALSO updated something via another device using Firestore only?
  // Allow Firestore if Firestore `updatedAt` is strictly newer than current `updatedAt` by > 1500ms OR no fast transport active).
  const incomingSyncSeq =
    typeof meta.syncSeq === 'number'
      ? meta.syncSeq
      : typeof (incoming as ProjectionRoomSnapshot & { syncSeq?: number }).syncSeq === 'number'
      ? (incoming as ProjectionRoomSnapshot & { syncSeq?: number }).syncSeq
      : undefined;
  const currentSyncSeq = (current as ProjectionRoomSnapshot & { syncSeq?: number }).syncSeq;
  const sameHostDevice =
    !current.activeDeviceId ||
    !incoming.activeDeviceId ||
    current.activeDeviceId === incoming.activeDeviceId;
  const isNewerSessionRestart =
    incomingSyncSeq !== undefined &&
    currentSyncSeq !== undefined &&
    incomingSyncSeq <= 2 &&
    currentSyncSeq > 2 &&
    incoming.updatedAt > current.updatedAt + 2500;

  if (
    incomingSyncSeq !== undefined &&
    currentSyncSeq !== undefined &&
    current.sermonId === incoming.sermonId &&
    sameHostDevice &&
    !isNewerSessionRestart
  ) {
    if (incomingSyncSeq < currentSyncSeq) {
      return false;
    }
    if (incomingSyncSeq > currentSyncSeq) {
      return true;
    }
  } else if (meta.transport === 'firestore') {
    const msSinceFastTransport = nowMs - lastFastTransportAtMs;
    if (
      msSinceFastTransport >= 0 &&
      msSinceFastTransport < 1800 &&
      current.sermonId === incoming.sermonId &&
      current.topics.length === incoming.topics.length
    ) {
      // A fast-lane BC/WS/HTTP update just landed moments ago without matching syncSeq;
      // ignore delayed Firestore echo unless its server timestamp is strictly ahead.
      if (incoming.updatedAt <= current.updatedAt + 2500) {
        return false;
      }
    }
  }

  // Avoid unnecessary React re-renders if visible state + topics + counters are identical
  const sameControls =
    extractProjectionControlSignature(current) === extractProjectionControlSignature(incoming);
  if (
    sameControls &&
    current.sermonTitle === incoming.sermonTitle &&
    current.mainPassage === incoming.mainPassage &&
    current.topics.length === incoming.topics.length
  ) {
    const curSig = computeProjectedTopicsSignature({
      sermonId: current.sermonId,
      sermonTitle: current.sermonTitle,
      mainPassage: current.mainPassage,
      topics: current.topics,
    });
    const incSig = computeProjectedTopicsSignature({
      sermonId: incoming.sermonId,
      sermonTitle: incoming.sermonTitle,
      mainPassage: incoming.mainPassage,
      topics: incoming.topics,
    });
    if (curSig === incSig) {
      return false;
    }
  }

  return true;
}

/**
 * Collects adjacent slide background URLs (next + previous) so browsers decode
 * them ahead of time for zero-latency slide transitions on PC/Telão.
 */
export function getAdjacentSlideImageUrls(
  topics: SermonTopic[],
  currentTopicIndex: number
): string[] {
  if (!Array.isArray(topics) || topics.length === 0) return [];
  const candidates = [currentTopicIndex + 1, currentTopicIndex + 2, currentTopicIndex - 1];
  const seen = new Set<string>();
  for (const idx of candidates) {
    if (idx < 0 || idx >= topics.length || idx === currentTopicIndex) continue;
    const topic = topics[idx];
    const url = String(topic?.customBackgroundUrl ?? topic?.slide?.customBackgroundUrl ?? '').trim();
    if (url && url !== 'none' && url !== 'solid') {
      seen.add(url);
    }
  }
  return Array.from(seen);
}
