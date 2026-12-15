import type { ProjectionAudioState, SermonAudioTrack } from '../types';
import { resolvePublicReceiverOrigin } from './projectionSync';

export const DEFAULT_AUDIO_VOLUME = 0.7;
export const MAX_MP3_UPLOAD_BYTES = 35 * 1024 * 1024; // 35 MB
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
