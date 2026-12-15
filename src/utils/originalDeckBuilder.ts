import {
  BibleVersion,
  Sermon,
  SermonSlide,
  SermonTopic,
} from '../types';

export interface ExtractedOriginalSlide {
  slideNumber: number;
  title: string;
  subtitle?: string;
  bodyLines: string[];
  notesText: string;
  imageDataUrl?: string;
  isFullImageSlide?: boolean;
  backgroundHex?: string;
}

const SCRIPTURE_REGEX =
  /\b(?:1\s*Cr[oô]nicas|2\s*Cr[oô]nicas|1\s*Cor[ií]ntios|2\s*Cor[ií]ntios|1\s*Tessalonicenses|2\s*Tessalonicenses|1\s*Tim[oó]teo|2\s*Tim[oó]teo|1\s*Pedro|2\s*Pedro|1\s*Jo[aã]o|2\s*Jo[aã]o|3\s*Jo[aã]o|1\s*Samuel|2\s*Samuel|1\s*Reis|2\s*Reis|G[eê]nesis|[EÊ]xodo|Lev[ií]tico|N[uú]meros|Deuteron[oô]mio|Josu[eé]|Ju[ií]zes|Rute|Esdras|Neemias|Ester|J[oó]|Salmos?|Prov[eé]rbios|Eclesiastes|Cantares|Isa[ií]as|Jeremias|Lamenta[cç][oõ]es|Ezequiel|Daniel|Os[eé]ias|Joel|Am[oó]s|Obadias|Jonas|Miqu[eé]ias|Naum|Habacuque|Sofonias|Ageu|Zacarias|Malaquias|Mateus|Marcos|Lucas|Jo[aã]o|Atos|Romanos|G[aá]latas|Ef[eé]sios|Filipenses|Colossenses|Tito|Filemom|Hebreus|Tiago|Judas|Apocalipse)\s+\d{1,3}(?::\d{1,3}(?:[-–]\d{1,3})?)?/i;

function cleanDeckFileTitle(fileName: string): string {
  const withoutExt = String(fileName || '')
    .replace(/\.(pptx|ppt|pdf)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return withoutExt || 'Apresentação PowerPoint';
}

function splitSpeakerNotes(notesText: string): string[] {
  return String(notesText || '')
    .split(/\r?\n+/)
    .map((line) => line.replace(/^[-*•\u2022]\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 60);
}

function detectFirstScripture(text: string): string | undefined {
  const match = String(text || '').match(SCRIPTURE_REGEX);
  return match ? match[0].trim() : undefined;
}

export function buildSermonFromOriginalDeck(params: {
  fileName: string;
  fileKind: 'pptx' | 'pdf';
  slides: ExtractedOriginalSlide[];
  customTitle?: string;
  bibleVersion?: BibleVersion;
  targetTotalMinutes?: number;
  nowMs?: number;
}): Sermon {
  const safeSlides =
    Array.isArray(params.slides) && params.slides.length > 0
      ? params.slides.slice(0, 50)
      : [
          {
            slideNumber: 1,
            title: cleanDeckFileTitle(params.fileName),
            bodyLines: [],
            notesText: '',
          },
        ];

  const nowMs = params.nowMs ?? Date.now();
  const today = new Date(nowMs).toISOString().split('T')[0];
  const totalMinutes = Math.max(5, Math.min(240, Math.round(params.targetTotalMinutes || 35)));
  const perSlideMinutes = Math.max(1, Math.round(totalMinutes / safeSlides.length));
  const title = (params.customTitle || '').trim() || cleanDeckFileTitle(params.fileName);

  const detectedVerses = new Set<string>();
  const topics: SermonTopic[] = safeSlides.map((slide, index) => {
    const slideNum = slide.slideNumber || index + 1;
    const topicId = `pptx-orig-${nowMs}-${slideNum}`;
    const hasVisualImage = Boolean(slide.imageDataUrl && slide.imageDataUrl !== 'none');
    const isFullImage = Boolean(slide.isFullImageSlide && hasVisualImage);
    const customBackgroundUrl = hasVisualImage ? slide.imageDataUrl! : 'none';

    const combinedText = [slide.title, ...slide.bodyLines, slide.notesText].filter(Boolean).join('\n');
    const detectedRef = detectFirstScripture(combinedText);
    if (detectedRef) {
      detectedVerses.add(detectedRef);
    }

    const topicTitle =
      (slide.title || '').trim() ||
      (slide.bodyLines[0] || '').trim().slice(0, 90) ||
      `Slide ${slideNum}`;

    const pulpitNotes = splitSpeakerNotes(slide.notesText);
    const headline = isFullImage ? '' : (slide.title || '').trim();
    const keyPoints = isFullImage
      ? []
      : slide.bodyLines
          .map((line) => line.trim())
          .filter((line) => line.length > 0 && line !== headline)
          .slice(0, 6);

    const sermonSlide: SermonSlide = {
      topicId,
      layout: isFullImage ? 'hero' : keyPoints.length > 0 ? 'points' : 'hero',
      theme: 'noir',
      headline,
      ...(slide.subtitle ? { subtitle: slide.subtitle.trim().slice(0, 300) } : {}),
      keyPoints,
      ...(detectedRef ? { scriptureReference: detectedRef } : {}),
      visualStyle: 'original',
      preserveOriginalVisual: true,
      customBackgroundUrl,
    };

    return {
      id: topicId,
      order: index + 1,
      title: topicTitle.slice(0, 200),
      targetMinutes: perSlideMinutes,
      notes: pulpitNotes,
      ...(detectedRef ? { scriptureReference: detectedRef } : {}),
      slide: sermonSlide,
      slideHeadline: sermonSlide.headline,
      ...(sermonSlide.subtitle ? { slideSubtitle: sermonSlide.subtitle } : {}),
      slideKeyPoints: sermonSlide.keyPoints,
      ...(detectedRef ? { slideVerse: detectedRef } : {}),
      slideLayout: sermonSlide.layout,
      customBackgroundUrl,
    };
  });

  const mainPassage = Array.from(detectedVerses)[0] || '';
  const rawJoinedChars = safeSlides.reduce(
    (sum, s) => sum + s.title.length + s.bodyLines.join('').length + s.notesText.length,
    0
  );

  return {
    id: `sermon-orig-${nowMs}`,
    title: title.slice(0, 200),
    theme: 'PowerPoint original preservado (sem alterações por IA)',
    mainPassage,
    targetTotalMinutes: totalMinutes,
    createdAt: today,
    updatedAt: today,
    tags: ['PowerPoint Original'],
    folder: 'Pregação',
    presentationAspect: '16:9',
    presentationBackgroundMode: 'single',
    presentationVisualStyle: 'original',
    topics,
    importAudit: {
      fileName: params.fileName.slice(0, 200),
      fileFormat: params.fileKind === 'pptx' ? 'pptx' : 'pdf',
      extractedCharacters: rawJoinedChars,
      totalBibleVersesDetected: detectedVerses.size,
      totalBibleVersesPreserved: detectedVerses.size,
      reconciledCount: 0,
      verses: Array.from(detectedVerses).map((reference) => ({
        reference,
        text: '',
      })),
    },
  };
}

export function applyOriginalDeckToSermon(
  sermon: Sermon,
  originalSlides: ExtractedOriginalSlide[],
  options: { preserveVisual: boolean }
): Sermon {
  if (!options.preserveVisual || !Array.isArray(originalSlides) || originalSlides.length === 0) {
    return sermon;
  }

  const aiTopics = Array.isArray(sermon.topics) ? sermon.topics : [];
  const alignedCount = originalSlides.length;

  const lockedTopics: SermonTopic[] = originalSlides.slice(0, 50).map((orig, index) => {
    const matched = aiTopics[index];
    const topicId = matched?.id || `orig-slide-${index + 1}`;
    const hasImage = Boolean(orig.imageDataUrl && orig.imageDataUrl !== 'none');
    const isFullImage = Boolean(orig.isFullImageSlide && hasImage);
    const customBackgroundUrl = hasImage ? orig.imageDataUrl! : 'none';

    const headline = isFullImage ? '' : (orig.title || '').trim();
    const keyPoints = isFullImage
      ? []
      : orig.bodyLines
          .map((line) => line.trim())
          .filter((line) => line.length > 0 && line !== headline)
          .slice(0, 6);

    const scriptureReference =
      matched?.scriptureReference || matched?.slide?.scriptureReference || undefined;
    const scriptureText =
      matched?.scriptureText || matched?.slide?.scriptureText || undefined;

    const lockedSlide: SermonSlide = {
      topicId,
      layout: isFullImage ? 'hero' : keyPoints.length > 0 ? 'points' : 'hero',
      theme: 'noir',
      headline,
      ...(orig.subtitle ? { subtitle: orig.subtitle.trim().slice(0, 300) } : {}),
      keyPoints,
      ...(scriptureReference ? { scriptureReference } : {}),
      ...(scriptureText ? { scriptureText } : {}),
      visualStyle: 'original',
      preserveOriginalVisual: true,
      customBackgroundUrl,
    };

    const pulpitTitle =
      (orig.title || '').trim() ||
      (matched?.title || '').trim() ||
      `Slide ${orig.slideNumber || index + 1}`;

    const fallbackNotes = splitSpeakerNotes(orig.notesText);
    const notes =
      matched && Array.isArray(matched.notes) && matched.notes.length > 0
        ? matched.notes
        : fallbackNotes;

    return {
      ...(matched || {
        id: topicId,
        targetMinutes: Math.max(1, Math.round((sermon.targetTotalMinutes || 35) / alignedCount)),
      }),
      id: topicId,
      order: index + 1,
      title: pulpitTitle.slice(0, 200),
      notes,
      ...(scriptureReference ? { scriptureReference } : {}),
      ...(scriptureText ? { scriptureText } : {}),
      slide: lockedSlide,
      slideHeadline: lockedSlide.headline,
      ...(lockedSlide.subtitle ? { slideSubtitle: lockedSlide.subtitle } : {}),
      slideKeyPoints: lockedSlide.keyPoints,
      ...(scriptureReference ? { slideVerse: scriptureReference } : {}),
      slideLayout: lockedSlide.layout,
      customBackgroundUrl,
    };
  });

  return {
    ...sermon,
    presentationVisualStyle: 'original',
    presentationBackgroundMode: 'single',
    topics: lockedTopics,
  };
}
