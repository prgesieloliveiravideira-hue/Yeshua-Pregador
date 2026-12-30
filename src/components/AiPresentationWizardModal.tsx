import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileImage,
  FileText,
  FileUp,
  Layers,
  Loader2,
  Monitor,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Tv,
  Wand2,
  X,
} from 'lucide-react';
import { apiUrl } from '../utils/apiConfig';
import {
  BibleVersion,
  OutlineImportAudit,
  ResolvedSlideVisualStyle,
  Sermon,
  SermonSlide,
  SermonTopic,
  SlideAspectPreset,
  SlideAspectRatio,
  SlideBackgroundMode,
  SlideBackgroundPreset,
  SlideLayoutType,
  SlideTheme,
  SlideVisualStyle,
} from '../types';
import { SlideCanvas } from './SlideCanvas';
import { useBackButtonHandler } from '../utils/backNavigationRegistry';
import {
  SLIDE_BACKGROUND_ASSETS,
  SLIDE_BACKGROUND_LABELS,
} from '../utils/slideArt';
import {
  getSlideLayoutLabel,
  getVisualStyleLabel,
  isUploadedDeckSermon,
  mergeSlidesIntoTopics,
  pickBackgroundPresetForTopic,
  resolveWizardPresentationConfig,
  visualStyleToSlideTheme,
} from '../utils/slideUtils';
import { stripFormattingMarkers } from '../utils/sermonFormatting';
import {
  formatPdfBytes,
  LoadedPdfFile,
  postDualPdfCrossReference,
  readAndValidateOutlineMessageFile,
  readAndValidateSlidesDeckFile,
} from '../utils/dualPdfUpload';
import { auth } from '../firebase';
import { uploadFileToVercelBlob } from '../utils/firebaseStorageSync';
import { formatReadableError } from '../utils/errorFormat';

export type WizardStartMode = 'active-sermon' | 'new-idea' | 'photos' | 'dual-pdf';

interface AiPresentationWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeSermon: Sermon | null;
  defaultSource?: WizardStartMode;
  initialStep?: 1 | 2;
  defaultBibleVersion?: BibleVersion;
  defaultSlideTheme?: SlideTheme;
  onApplyToActiveSermon: (updatedSermon: Sermon, openProjectionAfter?: boolean) => void;
  onCreateNewSermonFromPresentation: (
    newSermon: Sermon,
    openProjectionAfter?: boolean
  ) => void;
}

const STEP_LABELS = [
  'Passo 1 de 4 — Conteúdo',
  'Passo 2 de 4 — Formato',
  'Passo 3 de 4 — Esboço',
  'Passo 4 de 4 — Prévia e Slides',
] as const;

const ASPECT_OPTIONS: Array<{
  id: SlideAspectPreset;
  ratio?: SlideAspectRatio;
  title: string;
  subtitle: string;
  icon: 'wide' | 'classic' | 'square' | 'custom';
}> = [
  {
    id: '16:9',
    ratio: '16:9',
    title: 'Widescreen 16:9',
    subtitle: 'Datashow, TV, projetor',
    icon: 'wide',
  },
  {
    id: '4:3',
    ratio: '4:3',
    title: 'Padrão 4:3',
    subtitle: 'Projetores antigos',
    icon: 'classic',
  },
  {
    id: '1:1',
    ratio: '1:1',
    title: 'Quadrado 1:1',
    subtitle: 'TV quadrada, redes sociais',
    icon: 'square',
  },
  {
    id: 'custom',
    title: 'Personalizado',
    subtitle: 'Telas ultrawide ou proporções especiais',
    icon: 'custom',
  },
];

const CUSTOM_RATIO_OPTIONS: Array<{ value: SlideAspectRatio; label: string }> = [
  { value: '21:9', label: 'Ultrawide 21:9 (Painel LED)' },
  { value: '16:10', label: 'Widescreen 16:10 (Notebook/Projetor)' },
  { value: '9:16', label: 'Vertical 9:16 (Reels / Stories)' },
];

const BACKGROUND_MODE_OPTIONS: Array<{
  id: SlideBackgroundMode;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'single',
    title: 'Fundo único',
    subtitle: 'A mesma imagem em todos os slides',
  },
  {
    id: 'per-topic',
    title: 'Fundos diferentes',
    subtitle: 'Uma imagem por slide, conforme cada tópico',
  },
];

const VISUAL_STYLE_OPTIONS: Array<{
  id: SlideVisualStyle;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'original',
    title: 'Manter PowerPoint anexado 100% original',
    subtitle: 'Mantém os slides do arquivo anexado sem alterar nada; a IA lê cada slide em ordem e distribui o Word',
  },
  {
    id: 'ai',
    title: 'A IA decide',
    subtitle: 'Ela escolhe o estilo que combina com a mensagem',
  },
  {
    id: 'cinematic',
    title: 'Cinematográfico',
    subtitle: 'Luz dramática, profundidade, ar de cinema',
  },
  {
    id: 'airy',
    title: 'Claro e arejado',
    subtitle: 'Luz natural suave, tons claros, respiro',
  },
  {
    id: 'dramatic',
    title: 'Dramático',
    subtitle: 'Contraste forte, sombras profundas',
  },
  {
    id: 'documentary',
    title: 'Documental',
    subtitle: 'Realismo, textura, sensação de lugar real',
  },
  {
    id: 'minimal_editorial',
    title: 'Editorial minimalista',
    subtitle: 'Limpo, poucos elementos, muito espaço vazio',
  },
];

const QUICK_INSPIRATIONS = [
  { idea: 'Superando a ansiedade com gratidão', passage: 'Filipenses 4:6-7' },
  { idea: 'O amor incondicional do Pai', passage: 'Lucas 15:11-32' },
  { idea: 'A renovação das forças na espera', passage: 'Isaías 40:29-31' },
  { idea: 'A videira verdadeira e os frutos', passage: 'João 15:1-8' },
];

function buildSmartLocalOutline(
  idea: string,
  passage: string,
  targetMinutes: number,
  bibleVersion: BibleVersion
): {
  title: string;
  theme: string;
  mainPassage: string;
  topics: SermonTopic[];
} {
  const cleanTitle = idea.trim()
    ? idea.trim().charAt(0).toUpperCase() + idea.trim().slice(1)
    : 'A Esperança que Sustenta o Coração';
  const basePassage = passage.trim() || 'Romanos 12:1-2';
  const slot = Math.max(4, Math.floor(targetMinutes / 4));
  const stamp = Date.now();

  return {
    title: cleanTitle,
    theme: `Direção bíblica (${bibleVersion}) para viver o propósito de Deus em ${cleanTitle.toLowerCase()}`,
    mainPassage: basePassage,
    topics: [
      {
        id: `top-ai-${stamp}-1`,
        order: 1,
        title: '1. O CHAMADO E A PROMESSA CENTRAL',
        scriptureReference: basePassage,
        scriptureText:
          'Entregue o seu caminho ao Senhor; confie nele, e ele agirá.',
        targetMinutes: slot,
        notes: [
          `Ao iniciarmos sobre ==${cleanTitle.toLowerCase()}==, reconhecemos que a Palavra traz clareza onde antes havia inquietação.`,
          '__Quando entregamos a direção ao Senhor, o medo dá lugar à firmeza espiritual.__',
        ],
        slideLayout: 'hero',
      },
      {
        id: `top-ai-${stamp}-2`,
        order: 2,
        title: '2. FUNDAMENTOS NA PALAVRA DE DEUS',
        scriptureReference: 'Isaías 41:10',
        scriptureText:
          'Por isso não tema, pois estou com você; não tenha medo, pois sou o seu Deus.',
        targetMinutes: slot + 2,
        notes: [
          'Nossa confiança não se apoia em força humana, mas na presença fiel de Deus que sustenta cada passo.',
          '__A promessa divina permanece firme em todas as estações.__',
        ],
        slideLayout: 'points',
      },
      {
        id: `top-ai-${stamp}-3`,
        order: 3,
        title: '3. FÉ QUE SE TRANSFORMA EM PRÁTICA',
        scriptureReference: 'Tiago 1:22',
        scriptureText:
          'Sejam praticantes da palavra, e não apenas ouvintes, enganando a vocês mesmos.',
        targetMinutes: slot + 2,
        notes: [
          'A fé bíblica ganha corpo em escolhas diárias de oração, perdão e serviço fiel.',
          '__Pequenos passos de obediência revelam grande fidelidade.__',
        ],
        slideLayout: 'scripture',
      },
      {
        id: `top-ai-${stamp}-4`,
        order: 4,
        title: '4. CONCLUSÃO E ORAÇÃO DE CONSAGRAÇÃO',
        scriptureReference: 'Filipenses 4:13',
        scriptureText: 'Tudo posso naquele que me fortalece.',
        targetMinutes: slot,
        notes: [
          'Convide a igreja a entregar suas cargas ao Senhor e receber renovação espiritual hoje.',
          '__Ore declarando paz, esperança e novo ânimo sobre cada família.__',
        ],
        slideLayout: 'appeal',
      },
    ],
  };
}

function buildLocalSlidesFromDraftTopics(params: {
  title: string;
  theme: string;
  topics: SermonTopic[];
  visualStyle: SlideVisualStyle;
  backgroundMode: SlideBackgroundMode;
  aspectRatio: SlideAspectRatio;
}): SermonSlide[] {
  const resolvedStyle: ResolvedSlideVisualStyle =
    params.visualStyle === 'ai' ? 'cinematic' : params.visualStyle;
  const slideTheme = visualStyleToSlideTheme(resolvedStyle);

  return params.topics.map((topic, idx) => {
    const cleanTitle = stripFormattingMarkers(topic.title).replace(/^\d+[\.\)]\s*/, '');
    const cleanNotes = (topic.notes || []).map(stripFormattingMarkers).filter(Boolean);
    const maxPts = params.aspectRatio === '1:1' || params.aspectRatio === '9:16' ? 2 : 3;
    const keyPoints = cleanNotes.slice(0, maxPts).map((n) => {
      const sentence = n.split(/[.!?]/)[0]?.trim() || n;
      return sentence.length > 64 ? `${sentence.slice(0, 61).trim()}...` : sentence;
    });
    const layout: SlideLayoutType =
      topic.slideLayout ||
      (idx === 0
        ? 'hero'
        : idx === params.topics.length - 1 && params.topics.length > 2
        ? 'appeal'
        : keyPoints.length >= 2
        ? 'points'
        : 'scripture');

    return {
      topicId: topic.id,
      layout,
      theme: slideTheme,
      eyebrow:
        idx === 0
          ? 'ABERTURA'
          : idx === params.topics.length - 1 && params.topics.length > 2
          ? 'APLICAÇÃO & ORAÇÃO'
          : `TÓPICO ${String(idx + 1).padStart(2, '0')}`,
      headline: topic.slideHeadline?.trim() || cleanTitle || `Tópico ${idx + 1}`,
      subtitle: topic.slideSubtitle?.trim() || params.theme || undefined,
      keyPoints,
      scriptureReference: topic.scriptureReference,
      scriptureText: topic.scriptureText,
      footerCallout: params.title,
      visualStyle: resolvedStyle,
      backgroundPreset: pickBackgroundPresetForTopic(
        resolvedStyle,
        params.backgroundMode,
        idx
      ),
    };
  });
}

export const AiPresentationWizardModal: React.FC<AiPresentationWizardModalProps> = ({
  isOpen,
  onClose,
  activeSermon,
  defaultSource = 'active-sermon',
  initialStep = 1,
  defaultBibleVersion = 'NVI',
  onApplyToActiveSermon,
  onCreateNewSermonFromPresentation,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [sourceMode, setSourceMode] = useState<WizardStartMode>(defaultSource);

  // Step 1 fields
  const [idea, setIdea] = useState('');
  const [passage, setPassage] = useState('');
  const [audience, setAudience] = useState('Culto de Celebração');
  const [targetMinutes, setTargetMinutes] = useState(35);
  const [bibleVersion, setBibleVersion] = useState<BibleVersion>(defaultBibleVersion);

  // Step 2 fields (matching screenshots exactly)
  const [aspectPreset, setAspectPreset] = useState<SlideAspectPreset>('16:9');
  const [customAspectRatio, setCustomAspectRatio] = useState<SlideAspectRatio>('21:9');
  const [backgroundMode, setBackgroundMode] = useState<SlideBackgroundMode>('single');
  const [visualStyle, setVisualStyle] = useState<SlideVisualStyle>('ai');

  // Step 3 editable outline
  const [draftTitle, setDraftTitle] = useState('');
  const [draftTheme, setDraftTheme] = useState('');
  const [draftPassage, setDraftPassage] = useState('');
  const [draftTopics, setDraftTopics] = useState<SermonTopic[]>([]);

  // Step 4 generated slides preview
  const [generatedSlides, setGeneratedSlides] = useState<SermonSlide[]>([]);
  const [previewSlideIndex, setPreviewSlideIndex] = useState(0);

  // Async & feedback
  const [isBusy, setIsBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoNote, setInfoNote] = useState<string | null>(null);

  // Photos state for photo-to-message feature (up to 10 photos)
  const [attachedPhotos, setAttachedPhotos] = useState<Array<{ file: File; previewUrl: string }>>([]);

  // Dual-PDF state (Image Slides PDF + Sermon Message PDF cross-referencing)
  const [slidesPdf, setSlidesPdf] = useState<LoadedPdfFile | null>(null);
  const [messagePdf, setMessagePdf] = useState<LoadedPdfFile | null>(null);
  const [dualPdfFidelity, setDualPdfFidelity] = useState<'integral' | 'pulpit'>('integral');
  const [dualPdfAudit, setDualPdfAudit] = useState<OutlineImportAudit | null>(null);

  const handleSelectDualPdfFile = async (
    file: File | undefined,
    slot: 'slides' | 'message'
  ) => {
    if (!file) return;
    setErrorMsg(null);
    try {
      const loaded =
        slot === 'slides'
          ? await readAndValidateSlidesDeckFile(file, 'Apresentação (PowerPoint ou PDF)')
          : await readAndValidateOutlineMessageFile(file, 'Esboço da Mensagem (Word ou PDF)');
      if (slot === 'slides') {
        setSlidesPdf(loaded);
      } else {
        setMessagePdf(loaded);
      }
      if (auth.currentUser) {
        void uploadFileToVercelBlob({
          uid: auth.currentUser.uid,
          file,
          category: 'documents',
        }).catch(() => {});
      }
    } catch (err: unknown) {
      setErrorMsg(formatReadableError(err, 'Arquivo selecionado inválido.'));
    }
  };

  const handleAddPhotos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    const remainingSlots = 10 - attachedPhotos.length;
    const accepted = files.slice(0, remainingSlots);
    const newItems = accepted.map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    if (auth.currentUser) {
      const uid = auth.currentUser.uid;
      for (const photoFile of accepted) {
        void uploadFileToVercelBlob({
          uid,
          file: photoFile,
          category: 'backgrounds',
        }).catch(() => {});
      }
    }
    setAttachedPhotos((prev) => [...prev, ...newItems]);
    e.target.value = '';
  };

  const handleRemovePhoto = (idx: number) => {
    setAttachedPhotos((prev) => {
      const target = prev[idx];
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) {
      return;
    }
    wasOpenRef.current = true;

    setErrorMsg(null);
    setInfoNote(null);
    setGeneratedSlides([]);
    setPreviewSlideIndex(0);
    setDualPdfAudit(null);
    setBibleVersion(defaultBibleVersion);

    const canUseActive = Boolean(activeSermon && activeSermon.topics.length > 0);
    const resolvedSource: WizardStartMode =
      defaultSource === 'active-sermon'
        ? canUseActive
          ? 'active-sermon'
          : 'new-idea'
        : defaultSource;
    setSourceMode(resolvedSource);
    setStep(initialStep === 2 && canUseActive ? 2 : 1);

    if (activeSermon && resolvedSource === 'active-sermon') {
      const savedAspect = activeSermon.presentationAspect || '16:9';
      if (savedAspect === '16:9' || savedAspect === '4:3' || savedAspect === '1:1') {
        setAspectPreset(savedAspect);
      } else {
        setAspectPreset('custom');
        setCustomAspectRatio(savedAspect);
      }
      const isUploadedActive = isUploadedDeckSermon('active-sermon', activeSermon.tags);
      setBackgroundMode(
        isUploadedActive ? 'single' : activeSermon.presentationBackgroundMode || 'single'
      );
      setVisualStyle(
        isUploadedActive ? 'original' : activeSermon.presentationVisualStyle || 'ai'
      );
      setDraftTitle(activeSermon.title);
      setDraftTheme(activeSermon.theme);
      setDraftPassage(activeSermon.mainPassage);
      setDraftTopics(activeSermon.topics);
    } else {
      setAspectPreset('16:9');
      setBackgroundMode('single');
      setVisualStyle(resolvedSource === 'dual-pdf' ? 'original' : 'ai');
    }
  }, [isOpen, activeSermon, defaultSource, initialStep, defaultBibleVersion]);

  const isDualPdfFlow = isUploadedDeckSermon(sourceMode, activeSermon?.tags);
  const wizardPresentationPolicy = resolveWizardPresentationConfig({
    isUploadedDeck: isDualPdfFlow,
    visualStyle,
    backgroundMode,
  });

  useBackButtonHandler(isOpen, () => {
    if (isBusy) return;
    if (step > 1) {
      setErrorMsg(null);
      setStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3 | 4) : 1));
      return;
    }
    onClose();
  });

  if (!isOpen) return null;

  const effectiveAspectRatio: SlideAspectRatio =
    aspectPreset === 'custom' ? customAspectRatio : aspectPreset;

  const renderFormatIcon = (icon: 'wide' | 'classic' | 'square' | 'custom', active: boolean) => {
    const color = active
      ? 'text-[#9C6F00] dark:text-[#F5B700]'
      : 'text-stone-600 dark:text-slate-400';
    switch (icon) {
      case 'wide':
        return (
          <div
            className={`w-5 h-3.5 rounded-[3px] border-[1.75px] ${
              active
                ? 'border-[#9C6F00] dark:border-[#F5B700]'
                : 'border-stone-600 dark:border-slate-400'
            }`}
          />
        );
      case 'classic':
        return <Monitor className={`w-4 h-4 ${color}`} />;
      case 'square':
        return <Square className={`w-4 h-4 ${color}`} />;
      case 'custom':
        return <SlidersHorizontal className={`w-4 h-4 ${color}`} />;
    }
  };

  const handleGoFromStep1ToStep2 = () => {
    setErrorMsg(null);
    if (sourceMode === 'new-idea' && !idea.trim() && !passage.trim()) {
      setErrorMsg('Informe o tema/ideia central ou uma passagem bíblica para continuar.');
      return;
    }
    if (sourceMode === 'photos' && attachedPhotos.length === 0) {
      setErrorMsg('Anexe pelo menos 1 foto para continuar.');
      return;
    }
    if (sourceMode === 'dual-pdf') {
      if (!slidesPdf || !messagePdf) {
        setErrorMsg(
          'Anexe os dois arquivos: a Apresentação (PowerPoint ou PDF) e o Esboço da Mensagem (Word ou PDF).'
        );
        return;
      }
      setBackgroundMode('single');
      setVisualStyle('original');
    }
    if (sourceMode === 'active-sermon' && activeSermon) {
      setDraftTitle(activeSermon.title);
      setDraftTheme(activeSermon.theme);
      setDraftPassage(activeSermon.mainPassage);
      setDraftTopics(activeSermon.topics);
    }
    setStep(2);
  };

  // Step 2 -> Step 3 ("Gerar esboço com IA >")
  const handleGenerateOutlineStep = async () => {
    setErrorMsg(null);
    setInfoNote(null);

    if (sourceMode === 'active-sermon' && activeSermon) {
      setStep(3);
      return;
    }

    if (sourceMode === 'dual-pdf') {
      if (!slidesPdf || !messagePdf) {
        setErrorMsg(
          'Anexe os dois arquivos: a Apresentação (PowerPoint ou PDF de Slides) e o Esboço (Word ou PDF).'
        );
        return;
      }
      setIsBusy(true);
      setBusyLabel('Cruzando slides da apresentação com o esboço...');
      try {
        const result = await postDualPdfCrossReference({
          slidesPdf,
          messagePdf,
          targetMinutes,
          bibleVersion,
          fidelityMode: dualPdfFidelity,
          preserveOriginalVisual: true,
          optionalInstruction: idea.trim(),
          onProgress: (label) => setBusyLabel(label),
        });

        const sermon = result.sermon;
        setDraftTitle(sermon.title);
        setDraftTheme(sermon.theme);
        setDraftPassage(sermon.mainPassage);
        setDraftTopics(sermon.topics);
        setDualPdfAudit(result.audit);
        setInfoNote(
          `Cruzamento concluído: ${sermon.topics.length} tópico(s) sincronizado(s) com os slides e ${result.audit.totalBibleVersesPreserved}/${result.audit.totalBibleVersesDetected} versículos preservados.`
        );
        setStep(3);
      } catch (err: unknown) {
        setErrorMsg(
          formatReadableError(
            err,
            'Erro ao cruzar a apresentação com o esboço da mensagem.'
          )
        );
      } finally {
        setIsBusy(false);
        setBusyLabel('');
      }
      return;
    }

    if (sourceMode === 'photos') {
      if (attachedPhotos.length === 0) {
        setErrorMsg('Anexe pelo menos 1 foto para gerar a mensagem por IA.');
        return;
      }
      setIsBusy(true);
      setBusyLabel(`Lendo ${attachedPhotos.length} foto(s) com OCR e IA...`);
      try {
        const formData = new FormData();
        formData.append('targetMinutes', String(targetMinutes));
        formData.append('bibleVersion', bibleVersion);
        if (idea.trim()) formData.append('idea', idea.trim());
        for (const p of attachedPhotos) {
          formData.append('photos', p.file, p.file.name || 'foto.jpg');
        }

        const res = await fetch(apiUrl('/api/outline/import-photos'), {
          method: 'POST',
          body: formData,
        });
        const data = await res.json().catch(() => null);

        if (res.ok && data?.ok && data.sermon && Array.isArray(data.sermon.topics)) {
          const sermon = data.sermon as Sermon;
          const stamp = Date.now();
          const outlinedTopics: SermonTopic[] = sermon.topics.map((t, idx) => ({
            ...t,
            id: `top-photo-wiz-${stamp}-${idx + 1}`,
            order: idx + 1,
          }));

          setDraftTitle(sermon.title);
          setDraftTheme(sermon.theme);
          setDraftPassage(sermon.mainPassage);
          setDraftTopics(outlinedTopics);
          setStep(3);
        } else {
          throw new Error(
            formatReadableError(data?.error, 'Falha ao processar as fotos com IA.')
          );
        }
      } catch (err: unknown) {
        setErrorMsg(formatReadableError(err, 'Erro ao importar por fotos.'));
      } finally {
        setIsBusy(false);
        setBusyLabel('');
      }
      return;
    }

    setIsBusy(true);
    setBusyLabel('Gerando esboço estruturado com IA...');
    try {
      const response = await fetch(apiUrl('/api/flourish'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idea: idea.trim() || passage.trim(),
          passage: passage.trim(),
          targetMinutes,
          audience,
          bibleVersion,
        }),
      });
      const data = await response.json().catch(() => null);

      if (data?.success && data.outline && Array.isArray(data.outline.topics)) {
        const stamp = Date.now();
        const outlinedTopics: SermonTopic[] = data.outline.topics.map(
          (t: any, idx: number) => {
            const rawLayout = String(t.slideLayout || '').toLowerCase();
            const slideLayout: SlideLayoutType =
              rawLayout === 'hero' ||
              rawLayout === 'scripture' ||
              rawLayout === 'points' ||
              rawLayout === 'appeal'
                ? rawLayout
                : idx === 0
                ? 'hero'
                : 'points';
            return {
              id: `top-wiz-${stamp}-${idx + 1}`,
              order: idx + 1,
              title: String(t.title || `Tópico ${idx + 1}`),
              scriptureReference: t.scripture ? String(t.scripture) : passage || undefined,
              scriptureText: t.scriptureText ? String(t.scriptureText) : undefined,
              supportingScriptures: Array.isArray(t.supportingScriptures)
                ? t.supportingScriptures
                : undefined,
              targetMinutes:
                Number(t.estimatedMinutes) || Math.max(4, Math.floor(targetMinutes / 4)),
              notes: Array.isArray(t.notes)
                ? t.notes.map((n: unknown) => String(n))
                : [],
              slideHeadline: t.slideHeadline ? String(t.slideHeadline) : undefined,
              slideSubtitle: t.slideSubtitle ? String(t.slideSubtitle) : undefined,
              slideKeyPoints: Array.isArray(t.slideKeyPoints)
                ? t.slideKeyPoints.map((kp: unknown) => String(kp))
                : undefined,
              slideLayout,
            };
          }
        );

        setDraftTitle(String(data.outline.title || idea || passage));
        setDraftTheme(String(data.outline.theme || idea));
        setDraftPassage(String(data.outline.mainScripture || passage || ''));
        setDraftTopics(outlinedTopics);
        setStep(3);
      } else {
        const local = buildSmartLocalOutline(idea, passage, targetMinutes, bibleVersion);
        setDraftTitle(local.title);
        setDraftTheme(local.theme);
        setDraftPassage(local.mainPassage);
        setDraftTopics(local.topics);
        setInfoNote(
          'Esboço inicial criado com estrutura inteligente — você pode personalizar qualquer tópico abaixo.'
        );
        setStep(3);
      }
    } catch {
      const local = buildSmartLocalOutline(idea, passage, targetMinutes, bibleVersion);
      setDraftTitle(local.title);
      setDraftTheme(local.theme);
      setDraftPassage(local.mainPassage);
      setDraftTopics(local.topics);
      setStep(3);
    } finally {
      setIsBusy(false);
      setBusyLabel('');
    }
  };

  // Step 3 -> Step 4 ("Gerar slides com IA >")
  const handleGenerateSlidesStep = async (forceAiRegenerate = false) => {
    if (draftTopics.length === 0) {
      setErrorMsg('Adicione pelo menos um tópico para gerar os slides.');
      return;
    }

    setErrorMsg(null);
    setInfoNote(null);

    // In PowerPoint + Word / Dual-PDF flow, ALWAYS keep slides 100% faithful to the attached deck.
    if (isDualPdfFlow && draftTopics.every((t) => Boolean(t.slide))) {
      const originalSlides: SermonSlide[] = draftTopics.map((topic) => {
        const s = topic.slide!;
        return {
          ...s,
          topicId: topic.id,
          visualStyle: 'original',
          preserveOriginalVisual: true,
          backgroundPreset: undefined,
          eyebrow: undefined,
          footerCallout: undefined,
          scriptureReference: topic.scriptureReference || s.scriptureReference,
          scriptureText: topic.scriptureText || s.scriptureText,
        };
      });
      setGeneratedSlides(originalSlides);
      setPreviewSlideIndex(0);
      setStep(4);
      return;
    }

    setIsBusy(true);
    setBusyLabel('Criando slides PowerPoint com IA...');

    try {
      const preferredTheme =
        visualStyle === 'ai'
          ? 'noir'
          : visualStyleToSlideTheme(visualStyle as ResolvedSlideVisualStyle);

      const response = await fetch(apiUrl('/api/slides/generate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sermonTitle: draftTitle || 'Mensagem de Púlpito',
          theme: draftTheme,
          mainPassage: draftPassage,
          bibleVersion,
          preferredTheme,
          aspectRatio: effectiveAspectRatio,
          backgroundMode,
          visualStyle,
          topics: draftTopics.map((t, idx) => ({
            id: t.id,
            order: t.order || idx + 1,
            title: t.title,
            scriptureReference: t.scriptureReference,
            scriptureText: t.scriptureText,
            supportingScriptures: t.supportingScriptures,
            notes: t.notes,
          })),
        }),
      });

      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        slides?: SermonSlide[];
        error?: string;
        code?: string;
      } | null;

      let baseSlides: SermonSlide[];
      let pendingNote: string | null = null;

      if (!response.ok || !data?.ok || !Array.isArray(data.slides)) {
        // Fallback smoothly if GEMINI_API_KEY is missing in dev so user can still preview & apply slides
        if (response.status === 503 || data?.code === 'MISSING_API_KEY') {
          baseSlides = buildLocalSlidesFromDraftTopics({
            title: draftTitle,
            theme: draftTheme,
            topics: draftTopics,
            visualStyle,
            backgroundMode,
            aspectRatio: effectiveAspectRatio,
          });
          pendingNote =
            'Chave GEMINI_API_KEY não detectada neste ambiente — slides estruturados automaticamente com os tópicos do seu esboço e estilo selecionado.';
        } else {
          throw new Error(
            formatReadableError(
              data?.error,
              'Não foi possível gerar os slides com IA no momento.'
            )
          );
        }
      } else {
        baseSlides = data.slides;
      }

      setGeneratedSlides(baseSlides);
      setPreviewSlideIndex(0);
      if (pendingNote) {
        setInfoNote(pendingNote);
      }
      setStep(4);
    } catch (err: unknown) {
      setErrorMsg(
        formatReadableError(err, 'Falha ao conectar com a IA para gerar os slides.')
      );
    } finally {
      setIsBusy(false);
      setBusyLabel('');
    }
  };

  const handleUpdateDraftTopic = (
    idx: number,
    patch: Partial<SermonTopic>
  ) => {
    setDraftTopics((prev) =>
      prev.map((t, i) => (i === idx ? { ...t, ...patch } : t))
    );
  };

  const handleAddDraftTopic = () => {
    setDraftTopics((prev) => [
      ...prev,
      {
        id: `top-wiz-${Date.now()}`,
        order: prev.length + 1,
        title: `${prev.length + 1}. NOVO TÓPICO DA MENSAGEM`,
        scriptureReference: draftPassage || 'Salmos 23:1',
        targetMinutes: 6,
        notes: ['Desenvolva aqui o ensino principal deste slide.'],
        slideLayout: 'points',
      },
    ]);
  };

  const handleRemoveDraftTopic = (idx: number) => {
    if (draftTopics.length <= 1) return;
    setDraftTopics((prev) =>
      prev
        .filter((_, i) => i !== idx)
        .map((t, newIdx) => ({ ...t, order: newIdx + 1 }))
    );
  };

  const handleUpdateGeneratedSlide = (
    idx: number,
    patch: Partial<SermonSlide>
  ) => {
    setGeneratedSlides((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, ...patch } : s))
    );
  };

  const handleFinalizePresentation = (openProjectionAfter: boolean) => {
    const nowIso = new Date().toISOString();
    const today = nowIso.split('T')[0];
    const mergedTopicsRaw = mergeSlidesIntoTopics(draftTopics, generatedSlides);
    const mergedTopics = isDualPdfFlow
      ? mergedTopicsRaw.map((topic) => ({
          ...topic,
          slide: topic.slide
            ? {
                ...topic.slide,
                visualStyle: 'original' as const,
                preserveOriginalVisual: true,
              }
            : topic.slide,
        }))
      : mergedTopicsRaw;

    if (sourceMode === 'active-sermon' && activeSermon) {
      const updatedSermon: Sermon = {
        ...activeSermon,
        title: draftTitle.trim() || activeSermon.title,
        theme: draftTheme.trim() || activeSermon.theme,
        mainPassage: draftPassage.trim() || activeSermon.mainPassage,
        topics: mergedTopics,
        presentationAspect: effectiveAspectRatio,
        presentationBackgroundMode: wizardPresentationPolicy.backgroundMode,
        presentationVisualStyle: wizardPresentationPolicy.visualStyle,
        updatedAt: nowIso,
      };
      onApplyToActiveSermon(updatedSermon, openProjectionAfter);
      onClose();
      return;
    }

    const totalMins =
      mergedTopics.reduce((acc, t) => acc + (t.targetMinutes || 5), 0) ||
      targetMinutes;
    const newSermon: Sermon = {
      id: `sermon-ai-${Date.now()}`,
      title: draftTitle.trim() || idea.trim() || 'Nova Apresentação IA',
      theme: draftTheme.trim() || idea.trim(),
      mainPassage: draftPassage.trim() || passage.trim() || 'Escrituras Sagradas',
      targetTotalMinutes: totalMins,
      createdAt: today,
      updatedAt: nowIso,
      speakerNotes:
        sourceMode === 'dual-pdf' && slidesPdf && messagePdf
          ? `Cruzado a partir de ${slidesPdf.fileName} e ${messagePdf.fileName}.`
          : 'Apresentação estruturada pelo assistente de slides com IA do YESHUA.',
      tags:
        sourceMode === 'dual-pdf'
          ? slidesPdf?.fileKind === 'pptx'
            ? ['PowerPoint + Word', 'PDF Imagens + Mensagem', 'PowerPoint IA']
            : ['PDF Imagens + Mensagem', 'PowerPoint IA']
          : ['Apresentação IA', 'PowerPoint Telão'],
      presentationAspect: effectiveAspectRatio,
      presentationBackgroundMode: wizardPresentationPolicy.backgroundMode,
      presentationVisualStyle: wizardPresentationPolicy.visualStyle,
      ...(dualPdfAudit ? { importAudit: dualPdfAudit } : {}),
      topics: mergedTopics,
    };
    onCreateNewSermonFromPresentation(newSermon, openProjectionAfter);
    onClose();
  };

  const previewTopicsWithSlides = mergeSlidesIntoTopics(draftTopics, generatedSlides);
  const currentPreviewSlide = generatedSlides[previewSlideIndex];

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#FDFCF9] dark:bg-[#0B0F17] text-stone-900 dark:text-slate-100"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-wizard-title"
    >
      {/* Top Bar (Exact match to screenshot header) */}
      <header className="flex items-center justify-between border-b border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-[#0E131E] px-5 sm:px-8 py-3.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <Tv className="w-5 h-5 text-[#9C6F00] dark:text-[#F5B700]" />
          <h2
            id="ai-wizard-title"
            className="font-display text-sm sm:text-base font-bold text-stone-900 dark:text-white"
          >
            {isDualPdfFlow ? 'PowerPoint + Word · Alinhar Apresentação' : 'Criar Apresentação por IA'}
          </h2>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar assistente"
          className="rounded-lg p-1.5 text-stone-500 dark:text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800 hover:text-stone-900 dark:hover:text-white transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* 4-Segment Progress Indicator */}
      <div className="bg-white/80 dark:bg-[#0E131E]/80 px-5 sm:px-8 pt-3 pb-2 shrink-0">
        <div className="grid grid-cols-4 gap-2">
          {[1, 2, 3, 4].map((seg) => (
            <div
              key={seg}
              className={`h-1 rounded-full transition-colors ${
                seg <= step
                  ? 'bg-[#F5B700]'
                  : 'bg-[#EAE5DA] dark:bg-slate-800'
              }`}
            />
          ))}
        </div>
        <p className="mt-2 text-[11px] font-medium text-stone-500 dark:text-slate-400">
          {STEP_LABELS[step - 1]}
        </p>
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 sm:py-8">
        {errorMsg && (
          <div
            role="alert"
            className="mx-auto mb-5 max-w-xl flex items-start gap-2.5 rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-800 dark:text-rose-200"
          >
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            <span>{formatReadableError(errorMsg)}</span>
          </div>
        )}

        {infoNote && (
          <div className="mx-auto mb-5 max-w-xl flex items-start gap-2.5 rounded-xl border border-amber-300 dark:border-amber-500/40 bg-[#FEF8E3] dark:bg-amber-500/10 px-4 py-3 text-xs text-stone-800 dark:text-amber-100">
            <Sparkles className="w-4 h-4 text-[#B8860B] dark:text-[#F5B700] shrink-0 mt-0.5" />
            <span>{infoNote}</span>
          </div>
        )}

        {/* ===============================================================
            PASSO 1 DE 4 — CONTEÚDO
            =============================================================== */}
        {step === 1 && (
          <div className="mx-auto max-w-xl space-y-6">
            <div className="text-center space-y-1">
              <h3 className="font-display text-lg sm:text-xl font-bold text-stone-900 dark:text-white">
                Sobre o que é sua apresentação?
              </h3>
              <p className="text-xs text-stone-500 dark:text-slate-400">
                Use a mensagem aberta ou informe uma nova ideia para a IA montar o esboço e os slides
              </p>
            </div>

            <div
              className={`grid grid-cols-1 ${
                activeSermon && activeSermon.topics.length > 0 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'
              } gap-3`}
            >
              {activeSermon && activeSermon.topics.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSourceMode('active-sermon')}
                  className={`relative rounded-xl border p-4 text-left transition-all ${
                    sourceMode === 'active-sermon'
                      ? 'border-[#F5B700] bg-[#FEF8E3] dark:bg-amber-500/10'
                      : 'border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] hover:border-[#F5B700]/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <FileText className="w-4 h-4 text-[#9C6F00] dark:text-[#F5B700] shrink-0 mt-0.5" />
                    {sourceMode === 'active-sermon' && (
                      <Check className="w-4 h-4 text-[#9C6F00] dark:text-[#F5B700] shrink-0" />
                    )}
                  </div>
                  <p className="mt-2 font-display text-sm font-bold text-stone-900 dark:text-white line-clamp-1">
                    Usar mensagem atual
                  </p>
                  <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                    {activeSermon.title} · {activeSermon.topics.length} tópicos
                  </p>
                </button>
              )}

              <button
                type="button"
                onClick={() => setSourceMode('new-idea')}
                className={`relative rounded-xl border p-4 text-left transition-all ${
                  sourceMode === 'new-idea'
                    ? 'border-[#F5B700] bg-[#FEF8E3] dark:bg-amber-500/10'
                    : 'border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] hover:border-[#F5B700]/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <Sparkles className="w-4 h-4 text-[#9C6F00] dark:text-[#F5B700] shrink-0 mt-0.5" />
                  {sourceMode === 'new-idea' && (
                    <Check className="w-4 h-4 text-[#9C6F00] dark:text-[#F5B700] shrink-0" />
                  )}
                </div>
                <p className="mt-2 font-display text-sm font-bold text-stone-900 dark:text-white">
                  Criar do zero com IA
                </p>
                <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                  Novo tema, passagem e tópicos gerados por IA
                </p>
              </button>

              <button
                type="button"
                onClick={() => setSourceMode('photos')}
                className={`relative rounded-xl border p-4 text-left transition-all ${
                  sourceMode === 'photos'
                    ? 'border-[#F5B700] bg-[#FEF8E3] dark:bg-amber-500/10'
                    : 'border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] hover:border-[#F5B700]/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <Camera className="w-4 h-4 text-[#9C6F00] dark:text-[#F5B700] shrink-0 mt-0.5" />
                  {sourceMode === 'photos' && (
                    <Check className="w-4 h-4 text-[#9C6F00] dark:text-[#F5B700] shrink-0" />
                  )}
                </div>
                <p className="mt-2 font-display text-sm font-bold text-stone-900 dark:text-white">
                  Criar por Fotos
                </p>
                <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                  Anexe até 10 fotos de anotações ou folhas
                </p>
              </button>

              <button
                type="button"
                data-testid="wizard-mode-dual-pdf"
                onClick={() => {
                  setSourceMode('dual-pdf');
                  setBackgroundMode('single');
                  setVisualStyle('original');
                }}
                className={`relative rounded-xl border p-4 text-left transition-all ${
                  sourceMode === 'dual-pdf'
                    ? 'border-[#F5B700] bg-[#FEF8E3] dark:bg-amber-500/10'
                    : 'border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] hover:border-[#F5B700]/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <FileUp className="w-4 h-4 text-[#9C6F00] dark:text-[#F5B700] shrink-0 mt-0.5" />
                  {sourceMode === 'dual-pdf' && (
                    <Check className="w-4 h-4 text-[#9C6F00] dark:text-[#F5B700] shrink-0" />
                  )}
                </div>
                <p className="mt-2 font-display text-sm font-bold text-stone-900 dark:text-white">
                  PowerPoint + Word / PDF
                </p>
                <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                  Cruza slides (.pptx/.pdf) com o esboço (.docx/.pdf)
                </p>
              </button>
            </div>

            {sourceMode === 'dual-pdf' && (
              <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 space-y-4">
                <div>
                  <h4 className="font-display text-sm font-bold text-stone-900 dark:text-white">
                    Cruzar PowerPoint / PDF de Slides + Word / PDF da Mensagem
                  </h4>
                  <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                    A IA lê cada slide da apresentação na ordem exata (ex: 15 slides), lê o esboço completo do Word e identifica onde encaixar cada trecho e versículo.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Arquivo 1: PowerPoint (.pptx) ou PDF de Slides */}
                  <label
                    data-testid="dual-pdf-slides-dropzone"
                    className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-4 text-center cursor-pointer transition-colors ${
                      slidesPdf
                        ? 'border-emerald-500/60 bg-emerald-50/60 dark:bg-emerald-500/10'
                        : 'border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 hover:border-[#F5B700]'
                    }`}
                  >
                    <FileImage
                      className={`w-7 h-7 mb-1.5 ${
                        slidesPdf ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#D99B00]'
                      }`}
                    />
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                      1. PowerPoint ou PDF de Slides
                    </span>
                    {slidesPdf ? (
                      <>
                        <span className="mt-1 text-xs font-bold text-stone-900 dark:text-white break-all line-clamp-1">
                          {slidesPdf.fileName}
                        </span>
                        <span className="text-[11px] text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
                          {formatPdfBytes(slidesPdf.size)} ·{' '}
                          {slidesPdf.fileKind === 'pptx'
                            ? 'PowerPoint validado'
                            : 'Pronto para leitura visual'}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="mt-1 text-xs font-semibold text-stone-800 dark:text-slate-200">
                          Selecionar PowerPoint ou PDF
                        </span>
                        <span className="text-[10px] text-stone-400 mt-0.5">
                          Apresentação pronta (.pptx ou .pdf até 250 MB)
                        </span>
                      </>
                    )}
                    <input
                      type="file"
                      accept=".pptx,.pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/pdf"
                      className="hidden"
                      data-testid="dual-pdf-slides-input"
                      onChange={(e) => {
                        void handleSelectDualPdfFile(e.target.files?.[0], 'slides');
                        e.target.value = '';
                      }}
                    />
                  </label>

                  {/* Arquivo 2: Word (.docx/.doc) ou PDF da Mensagem */}
                  <label
                    data-testid="dual-pdf-message-dropzone"
                    className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-4 text-center cursor-pointer transition-colors ${
                      messagePdf
                        ? 'border-emerald-500/60 bg-emerald-50/60 dark:bg-emerald-500/10'
                        : 'border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 hover:border-[#F5B700]'
                    }`}
                  >
                    <FileText
                      className={`w-7 h-7 mb-1.5 ${
                        messagePdf ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#D99B00]'
                      }`}
                    />
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                      2. Word ou PDF da Mensagem
                    </span>
                    {messagePdf ? (
                      <>
                        <span className="mt-1 text-xs font-bold text-stone-900 dark:text-white break-all line-clamp-1">
                          {messagePdf.fileName}
                        </span>
                        <span className="text-[11px] text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
                          {formatPdfBytes(messagePdf.size)} · Texto e versículos
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="mt-1 text-xs font-semibold text-stone-800 dark:text-slate-200">
                          Selecionar Word ou PDF
                        </span>
                        <span className="text-[10px] text-stone-400 mt-0.5">
                          Esboço completo (.docx, .doc, .pdf até 250 MB)
                        </span>
                      </>
                    )}
                    <input
                      type="file"
                      accept=".docx,.doc,.pdf,.txt,.md,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,application/pdf,text/plain"
                      className="hidden"
                      data-testid="dual-pdf-message-input"
                      onChange={(e) => {
                        void handleSelectDualPdfFile(e.target.files?.[0], 'message');
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                      Duração da Mensagem
                    </label>
                    <select
                      value={targetMinutes}
                      onChange={(e) => setTargetMinutes(parseInt(e.target.value, 10))}
                      className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                    >
                      <option value={20}>20 minutos (Devocional)</option>
                      <option value={30}>30 minutos (Padrão)</option>
                      <option value={35}>35 minutos (Recomendado)</option>
                      <option value={45}>45 minutos (Expositivo)</option>
                      <option value={60}>60 minutos (Conferência)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                      Versão da Bíblia
                    </label>
                    <select
                      value={bibleVersion}
                      onChange={(e) => setBibleVersion(e.target.value as BibleVersion)}
                      className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                    >
                      <option value="NVI">NVI — Nova Versão Internacional</option>
                      <option value="ARA">ARA — Almeida Revista e Atualizada</option>
                      <option value="NVT">NVT — Nova Versão Transformadora</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                      Nível de Fidelidade
                    </label>
                    <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-1">
                      <button
                        type="button"
                        onClick={() => setDualPdfFidelity('integral')}
                        className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                          dualPdfFidelity === 'integral'
                            ? 'bg-[#F5B700] text-stone-950 font-bold'
                            : 'text-stone-600 dark:text-slate-300'
                        }`}
                      >
                        100% Original
                      </button>
                      <button
                        type="button"
                        onClick={() => setDualPdfFidelity('pulpit')}
                        className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                          dualPdfFidelity === 'pulpit'
                            ? 'bg-[#F5B700] text-stone-950 font-bold'
                            : 'text-stone-600 dark:text-slate-300'
                        }`}
                      >
                        Púlpito & Slides
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                      Orientação opcional
                    </label>
                    <input
                      type="text"
                      value={idea}
                      onChange={(e) => setIdea(e.target.value)}
                      placeholder="Ex: Seguir exatamente a ordem dos 15 slides..."
                      className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {sourceMode === 'photos' && (
              <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 space-y-4">
                <div>
                  <h4 className="font-display text-sm font-bold text-stone-900 dark:text-white">
                    Anexar fotos do esboço ou anotações ({attachedPhotos.length}/10)
                  </h4>
                  <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                    Envie até 10 fotos (caderno, folhas escritas à mão, slides ou quadros) para a IA ler e estruturar sua mensagem e slides.
                  </p>
                </div>

                {attachedPhotos.length < 10 && (
                  <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-6 text-center cursor-pointer hover:border-[#F5B700] transition-colors">
                    <Camera className="w-8 h-8 text-[#D99B00] mb-2" />
                    <span className="text-xs font-bold text-stone-800 dark:text-slate-200">
                      Clique para adicionar fotos ou arraste aqui
                    </span>
                    <span className="text-[10px] text-stone-400 mt-0.5">
                      Suporta PNG, JPEG, HEIC (Até 10 fotos)
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={handleAddPhotos}
                    />
                  </label>
                )}

                {attachedPhotos.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    {attachedPhotos.map((p, idx) => (
                      <div
                        key={p.previewUrl}
                        className="relative group rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-slate-100 dark:bg-slate-900 overflow-hidden aspect-square"
                      >
                        <img
                          src={p.previewUrl}
                          alt={`Foto ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemovePhoto(idx)}
                          aria-label={`Remover foto ${idx + 1}`}
                          className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-rose-600 text-white shadow-md hover:bg-rose-700 transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                        <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[9px] font-mono text-white">
                          #{idx + 1}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                      Instrução adicional (opcional)
                    </label>
                    <input
                      type="text"
                      value={idea}
                      onChange={(e) => setIdea(e.target.value)}
                      placeholder="Ex: Foco no capítulo 8 de Romanos..."
                      className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3.5 py-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                      Versão da Bíblia
                    </label>
                    <select
                      value={bibleVersion}
                      onChange={(e) => setBibleVersion(e.target.value as BibleVersion)}
                      className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                    >
                      <option value="NVI">NVI — Nova Versão Internacional</option>
                      <option value="ARA">ARA — Almeida Revista e Atualizada</option>
                      <option value="NVT">NVT — Nova Versão Transformadora</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {sourceMode === 'active-sermon' && activeSermon && (
              <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 space-y-4">
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                      Título da Apresentação
                    </label>
                    <input
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3.5 py-2 text-sm font-semibold text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                        Passagem Base
                      </label>
                      <input
                        type="text"
                        value={draftPassage}
                        onChange={(e) => setDraftPassage(e.target.value)}
                        className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3.5 py-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                        Versão da Bíblia
                      </label>
                      <select
                        value={bibleVersion}
                        onChange={(e) => setBibleVersion(e.target.value as BibleVersion)}
                        className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                      >
                        <option value="NVI">NVI — Nova Versão Internacional</option>
                        <option value="ARA">ARA — Almeida Revista e Atualizada</option>
                        <option value="NVT">NVT — Nova Versão Transformadora</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="border-t border-[#EFECE4] dark:border-slate-800 pt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-2">
                    Tópicos incluídos ({draftTopics.length})
                  </p>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {draftTopics.map((t, idx) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[#FAF8F4] dark:bg-slate-900/70 px-3 py-1.5 text-xs"
                      >
                        <span className="font-medium text-stone-800 dark:text-slate-200 truncate">
                          {idx + 1}. {t.title.replace(/^\d+[\.\)]\s*/, '')}
                        </span>
                        {t.scriptureReference && (
                          <span className="font-mono text-[11px] text-[#9C6F00] dark:text-[#F5B700] shrink-0">
                            {t.scriptureReference}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {sourceMode === 'new-idea' && (
              <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 space-y-4">
                <div>
                  <span className="block text-[11px] font-medium text-stone-500 dark:text-slate-400 mb-2">
                    Inspirações rápidas:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_INSPIRATIONS.map((item) => (
                      <button
                        key={item.idea}
                        type="button"
                        onClick={() => {
                          setIdea(item.idea);
                          setPassage(item.passage);
                        }}
                        className="rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-2.5 py-1 text-xs text-stone-700 dark:text-slate-300 hover:border-[#F5B700] transition-colors"
                      >
                        {item.idea}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                    Tema ou Ideia Central *
                  </label>
                  <textarea
                    rows={2}
                    value={idea}
                    onChange={(e) => setIdea(e.target.value)}
                    placeholder="Ex: O poder da gratidão e da fé para vencer a ansiedade..."
                    className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-3 text-sm text-stone-900 dark:text-white placeholder-stone-400 focus:border-[#F5B700] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                      Passagem Bíblica Base
                    </label>
                    <div className="relative">
                      <BookOpen className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={passage}
                        onChange={(e) => setPassage(e.target.value)}
                        placeholder="Ex: Filipenses 4:6-7"
                        className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 pl-9 pr-3 py-2 text-xs text-stone-900 dark:text-white placeholder-stone-400 focus:border-[#F5B700] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                      Duração da Mensagem
                    </label>
                    <div className="relative">
                      <Clock className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
                      <select
                        value={targetMinutes}
                        onChange={(e) => setTargetMinutes(parseInt(e.target.value, 10))}
                        className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 pl-9 pr-3 py-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                      >
                        <option value={20}>20 minutos (Devocional)</option>
                        <option value={30}>30 minutos (Padrão)</option>
                        <option value={35}>35 minutos (Recomendado)</option>
                        <option value={45}>45 minutos (Expositivo)</option>
                        <option value={60}>60 minutos (Conferência)</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                      Culto / Público
                    </label>
                    <input
                      type="text"
                      value={audience}
                      onChange={(e) => setAudience(e.target.value)}
                      placeholder="Ex: Culto de Celebração, Jovens..."
                      className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                      Versão da Bíblia
                    </label>
                    <select
                      value={bibleVersion}
                      onChange={(e) => setBibleVersion(e.target.value as BibleVersion)}
                      className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                    >
                      <option value="NVI">NVI — Nova Versão Internacional</option>
                      <option value="ARA">ARA — Almeida Revista e Atualizada</option>
                      <option value="NVT">NVT — Nova Versão Transformadora</option>
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ===============================================================
            PASSO 2 DE 4 — FORMATO (EXACT MATCH TO USER SCREENSHOTS)
            =============================================================== */}
        {step === 2 && (
          <div className="mx-auto max-w-xl space-y-8">
            {/* Section 1: Formato da apresentação */}
            <section className="space-y-4">
              <div className="text-center space-y-1">
                <h3 className="font-display text-base sm:text-lg font-bold text-stone-900 dark:text-white">
                  Formato da apresentação
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400">
                  Escolha o formato ideal para o equipamento da sua igreja
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {ASPECT_OPTIONS.map((opt) => {
                  const isSelected = aspectPreset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`aspect-option-${opt.id}`}
                      onClick={() => setAspectPreset(opt.id)}
                      className={`relative flex flex-col justify-between rounded-xl border p-4 text-left min-h-[104px] transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#F5B700] bg-[#FEF8E3] dark:bg-amber-500/15'
                          : 'border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] hover:border-[#F5B700]/60'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div>{renderFormatIcon(opt.icon, isSelected)}</div>
                        <div>
                          <div
                            className={`text-xs sm:text-sm font-bold ${
                              isSelected
                                ? 'text-[#8C5B00] dark:text-[#F5B700]'
                                : 'text-stone-900 dark:text-white'
                            }`}
                          >
                            {opt.title}
                          </div>
                          <div className="text-[11px] text-stone-500 dark:text-slate-400 leading-snug mt-0.5">
                            {opt.subtitle}
                          </div>
                        </div>
                      </div>

                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-[#9C6F00] dark:text-[#F5B700] self-end mt-1" />
                      )}
                    </button>
                  );
                })}
              </div>

              {aspectPreset === 'custom' && (
                <div className="rounded-xl border border-[#F5B700]/50 bg-[#FEF8E3]/60 dark:bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-stone-700 dark:text-amber-200">
                    Proporção personalizada:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {CUSTOM_RATIO_OPTIONS.map((cr) => (
                      <button
                        key={cr.value}
                        type="button"
                        onClick={() => setCustomAspectRatio(cr.value)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          customAspectRatio === cr.value
                            ? 'bg-[#F5B700] text-stone-950'
                            : 'bg-white dark:bg-slate-900 border border-[#E5E0D5] dark:border-slate-700 text-stone-700 dark:text-slate-300'
                        }`}
                      >
                        {cr.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Section 2: Imagem de fundo (oculta no fluxo PowerPoint + Word) */}
            {wizardPresentationPolicy.allowBackgroundModeChoice && (
              <section className="space-y-4">
                <div className="text-center space-y-1">
                  <h3 className="font-display text-base sm:text-lg font-bold text-stone-900 dark:text-white">
                    Imagem de fundo
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-slate-400">
                    Escolha se todos os slides usam a mesma arte ou uma imagem diferente por tópico
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {BACKGROUND_MODE_OPTIONS.map((opt) => {
                    const isSelected = backgroundMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`bg-mode-${opt.id}`}
                        onClick={() => setBackgroundMode(opt.id)}
                        className={`rounded-xl border p-4 text-left transition-all cursor-pointer ${
                          isSelected
                            ? 'border-[#F5B700] bg-[#FEF8E3] dark:bg-amber-500/15'
                            : 'border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] hover:border-[#F5B700]/60'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={`text-xs sm:text-sm font-bold ${
                              isSelected
                                ? 'text-[#8C5B00] dark:text-[#F5B700]'
                                : 'text-stone-900 dark:text-white'
                            }`}
                          >
                            {opt.title}
                          </span>
                          {isSelected && (
                            <Check className="w-3.5 h-3.5 text-[#9C6F00] dark:text-[#F5B700] shrink-0 mt-0.5" />
                          )}
                        </div>
                        <p className="text-[11px] text-stone-500 dark:text-slate-400 leading-snug mt-1">
                          {opt.subtitle}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Section 3: Estilo visual dos slides */}
            <section className="space-y-4 pb-2">
              <div className="text-center space-y-1">
                <h3 className="font-display text-base sm:text-lg font-bold text-stone-900 dark:text-white">
                  Estilo visual dos slides
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400">
                  {isDualPdfFlow
                    ? 'Neste modo, cada slide é mantido 100% fiel ao PowerPoint ou PDF anexado'
                    : 'A cor e a luz da arte vão seguir o tema da sua mensagem'}
                </p>
              </div>

              {isDualPdfFlow ? (
                <div
                  data-testid="visual-style-original-locked"
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#F5B700] bg-[#FEF8E3] dark:bg-amber-500/15 px-4 py-3.5 text-left"
                >
                  <div>
                    <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#8C5B00] dark:text-[#F5B700]">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>Manter PowerPoint anexado 100% original</span>
                    </div>
                    <div className="text-[11px] text-stone-600 dark:text-slate-300 mt-1">
                      Preserva integralmente o visual, textos, fontes e imagens dos slides anexados, alinhando apenas suas notas e versículos do Word.
                    </div>
                  </div>

                  <span className="shrink-0 rounded-md bg-[#F5B700]/25 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#8C5B00] dark:text-[#F5B700]">
                    Fixo
                  </span>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {VISUAL_STYLE_OPTIONS.filter((opt) => opt.id !== 'original').map((opt) => {
                    const isSelected = wizardPresentationPolicy.visualStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`visual-style-${opt.id}`}
                        onClick={() => setVisualStyle(opt.id)}
                        className={`flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition-all cursor-pointer ${
                          isSelected
                            ? 'border-[#F5B700] bg-[#FEF8E3] dark:bg-amber-500/15'
                            : 'border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] hover:border-[#F5B700]/60'
                        }`}
                      >
                        <div>
                          <div
                            className={`text-xs sm:text-sm font-bold ${
                              isSelected
                                ? 'text-[#8C5B00] dark:text-[#F5B700]'
                                : 'text-stone-900 dark:text-white'
                            }`}
                          >
                            {opt.title}
                          </div>
                          <div className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                            {opt.subtitle}
                          </div>
                        </div>

                        {isSelected && (
                          <Check className="w-4 h-4 text-[#9C6F00] dark:text-[#F5B700] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ===============================================================
            PASSO 3 DE 4 — ESBOÇO DOS SLIDES
            =============================================================== */}
        {step === 3 && (
          <div className="mx-auto max-w-2xl space-y-5">
            <div className="text-center space-y-1">
              <h3 className="font-display text-lg sm:text-xl font-bold text-stone-900 dark:text-white">
                Revise o esboço dos seus slides
              </h3>
              <p className="text-xs text-stone-500 dark:text-slate-400">
                Formato {effectiveAspectRatio}
                {wizardPresentationPolicy.allowBackgroundModeChoice
                  ? ` · ${backgroundMode === 'single' ? 'Fundo único' : 'Fundos diferentes'}`
                  : ''}{' '}
                · {getVisualStyleLabel(wizardPresentationPolicy.visualStyle)}
              </p>
            </div>

            {dualPdfAudit && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-3 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Cruzamento PDF concluído: </span>
                  <span className="tabular-nums">
                    {draftTopics.length} tópicos alinhados · {dualPdfAudit.totalBibleVersesPreserved}/{dualPdfAudit.totalBibleVersesDetected} versículos preservados
                  </span>
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                    Título da Apresentação
                  </label>
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs font-bold text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">
                    Passagem Principal
                  </label>
                  <input
                    type="text"
                    value={draftPassage}
                    onChange={(e) => setDraftPassage(e.target.value)}
                    className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-stone-500 dark:text-slate-400">
                  Slides planejados ({draftTopics.length})
                </span>
                {!wizardPresentationPolicy.preserveOriginalVisual && (
                  <button
                    type="button"
                    onClick={handleAddDraftTopic}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#9C6F00] dark:text-[#F5B700] hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Adicionar Slide</span>
                  </button>
                )}
              </div>

              {draftTopics.map((topic, idx) => (
                <div
                  key={topic.id}
                  className="rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#9C6F00] dark:text-[#F5B700]">
                      Slide {idx + 1}
                    </span>
                    {wizardPresentationPolicy.preserveOriginalVisual ? (
                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        Slide original 100% preservado
                      </span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`Layout do slide ${idx + 1}`}
                          value={
                            topic.slideLayout ||
                            topic.slide?.layout ||
                            (idx === 0 ? 'hero' : 'points')
                          }
                          onChange={(e) =>
                            handleUpdateDraftTopic(idx, {
                              slideLayout: e.target.value as SlideLayoutType,
                            })
                          }
                          className="rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-stone-700 dark:text-slate-200 focus:border-[#F5B700] focus:outline-none"
                        >
                          <option value="hero">Abertura (Hero)</option>
                          <option value="points">Tópicos Visuais</option>
                          <option value="scripture">Destaque Bíblico</option>
                          <option value="appeal">Aplicação & Apelo</option>
                        </select>

                        {draftTopics.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveDraftTopic(idx)}
                            aria-label={`Remover slide ${idx + 1}`}
                            className="p-1 text-stone-400 hover:text-rose-500 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <input
                      type="text"
                      value={topic.title}
                      onChange={(e) =>
                        handleUpdateDraftTopic(idx, { title: e.target.value })
                      }
                      placeholder="Título do tópico..."
                      className="sm:col-span-8 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={topic.scriptureReference || ''}
                      onChange={(e) =>
                        handleUpdateDraftTopic(idx, {
                          scriptureReference: e.target.value,
                        })
                      }
                      placeholder="Referência (ex: João 3:16)"
                      className="sm:col-span-4 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ===============================================================
            PASSO 4 DE 4 — PRÉVIA & APLICAR SLIDES
            =============================================================== */}
        {step === 4 && (
          <div className="mx-auto max-w-4xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-stone-900 dark:text-white">
                  Apresentação Pronta ({generatedSlides.length} slides)
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400">
                  Formato {effectiveAspectRatio}
                  {wizardPresentationPolicy.allowBackgroundModeChoice
                    ? ` · ${backgroundMode === 'single' ? 'Fundo único' : 'Fundos diferentes'}`
                    : ' · Slides do PowerPoint alinhados'}{' '}
                  ·{' '}
                  {getVisualStyleLabel(
                    currentPreviewSlide?.visualStyle || wizardPresentationPolicy.visualStyle
                  )}
                </p>
              </div>

              {wizardPresentationPolicy.allowAiSlideRegeneration && (
                <button
                  type="button"
                  onClick={() => void handleGenerateSlidesStep(true)}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] px-3.5 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                  <span>Regerar com IA</span>
                </button>
              )}
            </div>

            {/* Active Slide Live Canvas */}
            <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-[#F4F0E6] dark:bg-[#06090F] p-4 sm:p-6">
              <SlideCanvas
                sermonTitle={draftTitle || 'Mensagem no Púlpito'}
                mainPassage={draftPassage}
                topics={previewTopicsWithSlides}
                currentTopicIndex={previewSlideIndex}
                isBlackout={false}
                slideTheme={currentPreviewSlide?.theme || 'noir'}
                aspectRatio={effectiveAspectRatio}
                respectSlideTheme
              />
            </div>

            {/* Slide Selector Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {previewTopicsWithSlides.map((t, idx) => {
                const s = generatedSlides[idx];
                const isActive = idx === previewSlideIndex;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPreviewSlideIndex(idx)}
                    className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                      isActive
                        ? 'border-[#F5B700] bg-[#FEF8E3] dark:bg-amber-500/15'
                        : 'border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] hover:border-[#F5B700]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono font-bold text-[#9C6F00] dark:text-[#F5B700]">
                      <span>SLIDE {idx + 1}</span>
                      <span>{s ? getSlideLayoutLabel(s.layout) : ''}</span>
                    </div>
                    <p className="mt-1 text-xs font-bold text-stone-900 dark:text-white line-clamp-1">
                      {s?.headline || t.title}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Fine-tune controls for currently selected slide */}
            {currentPreviewSlide &&
              (currentPreviewSlide.preserveOriginalVisual ||
              wizardPresentationPolicy.preserveOriginalVisual ? (
                <div className="rounded-2xl border border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-500/10 p-4 flex items-center justify-between gap-3 text-xs text-emerald-900 dark:text-emerald-200">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      <strong>Slide {previewSlideIndex + 1} original 100% preservado</strong> — nenhuma arte ou texto visual do PowerPoint anexado foi alterado.
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-stone-800 dark:text-slate-100 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-[#D99B00]" />
                      <span>Ajustar Slide {previewSlideIndex + 1}</span>
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Layout do slide selecionado"
                        value={currentPreviewSlide.layout}
                        onChange={(e) =>
                          handleUpdateGeneratedSlide(previewSlideIndex, {
                            layout: e.target.value as SlideLayoutType,
                          })
                        }
                        className="rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-2.5 py-1 text-xs font-semibold text-stone-800 dark:text-slate-200 focus:border-[#F5B700] focus:outline-none"
                      >
                        <option value="hero">Abertura (Hero)</option>
                        <option value="points">Tópicos Visuais</option>
                        <option value="scripture">Destaque Bíblico</option>
                        <option value="appeal">Aplicação & Apelo</option>
                      </select>

                      <select
                        aria-label="Arte de fundo do slide"
                        value={currentPreviewSlide.backgroundPreset || 'cinematic'}
                        onChange={(e) => {
                          const preset = e.target.value as SlideBackgroundPreset;
                          if (backgroundMode === 'single') {
                            setGeneratedSlides((prev) =>
                              prev.map((sl) => ({
                                ...sl,
                                backgroundPreset: preset,
                              }))
                            );
                          } else {
                            handleUpdateGeneratedSlide(previewSlideIndex, {
                              backgroundPreset: preset,
                            });
                          }
                        }}
                        className="rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-2.5 py-1 text-xs font-semibold text-stone-800 dark:text-slate-200 focus:border-[#F5B700] focus:outline-none"
                      >
                        {(Object.keys(SLIDE_BACKGROUND_ASSETS) as SlideBackgroundPreset[]).map(
                          (presetKey) => (
                            <option key={presetKey} value={presetKey}>
                              Fundo: {SLIDE_BACKGROUND_LABELS[presetKey]}
                            </option>
                          )
                        )}
                      </select>
                    </div>
                  </div>

                  <input
                    type="text"
                    value={currentPreviewSlide.headline}
                    onChange={(e) =>
                      handleUpdateGeneratedSlide(previewSlideIndex, {
                        headline: e.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3.5 py-2 text-xs font-bold text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                  />
                </div>
              ))}
          </div>
        )}
      </div>

      {/* Fixed Bottom Footer (Matches screenshot < Voltar + Gold pill CTA) */}
      <footer className="flex items-center justify-between gap-3 border-t border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-[#0E131E] px-5 sm:px-8 py-3.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            if (step === 1) {
              onClose();
            } else {
              setStep((prev) => (prev - 1) as 1 | 2 | 3 | 4);
            }
          }}
          disabled={isBusy}
          className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>{step === 1 ? 'Cancelar' : 'Voltar'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          {step === 1 && (
            <button
              type="button"
              onClick={handleGoFromStep1ToStep2}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#F5B700] hover:bg-[#E5A900] px-6 py-2.5 text-xs sm:text-sm font-bold text-stone-950 shadow-sm active:scale-[0.98] transition-all cursor-pointer"
            >
              <span>Continuar</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          )}

          {step === 2 && (
            <button
              type="button"
              data-testid="wizard-generate-outline-btn"
              onClick={() => void handleGenerateOutlineStep()}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#F5B700] hover:bg-[#E5A900] px-6 py-2.5 text-xs sm:text-sm font-bold text-stone-950 shadow-sm active:scale-[0.98] disabled:opacity-50 transition-all cursor-pointer"
            >
              {isBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{busyLabel || 'Gerando esboço...'}</span>
                </>
              ) : (
                <>
                  <span>{isDualPdfFlow ? 'Cruzar PowerPoint + Word' : 'Gerar esboço com IA'}</span>
                  <ChevronRight className="w-4 h-4" />
                </>
              )}
            </button>
          )}

          {step === 3 && (
            <button
              type="button"
              data-testid="wizard-generate-slides-btn"
              onClick={() => void handleGenerateSlidesStep()}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#F5B700] hover:bg-[#E5A900] px-6 py-2.5 text-xs sm:text-sm font-bold text-stone-950 shadow-sm active:scale-[0.98] disabled:opacity-50 transition-all cursor-pointer"
            >
              {isBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{busyLabel || 'Preparando slides...'}</span>
                </>
              ) : (
                <>
                  <Wand2 className="w-4 h-4" />
                  <span>
                    {isDualPdfFlow ? 'Visualizar Slides do PowerPoint' : 'Gerar slides com IA'}
                  </span>
                  <ChevronRight className="w-4 h-4" />
                </>
              )}
            </button>
          )}

          {step === 4 && (
            <>
              <button
                type="button"
                onClick={() => handleFinalizePresentation(false)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 px-5 py-2.5 text-xs sm:text-sm font-semibold text-stone-800 dark:text-slate-100 hover:border-[#F5B700] transition-colors cursor-pointer"
              >
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Salvar Slides</span>
              </button>
              <button
                type="button"
                data-testid="wizard-apply-open-projection-btn"
                onClick={() => handleFinalizePresentation(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#F5B700] hover:bg-[#E5A900] px-6 py-2.5 text-xs sm:text-sm font-bold text-stone-950 shadow-sm active:scale-[0.98] transition-all cursor-pointer"
              >
                <Tv className="w-4 h-4" />
                <span>Aplicar e Abrir no Telão</span>
              </button>
            </>
          )}
        </div>
      </footer>
    </div>
  );
};
