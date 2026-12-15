import {
  ResolvedSlideVisualStyle,
  SermonSlide,
  SermonTopic,
  SlideAspectRatio,
  SlideBackgroundMode,
  SlideBackgroundPreset,
  SlideLayoutType,
  SlideTheme,
  SlideVisualStyle,
} from '../types';

export function getSlideLayoutLabel(layout: SlideLayoutType): string {
  switch (layout) {
    case 'hero':
      return 'Abertura';
    case 'scripture':
      return 'Palavra';
    case 'appeal':
      return 'Apelo';
    case 'points':
    default:
      return 'Tópicos';
  }
}

export function getVisualStyleLabel(style: SlideVisualStyle): string {
  switch (style) {
    case 'ai':
      return 'A IA decide';
    case 'original':
      return 'Manter PowerPoint anexado 100% original';
    case 'cinematic':
      return 'Cinematográfico';
    case 'airy':
      return 'Claro e arejado';
    case 'dramatic':
      return 'Dramático';
    case 'documentary':
      return 'Documental';
    case 'minimal_editorial':
      return 'Editorial minimalista';
  }
}

export function normalizeSlideAspectRatio(raw: unknown): SlideAspectRatio {
  if (
    raw === '16:9' ||
    raw === '4:3' ||
    raw === '1:1' ||
    raw === '21:9' ||
    raw === '16:10' ||
    raw === '9:16'
  ) {
    return raw;
  }
  return '16:9';
}

export function normalizeSlideBackgroundMode(raw: unknown): SlideBackgroundMode {
  if (raw === 'per-topic' || raw === 'ai-8k') return 'per-topic';
  return 'single';
}

export function normalizeSlideVisualStyle(raw: unknown): SlideVisualStyle {
  if (
    raw === 'ai' ||
    raw === 'original' ||
    raw === 'cinematic' ||
    raw === 'airy' ||
    raw === 'dramatic' ||
    raw === 'documentary' ||
    raw === 'minimal_editorial'
  ) {
    return raw;
  }
  return 'ai';
}

export function normalizeResolvedVisualStyle(
  raw: unknown,
  fallback: ResolvedSlideVisualStyle = 'cinematic'
): ResolvedSlideVisualStyle {
  if (
    raw === 'original' ||
    raw === 'cinematic' ||
    raw === 'airy' ||
    raw === 'dramatic' ||
    raw === 'documentary' ||
    raw === 'minimal_editorial'
  ) {
    return raw;
  }
  return fallback;
}

export function normalizeBackgroundPreset(
  raw: unknown,
  fallback: SlideBackgroundPreset = 'cinematic'
): SlideBackgroundPreset {
  if (
    raw === 'cinematic' ||
    raw === 'airy' ||
    raw === 'dramatic' ||
    raw === 'documentary' ||
    raw === 'minimal' ||
    raw === 'horizon'
  ) {
    return raw;
  }
  return fallback;
}

export function isLightVisualStyle(style?: SlideVisualStyle): boolean {
  return style === 'airy' || style === 'minimal_editorial';
}

export function visualStyleToPrimaryPreset(
  style: ResolvedSlideVisualStyle
): SlideBackgroundPreset {
  switch (style) {
    case 'original':
      return 'minimal';
    case 'airy':
      return 'airy';
    case 'dramatic':
      return 'dramatic';
    case 'documentary':
      return 'documentary';
    case 'minimal_editorial':
      return 'minimal';
    case 'cinematic':
    default:
      return 'cinematic';
  }
}

export function visualStyleToSlideTheme(style: ResolvedSlideVisualStyle): SlideTheme {
  switch (style) {
    case 'original':
      return 'noir';
    case 'airy':
      return 'warm';
    case 'minimal_editorial':
      return 'minimal';
    case 'dramatic':
      return 'gold';
    case 'documentary':
      return 'warm';
    case 'cinematic':
    default:
      return 'noir';
  }
}

const DARK_STYLE_PRESETS: SlideBackgroundPreset[] = [
  'cinematic',
  'horizon',
  'dramatic',
  'documentary',
];

const LIGHT_STYLE_PRESETS: SlideBackgroundPreset[] = ['airy', 'minimal'];

export function pickBackgroundPresetForTopic(
  style: ResolvedSlideVisualStyle,
  backgroundMode: SlideBackgroundMode,
  topicIndex: number
): SlideBackgroundPreset {
  const primary = visualStyleToPrimaryPreset(style);
  if (backgroundMode === 'single') {
    return primary;
  }
  const pool = isLightVisualStyle(style) ? LIGHT_STYLE_PRESETS : DARK_STYLE_PRESETS;
  const startIdx = pool.indexOf(primary);
  const offset = startIdx >= 0 ? startIdx : 0;
  return pool[(offset + topicIndex) % pool.length];
}

export function resolveSlideAspectClass(aspect?: SlideAspectRatio): string {
  switch (aspect) {
    case '4:3':
      return 'aspect-[4/3]';
    case '1:1':
      return 'aspect-square';
    case '21:9':
      return 'aspect-[21/9]';
    case '16:10':
      return 'aspect-[16/10]';
    case '9:16':
      return 'aspect-[9/16]';
    case '16:9':
    default:
      return 'aspect-video';
  }
}

export function resolveTopicSlide(
  topic: SermonTopic,
  topicIndex: number,
  fallbackTheme: SlideTheme = 'noir'
): SermonSlide {
  const embedded = topic.slide;
  const visualStyle = embedded?.visualStyle
    ? normalizeResolvedVisualStyle(embedded.visualStyle)
    : undefined;
  const preserveOriginalVisual = Boolean(
    embedded?.preserveOriginalVisual || visualStyle === 'original'
  );

  const keyPoints = (embedded?.keyPoints ?? topic.slideKeyPoints ?? [])
    .map((p) => String(p || '').trim())
    .filter(Boolean)
    .slice(0, preserveOriginalVisual ? 6 : 3);

  const rawLayout = embedded?.layout || topic.slideLayout;
  const layout: SlideLayoutType =
    rawLayout === 'hero' ||
    rawLayout === 'points' ||
    rawLayout === 'scripture' ||
    rawLayout === 'appeal'
      ? rawLayout
      : keyPoints.length > 0
      ? 'points'
      : 'scripture';

  const embeddedTheme = embedded?.theme;
  const theme: SlideTheme =
    embeddedTheme === 'noir' ||
    embeddedTheme === 'gold' ||
    embeddedTheme === 'minimal' ||
    embeddedTheme === 'warm'
      ? embeddedTheme
      : fallbackTheme;

  const scriptureReference =
    (embedded?.scriptureReference || topic.scriptureReference || '').trim() || undefined;
  const scriptureText =
    (embedded?.scriptureText || topic.scriptureText || topic.slideVerse || '').trim() ||
    undefined;

  const customBackgroundUrl =
    (embedded?.customBackgroundUrl ?? topic.customBackgroundUrl ?? '').trim() || undefined;
  const rawFontScale = embedded?.fontScale ?? topic.fontScale;
  const fontScale =
    typeof rawFontScale === 'number' && Number.isFinite(rawFontScale)
      ? Math.round(Math.min(1.5, Math.max(0.75, rawFontScale)) * 100) / 100
      : undefined;
  const backgroundPreset = preserveOriginalVisual
    ? undefined
    : embedded?.backgroundPreset
    ? normalizeBackgroundPreset(embedded.backgroundPreset)
    : visualStyle
    ? visualStyleToPrimaryPreset(visualStyle)
    : undefined;

  const resolvedHeadline = preserveOriginalVisual
    ? (typeof embedded?.headline === 'string'
        ? embedded.headline
        : topic.slideHeadline ??
          (customBackgroundUrl && customBackgroundUrl !== 'none' ? '' : topic.title)
      ).trim()
    : (embedded?.headline || topic.slideHeadline || topic.title || '').trim();

  return {
    topicId: embedded?.topicId || topic.id,
    layout,
    theme,
    eyebrow: preserveOriginalVisual
      ? (embedded?.eyebrow || '').trim() || undefined
      : (embedded?.eyebrow || '').trim() ||
        `TÓPICO ${String(topic.order || topicIndex + 1).padStart(2, '0')}`,
    headline: resolvedHeadline,
    subtitle: (embedded?.subtitle || topic.slideSubtitle || '').trim() || undefined,
    keyPoints,
    scriptureReference,
    scriptureText,
    footerCallout: preserveOriginalVisual
      ? undefined
      : (embedded?.footerCallout || '').trim() || undefined,
    ...(visualStyle ? { visualStyle } : {}),
    ...(preserveOriginalVisual ? { preserveOriginalVisual: true } : {}),
    ...(backgroundPreset ? { backgroundPreset } : {}),
    ...(customBackgroundUrl ? { customBackgroundUrl } : {}),
    ...(fontScale !== undefined ? { fontScale } : {}),
  };
}

export function mergeSlidesIntoTopics(
  topics: SermonTopic[],
  slides: SermonSlide[]
): SermonTopic[] {
  const byTopicId = new Map<string, SermonSlide>();
  for (const slide of slides) {
    if (slide.topicId) {
      byTopicId.set(slide.topicId, slide);
    }
  }

  return topics.map((topic, index) => {
    const matched = byTopicId.get(topic.id) || slides[index];
    if (!matched) return topic;

    const preservedCustomBg =
      (matched.customBackgroundUrl ?? topic.customBackgroundUrl ?? '').trim() || undefined;
    const preservedFontScale = matched.fontScale ?? topic.fontScale;
    const preserveOriginalVisual = Boolean(
      matched.preserveOriginalVisual ||
        matched.visualStyle === 'original' ||
        topic.slide?.preserveOriginalVisual ||
        topic.slide?.visualStyle === 'original'
    );
    const enrichedSlide: SermonSlide = {
      ...matched,
      ...(preserveOriginalVisual ? { preserveOriginalVisual: true, visualStyle: 'original' } : {}),
      ...(preservedCustomBg ? { customBackgroundUrl: preservedCustomBg } : {}),
      ...(preservedFontScale !== undefined ? { fontScale: preservedFontScale } : {}),
    };

    return {
      ...topic,
      slide: enrichedSlide,
      slideHeadline: enrichedSlide.headline,
      slideSubtitle: enrichedSlide.subtitle,
      slideKeyPoints: enrichedSlide.keyPoints,
      slideVerse: enrichedSlide.scriptureReference || topic.slideVerse,
      slideLayout: enrichedSlide.layout,
      ...(preservedCustomBg ? { customBackgroundUrl: preservedCustomBg } : {}),
      ...(preservedFontScale !== undefined ? { fontScale: preservedFontScale } : {}),
      scriptureReference: topic.scriptureReference || enrichedSlide.scriptureReference,
      scriptureText: topic.scriptureText || enrichedSlide.scriptureText,
    };
  });
}

export function isUploadedDeckSermon(
  sourceMode: 'active-sermon' | 'new-idea' | 'photos' | 'dual-pdf',
  activeSermonTags?: string[]
): boolean {
  if (sourceMode === 'dual-pdf') return true;
  if (sourceMode === 'active-sermon' && Array.isArray(activeSermonTags)) {
    return (
      activeSermonTags.includes('PowerPoint + Word') ||
      activeSermonTags.includes('PDF Imagens + Mensagem') ||
      activeSermonTags.includes('PowerPoint Original')
    );
  }
  return false;
}

export function resolveWizardPresentationConfig(params: {
  isUploadedDeck: boolean;
  visualStyle: SlideVisualStyle;
  backgroundMode: SlideBackgroundMode;
}): {
  allowAiVisualStyleChoice: boolean;
  allowBackgroundModeChoice: boolean;
  allowAiSlideRegeneration: boolean;
  preserveOriginalVisual: boolean;
  visualStyle: SlideVisualStyle;
  backgroundMode: SlideBackgroundMode;
} {
  if (params.isUploadedDeck) {
    const resolvedStyle: SlideVisualStyle =
      params.visualStyle === 'ai' ? 'original' : params.visualStyle;
    return {
      allowAiVisualStyleChoice: false,
      allowBackgroundModeChoice: false,
      allowAiSlideRegeneration: false,
      preserveOriginalVisual: resolvedStyle === 'original',
      visualStyle: resolvedStyle,
      backgroundMode: 'single',
    };
  }
  const safeStyle: SlideVisualStyle =
    params.visualStyle === 'original' ? 'ai' : params.visualStyle;
  return {
    allowAiVisualStyleChoice: true,
    allowBackgroundModeChoice: true,
    allowAiSlideRegeneration: true,
    preserveOriginalVisual: false,
    visualStyle: safeStyle,
    backgroundMode: params.backgroundMode,
  };
}

export function resolveImportCreationPolicy(
  importMode: 'direct-pptx' | 'single' | 'dual-pdf'
): {
  showAiCreationChoice: boolean;
  defaultCreationPath: 'ai' | 'manual';
  forcedCreationPath: 'manual' | null;
} {
  if (importMode === 'dual-pdf' || importMode === 'direct-pptx') {
    return {
      showAiCreationChoice: false,
      defaultCreationPath: 'manual',
      forcedCreationPath: 'manual',
    };
  }
  return {
    showAiCreationChoice: true,
    defaultCreationPath: 'ai',
    forcedCreationPath: null,
  };
}

/**
 * Shifts the primary scripture passage from one sermon topic to the previous or next topic.
 * If target has no primary scripture, it becomes the primary passage.
 * If target already has a primary scripture, it is appended to supportingScriptures.
 * In the source topic, if there are supporting scriptures, the first one is promoted to primary.
 */
export function shiftTopicPrimaryScripture(
  topics: SermonTopic[],
  topicId: string,
  direction: 'prev' | 'next'
): SermonTopic[] {
  const cloned: SermonTopic[] = topics.map((t) => ({
    ...t,
    notes: [...(t.notes || [])],
    supportingScriptures: t.supportingScriptures ? [...t.supportingScriptures] : undefined,
    slide: t.slide ? { ...t.slide } : undefined,
  }));
  const currIdx = cloned.findIndex((t) => t.id === topicId);
  if (currIdx === -1) return topics;
  const targetIdx = direction === 'prev' ? currIdx - 1 : currIdx + 1;
  if (targetIdx < 0 || targetIdx >= cloned.length) return topics;

  const curr = cloned[currIdx];
  const target = cloned[targetIdx];
  const refToMove = curr.scriptureReference;
  const textToMove = curr.scriptureText;
  if (!refToMove) return topics;

  // Move to target
  if (!target.scriptureReference) {
    target.scriptureReference = refToMove;
    target.scriptureText = textToMove;
    target.slideVerse = refToMove;
    if (target.slide) {
      target.slide.scriptureReference = refToMove;
      target.slide.scriptureText = textToMove;
    }
  } else {
    target.supportingScriptures = [
      ...(target.supportingScriptures || []),
      { reference: refToMove, text: textToMove || '' },
    ];
  }

  // Update source
  if (curr.supportingScriptures && curr.supportingScriptures.length > 0) {
    const [promoted, ...rest] = curr.supportingScriptures;
    curr.scriptureReference = promoted.reference;
    curr.scriptureText = promoted.text;
    curr.slideVerse = promoted.reference;
    curr.supportingScriptures = rest.length > 0 ? rest : undefined;
    if (curr.slide) {
      curr.slide.scriptureReference = promoted.reference;
      curr.slide.scriptureText = promoted.text;
    }
  } else {
    curr.scriptureReference = undefined;
    curr.scriptureText = undefined;
    curr.slideVerse = undefined;
    if (curr.slide) {
      curr.slide.scriptureReference = undefined;
      curr.slide.scriptureText = undefined;
    }
  }

  return cloned;
}

/**
 * Shifts a supporting scripture from one sermon topic to the previous or next topic.
 */
export function shiftTopicSupportingScripture(
  topics: SermonTopic[],
  topicId: string,
  supIndex: number,
  direction: 'prev' | 'next'
): SermonTopic[] {
  const cloned: SermonTopic[] = topics.map((t) => ({
    ...t,
    notes: [...(t.notes || [])],
    supportingScriptures: t.supportingScriptures ? [...t.supportingScriptures] : undefined,
    slide: t.slide ? { ...t.slide } : undefined,
  }));
  const currIdx = cloned.findIndex((t) => t.id === topicId);
  if (currIdx === -1) return topics;
  const targetIdx = direction === 'prev' ? currIdx - 1 : currIdx + 1;
  if (targetIdx < 0 || targetIdx >= cloned.length) return topics;

  const curr = cloned[currIdx];
  const target = cloned[targetIdx];
  const sups = [...(curr.supportingScriptures || [])];
  const [movedSup] = sups.splice(supIndex, 1);
  if (!movedSup) return topics;

  curr.supportingScriptures = sups.length > 0 ? sups : undefined;

  if (!target.scriptureReference) {
    target.scriptureReference = movedSup.reference;
    target.scriptureText = movedSup.text;
    target.slideVerse = movedSup.reference;
    if (target.slide) {
      target.slide.scriptureReference = movedSup.reference;
      target.slide.scriptureText = movedSup.text;
    }
  } else {
    target.supportingScriptures = [
      ...(target.supportingScriptures || []),
      movedSup,
    ];
  }

  return cloned;
}

/**
 * Shifts an outline note line from one sermon topic to the previous or next topic.
 */
export function shiftTopicNoteLine(
  topics: SermonTopic[],
  topicId: string,
  noteIndex: number,
  direction: 'prev' | 'next'
): SermonTopic[] {
  const cloned: SermonTopic[] = topics.map((t) => ({
    ...t,
    notes: [...(t.notes || [])],
  }));
  const currIdx = cloned.findIndex((t) => t.id === topicId);
  if (currIdx === -1) return topics;
  const targetIdx = direction === 'prev' ? currIdx - 1 : currIdx + 1;
  if (targetIdx < 0 || targetIdx >= cloned.length) return topics;

  const curr = cloned[currIdx];
  const target = cloned[targetIdx];
  const notes = [...(curr.notes || [])];
  const [moved] = notes.splice(noteIndex, 1);
  if (!moved) return topics;

  curr.notes = notes;
  target.notes = [...(target.notes || []), moved];
  return cloned;
}
