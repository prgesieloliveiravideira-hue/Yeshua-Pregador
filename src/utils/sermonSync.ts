import {
  AppUiTheme,
  BibleVersion,
  OutlineImportAudit,
  QuickNote,
  ScheduleEvent,
  Sermon,
  SermonPreachedRecord,
  SermonSlide,
  SermonTopic,
  SlideBackgroundAsset,
  SlideLayoutType,
  SlideTheme,
  SupportingScripture,
} from '../types';
import { HighlightEntry } from '../components/BibleView';
import {
  normalizeBackgroundPreset,
  normalizeResolvedVisualStyle,
  normalizeSlideAspectRatio,
  normalizeSlideBackgroundMode,
  normalizeSlideVisualStyle,
} from './slideUtils';
import { clampSlideFontScale } from './versePagination';
import {
  getSermonAudioTracks,
  sanitizeSermonAudioTrack,
  sanitizeSermonAudioTracksList,
} from './audioSync';

export const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;

export function sanitizeId(raw: string | undefined, fallbackPrefix = 'item'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 128);
  if (cleaned && ID_PATTERN.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}-${Date.now()}`.slice(0, 128);
}

export function clampString(val: unknown, maxLength: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : val == null ? '' : String(val);
  const trimmed = s.slice(0, maxLength);
  return trimmed.length > 0 ? trimmed : fallback;
}

export function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function normalizeSlideLayout(raw: unknown): SlideLayoutType {
  if (raw === 'hero' || raw === 'scripture' || raw === 'points' || raw === 'appeal') {
    return raw;
  }
  return 'points';
}

export function normalizeSlideTheme(raw: unknown): SlideTheme {
  if (raw === 'noir' || raw === 'gold' || raw === 'minimal' || raw === 'warm') {
    return raw;
  }
  return 'noir';
}

function normalizeTopicSlideTheme(
  raw: unknown
): 'noir' | 'gold' | 'sky' | 'parchment' | 'minimal' | 'warm' {
  if (
    raw === 'noir' ||
    raw === 'gold' ||
    raw === 'sky' ||
    raw === 'parchment' ||
    raw === 'minimal' ||
    raw === 'warm'
  ) {
    return raw;
  }
  return 'noir';
}

function sanitizeSupportingScripture(item: SupportingScripture): Record<string, string> {
  return {
    reference: clampString(item?.reference, 120, 'Referência'),
    text: clampString(item?.text, 2000, ''),
  };
}

function sanitizeSlide(slide: SermonSlide, topicId: string): Record<string, unknown> {
  const isOriginal = Boolean(slide.preserveOriginalVisual || slide.visualStyle === 'original');
  const out: Record<string, unknown> = {
    topicId: sanitizeId(slide.topicId || topicId, 'top'),
    layout: normalizeSlideLayout(slide.layout),
    theme: normalizeSlideTheme(slide.theme),
    headline: clampString(slide.headline?.trim(), 200, isOriginal ? '' : 'Tópico'),
    keyPoints: (Array.isArray(slide.keyPoints) ? slide.keyPoints : [])
      .slice(0, 10)
      .map((p) => clampString(p, 300))
      .filter((p) => p.length > 0),
  };

  if (typeof slide.eyebrow === 'string' && slide.eyebrow.trim()) {
    out.eyebrow = clampString(slide.eyebrow.trim(), 80);
  }
  if (typeof slide.subtitle === 'string' && slide.subtitle.trim()) {
    out.subtitle = clampString(slide.subtitle.trim(), 300);
  }
  if (typeof slide.scriptureReference === 'string' && slide.scriptureReference.trim()) {
    out.scriptureReference = clampString(slide.scriptureReference.trim(), 120);
  }
  if (typeof slide.scriptureText === 'string' && slide.scriptureText.trim()) {
    out.scriptureText = clampString(slide.scriptureText.trim(), 2000);
  }
  if (typeof slide.footerCallout === 'string' && slide.footerCallout.trim()) {
    out.footerCallout = clampString(slide.footerCallout.trim(), 300);
  }
  if (slide.visualStyle) {
    out.visualStyle = normalizeResolvedVisualStyle(slide.visualStyle);
  }
  if (slide.backgroundPreset && !isOriginal) {
    out.backgroundPreset = normalizeBackgroundPreset(slide.backgroundPreset);
  }
  if (typeof slide.customBackgroundUrl === 'string') {
    const trimmedBg = slide.customBackgroundUrl.trim();
    if (trimmedBg && trimmedBg.length <= 215000) {
      out.customBackgroundUrl = trimmedBg;
    }
  }
  if (typeof slide.fontScale === 'number' && Number.isFinite(slide.fontScale)) {
    out.fontScale = clampSlideFontScale(slide.fontScale);
  }
  if (typeof slide.preserveOriginalVisual === 'boolean') {
    out.preserveOriginalVisual = slide.preserveOriginalVisual;
  }

  return out;
}

export function sanitizeTopic(
  topic: SermonTopic,
  index: number,
  options?: { omitNotes?: boolean }
): Record<string, unknown> {
  const topicId = sanitizeId(topic.id, `top-${index + 1}`);
  const notes = options?.omitNotes
    ? []
    : (Array.isArray(topic.notes) ? topic.notes : [])
        .slice(0, 60)
        .map((n) => clampString(n, 4000))
        .filter((n) => n.length > 0);

  const out: Record<string, unknown> = {
    id: topicId,
    order: clampNumber(topic.order, 1, 100, index + 1),
    title: clampString(topic.title?.trim(), 240, `Tópico ${index + 1}`),
    targetMinutes: clampNumber(topic.targetMinutes, 1, 240, 5),
    notes,
  };

  if (typeof topic.scriptureReference === 'string' && topic.scriptureReference.trim()) {
    out.scriptureReference = clampString(topic.scriptureReference.trim(), 120);
  }
  if (typeof topic.scriptureText === 'string' && topic.scriptureText.trim()) {
    out.scriptureText = clampString(topic.scriptureText.trim(), 2000);
  }
  if (
    !options?.omitNotes &&
    Array.isArray(topic.supportingScriptures) &&
    topic.supportingScriptures.length > 0
  ) {
    out.supportingScriptures = topic.supportingScriptures
      .slice(0, 25)
      .map(sanitizeSupportingScripture);
  }
  if (topic.slide) {
    out.slide = sanitizeSlide(topic.slide, topicId);
  }
  if (typeof topic.customBackgroundUrl === 'string') {
    const trimmedBg = topic.customBackgroundUrl.trim();
    if (trimmedBg && trimmedBg.length <= 215000) {
      out.customBackgroundUrl = trimmedBg;
    }
  }
  if (typeof topic.fontScale === 'number' && Number.isFinite(topic.fontScale)) {
    out.fontScale = clampSlideFontScale(topic.fontScale);
  }
  const includeLegacySlideFields = !options?.omitNotes || !topic.slide;
  if (includeLegacySlideFields) {
    if (typeof topic.slideHeadline === 'string' && topic.slideHeadline.trim()) {
      out.slideHeadline = clampString(topic.slideHeadline.trim(), 200);
    }
    if (typeof topic.slideSubtitle === 'string' && topic.slideSubtitle.trim()) {
      out.slideSubtitle = clampString(topic.slideSubtitle.trim(), 300);
    }
    if (Array.isArray(topic.slideKeyPoints) && topic.slideKeyPoints.length > 0) {
      out.slideKeyPoints = topic.slideKeyPoints
        .slice(0, 10)
        .map((p) => clampString(p, 300))
        .filter((p) => p.length > 0);
    }
    if (typeof topic.slideVerse === 'string' && topic.slideVerse.trim()) {
      out.slideVerse = clampString(topic.slideVerse.trim(), 120);
    }
    if (topic.slideLayout) {
      out.slideLayout = normalizeSlideLayout(topic.slideLayout);
    }
    if (topic.slideTheme) {
      out.slideTheme = normalizeTopicSlideTheme(topic.slideTheme);
    }
  }
  if (typeof topic.completed === 'boolean') {
    out.completed = topic.completed;
  }

  return out;
}

function sanitizeImportAudit(audit: OutlineImportAudit): Record<string, unknown> {
  const fileFormat =
    audit.fileFormat === 'pdf' ||
    audit.fileFormat === 'docx' ||
    audit.fileFormat === 'doc' ||
    audit.fileFormat === 'txt' ||
    audit.fileFormat === 'pptx'
      ? audit.fileFormat
      : 'docx';

  return {
    fileName: clampString(audit.fileName, 200, 'esboco.docx'),
    fileFormat,
    extractedCharacters: clampNumber(audit.extractedCharacters, 0, 5000000, 0),
    totalBibleVersesDetected: clampNumber(audit.totalBibleVersesDetected, 0, 1000, 0),
    totalBibleVersesPreserved: clampNumber(audit.totalBibleVersesPreserved, 0, 1000, 0),
    reconciledCount: clampNumber(audit.reconciledCount, 0, 1000, 0),
    verses: (Array.isArray(audit.verses) ? audit.verses : [])
      .slice(0, 100)
      .map(sanitizeSupportingScripture),
  };
}

export function sanitizePreachedRecord(raw: unknown): SermonPreachedRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const dateStr = typeof r.date === 'string' ? clampString(r.date.trim(), 30) : '';
  if (!dateStr || dateStr.length < 4) return null;
  const idStr =
    typeof r.id === 'string' && r.id.trim()
      ? clampString(r.id.trim(), 64)
      : `rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const result: SermonPreachedRecord = {
    id: idStr,
    date: dateStr,
  };
  if (typeof r.locationNotes === 'string' && r.locationNotes.trim()) {
    result.locationNotes = clampString(r.locationNotes.trim(), 500);
  }
  if (typeof r.createdAt === 'string' && r.createdAt.trim()) {
    result.createdAt = clampString(r.createdAt.trim(), 50);
  }
  return result;
}

export function sanitizeSermonForFirestore(
  sermon: Sermon,
  ownerId: string,
  timestamps: { createdAt: unknown; updatedAt: unknown },
  forcedSermonId?: string
): Record<string, unknown> {
  const sermonId = forcedSermonId
    ? sanitizeId(forcedSermonId, 'sermon')
    : sanitizeId(sermon.id, 'sermon');
  const today = new Date().toISOString().split('T')[0];

  const sourceTopics =
    Array.isArray(sermon.topics) && sermon.topics.length > 0
      ? sermon.topics.slice(0, 50)
      : [
          {
            id: `top-${Date.now()}`,
            order: 1,
            title: '1. INTRODUÇÃO',
            targetMinutes: 10,
            notes: ['Ponto principal da mensagem.'],
          },
        ];

  const payload: Record<string, unknown> = {
    id: sermonId,
    ownerId: sanitizeId(ownerId, 'user'),
    title: clampString(sermon.title?.trim(), 200, 'Mensagem sem título'),
    theme: clampString(sermon.theme, 400, ''),
    mainPassage: clampString(sermon.mainPassage, 120, ''),
    targetTotalMinutes: clampNumber(sermon.targetTotalMinutes, 1, 600, 35),
    dateCreated: clampString(sermon.createdAt, 40, today),
    dateUpdated: clampString(sermon.updatedAt, 40, today),
    topics: sourceTopics.map((t, i) => sanitizeTopic(t, i)),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  };

  if (typeof sermon.speakerNotes === 'string') {
    payload.speakerNotes = clampString(sermon.speakerNotes, 10000);
  }
  if (Array.isArray(sermon.tags) && sermon.tags.length > 0) {
    const cleanTags = sermon.tags
      .slice(0, 15)
      .map((tag) => clampString(tag, 60))
      .filter((tag) => tag.length > 0);
    if (cleanTags.length > 0) {
      payload.tags = cleanTags;
    }
  }
  if (typeof sermon.folder === 'string' && sermon.folder.trim()) {
    payload.folder = clampString(sermon.folder.trim(), 80);
  }
  if (typeof sermon.subFolder === 'string' && sermon.subFolder.trim()) {
    payload.subFolder = clampString(sermon.subFolder.trim(), 80);
  }
  if (typeof sermon.isFavorite === 'boolean') {
    payload.isFavorite = sermon.isFavorite;
  }
  if (sermon.importAudit) {
    payload.importAudit = sanitizeImportAudit(sermon.importAudit);
  }
  if (sermon.presentationAspect) {
    payload.presentationAspect = normalizeSlideAspectRatio(sermon.presentationAspect);
  }
  if (sermon.presentationBackgroundMode) {
    payload.presentationBackgroundMode = normalizeSlideBackgroundMode(
      sermon.presentationBackgroundMode
    );
  }
  if (sermon.presentationVisualStyle) {
    payload.presentationVisualStyle = normalizeSlideVisualStyle(
      sermon.presentationVisualStyle
    );
  }
  const cleanAudioList = sanitizeSermonAudioTracksList(sermon.audioTracks, sermon.audioTrack);
  const cleanAudio = cleanAudioList[0] ?? sanitizeSermonAudioTrack(sermon.audioTrack);
  if (cleanAudio) {
    payload.audioTrack = cleanAudio;
  }
  if (cleanAudioList.length > 0) {
    payload.audioTracks = cleanAudioList;
  }
  if (Array.isArray(sermon.preachedRecords) && sermon.preachedRecords.length > 0) {
    const cleanRecords = sermon.preachedRecords
      .slice(0, 100)
      .map(sanitizePreachedRecord)
      .filter((r): r is SermonPreachedRecord => r !== null);
    if (cleanRecords.length > 0) {
      payload.preachedRecords = cleanRecords;
    }
  }

  return payload;
}

export function firestoreDocToSermon(data: Record<string, unknown>): Sermon | null {
  if (!data || typeof data.id !== 'string' || typeof data.title !== 'string') {
    return null;
  }

  const today = new Date().toISOString().split('T')[0];
  const rawTopics = Array.isArray(data.topics) ? (data.topics as SermonTopic[]) : [];
  const rawDateUpdated = typeof data.dateUpdated === 'string' ? data.dateUpdated.trim() : '';
  let resolvedUpdatedAt = rawDateUpdated || today;
  if (!rawDateUpdated.includes('T') && isFirestoreTimestampValue(data.updatedAt)) {
    const serverMs =
      typeof (data.updatedAt as { toMillis?: () => number }).toMillis === 'function'
        ? (data.updatedAt as { toMillis: () => number }).toMillis()
        : Number((data.updatedAt as { seconds?: number }).seconds || 0) * 1000;
    if (Number.isFinite(serverMs) && serverMs > 0) {
      const serverIso = new Date(serverMs).toISOString();
      if (!rawDateUpdated || serverIso.slice(0, 10) >= rawDateUpdated.slice(0, 10)) {
        resolvedUpdatedAt = serverIso;
      }
    }
  }

  return {
    id: data.id,
    title: data.title,
    theme: typeof data.theme === 'string' ? data.theme : '',
    mainPassage: typeof data.mainPassage === 'string' ? data.mainPassage : '',
    targetTotalMinutes:
      typeof data.targetTotalMinutes === 'number' ? data.targetTotalMinutes : 35,
    createdAt: typeof data.dateCreated === 'string' ? data.dateCreated : today,
    updatedAt: resolvedUpdatedAt,
    topics: rawTopics.map((t, idx) => {
      const cleanSlide = t.slide
        ? (() => {
            const { customImageUrl: _ignored, ...rest } = t.slide as SermonSlide & {
              customImageUrl?: unknown;
            };
            return {
              ...rest,
              ...(typeof rest.customBackgroundUrl === 'string' && rest.customBackgroundUrl.trim()
                ? { customBackgroundUrl: rest.customBackgroundUrl.trim() }
                : {}),
              ...(typeof rest.fontScale === 'number' && Number.isFinite(rest.fontScale)
                ? { fontScale: clampSlideFontScale(rest.fontScale) }
                : {}),
            };
          })()
        : undefined;
      return {
        ...t,
        id: typeof t.id === 'string' ? t.id : `top-${idx + 1}`,
        order: typeof t.order === 'number' ? t.order : idx + 1,
        title: typeof t.title === 'string' ? t.title : `Tópico ${idx + 1}`,
        targetMinutes: typeof t.targetMinutes === 'number' ? t.targetMinutes : 5,
        notes: Array.isArray(t.notes) ? t.notes : [],
        ...(typeof t.customBackgroundUrl === 'string' && t.customBackgroundUrl.trim()
          ? { customBackgroundUrl: t.customBackgroundUrl.trim() }
          : {}),
        ...(typeof t.fontScale === 'number' && Number.isFinite(t.fontScale)
          ? { fontScale: clampSlideFontScale(t.fontScale) }
          : {}),
        ...(cleanSlide ? { slide: cleanSlide } : {}),
      };
    }),
    speakerNotes: typeof data.speakerNotes === 'string' ? data.speakerNotes : undefined,
    tags: Array.isArray(data.tags) ? (data.tags as string[]) : undefined,
    folder: typeof data.folder === 'string' && data.folder.trim() ? data.folder.trim() : 'Pregação',
    subFolder: typeof data.subFolder === 'string' && data.subFolder.trim() ? data.subFolder.trim() : undefined,
    isFavorite: typeof data.isFavorite === 'boolean' ? data.isFavorite : false,
    importAudit:
      data.importAudit && typeof data.importAudit === 'object'
        ? (data.importAudit as OutlineImportAudit)
        : undefined,
    presentationAspect:
      typeof data.presentationAspect === 'string'
        ? normalizeSlideAspectRatio(data.presentationAspect)
        : undefined,
    presentationBackgroundMode:
      typeof data.presentationBackgroundMode === 'string'
        ? normalizeSlideBackgroundMode(data.presentationBackgroundMode)
        : undefined,
    presentationVisualStyle:
      typeof data.presentationVisualStyle === 'string'
        ? normalizeSlideVisualStyle(data.presentationVisualStyle)
        : undefined,
    ...(() => {
      const tracks = sanitizeSermonAudioTracksList(
        Array.isArray(data.audioTracks)
          ? (data.audioTracks as Sermon['audioTracks'])
          : undefined,
        data.audioTrack as Sermon['audioTrack']
      );
      return {
        audioTrack: tracks[0] ?? sanitizeSermonAudioTrack(data.audioTrack as Sermon['audioTrack']),
        ...(tracks.length > 0 ? { audioTracks: tracks } : {}),
      };
    })(),
    preachedRecords: Array.isArray(data.preachedRecords)
      ? (data.preachedRecords as unknown[])
          .map(sanitizePreachedRecord)
          .filter((r): r is SermonPreachedRecord => r !== null)
      : undefined,
  };
}

export function sanitizeScheduleEventForFirestore(
  event: ScheduleEvent,
  ownerId: string,
  timestamps: { createdAt: unknown; updatedAt: unknown }
): Record<string, unknown> {
  const status =
    event.status === 'scheduled' || event.status === 'completed' || event.status === 'cancelled'
      ? event.status
      : 'scheduled';

  const payload: Record<string, unknown> = {
    id: sanitizeId(event.id, 'ev'),
    ownerId: sanitizeId(ownerId, 'user'),
    title: clampString(event.title?.trim(), 200, 'Culto'),
    churchOrLocation: clampString(event.churchOrLocation, 200, ''),
    date: clampString(event.date, 20, new Date().toISOString().split('T')[0]),
    time: clampString(event.time, 10, '19:30'),
    durationMinutes: clampNumber(event.durationMinutes, 1, 600, 35),
    status,
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  };

  if (typeof event.sermonId === 'string' && event.sermonId.trim()) {
    payload.sermonId = sanitizeId(event.sermonId, 'sermon');
  }
  if (typeof event.notes === 'string' && event.notes.trim()) {
    payload.notes = clampString(event.notes.trim(), 2000);
  }

  return payload;
}

export function firestoreDocToScheduleEvent(
  data: Record<string, unknown>
): ScheduleEvent | null {
  if (!data || typeof data.id !== 'string' || typeof data.title !== 'string') {
    return null;
  }

  const status =
    data.status === 'scheduled' || data.status === 'completed' || data.status === 'cancelled'
      ? data.status
      : 'scheduled';

  return {
    id: data.id,
    title: data.title,
    churchOrLocation: typeof data.churchOrLocation === 'string' ? data.churchOrLocation : '',
    date: typeof data.date === 'string' ? data.date : '',
    time: typeof data.time === 'string' ? data.time : '19:30',
    durationMinutes:
      typeof data.durationMinutes === 'number' ? data.durationMinutes : 35,
    sermonId: typeof data.sermonId === 'string' ? data.sermonId : undefined,
    status,
    notes: typeof data.notes === 'string' ? data.notes : undefined,
  };
}

export function sanitizePreferencesForFirestore(
  prefs: {
    bibleVersion: BibleVersion;
    slideTheme: SlideTheme;
    activeSermonId?: string;
    savedHighlights: HighlightEntry[];
    folders?: string[];
    preachingThemes?: string[];
    quickNotes?: QuickNote[];
    uiTheme?: AppUiTheme;
  },
  ownerId: string,
  timestamps: { createdAt: unknown; updatedAt: unknown }
): Record<string, unknown> {
  const bibleVersion: BibleVersion =
    prefs.bibleVersion === 'NVI' || prefs.bibleVersion === 'ARA' || prefs.bibleVersion === 'NVT'
      ? prefs.bibleVersion
      : 'NVI';

  const slideTheme = normalizeSlideTheme(prefs.slideTheme);

  const payload: Record<string, unknown> = {
    ownerId: sanitizeId(ownerId, 'user'),
    bibleVersion,
    slideTheme,
    savedHighlights: (Array.isArray(prefs.savedHighlights) ? prefs.savedHighlights : [])
      .slice(0, 250)
      .map((h) => ({
        key: clampString(h.key, 80, ''),
        book: clampString(h.book, 60, ''),
        chapter: clampNumber(h.chapter, 1, 200, 1),
        verse: clampNumber(h.verse, 1, 200, 1),
        text: clampString(h.text, 2000, ''),
        version:
          h.version === 'NVI' || h.version === 'ARA' || h.version === 'NVT' ? h.version : 'NVI',
      })),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  };

  if (typeof prefs.activeSermonId === 'string' && prefs.activeSermonId.trim()) {
    payload.activeSermonId = sanitizeId(prefs.activeSermonId, 'sermon');
  }

  if (Array.isArray(prefs.folders)) {
    const cleanFolders = Array.from(
      new Set(
        prefs.folders
          .map((f) => clampString(String(f || '').trim(), 80))
          .filter((f) => f.length > 0)
      )
    ).slice(0, 30);
    payload.folders = cleanFolders.length > 0 ? cleanFolders : ['Pregação'];
  }

  if (Array.isArray(prefs.preachingThemes)) {
    const cleanThemes = Array.from(
      new Set(
        prefs.preachingThemes
          .map((t) => clampString(String(t || '').trim(), 80))
          .filter((t) => t.length > 0)
      )
    ).slice(0, 30);
    payload.preachingThemes =
      cleanThemes.length > 0 ? cleanThemes : ['Oferta', 'Culto', 'Encontro', 'Imersão'];
  }

  if (Array.isArray(prefs.quickNotes)) {
    payload.quickNotes = prefs.quickNotes.slice(0, 100).map((n, idx) => ({
      id: sanitizeId(n?.id, `note-${idx + 1}`),
      title: clampString(n?.title, 160, 'Anotação'),
      content: clampString(n?.content, 4000, ''),
      updatedAt: clampString(n?.updatedAt, 40, new Date().toISOString().split('T')[0]),
    }));
  }

  if (prefs.uiTheme === 'light' || prefs.uiTheme === 'dark') {
    payload.uiTheme = prefs.uiTheme;
  }

  return payload;
}

const FIRESTORE_SAFE_BYTES = 850_000;

export function estimateUtf8Bytes(value: unknown): number {
  const json = JSON.stringify(value) || '';
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(json).length;
  }
  return Buffer.byteLength(json, 'utf8');
}

/**
 * Guarantees every Sermon Firestore payload remains comfortably below Firestore's
 * 1 MiB document limit (even for large imported Word/PDF outlines) without violating
 * security rules.
 */
export function fitSermonPayloadToFirestoreLimit(
  payload: Record<string, unknown>,
  maxBytes = FIRESTORE_SAFE_BYTES
): Record<string, unknown> {
  if (estimateUtf8Bytes(payload) <= maxBytes) return payload;

  const { createdAt, updatedAt, ...serializable } = payload;
  const working: Record<string, unknown> = JSON.parse(JSON.stringify(serializable));
  const restoreTimestamps = (obj: Record<string, unknown>): Record<string, unknown> => ({
    ...obj,
    ...(createdAt !== undefined ? { createdAt } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  });

  // Step 1: Trim importAudit verses list while keeping audit counters intact
  const audit = working.importAudit as Record<string, unknown> | undefined;
  if (audit && Array.isArray(audit.verses) && audit.verses.length > 0) {
    audit.verses = audit.verses.slice(0, 20);
    if (estimateUtf8Bytes(working) <= maxBytes) return restoreTimestamps(working);
    audit.verses = [];
    if (estimateUtf8Bytes(working) <= maxBytes) return restoreTimestamps(working);
  }

  // Step 2: Trim speakerNotes
  if (typeof working.speakerNotes === 'string' && working.speakerNotes.length > 1500) {
    working.speakerNotes = working.speakerNotes.slice(0, 1500);
    if (estimateUtf8Bytes(working) <= maxBytes) return restoreTimestamps(working);
  }

  // Step 3: Proportionally trim verbose notes and supporting scriptures across topics
  if (Array.isArray(working.topics)) {
    for (const rawTopic of working.topics) {
      if (!rawTopic || typeof rawTopic !== 'object') continue;
      const t = rawTopic as Record<string, unknown>;
      if (Array.isArray(t.supportingScriptures) && t.supportingScriptures.length > 5) {
        t.supportingScriptures = t.supportingScriptures.slice(0, 5);
      }
      if (Array.isArray(t.notes)) {
        t.notes = t.notes
          .slice(0, 20)
          .map((n) => (typeof n === 'string' ? n.slice(0, 1200) : ''))
          .filter((n) => n.length > 0);
      }
    }
    if (estimateUtf8Bytes(working) <= maxBytes) return restoreTimestamps(working);

    for (const rawTopic of working.topics) {
      if (!rawTopic || typeof rawTopic !== 'object') continue;
      const t = rawTopic as Record<string, unknown>;
      if (typeof t.scriptureText === 'string' && t.scriptureText.length > 600) {
        t.scriptureText = t.scriptureText.slice(0, 600);
      }
      if (Array.isArray(t.notes)) {
        t.notes = t.notes
          .slice(0, 8)
          .map((n) => (typeof n === 'string' ? n.slice(0, 600) : ''))
          .filter((n) => n.length > 0);
      }
    }
    if (estimateUtf8Bytes(working) <= maxBytes) return restoreTimestamps(working);

    // Step 4: Last-resort fallback — trim duplicate or bulky inline data: backgrounds
    for (const rawTopic of working.topics) {
      if (!rawTopic || typeof rawTopic !== 'object') continue;
      const t = rawTopic as Record<string, unknown>;
      const topicBg = typeof t.customBackgroundUrl === 'string' ? t.customBackgroundUrl : '';
      const slideObj =
        t.slide && typeof t.slide === 'object' ? (t.slide as Record<string, unknown>) : null;
      const slideBg =
        slideObj && typeof slideObj.customBackgroundUrl === 'string'
          ? slideObj.customBackgroundUrl
          : '';
      // Deduplicate identical dataUrl between topic and topic.slide first
      if (slideObj && topicBg && slideBg && topicBg === slideBg && slideBg.startsWith('data:')) {
        delete t.customBackgroundUrl;
        if (estimateUtf8Bytes(working) <= maxBytes) return restoreTimestamps(working);
      }
    }

    for (const rawTopic of working.topics) {
      if (!rawTopic || typeof rawTopic !== 'object') continue;
      const t = rawTopic as Record<string, unknown>;
      if (typeof t.customBackgroundUrl === 'string' && t.customBackgroundUrl.startsWith('data:')) {
        delete t.customBackgroundUrl;
      }
      if (t.slide && typeof t.slide === 'object') {
        const s = t.slide as Record<string, unknown>;
        if (typeof s.customBackgroundUrl === 'string' && s.customBackgroundUrl.startsWith('data:')) {
          delete s.customBackgroundUrl;
        }
      }
      if (estimateUtf8Bytes(working) <= maxBytes) return restoreTimestamps(working);
    }

    // Step 5: Compact supportingScriptures, slide metadata, and importAudit if still oversized
    delete working.importAudit;
    delete working.speakerNotes;
    for (const rawTopic of working.topics) {
      if (!rawTopic || typeof rawTopic !== 'object') continue;
      const t = rawTopic as Record<string, unknown>;
      delete t.supportingScriptures;
      if (typeof t.customBackgroundUrl === 'string' && t.customBackgroundUrl.startsWith('data:')) {
        delete t.customBackgroundUrl;
      }
      if (typeof t.scriptureText === 'string' && t.scriptureText.length > 300) {
        t.scriptureText = t.scriptureText.slice(0, 300);
      }
      if (Array.isArray(t.notes)) {
        t.notes = t.notes
          .slice(0, 4)
          .map((n) => (typeof n === 'string' ? n.slice(0, 280) : ''))
          .filter((n) => n.length > 0);
      }
      if (t.slide && typeof t.slide === 'object') {
        const s = t.slide as Record<string, unknown>;
        if (typeof s.customBackgroundUrl === 'string' && s.customBackgroundUrl.startsWith('data:')) {
          delete s.customBackgroundUrl;
        }
        if (typeof s.scriptureText === 'string' && s.scriptureText.length > 250) {
          s.scriptureText = s.scriptureText.slice(0, 250);
        }
        if (Array.isArray(s.keyPoints)) {
          s.keyPoints = s.keyPoints
            .slice(0, 3)
            .map((p) => (typeof p === 'string' ? p.slice(0, 120) : ''))
            .filter((p) => p.length > 0);
        }
      }
    }
    if (estimateUtf8Bytes(working) <= maxBytes) return restoreTimestamps(working);

    // Step 6: Hard guarantee — aggressively trim notes/slides while preserving >= 1 topic
    for (const rawTopic of working.topics) {
      if (!rawTopic || typeof rawTopic !== 'object') continue;
      const t = rawTopic as Record<string, unknown>;
      t.notes = Array.isArray(t.notes) && typeof t.notes[0] === 'string'
        ? [t.notes[0].slice(0, 120)]
        : [];
      delete t.scriptureText;
      delete t.slide;
      delete t.slideKeyPoints;
      delete t.slideSubtitle;
      if (estimateUtf8Bytes(working) <= maxBytes) return restoreTimestamps(working);
    }

    while (working.topics.length > 1 && estimateUtf8Bytes(working) > maxBytes) {
      working.topics.pop();
    }
  }

  return restoreTimestamps(working);
}

export function isSermonDifferentFromTemplate(
  localSermon: Sermon,
  templateSermon: Sermon | undefined
): boolean {
  if (!templateSermon) return true;
  if (localSermon.title !== templateSermon.title) return true;
  if (localSermon.theme !== templateSermon.theme) return true;
  if (localSermon.mainPassage !== templateSermon.mainPassage) return true;
  if ((localSermon.folder || 'Pregação') !== (templateSermon.folder || 'Pregação')) return true;
  if ((localSermon.subFolder || '') !== (templateSermon.subFolder || '')) return true;
  if (Boolean(localSermon.isFavorite) !== Boolean(templateSermon.isFavorite)) return true;
  const localTracksSig = getSermonAudioTracks(localSermon).map((t) => t.url).join('|');
  const templateTracksSig = getSermonAudioTracks(templateSermon).map((t) => t.url).join('|');
  if (localTracksSig !== templateTracksSig) return true;
  if ((localSermon.preachedRecords?.length || 0) !== (templateSermon.preachedRecords?.length || 0)) return true;
  if (localSermon.updatedAt !== templateSermon.updatedAt) return true;
  if (localSermon.topics.length !== templateSermon.topics.length) return true;
  return localSermon.topics.some((t, idx) => {
    const ref = templateSermon.topics[idx];
    if (!ref) return true;
    return (
      t.title !== ref.title ||
      (t.scriptureReference || '') !== (ref.scriptureReference || '') ||
      (t.notes || []).join('\n') !== (ref.notes || []).join('\n') ||
      (t.slideHeadline || '') !== (ref.slideHeadline || '')
    );
  });
}

/**
 * Selects which local sermons should be uploaded on initial sign-in.
 * - If the cloud account has 0 sermons, uploads all valid local sermons so the user never starts empty.
 * - If the cloud account already has sermons (returning user on phone/tablet/PC), only uploads
 *   custom local drafts that do not exist in cloud AND are not starter template IDs, preventing
 *   duplicate or resurrected starter sermons across devices.
 */
export function selectLocalSermonsToMigrate(
  cloudSermons: Sermon[],
  localSermons: Sermon[],
  defaultSermonIds: Set<string>
): Sermon[] {
  if (!Array.isArray(localSermons) || localSermons.length === 0) return [];
  if (cloudSermons.length === 0) {
    return localSermons;
  }
  const cloudIds = new Set(cloudSermons.map((s) => sanitizeId(s.id, 'sermon')));
  return localSermons.filter((s) => {
    const cleanId = sanitizeId(s.id, 'sermon');
    return !cloudIds.has(cleanId) && !defaultSermonIds.has(s.id);
  });
}

export function parseRevisionDateMs(val: unknown): number {
  if (typeof val !== 'string') return 0;
  const trimmed = val.trim();
  if (!trimmed) return 0;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T00:00:00.000Z`);
    return Number.isFinite(ms) ? ms : 0;
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : 0;
}

export function compareRevisionDates(a?: string, b?: string): number {
  const aStr = String(a || '').trim();
  const bStr = String(b || '').trim();
  if (aStr === bStr) return 0;
  const aMs = parseRevisionDateMs(aStr);
  const bMs = parseRevisionDateMs(bStr);
  if (aMs > 0 && bMs > 0) {
    if (aMs > bMs) return 1;
    if (aMs < bMs) return -1;
    return 0;
  }
  if (aMs > 0 && bMs === 0) return 1;
  if (bMs > 0 && aMs === 0) return -1;
  return aStr > bStr ? 1 : aStr < bStr ? -1 : 0;
}

export function mergePreachedRecords(
  primary?: SermonPreachedRecord[],
  secondary?: SermonPreachedRecord[]
): SermonPreachedRecord[] | undefined {
  const a = Array.isArray(primary) ? primary : [];
  const b = Array.isArray(secondary) ? secondary : [];
  if (a.length === 0 && b.length === 0) return undefined;

  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const out: SermonPreachedRecord[] = [];

  for (const rec of [...a, ...b]) {
    if (!rec || !rec.date) continue;
    const dedupKey = `${rec.date.trim()}|${(rec.locationNotes || '').trim().toLowerCase()}`;
    if (rec.id && seenIds.has(rec.id)) continue;
    if (seenKeys.has(dedupKey)) continue;
    if (rec.id) seenIds.add(rec.id);
    seenKeys.add(dedupKey);
    out.push(rec);
  }

  return out.length > 0 ? out.slice(0, 100) : undefined;
}

function normalizeFingerprintPart(val: string | undefined): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function computeSermonContentSignature(sermon: Sermon): string {
  const topicsSig = (Array.isArray(sermon.topics) ? sermon.topics : [])
    .map((t) =>
      [
        normalizeFingerprintPart(t.title),
        normalizeFingerprintPart(t.scriptureReference),
        (Array.isArray(t.notes) ? t.notes : []).map(normalizeFingerprintPart).join('\n'),
      ].join('::')
    )
    .join('||');
  return [
    normalizeFingerprintPart(sermon.title),
    normalizeFingerprintPart(sermon.mainPassage),
    topicsSig,
  ].join('##');
}

function preserveLocalRichMediaOnSermon(localCandidate: Sermon, targetSermon: Sermon): Sermon {
  const localTopicsById = new Map<string, SermonTopic>();
  localCandidate.topics.forEach((lt) => localTopicsById.set(lt.id, lt));

  let changed = false;
  const mergedTopics = targetSermon.topics.map((ct, idx) => {
    const localMatch = localTopicsById.get(ct.id) || localCandidate.topics[idx];
    if (!localMatch) return ct;

    const localTopicBg =
      typeof localMatch.customBackgroundUrl === 'string' ? localMatch.customBackgroundUrl.trim() : '';
    const cloudTopicBg =
      typeof ct.customBackgroundUrl === 'string' ? ct.customBackgroundUrl.trim() : '';
    const localSlideBg =
      typeof localMatch.slide?.customBackgroundUrl === 'string'
        ? localMatch.slide.customBackgroundUrl.trim()
        : '';
    const cloudSlideBg =
      typeof ct.slide?.customBackgroundUrl === 'string'
        ? ct.slide.customBackgroundUrl.trim()
        : '';

    const shouldKeepLocalTopicBg =
      localTopicBg.startsWith('data:') && (!cloudTopicBg || cloudTopicBg === 'none');
    const shouldKeepLocalSlideBg =
      Boolean(ct.slide) &&
      localSlideBg.startsWith('data:') &&
      (!cloudSlideBg || cloudSlideBg === 'none');

    if (!shouldKeepLocalTopicBg && !shouldKeepLocalSlideBg) {
      return ct;
    }

    changed = true;
    return {
      ...ct,
      ...(shouldKeepLocalTopicBg ? { customBackgroundUrl: localTopicBg } : {}),
      ...(ct.slide && shouldKeepLocalSlideBg
        ? {
            slide: {
              ...ct.slide,
              customBackgroundUrl: localSlideBg,
            },
          }
        : {}),
    };
  });

  const targetTracks = getSermonAudioTracks(targetSermon);
  const localTracks = getSermonAudioTracks(localCandidate);
  const localDriveIdByUrl = new Map<string, string>();
  for (const lt of localTracks) {
    if (lt.url && lt.driveFileId) {
      localDriveIdByUrl.set(lt.url, lt.driveFileId);
    }
  }

  let audioChanged = false;
  let nextTracks = targetTracks;
  if (targetTracks.length === 0 && localTracks.length > 0) {
    nextTracks = localTracks;
    audioChanged = true;
  } else if (targetTracks.length > 0) {
    nextTracks = targetTracks.map((t) => {
      const foundDriveId = !t.driveFileId ? localDriveIdByUrl.get(t.url) : undefined;
      if (foundDriveId) {
        audioChanged = true;
        return { ...t, driveFileId: foundDriveId };
      }
      return t;
    });
  }

  const mergedRecords = mergePreachedRecords(
    targetSermon.preachedRecords,
    localCandidate.preachedRecords
  );
  const recordsChanged =
    (mergedRecords?.length || 0) !== (targetSermon.preachedRecords?.length || 0);

  if (!changed && !audioChanged && !recordsChanged) {
    return targetSermon;
  }

  return {
    ...targetSermon,
    topics: changed ? mergedTopics : targetSermon.topics,
    ...(audioChanged && nextTracks.length > 0
      ? {
          audioTrack: nextTracks[0],
          audioTracks: nextTracks,
        }
      : {}),
    ...(mergedRecords ? { preachedRecords: mergedRecords } : {}),
  };
}

/**
 * Bidirectional sync selector: determines which local sermons must be uploaded to Firestore
 * even after initial migration, without resurrecting sermons deleted on another device.
 */
export function selectUnsyncedLocalSermons(params: {
  cloudSermons: Sermon[];
  localSermons: Sermon[];
  defaultSermons?: Sermon[];
  defaultSermonIds: Set<string>;
  previouslySyncedIds?: Set<string>;
  pendingIds?: Set<string>;
  canMigrateLocalDrafts: boolean;
}): Sermon[] {
  const {
    cloudSermons,
    localSermons,
    defaultSermons = [],
    defaultSermonIds,
    previouslySyncedIds = new Set<string>(),
    pendingIds = new Set<string>(),
    canMigrateLocalDrafts,
  } = params;

  if (!Array.isArray(localSermons) || localSermons.length === 0) return [];

  const cloudById = new Map<string, Sermon>();
  for (const cs of cloudSermons) {
    cloudById.set(sanitizeId(cs.id, 'sermon'), cs);
  }
  const defaultById = new Map<string, Sermon>(defaultSermons.map((d) => [d.id, d]));

  if (cloudById.size === 0) {
    return canMigrateLocalDrafts ? localSermons : [];
  }

  const result: Sermon[] = [];
  for (const localSermon of localSermons) {
    const cleanId = sanitizeId(localSermon.id, 'sermon');
    const cloudMatch = cloudById.get(cleanId);

    if (!cloudMatch) {
      if (!canMigrateLocalDrafts) continue;
      // Do not resurrect sermons that were already synced before and deleted on another device
      if (previouslySyncedIds.has(cleanId)) continue;
      // Skip untouched starter templates when cloud already has sermons
      if (defaultSermonIds.has(localSermon.id)) {
        const template = defaultById.get(localSermon.id);
        if (!isSermonDifferentFromTemplate(localSermon, template)) continue;
      }
      result.push(localSermon);
      continue;
    }

    if (pendingIds.has(cleanId)) {
      result.push(localSermon);
      continue;
    }

    if (compareRevisionDates(localSermon.updatedAt, cloudMatch.updatedAt) > 0) {
      result.push(localSermon);
      continue;
    }

    const mergedRecords = mergePreachedRecords(
      cloudMatch.preachedRecords,
      localSermon.preachedRecords
    );
    if ((mergedRecords?.length || 0) > (cloudMatch.preachedRecords?.length || 0)) {
      result.push({
        ...cloudMatch,
        ...(mergedRecords ? { preachedRecords: mergedRecords } : {}),
      });
    }
  }

  return result;
}

/**
 * Merges incoming Firestore sermons with local state while protecting in-flight edits
 * and preserving local drafts not yet uploaded (instead of wiping them).
 */
export function mergeCloudAndLocalSermons(params: {
  cloudSermons: Sermon[];
  localSermons: Sermon[];
  protectedIds?: Set<string>;
  previouslySyncedIds?: Set<string>;
  defaultSermonIds?: Set<string>;
  fromCache?: boolean;
  allowKeepUnsyncedLocal?: boolean;
}): Sermon[] {
  const {
    cloudSermons,
    localSermons,
    protectedIds = new Set<string>(),
    previouslySyncedIds = new Set<string>(),
    defaultSermonIds = new Set<string>(),
    fromCache = false,
    allowKeepUnsyncedLocal = true,
  } = params;

  const localById = new Map<string, Sermon>();
  for (const ls of localSermons) {
    localById.set(sanitizeId(ls.id, 'sermon'), ls);
  }

  const cloudIdSet = new Set<string>();
  const merged = cloudSermons.map((cs) => {
    const cleanId = sanitizeId(cs.id, 'sermon');
    cloudIdSet.add(cleanId);
    const localCandidate = localById.get(cleanId);
    if (!localCandidate) return cs;

    if (protectedIds.has(cleanId) || protectedIds.has(cs.id)) {
      return preserveLocalRichMediaOnSermon(cs, localCandidate);
    }

    if (compareRevisionDates(localCandidate.updatedAt, cs.updatedAt) > 0) {
      return preserveLocalRichMediaOnSermon(cs, localCandidate);
    }
    return preserveLocalRichMediaOnSermon(localCandidate, cs);
  });

  if (allowKeepUnsyncedLocal) {
    const extras: Sermon[] = [];
    for (const ls of localSermons) {
      const cleanId = sanitizeId(ls.id, 'sermon');
      if (cloudIdSet.has(cleanId)) continue;

      const isExplicitlyProtected = protectedIds.has(cleanId) || protectedIds.has(ls.id);
      if (isExplicitlyProtected) {
        extras.push(ls);
        continue;
      }

      // If this sermon disappeared on the real server snapshot after having been synced earlier,
      // another device deleted it intentionally (only propagate when server actually has active items).
      if (!fromCache && cloudSermons.length > 0 && previouslySyncedIds.has(cleanId)) {
        continue;
      }

      // When cloud already has sermons, don't keep untouched default starter templates as orphans
      if (cloudSermons.length > 0 && defaultSermonIds.has(ls.id)) {
        continue;
      }

      extras.push(ls);
    }

    if (extras.length > 0) {
      return [...extras, ...merged];
    }
  }

  return merged;
}

export interface DisplacedSermonRecord {
  sermon: Sermon;
  reason: 'remote-delete' | 'account-switch';
}

export interface ReconcileAccountSermonsResult {
  sermons: Sermon[];
  sermonsToUpload: Sermon[];
  nextSyncedIds: Set<string>;
  displacedSermons: DisplacedSermonRecord[];
  stats: {
    totalCloud: number;
    addedFromCloud: number;
    uploadedNewFromLocal: number;
    updatedFromCloud: number;
    updatedToCloud: number;
    deduplicatedAligned: number;
    removedByRemoteDelete: number;
  };
}

/**
 * Single-source-of-truth reconciliation for unified account cloud storage across PC, tablet, and phone:
 * - Prevents cross-account leaks when switching Google accounts while preserving displaced drafts in local vault.
 * - Deduplicates identical content sermons with different IDs instead of duplicating them.
 * - Resolves same-day edits deterministically via full ISO timestamp comparison.
 * - Never wipes local custom sermons when cloud returns empty or when nonDestructiveMode is enabled.
 * - Merges non-conflicting metadata such as preachedRecords and local rich media.
 */
export function reconcileAccountSermons(params: {
  cloudSermons: Sermon[];
  localSermons: Sermon[];
  defaultSermons?: Sermon[];
  defaultSermonIds: Set<string>;
  previouslySyncedIds?: Set<string>;
  lastCloudOwnerUid?: string | null;
  currentUid: string;
  fromCache?: boolean;
  protectedIds?: Set<string>;
  pendingDeleteIds?: Set<string>;
  nonDestructiveMode?: boolean;
  preserveCustomLocalOnEmptyCloud?: boolean;
}): ReconcileAccountSermonsResult {
  const {
    cloudSermons,
    localSermons,
    defaultSermons = [],
    defaultSermonIds,
    previouslySyncedIds = new Set<string>(),
    lastCloudOwnerUid,
    currentUid,
    fromCache = false,
    protectedIds = new Set<string>(),
    pendingDeleteIds = new Set<string>(),
    nonDestructiveMode = false,
    preserveCustomLocalOnEmptyCloud = false,
  } = params;

  const canMigrateLocalDrafts = shouldMigrateLocalSermonsForAccount(lastCloudOwnerUid, currentUid);
  const defaultById = new Map<string, Sermon>(defaultSermons.map((d) => [d.id, d]));

  const visibleCloud = cloudSermons.filter((cs) => {
    const cleanId = sanitizeId(cs.id, 'sermon');
    return !pendingDeleteIds.has(cleanId) && !pendingDeleteIds.has(cs.id);
  });

  const stats = {
    totalCloud: visibleCloud.length,
    addedFromCloud: 0,
    uploadedNewFromLocal: 0,
    updatedFromCloud: 0,
    updatedToCloud: 0,
    deduplicatedAligned: 0,
    removedByRemoteDelete: 0,
  };
  const displacedSermons: DisplacedSermonRecord[] = [];

  if (!canMigrateLocalDrafts) {
    const nextSyncedIds = new Set(visibleCloud.map((cs) => sanitizeId(cs.id, 'sermon')));
    const customLocalDrafts = localSermons.filter((ls) => {
      const cleanId = sanitizeId(ls.id, 'sermon');
      if (pendingDeleteIds.has(cleanId) || pendingDeleteIds.has(ls.id)) return false;
      if (defaultSermonIds.has(ls.id)) {
        return isSermonDifferentFromTemplate(ls, defaultById.get(ls.id));
      }
      return true;
    });

    if (visibleCloud.length > 0) {
      for (const ls of customLocalDrafts) {
        const cleanId = sanitizeId(ls.id, 'sermon');
        if (!nextSyncedIds.has(cleanId)) {
          displacedSermons.push({ sermon: ls, reason: 'account-switch' });
        }
      }
      stats.addedFromCloud = visibleCloud.length;
      return {
        sermons: visibleCloud,
        sermonsToUpload: [],
        nextSyncedIds,
        displacedSermons,
        stats,
      };
    }

    if (preserveCustomLocalOnEmptyCloud && customLocalDrafts.length > 0) {
      stats.uploadedNewFromLocal = customLocalDrafts.length;
      return {
        sermons: customLocalDrafts,
        sermonsToUpload: customLocalDrafts,
        nextSyncedIds,
        displacedSermons: [],
        stats,
      };
    }

    for (const ls of customLocalDrafts) {
      displacedSermons.push({ sermon: ls, reason: 'account-switch' });
    }
    const seed = defaultSermons.length > 0 ? defaultSermons : [];
    return {
      sermons: seed,
      sermonsToUpload: seed,
      nextSyncedIds,
      displacedSermons,
      stats,
    };
  }

  const localById = new Map<string, Sermon>();
  for (const ls of localSermons) {
    const cleanId = sanitizeId(ls.id, 'sermon');
    if (pendingDeleteIds.has(cleanId) || pendingDeleteIds.has(ls.id)) continue;
    localById.set(cleanId, ls);
  }

  const cloudById = new Map<string, Sermon>();
  const cloudBySignature = new Map<string, Sermon>();
  for (const cs of visibleCloud) {
    const cleanId = sanitizeId(cs.id, 'sermon');
    cloudById.set(cleanId, cs);
    const sig = computeSermonContentSignature(cs);
    if (sig && !cloudBySignature.has(sig)) {
      cloudBySignature.set(sig, cs);
    }
  }

  const mergedById = new Map<string, Sermon>();
  const uploadMap = new Map<string, Sermon>();

  // Step 1: Process all cloud sermons and reconcile with matching-ID local versions
  for (const cs of visibleCloud) {
    const cleanId = sanitizeId(cs.id, 'sermon');
    const localCandidate = localById.get(cleanId);
    if (!localCandidate) {
      mergedById.set(cleanId, cs);
      stats.addedFromCloud += 1;
      continue;
    }

    if (protectedIds.has(cleanId) || protectedIds.has(cs.id)) {
      const winner = preserveLocalRichMediaOnSermon(cs, localCandidate);
      mergedById.set(cleanId, winner);
      uploadMap.set(cleanId, winner);
      stats.updatedToCloud += 1;
      continue;
    }

    const cmp = compareRevisionDates(localCandidate.updatedAt, cs.updatedAt);
    if (cmp > 0) {
      const winner = preserveLocalRichMediaOnSermon(cs, localCandidate);
      mergedById.set(cleanId, winner);
      uploadMap.set(cleanId, winner);
      stats.updatedToCloud += 1;
    } else {
      const winner = preserveLocalRichMediaOnSermon(localCandidate, cs);
      mergedById.set(cleanId, winner);
      if (cmp < 0) {
        stats.updatedFromCloud += 1;
      }
      if ((winner.preachedRecords?.length || 0) > (cs.preachedRecords?.length || 0)) {
        uploadMap.set(cleanId, winner);
      }
    }
  }

  // Step 2: Process local sermons not matched by ID in cloud
  const extras: Sermon[] = [];
  for (const ls of localSermons) {
    const cleanId = sanitizeId(ls.id, 'sermon');
    if (pendingDeleteIds.has(cleanId) || pendingDeleteIds.has(ls.id)) continue;
    if (cloudById.has(cleanId)) continue;

    const isProtected = protectedIds.has(cleanId) || protectedIds.has(ls.id);
    if (!isProtected) {
      // Never auto-delete local sermons when cloud returned empty, or when nonDestructiveMode is active
      if (
        !nonDestructiveMode &&
        !fromCache &&
        visibleCloud.length > 0 &&
        previouslySyncedIds.has(cleanId)
      ) {
        displacedSermons.push({ sermon: ls, reason: 'remote-delete' });
        stats.removedByRemoteDelete += 1;
        continue;
      }

      if (visibleCloud.length > 0 && defaultSermonIds.has(ls.id)) {
        const tpl = defaultById.get(ls.id);
        if (!isSermonDifferentFromTemplate(ls, tpl)) {
          continue;
        }
      }

      // Check for identical-content duplicate under a different ID (aligns PC & Tablet existing messages)
      const sig = computeSermonContentSignature(ls);
      const canonicalCloud = sig ? cloudBySignature.get(sig) : undefined;
      if (canonicalCloud) {
        const canonicalCleanId = sanitizeId(canonicalCloud.id, 'sermon');
        const currentCanonical = mergedById.get(canonicalCleanId) || canonicalCloud;
        const alignedWinner =
          compareRevisionDates(ls.updatedAt, currentCanonical.updatedAt) > 0
            ? preserveLocalRichMediaOnSermon(currentCanonical, {
                ...ls,
                id: canonicalCloud.id,
              })
            : preserveLocalRichMediaOnSermon(ls, currentCanonical);
        mergedById.set(canonicalCleanId, alignedWinner);
        if (
          compareRevisionDates(ls.updatedAt, currentCanonical.updatedAt) > 0 ||
          (alignedWinner.preachedRecords?.length || 0) >
            (currentCanonical.preachedRecords?.length || 0)
        ) {
          uploadMap.set(canonicalCleanId, alignedWinner);
        }
        stats.deduplicatedAligned += 1;
        continue;
      }
    }

    extras.push(ls);
    if (!fromCache || !previouslySyncedIds.has(cleanId) || isProtected || nonDestructiveMode) {
      uploadMap.set(cleanId, ls);
      stats.uploadedNewFromLocal += 1;
    }
  }

  const combined = [...extras, ...Array.from(mergedById.values())];
  const nextSyncedIds = new Set<string>();
  for (const cs of visibleCloud) {
    nextSyncedIds.add(sanitizeId(cs.id, 'sermon'));
  }

  return {
    sermons: combined,
    sermonsToUpload: Array.from(uploadMap.values()),
    nextSyncedIds,
    displacedSermons,
    stats,
  };
}

/**
 * Prevents leaking sermons cached locally from Account A into Account B when switching
 * Google accounts on a shared device, while always allowing migration from unauthenticated
 * local drafts (`lastCloudOwnerUid` is null/empty) or the same account.
 */
export function extractMutableSermonUpdateFields(
  payload: Record<string, unknown>
): Record<string, unknown> {
  const {
    id: _id,
    ownerId: _ownerId,
    dateCreated: _dateCreated,
    createdAt: _createdAt,
    ...mutable
  } = payload;
  return mutable;
}

export function extractMutablePreferenceUpdateFields(
  payload: Record<string, unknown>
): Record<string, unknown> {
  const { ownerId: _ownerId, createdAt: _createdAt, ...mutable } = payload;
  return mutable;
}

export function extractMutableEventUpdateFields(
  payload: Record<string, unknown>
): Record<string, unknown> {
  const { id: _id, ownerId: _ownerId, createdAt: _createdAt, ...mutable } = payload;
  return mutable;
}

export function extractMutableBackgroundUpdateFields(
  payload: Record<string, unknown>
): Record<string, unknown> {
  const { id: _id, ownerId: _ownerId, createdAt: _createdAt, ...mutable } = payload;
  return mutable;
}

export function shouldMigrateLocalSermonsForAccount(
  lastCloudOwnerUid: string | null | undefined,
  currentUid: string
): boolean {
  if (!currentUid) return false;
  if (!lastCloudOwnerUid) return true;
  return lastCloudOwnerUid === currentUid;
}

/**
 * Safely parses localStorage `ide_app_sermons`, ensuring a non-empty array of valid Sermons
 * with at least one topic per sermon so activeSermon/activeTopic can never crash on corrupted storage.
 */
export function parseStoredSermons(raw: string | null, fallback: Sermon[]): Sermon[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return fallback;
    }
    const valid = parsed
      .filter(
        (s): s is Sermon =>
          Boolean(s && typeof s === 'object' && typeof s.id === 'string' && typeof s.title === 'string')
      )
      .map((s) => ({
        ...s,
        topics:
          Array.isArray(s.topics) && s.topics.length > 0
            ? s.topics
            : [
                {
                  id: `top-${s.id}-1`,
                  order: 1,
                  title: '1. INTRODUÇÃO',
                  targetMinutes: Math.max(5, Number(s.targetTotalMinutes) || 10),
                  notes: ['Ponto principal da mensagem.'],
                },
              ],
        ...(() => {
          const normalizedTracks = getSermonAudioTracks(s);
          return normalizedTracks.length > 0
            ? { audioTrack: normalizedTracks[0], audioTracks: normalizedTracks }
            : { audioTrack: undefined, audioTracks: undefined };
        })(),
        preachedRecords: Array.isArray(s.preachedRecords)
          ? s.preachedRecords
              .map(sanitizePreachedRecord)
              .filter((r): r is SermonPreachedRecord => r !== null)
          : undefined,
      }));
    return valid.length > 0 ? valid : fallback;
  } catch {
    return fallback;
  }
}

export type SermonBackupScope = 'full' | 'single-sermon';

export interface SermonBackupBundle {
  app: 'YESHUA';
  version: 1;
  scope?: SermonBackupScope;
  exportedAt: string;
  sermons: Sermon[];
  folders?: string[];
  preachingThemes?: string[];
  quickNotes?: QuickNote[];
  events?: ScheduleEvent[];
  backgroundAssets?: SlideBackgroundAsset[];
  savedHighlights?: HighlightEntry[];
  preacherName?: string;
  bibleVersion?: BibleVersion;
  slideTheme?: SlideTheme;
}

export function buildSingleSermonBackupFilename(title: string): string {
  const cleanSlug = String(title || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return `YESHUA-Mensagem-${cleanSlug || 'individual'}.json`;
}

export function collectSermonBackgroundUrls(sermon: Sermon): Set<string> {
  const urls = new Set<string>();
  for (const topic of sermon.topics || []) {
    if (typeof topic.customBackgroundUrl === 'string' && topic.customBackgroundUrl.trim()) {
      urls.add(topic.customBackgroundUrl.trim());
    }
    if (
      topic.slide &&
      typeof topic.slide.customBackgroundUrl === 'string' &&
      topic.slide.customBackgroundUrl.trim()
    ) {
      urls.add(topic.slide.customBackgroundUrl.trim());
    }
  }
  return urls;
}

export function buildSingleSermonBackupBundle(input: {
  sermon: Sermon;
  backgroundAssets?: SlideBackgroundAsset[];
  preacherName?: string;
  bibleVersion?: BibleVersion;
  slideTheme?: SlideTheme;
}): SermonBackupBundle {
  const folder = input.sermon.folder?.trim() || '';
  const subFolder = input.sermon.subFolder?.trim() || '';
  const usedUrls = collectSermonBackgroundUrls(input.sermon);
  const matchingBackgrounds = (input.backgroundAssets || []).filter(
    (bg) => typeof bg?.dataUrl === 'string' && usedUrls.has(bg.dataUrl.trim())
  );

  const normalizedSermon: Sermon = {
    ...input.sermon,
    updatedAt: input.sermon.updatedAt || new Date().toISOString(),
  };

  return {
    app: 'YESHUA',
    version: 1,
    scope: 'single-sermon',
    exportedAt: new Date().toISOString(),
    sermons: [normalizedSermon],
    folders: folder ? [folder] : [],
    preachingThemes: folder === 'Pregação' && subFolder ? [subFolder] : [],
    ...(matchingBackgrounds.length > 0 ? { backgroundAssets: matchingBackgrounds } : {}),
    ...(typeof input.preacherName === 'string' && input.preacherName.trim()
      ? { preacherName: input.preacherName.trim() }
      : {}),
    ...(input.bibleVersion ? { bibleVersion: input.bibleVersion } : {}),
    ...(input.slideTheme ? { slideTheme: input.slideTheme } : {}),
  };
}

export function buildSermonBackupBundle(input: {
  sermons: Sermon[];
  folders?: string[];
  preachingThemes?: string[];
  quickNotes?: QuickNote[];
  events?: ScheduleEvent[];
  backgroundAssets?: SlideBackgroundAsset[];
  savedHighlights?: HighlightEntry[];
  preacherName?: string;
  bibleVersion?: BibleVersion;
  slideTheme?: SlideTheme;
}): SermonBackupBundle {
  return {
    app: 'YESHUA',
    version: 1,
    scope: 'full',
    exportedAt: new Date().toISOString(),
    sermons: input.sermons,
    folders: input.folders,
    preachingThemes: input.preachingThemes,
    quickNotes: input.quickNotes,
    ...(Array.isArray(input.events) ? { events: input.events } : {}),
    ...(Array.isArray(input.backgroundAssets)
      ? { backgroundAssets: input.backgroundAssets }
      : {}),
    ...(Array.isArray(input.savedHighlights)
      ? { savedHighlights: input.savedHighlights }
      : {}),
    ...(typeof input.preacherName === 'string' && input.preacherName.trim()
      ? { preacherName: input.preacherName.trim() }
      : {}),
    ...(input.bibleVersion ? { bibleVersion: input.bibleVersion } : {}),
    ...(input.slideTheme ? { slideTheme: input.slideTheme } : {}),
  };
}

export function parseSermonBackupBundle(rawText: string): {
  scope: SermonBackupScope;
  sermons: Sermon[];
  folders: string[];
  preachingThemes: string[];
  quickNotes: QuickNote[];
  events: ScheduleEvent[];
  backgroundAssets: SlideBackgroundAsset[];
  savedHighlights: HighlightEntry[];
  preacherName?: string;
  bibleVersion?: BibleVersion;
  slideTheme?: SlideTheme;
} | null {
  try {
    const parsed = JSON.parse(rawText) as
      | Sermon[]
      | Partial<SermonBackupBundle>
      | Sermon
      | null;
    if (!parsed || typeof parsed !== 'object') return null;

    const isDirectSingleSermon =
      !Array.isArray(parsed) &&
      !('sermons' in parsed) &&
      typeof (parsed as Partial<Sermon>).id === 'string' &&
      typeof (parsed as Partial<Sermon>).title === 'string';

    const rawSermons = Array.isArray(parsed)
      ? parsed
      : isDirectSingleSermon
      ? [parsed as Sermon]
      : Array.isArray((parsed as Partial<SermonBackupBundle>).sermons)
      ? (parsed as Partial<SermonBackupBundle>).sermons!
      : null;
    if (!rawSermons || rawSermons.length === 0) return null;

    const sermons = parseStoredSermons(JSON.stringify(rawSermons), []);
    if (sermons.length === 0) return null;

    const bundleObj: Partial<SermonBackupBundle> =
      Array.isArray(parsed) || isDirectSingleSermon
        ? {}
        : (parsed as Partial<SermonBackupBundle>);
    const scope: SermonBackupScope =
      isDirectSingleSermon || bundleObj.scope === 'single-sermon' ? 'single-sermon' : 'full';
    const folders = Array.isArray(bundleObj.folders)
      ? bundleObj.folders.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      : [];
    const preachingThemes = Array.isArray(bundleObj.preachingThemes)
      ? bundleObj.preachingThemes.filter(
          (t): t is string => typeof t === 'string' && t.trim().length > 0
        )
      : [];
    const quickNotes = Array.isArray(bundleObj.quickNotes)
      ? bundleObj.quickNotes.filter(
          (n): n is QuickNote =>
            Boolean(n && typeof n === 'object' && typeof n.title === 'string')
        )
      : [];
    const events = Array.isArray(bundleObj.events)
      ? bundleObj.events.filter(
          (ev): ev is ScheduleEvent =>
            Boolean(
              ev &&
                typeof ev === 'object' &&
                typeof ev.id === 'string' &&
                typeof ev.title === 'string' &&
                typeof ev.date === 'string'
            )
        )
      : [];
    const backgroundAssets = Array.isArray(bundleObj.backgroundAssets)
      ? bundleObj.backgroundAssets.filter(
          (bg): bg is SlideBackgroundAsset =>
            Boolean(
              bg &&
                typeof bg === 'object' &&
                typeof bg.id === 'string' &&
                typeof bg.name === 'string' &&
                typeof bg.dataUrl === 'string' &&
                bg.dataUrl.length > 0
            )
        )
      : [];
    const savedHighlights = Array.isArray(bundleObj.savedHighlights)
      ? bundleObj.savedHighlights.filter(
          (h): h is HighlightEntry =>
            Boolean(
              h &&
                typeof h === 'object' &&
                typeof h.key === 'string' &&
                typeof h.book === 'string' &&
                typeof h.chapter === 'number' &&
                typeof h.verse === 'number'
            )
        )
      : [];
    const preacherName =
      typeof bundleObj.preacherName === 'string' && bundleObj.preacherName.trim()
        ? bundleObj.preacherName.trim().slice(0, 50)
        : undefined;
    const bibleVersion =
      bundleObj.bibleVersion === 'NVI' ||
      bundleObj.bibleVersion === 'ARA' ||
      bundleObj.bibleVersion === 'NVT'
        ? bundleObj.bibleVersion
        : undefined;
    const slideTheme =
      bundleObj.slideTheme === 'noir' ||
      bundleObj.slideTheme === 'gold' ||
      bundleObj.slideTheme === 'minimal' ||
      bundleObj.slideTheme === 'warm'
        ? bundleObj.slideTheme
        : undefined;

    return {
      scope,
      sermons,
      folders,
      preachingThemes,
      quickNotes,
      events,
      backgroundAssets,
      savedHighlights,
      preacherName,
      bibleVersion,
      slideTheme,
    };
  } catch {
    return null;
  }
}

export function mergeImportedSermonBackup(input: {
  existingSermons: Sermon[];
  incomingSermons: Sermon[];
  scope?: SermonBackupScope;
}): {
  sermons: Sermon[];
  addedCount: number;
  updatedCount: number;
  touchedSermonIds: string[];
} {
  const existingMap = new Map(
    input.existingSermons.map((s) => [sanitizeId(s.id, 'sermon'), s])
  );
  let addedCount = 0;
  let updatedCount = 0;
  const touchedSermonIds: string[] = [];
  const allowSameRevisionOverwrite = input.scope === 'single-sermon';

  for (const incoming of input.incomingSermons) {
    const cleanId = sanitizeId(incoming.id, 'sermon');
    const current = existingMap.get(cleanId);
    if (!current) {
      existingMap.set(cleanId, incoming);
      addedCount += 1;
      touchedSermonIds.push(incoming.id);
      continue;
    }

    const revDiff = compareRevisionDates(incoming.updatedAt, current.updatedAt);
    if (allowSameRevisionOverwrite ? revDiff >= 0 : revDiff > 0) {
      existingMap.set(cleanId, incoming);
      updatedCount += 1;
      touchedSermonIds.push(incoming.id);
    }
  }

  return {
    sermons: Array.from(existingMap.values()),
    addedCount,
    updatedCount,
    touchedSermonIds,
  };
}

const USER_ROOT_ALLOWED_KEYS = new Set(['ownerId', 'displayName', 'createdAt', 'updatedAt']);
const PRIVATE_PROFILE_ALLOWED_KEYS = new Set([
  'ownerId',
  'email',
  'displayName',
  'photoURL',
  'createdAt',
  'updatedAt',
]);
const SERMON_DOC_ALLOWED_KEYS = new Set([
  'id',
  'ownerId',
  'title',
  'theme',
  'mainPassage',
  'targetTotalMinutes',
  'dateCreated',
  'dateUpdated',
  'topics',
  'speakerNotes',
  'tags',
  'folder',
  'subFolder',
  'isFavorite',
  'importAudit',
  'presentationAspect',
  'presentationBackgroundMode',
  'presentationVisualStyle',
  'audioTrack',
  'audioTracks',
  'preachedRecords',
  'createdAt',
  'updatedAt',
]);
const PREFS_DOC_ALLOWED_KEYS = new Set([
  'ownerId',
  'bibleVersion',
  'slideTheme',
  'activeSermonId',
  'savedHighlights',
  'folders',
  'preachingThemes',
  'quickNotes',
  'uiTheme',
  'createdAt',
  'updatedAt',
]);
const EVENT_DOC_ALLOWED_KEYS = new Set([
  'id',
  'ownerId',
  'title',
  'churchOrLocation',
  'date',
  'time',
  'durationMinutes',
  'sermonId',
  'status',
  'notes',
  'createdAt',
  'updatedAt',
]);

const BACKGROUND_DOC_ALLOWED_KEYS = new Set([
  'id',
  'ownerId',
  'name',
  'dataUrl',
  'mimeType',
  'createdAt',
  'updatedAt',
]);

export function sanitizeSlideBackgroundForFirestore(
  asset: SlideBackgroundAsset,
  ownerId: string,
  timestamps: { createdAt: unknown; updatedAt: unknown }
): Record<string, unknown> {
  const nowIso = new Date().toISOString();
  return {
    id: sanitizeId(asset.id, 'bg'),
    ownerId: sanitizeId(ownerId, 'user'),
    name: clampString(asset.name?.trim(), 80, 'Fundo personalizado'),
    dataUrl: clampString(asset.dataUrl?.trim(), 215000, ''),
    mimeType: clampString(asset.mimeType?.trim(), 60, 'image/jpeg'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
    // keep signature compatible if caller checks iso strings locally
    ...(false ? { updatedAtIso: nowIso } : {}),
  };
}

export function firestoreDocToSlideBackground(
  data: Record<string, unknown>
): SlideBackgroundAsset | null {
  if (
    !data ||
    typeof data.id !== 'string' ||
    typeof data.name !== 'string' ||
    typeof data.dataUrl !== 'string' ||
    data.dataUrl.trim().length === 0
  ) {
    return null;
  }

  const createdMs = isFirestoreTimestampValue(data.createdAt)
    ? typeof (data.createdAt as { toMillis?: () => number }).toMillis === 'function'
      ? (data.createdAt as { toMillis: () => number }).toMillis()
      : Number((data.createdAt as { seconds?: number }).seconds || 0) * 1000
    : Date.now();
  const updatedMs = isFirestoreTimestampValue(data.updatedAt)
    ? typeof (data.updatedAt as { toMillis?: () => number }).toMillis === 'function'
      ? (data.updatedAt as { toMillis: () => number }).toMillis()
      : Number((data.updatedAt as { seconds?: number }).seconds || 0) * 1000
    : createdMs;

  return {
    id: data.id,
    name: data.name,
    dataUrl: data.dataUrl,
    mimeType: typeof data.mimeType === 'string' && data.mimeType ? data.mimeType : 'image/jpeg',
    createdAt: new Date(createdMs).toISOString(),
    updatedAt: new Date(updatedMs).toISOString(),
  };
}

export function isLegacyOrInvalidFirestoreBackgroundDoc(
  data: Record<string, unknown> | undefined,
  uid: string,
  bgId: string
): boolean {
  if (!data || typeof data !== 'object') return true;
  if (data.ownerId !== uid || data.id !== bgId) return true;
  if (typeof data.name !== 'string' || data.name.length < 1 || data.name.length > 80) return true;
  if (typeof data.dataUrl !== 'string' || data.dataUrl.length < 1 || data.dataUrl.length > 215000) {
    return true;
  }
  if (!isFirestoreTimestampValue(data.createdAt)) return true;
  return Object.keys(data).some((key) => !BACKGROUND_DOC_ALLOWED_KEYS.has(key));
}

export function isFirestoreTimestampValue(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  const candidate = val as { toMillis?: unknown; seconds?: unknown };
  return typeof candidate.toMillis === 'function' || typeof candidate.seconds === 'number';
}

export function isLegacyOrInvalidUserRootDoc(
  data: Record<string, unknown> | undefined,
  uid: string
): boolean {
  if (!data || typeof data !== 'object') return true;
  if (data.ownerId !== uid) return true;
  if (typeof data.displayName !== 'string' || data.displayName.trim().length === 0) return true;
  if (!isFirestoreTimestampValue(data.createdAt)) return true;
  return Object.keys(data).some((key) => !USER_ROOT_ALLOWED_KEYS.has(key));
}

export function isLegacyOrInvalidPrivateProfileDoc(
  data: Record<string, unknown> | undefined,
  uid: string
): boolean {
  if (!data || typeof data !== 'object') return true;
  if (data.ownerId !== uid) return true;
  if (typeof data.email !== 'string') return true;
  if (typeof data.displayName !== 'string' || data.displayName.trim().length === 0) return true;
  if (!isFirestoreTimestampValue(data.createdAt)) return true;
  return Object.keys(data).some((key) => !PRIVATE_PROFILE_ALLOWED_KEYS.has(key));
}

export function isLegacyOrInvalidFirestoreSermonDoc(
  data: Record<string, unknown> | undefined,
  uid: string,
  sermonId: string
): boolean {
  if (!data || typeof data !== 'object') return true;
  if (data.ownerId !== uid || data.id !== sermonId) return true;
  if (typeof data.dateCreated !== 'string' || data.dateCreated.length > 40) return true;
  if (!isFirestoreTimestampValue(data.createdAt)) return true;
  return Object.keys(data).some((key) => !SERMON_DOC_ALLOWED_KEYS.has(key));
}

export function isLegacyOrInvalidFirestorePrefDoc(
  data: Record<string, unknown> | undefined,
  uid: string
): boolean {
  if (!data || typeof data !== 'object') return true;
  if (data.ownerId !== uid) return true;
  if (!isFirestoreTimestampValue(data.createdAt)) return true;
  return Object.keys(data).some((key) => !PREFS_DOC_ALLOWED_KEYS.has(key));
}

export function isLegacyOrInvalidFirestoreEventDoc(
  data: Record<string, unknown> | undefined,
  uid: string,
  eventId: string
): boolean {
  if (!data || typeof data !== 'object') return true;
  if (data.ownerId !== uid || data.id !== eventId) return true;
  if (!isFirestoreTimestampValue(data.createdAt)) return true;
  return Object.keys(data).some((key) => !EVENT_DOC_ALLOWED_KEYS.has(key));
}

