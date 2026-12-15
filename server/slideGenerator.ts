import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  BibleVersion,
  ResolvedSlideVisualStyle,
  SermonSlide,
  SermonTopic,
  SlideAspectRatio,
  SlideBackgroundMode,
  SlideBackgroundPreset,
  SlideLayoutType,
  SlideTheme,
  SlideVisualStyle,
} from '../src/types';
import {
  normalizeBackgroundPreset,
  normalizeResolvedVisualStyle,
  normalizeSlideAspectRatio,
  normalizeSlideBackgroundMode,
  normalizeSlideVisualStyle,
  pickBackgroundPresetForTopic,
  visualStyleToSlideTheme,
} from '../src/utils/slideUtils';
import { extractBibleReferencesFromText } from './outlineImporter';
import { executeGeminiWithFallback } from './geminiTimeout';

export interface SlideGenerationTopicInput {
  id: string;
  order: number;
  title: string;
  scriptureReference?: string;
  scriptureText?: string;
  supportingScriptures?: Array<{ reference: string; text: string }>;
  notes: string[];
}

export interface GenerateSlidesRequest {
  sermonTitle: string;
  theme?: string;
  mainPassage?: string;
  bibleVersion?: BibleVersion;
  preferredTheme?: SlideTheme;
  aspectRatio?: SlideAspectRatio;
  backgroundMode?: SlideBackgroundMode;
  visualStyle?: SlideVisualStyle;
  topics: SlideGenerationTopicInput[];
}

export function normalizeSlideLayout(
  rawLayout: unknown,
  topicIndex: number,
  totalTopics: number,
  keyPointsCount: number
): SlideLayoutType {
  const val = String(rawLayout || '').trim().toLowerCase();
  if (val === 'hero' || val === 'scripture' || val === 'points' || val === 'appeal') {
    return val;
  }
  if (topicIndex === 0) return 'hero';
  if (topicIndex === totalTopics - 1 && totalTopics > 2) return 'appeal';
  return keyPointsCount >= 2 ? 'points' : 'scripture';
}

export function normalizeSlideTheme(
  rawTheme: unknown,
  preferredTheme: SlideTheme = 'noir'
): SlideTheme {
  const val = String(rawTheme || '').trim().toLowerCase();
  if (val === 'noir' || val === 'gold' || val === 'minimal' || val === 'warm') {
    return val;
  }
  return preferredTheme;
}

export function stripMarkupForSlidePrompt(text: string): string {
  return (text || '')
    .replace(/==(.+?)==/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferDefaultVisualStyleFromContent(
  sermonTitle: string,
  theme?: string
): ResolvedSlideVisualStyle {
  const combined = `${sermonTitle} ${theme || ''}`.toLowerCase();
  if (/esperança|paz|alegria|amor|graça|família|descanso|luz/.test(combined)) {
    return 'airy';
  }
  if (/batalha|fogo|avivamento|cruz|deserto|coragem|oração|poder/.test(combined)) {
    return 'dramatic';
  }
  if (/história|jerusalém|israel|caminho|discipulado|peregrinação/.test(combined)) {
    return 'documentary';
  }
  if (/sabedoria|estudo|ensino|ética|mandamento|fidelidade/.test(combined)) {
    return 'minimal_editorial';
  }
  return 'cinematic';
}

function getVisualStylePromptDescription(style: SlideVisualStyle): string {
  switch (style) {
    case 'cinematic':
      return 'Cinematográfico (luz dramática, profundidade, ar de cinema, elegância épica)';
    case 'airy':
      return 'Claro e arejado (luz natural suave, tons claros, respiro, serenidade pastoral)';
    case 'dramatic':
      return 'Dramático (contraste forte, sombras profundas, impacto emocional e reverência)';
    case 'documentary':
      return 'Documental (realismo, textura bíblica/histórica, sensação de lugar real)';
    case 'minimal_editorial':
      return 'Editorial minimalista (limpo, poucos elementos, muito espaço vazio, frases precisas)';
    case 'ai':
    default:
      return 'A IA decide (escolha o estilo mais fiel ao tema da mensagem entre cinematográfico, claro e arejado, dramático, documental ou editorial minimalista)';
  }
}

function getAspectPromptGuidance(aspectRatio: SlideAspectRatio): string {
  switch (aspectRatio) {
    case '4:3':
      return 'Proporção 4:3 (projetores clássicos): títulos e bullets compactos que encaixem bem em tela menos larga.';
    case '1:1':
      return 'Proporção Quadrado 1:1 (TV quadrada / redes sociais): mantenha frases bem enxutas (máx. 6 palavras por ponto) e no máximo 2 keyPoints por slide.';
    case '21:9':
      return 'Proporção Ultrawide 21:9: aproveite a largura panorâmica com 3 pilares horizontais bem equilibrados.';
    case '9:16':
      return 'Proporção Vertical 9:16: títulos diretos em poucas palavras e leitura vertical limpa.';
    case '16:10':
    case '16:9':
    default:
      return 'Proporção Widescreen 16:9 (Datashow / TV): composição panorâmica equilibrada e legível à distância.';
  }
}

export function normalizeGeneratedSlide(
  raw: Record<string, unknown>,
  topic: SlideGenerationTopicInput,
  topicIndex: number,
  totalTopics: number,
  bibleVersion: BibleVersion,
  preferredTheme: SlideTheme,
  options?: {
    resolvedStyle?: ResolvedSlideVisualStyle;
    backgroundMode?: SlideBackgroundMode;
  }
): SermonSlide {
  const keyPointsRaw = Array.isArray(raw.keyPoints) ? raw.keyPoints : [];
  const keyPoints = keyPointsRaw
    .map((item) => stripMarkupForSlidePrompt(String(item || '')))
    .filter(Boolean)
    .slice(0, 3);

  const layout = normalizeSlideLayout(raw.layout, topicIndex, totalTopics, keyPoints.length);
  const resolvedStyle =
    options?.resolvedStyle ||
    normalizeResolvedVisualStyle(raw.visualStyle, 'cinematic');
  const backgroundMode = options?.backgroundMode || 'single';

  const fallbackTheme = options?.resolvedStyle
    ? visualStyleToSlideTheme(resolvedStyle)
    : preferredTheme;
  const theme = normalizeSlideTheme(raw.theme, fallbackTheme);

  const defaultPreset = pickBackgroundPresetForTopic(
    resolvedStyle,
    backgroundMode,
    topicIndex
  );
  const backgroundPreset: SlideBackgroundPreset =
    backgroundMode === 'single'
      ? defaultPreset
      : normalizeBackgroundPreset(raw.backgroundPreset, defaultPreset);

  const rawRef =
    typeof raw.scriptureReference === 'string' && raw.scriptureReference.trim()
      ? raw.scriptureReference.trim()
      : (topic.scriptureReference || '').trim();

  let scriptureReference = rawRef || undefined;
  let scriptureText =
    typeof raw.scriptureText === 'string' && raw.scriptureText.trim()
      ? raw.scriptureText.trim()
      : (topic.scriptureText || '').trim() || undefined;

  if (scriptureReference) {
    const canonical = extractBibleReferencesFromText(scriptureReference, bibleVersion)[0];
    if (canonical) {
      scriptureReference = canonical.canonicalRef;
      scriptureText = canonical.verseText;
    }
  }

  const rawHeadline = typeof raw.headline === 'string' ? stripMarkupForSlidePrompt(raw.headline) : '';
  const rawSubtitle = typeof raw.subtitle === 'string' ? stripMarkupForSlidePrompt(raw.subtitle) : '';
  const rawEyebrow = typeof raw.eyebrow === 'string' ? stripMarkupForSlidePrompt(raw.eyebrow) : '';
  const rawCallout =
    typeof raw.footerCallout === 'string' ? stripMarkupForSlidePrompt(raw.footerCallout) : '';

  return {
    topicId: topic.id,
    layout,
    theme,
    eyebrow: rawEyebrow || `TÓPICO ${String(topic.order || topicIndex + 1).padStart(2, '0')}`,
    headline: rawHeadline || stripMarkupForSlidePrompt(topic.title),
    subtitle: rawSubtitle || undefined,
    keyPoints,
    scriptureReference,
    scriptureText,
    footerCallout: rawCallout || undefined,
    visualStyle: resolvedStyle,
    backgroundPreset,
  };
}

export function buildLocalSlidesFallback(params: {
  request: GenerateSlidesRequest;
}): SermonSlide[] {
  const { request } = params;
  const topics = Array.isArray(request.topics) ? request.topics : [];
  const bibleVersion: BibleVersion =
    request.bibleVersion === 'ARA' || request.bibleVersion === 'NVT'
      ? request.bibleVersion
      : 'NVI';
  const requestedStyle = normalizeSlideVisualStyle(request.visualStyle);
  const resolvedStyle =
    requestedStyle === 'ai'
      ? inferDefaultVisualStyleFromContent(request.sermonTitle, request.theme)
      : requestedStyle;
  const backgroundMode = normalizeSlideBackgroundMode(request.backgroundMode);
  const preferredTheme = visualStyleToSlideTheme(resolvedStyle);

  return topics.map((topic, index) => {
    const cleanTitle = stripMarkupForSlidePrompt(topic.title).replace(/^\d+[\.\)]\s*/, '');
    const cleanNotes = (topic.notes || [])
      .map(stripMarkupForSlidePrompt)
      .filter(Boolean);
    const keyPoints = cleanNotes
      .slice(0, 3)
      .map((line) => {
        const firstSentence = line.split(/[.!?]/)[0]?.trim() || line;
        return firstSentence.length > 68 ? `${firstSentence.slice(0, 65).trim()}...` : firstSentence;
      });

    return normalizeGeneratedSlide(
      {
        topicId: topic.id,
        layout: normalizeSlideLayout(undefined, index, topics.length, keyPoints.length),
        theme: preferredTheme,
        eyebrow:
          index === 0
            ? 'ABERTURA'
            : index === topics.length - 1 && topics.length > 2
            ? 'APLICAÇÃO & ORAÇÃO'
            : `TÓPICO ${String(index + 1).padStart(2, '0')}`,
        headline: cleanTitle || `Ponto ${index + 1}`,
        subtitle: request.theme ? stripMarkupForSlidePrompt(request.theme) : undefined,
        keyPoints,
        scriptureReference: topic.scriptureReference,
        scriptureText: topic.scriptureText,
        footerCallout: request.sermonTitle,
      },
      topic,
      index,
      topics.length,
      bibleVersion,
      preferredTheme,
      {
        resolvedStyle,
        backgroundMode,
      }
    );
  });
}

export function applyGeneratedSlidesToTopics(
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

    return {
      ...topic,
      slide: matched,
      slideHeadline: matched.headline,
      slideSubtitle: matched.subtitle,
      slideKeyPoints: matched.keyPoints,
      slideVerse: matched.scriptureReference || topic.slideVerse,
      slideLayout: matched.layout,
      scriptureReference: topic.scriptureReference || matched.scriptureReference,
      scriptureText: topic.scriptureText || matched.scriptureText,
    };
  });
}

export async function generateSlidesWithAI(params: {
  request: GenerateSlidesRequest;
  apiKey: string | undefined;
}): Promise<SermonSlide[]> {
  if (!params.apiKey || !params.apiKey.trim()) {
    throw new Error(
      'Chave GEMINI_API_KEY não configurada no servidor. Verifique sua chave no painel Settings > Secrets para gerar slides com IA.'
    );
  }

  const { request } = params;
  const topics = Array.isArray(request.topics) ? request.topics : [];
  if (topics.length === 0) {
    throw new Error('Adicione pelo menos um tópico à mensagem antes de gerar slides com IA.');
  }

  const bibleVersion: BibleVersion =
    request.bibleVersion === 'ARA' || request.bibleVersion === 'NVT' ? request.bibleVersion : 'NVI';
  const aspectRatio = normalizeSlideAspectRatio(request.aspectRatio);
  const backgroundMode = normalizeSlideBackgroundMode(request.backgroundMode);
  const requestedStyle = normalizeSlideVisualStyle(request.visualStyle);
  const fallbackStyle =
    requestedStyle === 'ai'
      ? inferDefaultVisualStyleFromContent(request.sermonTitle, request.theme)
      : requestedStyle;
  const preferredTheme: SlideTheme =
    request.preferredTheme || visualStyleToSlideTheme(fallbackStyle);

  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const systemInstruction = `Você é um diretor criativo sênior especialista em apresentações PowerPoint modernas e Keynote de alta legibilidade para igrejas e conferências no aplicativo YESHUA.
Sua tarefa é analisar cada tópico real do esboço do pregador e criar UM slide PowerPoint moderno, visualmente limpo e memorável para CADA tópico na mesma ordem.

CONFIGURAÇÕES VISUAIS ESCOLHIDAS PELO USUÁRIO:
- Formato da tela: ${getAspectPromptGuidance(aspectRatio)}
- Modo de fundo: ${
    backgroundMode === 'single'
      ? 'Fundo único (todos os slides devem compartilhar exatamente o mesmo backgroundPreset).'
      : 'Fundos diferentes (atribua um backgroundPreset variado e coerente por tópico entre cinematic, dramatic, documentary, horizon, airy, minimal).'
  }
- Estilo visual: ${getVisualStylePromptDescription(requestedStyle)}

DIRETRIZES DE POWERPOINT MODERNO E LEGIBILIDADE:
1. UM SLIDE POR TÓPICO: Retorne exatamente ${topics.length} objetos de slide na mesma ordem, preservando exatamente o "topicId" informado.
2. ESCOLHA DE ESTILO ("resolvedVisualStyle"):
   - Se o estilo pedido for específico (diferente de "ai"), devolva exatamente "${fallbackStyle}".
   - Se for "ai" ("A IA decide"), escolha o estilo ideal entre: "cinematic", "airy", "dramatic", "documentary", "minimal_editorial".
3. CLAREZA EXECUTIVA À DISTÂNCIA:
   - "eyebrow": etiqueta curta e elegante (2 a 3 palavras, ex: "ABERTURA · TESE", "PILAR 01", "TEXTO-BASE", "APLICAÇÃO").
   - "headline": título curto de alto impacto visual (4 a 8 palavras, direto, sem ponto final, sem repetir literalmente o subtítulo).
   - "subtitle": síntese teológica ou frase-ponte objetiva em 1 linha (máx. 12 palavras).
   - "keyPoints": 2 ou 3 insights paralelos, ultracurtos e escaneáveis (4 a 8 palavras cada, iniciando com verbo ou ideia central — nunca parágrafos longos). Para estilo "minimal_editorial" ou formato "1:1", prefira frases bem concisas.
   - "footerCallout": frase-âncora memorável que resume a transformação do slide (máx. 10 palavras).
4. ARCO NARRATIVO E VARIEDADE DE LAYOUTS:
   - Primeiro tópico: use "hero" (abertura de impacto e tese central).
   - Tópicos intermediários: alterne estrategicamente entre "points" (pilares didáticos em cards numerados) e "scripture" (quando o versículo bíblico merece protagonismo visual).
   - Último tópico (quando houver 3 ou mais tópicos): use "appeal" (conclusão prática, entrega e oração).
5. FIDELIDADE BÍBLICA (${bibleVersion}): Preserve a referência bíblica de cada tópico em "scriptureReference" e o texto fiel em "scriptureText".
6. PALETA COESA: Use "theme" entre noir, gold, minimal, warm em sintonia com o estilo visual escolhido.`;

  const serializedTopics = topics.map((t, idx) => ({
    topicId: t.id,
    order: t.order || idx + 1,
    title: stripMarkupForSlidePrompt(t.title),
    scriptureReference: t.scriptureReference || '',
    scriptureText: t.scriptureText || '',
    supportingScriptures: (t.supportingScriptures || []).map((s) => s.reference),
    content: (t.notes || []).map(stripMarkupForSlidePrompt).filter(Boolean),
  }));

  const prompt = `Mensagem: ${request.sermonTitle || 'Mensagem de Púlpito'}
Tema Central: ${request.theme || 'Edificação bíblica'}
Passagem Base: ${request.mainPassage || 'Escrituras Sagradas'}
Versão Bíblica: ${bibleVersion}
Formato: ${aspectRatio}
Modo de Fundo: ${backgroundMode}
Estilo Visual Desejado: ${requestedStyle}
Total de Slides a Criar: ${topics.length}

TÓPICOS DO ESBOÇO PARA TRANSFORMAR EM POWERPOINT MODERNO:
${JSON.stringify(serializedTopics, null, 2)}`;

  const invokeModel = async (modelId: string, signal: AbortSignal) =>
    ai.models.generateContent({
      model: modelId,
      contents: prompt,
      config: {
        abortSignal: signal,
        systemInstruction,
        ...(modelId === 'gemini-4-hydrogen'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            resolvedVisualStyle: {
              type: Type.STRING,
              description:
                'Um entre: cinematic, airy, dramatic, documentary, minimal_editorial',
            },
            slides: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  topicId: { type: Type.STRING },
                  layout: {
                    type: Type.STRING,
                    description: 'Um entre: hero, points, scripture, appeal',
                  },
                  theme: {
                    type: Type.STRING,
                    description: 'Um entre: noir, gold, minimal, warm',
                  },
                  backgroundPreset: {
                    type: Type.STRING,
                    description:
                      'Um entre: cinematic, airy, dramatic, documentary, minimal, horizon',
                  },
                  eyebrow: { type: Type.STRING },
                  headline: { type: Type.STRING },
                  subtitle: { type: Type.STRING },
                  keyPoints: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  scriptureReference: { type: Type.STRING },
                  scriptureText: { type: Type.STRING },
                  footerCallout: { type: Type.STRING },
                },
                required: ['topicId', 'layout', 'theme', 'headline', 'keyPoints'],
              },
            },
          },
          required: ['slides'],
        },
      },
    });

  const response = await executeGeminiWithFallback({
    invoke: invokeModel,
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('A IA retornou uma resposta vazia ao gerar os slides.');
  }

  let parsed: {
    resolvedVisualStyle?: string;
    slides?: Array<Record<string, unknown>>;
  };
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Não foi possível interpretar os layouts JSON retornados pela IA.');
  }

  const rawSlides = Array.isArray(parsed.slides) ? parsed.slides : [];
  if (rawSlides.length === 0) {
    throw new Error('A IA não retornou slides válidos para os tópicos enviados.');
  }

  const finalResolvedStyle: ResolvedSlideVisualStyle =
    requestedStyle === 'ai'
      ? normalizeResolvedVisualStyle(parsed.resolvedVisualStyle, fallbackStyle)
      : requestedStyle;

  return topics.map((topic, index) => {
    const matchedRaw =
      rawSlides.find((s) => String(s?.topicId || '').trim() === topic.id) ||
      rawSlides[index] ||
      {};
    return normalizeGeneratedSlide(
      matchedRaw,
      topic,
      index,
      topics.length,
      bibleVersion,
      preferredTheme,
      {
        resolvedStyle: finalResolvedStyle,
        backgroundMode,
      }
    );
  });
}
