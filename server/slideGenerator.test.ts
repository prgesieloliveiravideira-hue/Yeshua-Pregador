import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGeneratedSlidesToTopics,
  buildLocalSlidesFallback,
  normalizeGeneratedSlide,
  normalizeSlideLayout,
  stripMarkupForSlidePrompt,
} from './slideGenerator';
import type { SermonTopic } from '../src/types';

test('normalizeSlideLayout preserves valid layouts and assigns sensible position defaults', () => {
  assert.equal(normalizeSlideLayout('points', 0, 4, 3), 'points');
  assert.equal(normalizeSlideLayout('APPEAL', 3, 4, 2), 'appeal');
  assert.equal(normalizeSlideLayout('invalid', 0, 4, 2), 'hero');
  assert.equal(normalizeSlideLayout(undefined, 1, 4, 3), 'points');
  assert.equal(normalizeSlideLayout(undefined, 2, 4, 1), 'scripture');
  assert.equal(normalizeSlideLayout(undefined, 3, 4, 2), 'appeal');
});

test('normalizeGeneratedSlide strips editorial markup, limits bullets, and hydrates canonical Bible text', () => {
  const slide = normalizeGeneratedSlide(
    {
      topicId: 'top-1',
      layout: 'points',
      theme: 'gold',
      eyebrow: '==PODER DA GRAÇA==',
      headline: '**Vencendo o Medo pela Fé**',
      subtitle: '__Confiança firme na Palavra__',
      keyPoints: ['Ponto 1 ==forte==', 'Ponto 2', 'Ponto 3', 'Ponto 4 extra'],
      scriptureReference: 'Romanos 8:28',
    },
    {
      id: 'top-1',
      order: 1,
      title: '1. O Poder da Fé',
      scriptureReference: 'Romanos 8:28',
      notes: ['Texto de exemplo'],
    },
    0,
    3,
    'NVI',
    'noir'
  );

  assert.equal(slide.topicId, 'top-1');
  assert.equal(slide.layout, 'points');
  assert.equal(slide.theme, 'gold');
  assert.equal(slide.eyebrow, 'PODER DA GRAÇA');
  assert.equal(slide.headline, 'Vencendo o Medo pela Fé');
  assert.equal(slide.subtitle, 'Confiança firme na Palavra');
  assert.deepEqual(slide.keyPoints, ['Ponto 1 forte', 'Ponto 2', 'Ponto 3']);
  assert.equal(slide.scriptureReference, 'Romanos 8:28');
  assert.ok(slide.scriptureText && slide.scriptureText.includes('Deus age'));
  assert.equal(slide.visualStyle, 'cinematic');
  assert.equal(slide.backgroundPreset, 'cinematic');
});

test('normalizeGeneratedSlide respects single vs per-topic backgroundMode and resolved visualStyle', () => {
  const topic = {
    id: 'top-2',
    order: 2,
    title: '2. Paz no Vale',
    notes: ['Confiança contínua'],
  };

  const singleSlide = normalizeGeneratedSlide(
    { backgroundPreset: 'dramatic', headline: 'Paz Real' },
    topic,
    1,
    3,
    'NVI',
    'warm',
    { resolvedStyle: 'airy', backgroundMode: 'single' }
  );
  assert.equal(singleSlide.visualStyle, 'airy');
  assert.equal(singleSlide.backgroundPreset, 'airy');

  const perTopicSlide = normalizeGeneratedSlide(
    { backgroundPreset: 'minimal', headline: 'Paz Real' },
    topic,
    1,
    3,
    'NVI',
    'warm',
    { resolvedStyle: 'airy', backgroundMode: 'per-topic' }
  );
  assert.equal(perTopicSlide.visualStyle, 'airy');
  assert.equal(perTopicSlide.backgroundPreset, 'minimal');
});

test('buildLocalSlidesFallback generates styled slides with distinct presets in per-topic mode', () => {
  const slides = buildLocalSlidesFallback({
    request: {
      sermonTitle: 'Luz na Tempestade',
      theme: 'Paz e Esperança',
      mainPassage: 'João 16:33',
      bibleVersion: 'NVI',
      aspectRatio: '4:3',
      backgroundMode: 'per-topic',
      visualStyle: 'dramatic',
      topics: [
        { id: 't1', order: 1, title: '1. A Promessa', notes: ['Cristo venceu o mundo.'] },
        { id: 't2', order: 2, title: '2. O Caminho', notes: ['Permaneça firme na oração.'] },
        { id: 't3', order: 3, title: '3. O Chamado', notes: ['Entregue sua ansiedade hoje.'] },
      ],
    },
  });

  assert.equal(slides.length, 3);
  assert.equal(slides[0].layout, 'hero');
  assert.equal(slides[2].layout, 'appeal');
  assert.ok(slides.every((s) => s.visualStyle === 'dramatic'));
  assert.notEqual(slides[0].backgroundPreset, slides[1].backgroundPreset);
});

test('applyGeneratedSlidesToTopics attaches complete slide object and syncs topic slide fields', () => {
  const topics: SermonTopic[] = [
    {
      id: 't-1',
      order: 1,
      title: 'Introdução',
      scriptureReference: 'Salmos 23:1',
      targetMinutes: 5,
      notes: ['Nota inicial'],
    },
    {
      id: 't-2',
      order: 2,
      title: 'Conclusão',
      scriptureReference: 'Salmos 23:6',
      targetMinutes: 5,
      notes: ['Oração final'],
    },
  ];

  const slides = [
    {
      topicId: 't-1',
      layout: 'hero' as const,
      theme: 'noir' as const,
      eyebrow: 'ABERTURA',
      headline: 'O Bom Pastor Cuida de Nós',
      subtitle: 'Descanso na fidelidade divina',
      keyPoints: ['Presença constante', 'Direção segura'],
      scriptureReference: 'Salmos 23:1',
      scriptureText: 'O Senhor é o meu pastor; de nada terei falta.',
      footerCallout: 'Confie no cuidado do Pai',
    },
    {
      topicId: 't-2',
      layout: 'appeal' as const,
      theme: 'gold' as const,
      eyebrow: 'APELO FINAL',
      headline: 'Bondade Todos os Dias',
      subtitle: 'Consagração e paz',
      keyPoints: ['Entregue a ansiedade', 'Caminhe em paz'],
      scriptureReference: 'Salmos 23:6',
      scriptureText: 'A bondade e a fidelidade me acompanharão todos os dias da minha vida.',
      footerCallout: 'Oração de entrega agora',
    },
  ];

  const merged = applyGeneratedSlidesToTopics(topics, slides);
  assert.equal(merged[0].slide?.headline, 'O Bom Pastor Cuida de Nós');
  assert.equal(merged[0].slideHeadline, 'O Bom Pastor Cuida de Nós');
  assert.equal(merged[0].slideSubtitle, 'Descanso na fidelidade divina');
  assert.deepEqual(merged[0].slideKeyPoints, ['Presença constante', 'Direção segura']);
  assert.equal(merged[0].slideLayout, 'hero');
  assert.equal(merged[1].slide?.layout, 'appeal');
  assert.equal(merged[1].slide?.footerCallout, 'Oração de entrega agora');
});

test('stripMarkupForSlidePrompt removes editorial tokens cleanly', () => {
  assert.equal(
    stripMarkupForSlidePrompt('==Destaque== e __sublinhado__ e **negrito**.'),
    'Destaque e sublinhado e negrito.'
  );
});
