import type { ProjectionAudioState, Sermon, SermonAudioTrack } from '../types';
import { resolvePublicReceiverOrigin } from './projectionSync';

export const DEFAULT_AUDIO_VOLUME = 0.7;
export const MAX_MP3_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_MP3_TRACKS_PER_SERMON = 3;
export const AUDIO_ID_FILENAME_PATTERN = /^aud-[a-zA-Z0-9_-]+\.mp3$/;

export function clampAudioVolume(raw: unknown, fallback = DEFAULT_AUDIO_VOLUME): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(1, Math.max(0, num));
  return Math.round(clamped * 100) / 100;
}

export function adjustAudioVolume(current: number, delta: number): number {
  const base = clampAudioVolume(current, DEFAULT_AUDIO_VOLUME);
  return clampAudioVolume(base + delta, base);
}

export function formatAudioVolumePercent(volume: unknown): string {
  return `${Math.round(clampAudioVolume(volume, DEFAULT_AUDIO_VOLUME) * 100)}%`;
}

export function isValidMp3FileMeta(fileName: string, mimeType = ''): boolean {
  const cleanName = String(fileName || '').trim().toLowerCase();
  const cleanMime = String(mimeType || '').trim().toLowerCase();
  if (cleanName.endsWith('.mp3')) return true;
  if (
    cleanMime === 'audio/mpeg' ||
    cleanMime === 'audio/mp3' ||
    cleanMime === 'audio/x-mp3' ||
    cleanMime === 'audio/x-mpeg'
  ) {
    return true;
  }
  return false;
}

export function sanitizeAudioUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return '';
  if (trimmed.startsWith('/api/audio/')) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

export function sanitizeLocalAudioUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^data:audio\//i.test(trimmed)) return trimmed;
  if (trimmed.length > 500) return '';
  if (trimmed.startsWith('/api/audio/')) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^blob:/i.test(trimmed)) return trimmed;
  return '';
}

export function sanitizeSermonAudioTrack(
  raw: SermonAudioTrack | null | undefined
): SermonAudioTrack | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const url = sanitizeAudioUrl(raw.url);
  if (!url) return undefined;
  const rawName = typeof raw.fileName === 'string' ? raw.fileName.trim() : '';
  const fileName = (rawName || 'audio-mensagem.mp3').slice(0, 160);
  return {
    url,
    fileName,
    defaultVolume: clampAudioVolume(raw.defaultVolume, DEFAULT_AUDIO_VOLUME),
    loop: typeof raw.loop === 'boolean' ? raw.loop : true,
  };
}

export function sanitizeSermonAudioTracksList(
  rawList: SermonAudioTrack[] | null | undefined,
  legacyTrack?: SermonAudioTrack | null
): SermonAudioTrack[] {
  const candidates: SermonAudioTrack[] = [];
  if (Array.isArray(rawList)) {
    for (const item of rawList) {
      const clean = sanitizeSermonAudioTrack(item);
      if (clean && !candidates.some((c) => c.url === clean.url)) {
        candidates.push(clean);
      }
      if (candidates.length >= MAX_MP3_TRACKS_PER_SERMON) break;
    }
  }
  if (candidates.length === 0 && legacyTrack) {
    const cleanLegacy = sanitizeSermonAudioTrack(legacyTrack);
    if (cleanLegacy) {
      candidates.push(cleanLegacy);
    }
  }
  return candidates.slice(0, MAX_MP3_TRACKS_PER_SERMON);
}

export function normalizeLocalSermonAudioTrack(
  raw: SermonAudioTrack | null | undefined
): SermonAudioTrack | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const url = sanitizeLocalAudioUrl(raw.url);
  if (!url) return undefined;
  const rawName = typeof raw.fileName === 'string' ? raw.fileName.trim() : '';
  const fileName = (rawName || 'audio-mensagem.mp3').slice(0, 160);
  const cleanId =
    typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 64) : undefined;
  const cleanDriveId =
    typeof raw.driveFileId === 'string' && raw.driveFileId.trim()
      ? raw.driveFileId.trim()
      : undefined;
  return {
    ...(cleanId ? { id: cleanId } : {}),
    url,
    fileName,
    defaultVolume: clampAudioVolume(raw.defaultVolume, DEFAULT_AUDIO_VOLUME),
    loop: typeof raw.loop === 'boolean' ? raw.loop : true,
    ...(cleanDriveId ? { driveFileId: cleanDriveId } : {}),
  };
}

export function getSermonAudioTracks(
  sermon?: Pick<Sermon, 'audioTrack' | 'audioTracks'> | null
): SermonAudioTrack[] {
  if (!sermon) return [];
  const result: SermonAudioTrack[] = [];
  if (Array.isArray(sermon.audioTracks)) {
    for (const item of sermon.audioTracks) {
      const normalized = normalizeLocalSermonAudioTrack(item);
      if (normalized) {
        result.push(normalized);
      }
      if (result.length >= MAX_MP3_TRACKS_PER_SERMON) break;
    }
  }
  if (result.length === 0 && sermon.audioTrack) {
    const normalizedLegacy = normalizeLocalSermonAudioTrack(sermon.audioTrack);
    if (normalizedLegacy) {
      result.push(normalizedLegacy);
    }
  }
  return result.slice(0, MAX_MP3_TRACKS_PER_SERMON);
}

export function buildAudioFieldsUpdate(nextTracks: SermonAudioTrack[]): {
  audioTrack: SermonAudioTrack | undefined;
  audioTracks: SermonAudioTrack[] | undefined;
} {
  const normalized = nextTracks
    .map(normalizeLocalSermonAudioTrack)
    .filter((t): t is SermonAudioTrack => Boolean(t))
    .slice(0, MAX_MP3_TRACKS_PER_SERMON);

  return {
    audioTrack: normalized[0] ?? undefined,
    audioTracks: normalized.length > 0 ? normalized : undefined,
  };
}

export function addSermonAudioTrack(
  sermon: Pick<Sermon, 'audioTrack' | 'audioTracks'> | null | undefined,
  newTrack: SermonAudioTrack
): { tracks: SermonAudioTrack[]; added: boolean; reason?: 'limit_reached' | 'invalid_track' } {
  const existing = getSermonAudioTracks(sermon);
  if (existing.length >= MAX_MP3_TRACKS_PER_SERMON) {
    return { tracks: existing, added: false, reason: 'limit_reached' };
  }
  const normalizedNew = normalizeLocalSermonAudioTrack(newTrack);
  if (!normalizedNew) {
    return { tracks: existing, added: false, reason: 'invalid_track' };
  }
  return {
    tracks: [...existing, normalizedNew].slice(0, MAX_MP3_TRACKS_PER_SERMON),
    added: true,
  };
}

export function updateSermonAudioTrackAt(
  sermon: Pick<Sermon, 'audioTrack' | 'audioTracks'> | null | undefined,
  index: number,
  patch: Partial<SermonAudioTrack>
): SermonAudioTrack[] {
  const existing = getSermonAudioTracks(sermon);
  if (index < 0 || index >= existing.length) return existing;
  return existing.map((item, idx) => {
    if (idx !== index) return item;
    return (
      normalizeLocalSermonAudioTrack({
        ...item,
        ...patch,
      }) ?? item
    );
  });
}

export function removeSermonAudioTrackAt(
  sermon: Pick<Sermon, 'audioTrack' | 'audioTracks'> | null | undefined,
  index: number
): SermonAudioTrack[] {
  const existing = getSermonAudioTracks(sermon);
  if (index < 0 || index >= existing.length) return existing;
  return existing.filter((_, idx) => idx !== index);
}

export function findAudioTrackIndex(
  tracks: SermonAudioTrack[],
  activeUrl?: string | null,
  preferredIndex?: number | null
): number {
  if (tracks.length === 0) return -1;
  if (
    typeof preferredIndex === 'number' &&
    preferredIndex >= 0 &&
    preferredIndex < tracks.length
  ) {
    if (!activeUrl || tracks[preferredIndex]?.url === activeUrl) {
      return preferredIndex;
    }
  }
  if (activeUrl) {
    const byUrl = tracks.findIndex((t) => t.url === activeUrl);
    if (byUrl >= 0) return byUrl;
  }
  return 0;
}

export type AudioSwitchEvaluation =
  | {
      action: 'play-immediately';
      targetIndex: number;
      targetTrack: SermonAudioTrack;
    }
  | {
      action: 'pause-current';
      targetIndex: number;
      targetTrack: SermonAudioTrack;
    }
  | {
      action: 'confirm-switch';
      promptTitle: 'Trocar MP3 ?';
      currentIndex: number;
      currentFileName: string;
      targetIndex: number;
      targetFileName: string;
      targetTrack: SermonAudioTrack;
    };

export function evaluateAudioTrackSwitch(params: {
  isCurrentlyPlaying: boolean;
  currentTrackIndex?: number | null;
  currentUrl?: string | null;
  currentFileName?: string | null;
  targetIndex: number;
  targetTrack: SermonAudioTrack;
}): AudioSwitchEvaluation {
  const {
    isCurrentlyPlaying,
    currentTrackIndex,
    currentUrl,
    currentFileName,
    targetIndex,
    targetTrack,
  } = params;

  const isSameSlot =
    typeof currentTrackIndex === 'number' && currentTrackIndex >= 0
      ? currentTrackIndex === targetIndex
      : Boolean(currentUrl && currentUrl === targetTrack.url);

  if (isCurrentlyPlaying && isSameSlot) {
    return {
      action: 'pause-current',
      targetIndex,
      targetTrack,
    };
  }

  if (!isCurrentlyPlaying) {
    return {
      action: 'play-immediately',
      targetIndex,
      targetTrack,
    };
  }

  return {
    action: 'confirm-switch',
    promptTitle: 'Trocar MP3 ?',
    currentIndex: typeof currentTrackIndex === 'number' && currentTrackIndex >= 0 ? currentTrackIndex : 0,
    currentFileName: (currentFileName || '').trim() || 'MP3 atual',
    targetIndex,
    targetFileName: targetTrack.fileName || `Opção ${targetIndex + 1}`,
    targetTrack,
  };
}

export function sanitizeProjectionAudioState(
  raw: ProjectionAudioState | null | undefined
): ProjectionAudioState | null {
  if (!raw || typeof raw !== 'object') return null;
  const url = sanitizeAudioUrl(raw.url);
  if (!url) return null;
  const rawName = typeof raw.fileName === 'string' ? raw.fileName.trim() : '';
  const fileName = (rawName || 'audio-mensagem.mp3').slice(0, 160);
  const seq =
    typeof raw.commandSeq === 'number' && Number.isFinite(raw.commandSeq) && raw.commandSeq >= 0
      ? Math.floor(raw.commandSeq)
      : undefined;

  return {
    url,
    fileName,
    isPlaying: Boolean(raw.isPlaying),
    volume: clampAudioVolume(raw.volume, DEFAULT_AUDIO_VOLUME),
    loop: typeof raw.loop === 'boolean' ? raw.loop : true,
    ...(seq !== undefined ? { commandSeq: seq } : {}),
  };
}

export function buildAudioStateFromTrack(
  track: SermonAudioTrack | undefined,
  previous?: ProjectionAudioState | null
): ProjectionAudioState | null {
  const clean = sanitizeSermonAudioTrack(track);
  if (!clean) return null;

  if (previous && previous.url === clean.url) {
    return {
      url: clean.url,
      fileName: clean.fileName,
      isPlaying: Boolean(previous.isPlaying),
      volume: clampAudioVolume(previous.volume, clean.defaultVolume),
      loop: typeof previous.loop === 'boolean' ? previous.loop : clean.loop,
      commandSeq: previous.commandSeq ?? 1,
    };
  }

  return {
    url: clean.url,
    fileName: clean.fileName,
    isPlaying: false,
    volume: clean.defaultVolume,
    loop: clean.loop,
    commandSeq: (previous?.commandSeq ?? 0) + 1,
  };
}

export function resolveAudioPlaybackUrl(
  rawUrl: string,
  origin?: string,
  preferPublicOrigin = true
): string {
  const cleanUrl = sanitizeAudioUrl(rawUrl);
  if (!cleanUrl) return '';
  if (cleanUrl.startsWith('/api/audio/') && origin) {
    const cleanOrigin = preferPublicOrigin
      ? resolvePublicReceiverOrigin(origin)
      : origin.trim().replace(/\/+$/, '');
    return cleanOrigin ? `${cleanOrigin}${cleanUrl}` : cleanUrl;
  }
  return cleanUrl;
}
