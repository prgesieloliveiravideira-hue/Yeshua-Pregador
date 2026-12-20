import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSlideLayoutLabel,
  isUploadedDeckSermon,
  mergeSlidesIntoTopics,
  normalizeSlideBackgroundMode,
  resolveImportCreationPolicy,
  resolveTopicSlide,
  resolveWizardPresentationConfig,
  shiftTopicPrimaryScripture,
  shiftTopicSupportingScripture,
} from './slideUtils';
import type { SermonSlide, SermonTopic } from '../types';

test('resolveTopicSlide uses complete topic.slide when present', () => {
  const topic: SermonTopic = {
    id: 'top-1',
    order: 1,
    title: '1. O Poder da Fé',
    targetMinutes: 10,
    notes: ['Nota'],
    slide: {
      topicId: 'top-1',
      layout: 'appeal',
      theme: 'gold',
      eyebrow: 'CHAMADO FINAL',
      headline: 'Decida Confiar Hoje',
      subtitle: 'O Senhor renova suas forças',
      keyPoints: ['Entregue o controle', 'Persevere em oração'],
      scriptureReference: 'Isaías 40:31',
      scriptureText: 'Mas aqueles que esperam no Senhor renovam as suas forças.',
      footerCallout: 'Caminhe na certeza da promessa.',
    },
  };

  const resolved = resolveTopicSlide(topic, 0, 'noir');
  assert.equal(resolved.layout, 'appeal');
  assert.equal(resolved.theme, 'gold');
  assert.equal(resolved.eyebrow, 'CHAMADO FINAL');
  assert.equal(resolved.headline, 'Decida Confiar Hoje');
  assert.equal(resolved.keyPoints.length, 2);
  assert.equal(resolved.footerCallout, 'Caminhe na certeza da promessa.');
});

test('resolveTopicSlide falls back gracefully to legacy topic fields', () => {
  const topic: SermonTopic = {
    id: 'top-2',
    order: 2,
    title: '2. Vigilância',
    targetMinutes: 8,
    notes: [],
    slideHeadline: 'Vigiai e Orai',
    slideKeyPoints: ['Guarde o coração', 'Discirna os tempos'],
    scriptureReference: 'Marcos 14:38',
    scriptureText: 'Vigiem e orem para que não caiam em tentação.',
  };

  const resolved = resolveTopicSlide(topic, 1, 'warm');
  assert.equal(resolved.layout, 'points');
  assert.equal(resolved.theme, 'warm');
  assert.equal(resolved.eyebrow, 'TÓPICO 02');
  assert.equal(resolved.headline, 'Vigiai e Orai');
  assert.equal(getSlideLayoutLabel(resolved.layout), 'Tópicos');
});

test('mergeSlidesIntoTopics attaches full slide object and syncs legacy fields', () => {
  const topics: SermonTopic[] = [
    {
      id: 't1',
      order: 1,
      title: 'Introdução',
      targetMinutes: 5,
      notes: ['Texto'],
    },
  ];
  const generated: SermonSlide[] = [
    {
      topicId: 't1',
      layout: 'hero',
      theme: 'noir',
      eyebrow: 'ABERTURA',
      headline: 'Graça Que Transforma',
      subtitle: 'Uma nova história em Cristo',
      keyPoints: ['Acolhimento divino', 'Identidade restaurada'],
      scriptureReference: 'Efésios 2:8',
      scriptureText: 'Pois vocês são salvos pela graça, por meio da fé.',
      footerCallout: 'Receba hoje o favor imerecido.',
    },
  ];

  const merged = mergeSlidesIntoTopics(topics, generated);
  assert.equal(merged[0].slide?.headline, 'Graça Que Transforma');
  assert.equal(merged[0].slideHeadline, 'Graça Que Transforma');
  assert.equal(merged[0].slideLayout, 'hero');
  assert.equal(merged[0].slideKeyPoints?.length, 2);
  assert.equal(merged[0].scriptureReference, 'Efésios 2:8');
});

test('normalizeSlideBackgroundMode normalizes legacy ai-8k to per-topic and omits customImageUrl', () => {
  assert.equal(normalizeSlideBackgroundMode('ai-8k'), 'per-topic');
  assert.equal(normalizeSlideBackgroundMode('per-topic'), 'per-topic');
  assert.equal(normalizeSlideBackgroundMode('unknown'), 'single');

  const topic = {
    id: 'top-legacy',
    order: 1,
    title: '1. Fé no Deserto',
    targetMinutes: 10,
    notes: ['Confie na promessa.'],
    slide: {
      topicId: 'top-legacy',
      layout: 'hero',
      theme: 'noir',
      headline: 'Águas no Deserto',
      keyPoints: ['Deus abre caminho'],
      customImageUrl: '/api/slides/images/slide-8k-test.png',
    } as SermonSlide & { customImageUrl?: string },
  } as SermonTopic;

  const resolved = resolveTopicSlide(topic, 0, 'noir');
  assert.equal('customImageUrl' in resolved, false);

  const merged = mergeSlidesIntoTopics(
    [
      {
        id: 'top-legacy',
        order: 1,
        title: '1. Fé no Deserto',
        targetMinutes: 10,
        notes: ['Confie na promessa.'],
      },
    ],
    [resolved]
  );
  assert.equal(merged[0].slide?.headline, 'Águas no Deserto');
});

test('PowerPoint + Word wizard flow defaults AI selection to original and isolates other flows', () => {
  assert.equal(isUploadedDeckSermon('dual-pdf'), true);
  assert.equal(isUploadedDeckSermon('active-sermon', ['PowerPoint + Word']), true);
  assert.equal(isUploadedDeckSermon('active-sermon', ['PowerPoint Original']), true);
  assert.equal(isUploadedDeckSermon('new-idea'), false);

  const deckConfig = resolveWizardPresentationConfig({
    isUploadedDeck: true,
    visualStyle: 'ai',
    backgroundMode: 'per-topic',
  });
  assert.equal(deckConfig.allowAiVisualStyleChoice, false);
  assert.equal(deckConfig.allowBackgroundModeChoice, false);
  assert.equal(deckConfig.allowAiSlideRegeneration, false);
  assert.equal(deckConfig.preserveOriginalVisual, true);
  assert.equal(deckConfig.visualStyle, 'original');
  assert.equal(deckConfig.backgroundMode, 'single');

  const customDeckStyleConfig = resolveWizardPresentationConfig({
    isUploadedDeck: true,
    visualStyle: 'cinematic',
    backgroundMode: 'per-topic',
  });
  assert.equal(customDeckStyleConfig.allowAiVisualStyleChoice, false);
  assert.equal(customDeckStyleConfig.allowBackgroundModeChoice, false);
  assert.equal(customDeckStyleConfig.allowAiSlideRegeneration, false);
  assert.equal(customDeckStyleConfig.preserveOriginalVisual, true);
  assert.equal(customDeckStyleConfig.visualStyle, 'original');
  assert.equal(customDeckStyleConfig.backgroundMode, 'single');

  const ideaConfig = resolveWizardPresentationConfig({
    isUploadedDeck: false,
    visualStyle: 'ai',
    backgroundMode: 'per-topic',
  });
  assert.equal(ideaConfig.allowAiVisualStyleChoice, true);
  assert.equal(ideaConfig.allowBackgroundModeChoice, true);
  assert.equal(ideaConfig.allowAiSlideRegeneration, true);
  assert.equal(ideaConfig.preserveOriginalVisual, false);
  assert.equal(ideaConfig.visualStyle, 'ai');
  assert.equal(ideaConfig.backgroundMode, 'per-topic');
});

test('Import modal hides AI creation path for direct-pptx and dual-pdf while leaving single outline untouched', () => {
  const directPolicy = resolveImportCreationPolicy('direct-pptx');
  assert.equal(directPolicy.showAiCreationChoice, false);
  assert.equal(directPolicy.defaultCreationPath, 'manual');
  assert.equal(directPolicy.forcedCreationPath, 'manual');

  const dualPolicy = resolveImportCreationPolicy('dual-pdf');
  assert.equal(dualPolicy.showAiCreationChoice, false);
  assert.equal(dualPolicy.defaultCreationPath, 'manual');
  assert.equal(dualPolicy.forcedCreationPath, 'manual');

  const singlePolicy = resolveImportCreationPolicy('single');
  assert.equal(singlePolicy.showAiCreationChoice, true);
  assert.equal(singlePolicy.defaultCreationPath, 'ai');
  assert.equal(singlePolicy.forcedCreationPath, null);
});

test('shiftTopicPrimaryScripture shifts passage to target topic and updates supporting scriptures', () => {
  const topics: SermonTopic[] = [
    {
      id: 't1',
      order: 1,
      title: 'Tópico 1',
      targetMinutes: 5,
      notes: ['Nota 1'],
      scriptureReference: 'João 10:10',
      scriptureText: 'O ladrão não vem senão para roubar...',
      supportingScriptures: [{ reference: 'Salmos 23:1', text: 'O Senhor é o meu pastor' }],
    },
    {
      id: 't2',
      order: 2,
      title: 'Tópico 2',
      targetMinutes: 5,
      notes: ['Nota 2'],
      scriptureReference: 'Romanos 8:28',
      scriptureText: 'Todas as coisas cooperam...',
    },
  ];

  // Shift João 10:10 from t1 to t2 (direction: next)
  const updated = shiftTopicPrimaryScripture(topics, 't1', 'next');

  // t1 had Salmos 23:1 as supporting scripture, so it promotes to primary!
  assert.equal(updated[0].scriptureReference, 'Salmos 23:1');
  assert.equal(updated[0].scriptureText, 'O Senhor é o meu pastor');
  assert.equal(updated[0].supportingScriptures, undefined);

  // t2 already had Romanos 8:28, so João 10:10 was added to supportingScriptures!
  assert.equal(updated[1].scriptureReference, 'Romanos 8:28');
  assert.equal(updated[1].supportingScriptures?.length, 1);
  assert.equal(updated[1].supportingScriptures?.[0].reference, 'João 10:10');

  // Shift Salmos 23:1 to empty target
  const topicsEmptyTarget: SermonTopic[] = [
    {
      id: 't1',
      order: 1,
      title: 'Tópico 1',
      targetMinutes: 5,
      notes: [],
      scriptureReference: 'Gênesis 1:1',
      scriptureText: 'No princípio...',
    },
    {
      id: 't2',
      order: 2,
      title: 'Tópico 2',
      targetMinutes: 5,
      notes: [],
    },
  ];
  const shiftedToEmpty = shiftTopicPrimaryScripture(topicsEmptyTarget, 't1', 'next');
  assert.equal(shiftedToEmpty[0].scriptureReference, undefined);
  assert.equal(shiftedToEmpty[1].scriptureReference, 'Gênesis 1:1');
  assert.equal(shiftedToEmpty[1].scriptureText, 'No princípio...');
});

test('shiftTopicSupportingScripture shifts complementary scripture between topics', () => {
  const topics: SermonTopic[] = [
    {
      id: 't1',
      order: 1,
      title: 'Tópico 1',
      targetMinutes: 5,
      notes: [],
      scriptureReference: 'João 3:16',
      supportingScriptures: [
        { reference: '1 João 4:8', text: 'Deus é amor.' },
        { reference: 'Romanos 5:8', text: 'Mas Deus prova o seu próprio amor...' },
      ],
    },
    {
      id: 't2',
      order: 2,
      title: 'Tópico 2',
      targetMinutes: 5,
      notes: [],
    },
  ];

  // Shift 1 João 4:8 from t1 to t2
  const result = shiftTopicSupportingScripture(topics, 't1', 0, 'next');
  assert.equal(result[0].supportingScriptures?.length, 1);
  assert.equal(result[0].supportingScriptures?.[0].reference, 'Romanos 5:8');

  // Target t2 had no scriptureReference, so it became primary!
  assert.equal(result[1].scriptureReference, '1 João 4:8');
  assert.equal(result[1].scriptureText, 'Deus é amor.');
});


