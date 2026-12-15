import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOriginalDeckToSermon,
  buildSermonFromOriginalDeck,
  type ExtractedOriginalSlide,
} from './originalDeckBuilder';
import { resolveTopicSlide } from './slideUtils';
import type { Sermon } from '../types';

test('buildSermonFromOriginalDeck builds ready sermon without AI and preserves every slide faithfully', () => {
  const slides: ExtractedOriginalSlide[] = [
    {
      slideNumber: 1,
      title: 'A Esperança que Não Decepciona',
      bodyLines: ['Introdução do tema', 'Base em Romanos 5:5'],
      notesText: 'Ler com calma e cumprimentar a igreja.',
      imageDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      isFullImageSlide: true,
    },
    {
      slideNumber: 2,
      title: '1. Fé nas Tribulações',
      bodyLines: ['Perseverança gera experiência', 'Experiência gera esperança'],
      notesText: '',
    },
  ];

  const sermon = buildSermonFromOriginalDeck({
    fileName: 'culto_domingo_pronto.pptx',
    fileKind: 'pptx',
    slides,
    nowMs: 1700000000000,
  });

  assert.equal(sermon.title, 'culto domingo pronto');
  assert.equal(sermon.presentationVisualStyle, 'original');
  assert.deepEqual(sermon.tags, ['PowerPoint Original']);
  assert.equal(sermon.topics.length, 2);

  // Slide 1 is full-image snapshot: headline cleared for zero visual overlay, image kept
  assert.equal(sermon.topics[0].title, 'A Esperança que Não Decepciona');
  assert.equal(sermon.topics[0].slide?.preserveOriginalVisual, true);
  assert.equal(sermon.topics[0].slide?.visualStyle, 'original');
  assert.equal(sermon.topics[0].slide?.customBackgroundUrl, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');
  assert.equal(sermon.topics[0].slide?.headline, '');
  assert.deepEqual(sermon.topics[0].notes, ['Ler com calma e cumprimentar a igreja.']);
  assert.equal(sermon.topics[0].scriptureReference, 'Romanos 5:5');

  // Slide 2 has verbatim text only (no stock background)
  assert.equal(sermon.topics[1].slide?.customBackgroundUrl, 'none');
  assert.equal(sermon.topics[1].slide?.headline, '1. Fé nas Tribulações');
  assert.deepEqual(sermon.topics[1].slide?.keyPoints, [
    'Perseverança gera experiência',
    'Experiência gera esperança',
  ]);
  assert.deepEqual(sermon.topics[1].notes, []);

  // resolveTopicSlide preserves original visual and omits artificial "TÓPICO 02" eyebrow
  const resolved = resolveTopicSlide(sermon.topics[1], 1);
  assert.equal(resolved.preserveOriginalVisual, true);
  assert.equal(resolved.eyebrow, undefined);
  assert.equal(resolved.backgroundPreset, undefined);
});

test('applyOriginalDeckToSermon locks exact attached slides 1..N while keeping distributed Word notes and verses', () => {
  const aiSermon: Sermon = {
    id: 'dual-1',
    title: 'Graça Abundante',
    theme: 'Salvação',
    mainPassage: 'Efésios 2:8',
    targetTotalMinutes: 40,
    createdAt: '2026-12-14',
    updatedAt: '2026-12-14',
    presentationVisualStyle: 'cinematic',
    presentationBackgroundMode: 'per-topic',
    topics: [
      {
        id: 't1',
        order: 1,
        title: 'AI Invented Title',
        targetMinutes: 15,
        notes: ['Parágrafo 1 do Word distribuído para o slide 1.'],
        scriptureReference: 'Efésios 2:8',
        scriptureText: 'Pois vocês são salvos pela graça...',
        slide: {
          topicId: 't1',
          layout: 'hero',
          theme: 'noir',
          eyebrow: 'ABERTURA',
          headline: 'AI Invented Headline',
          keyPoints: ['AI invented point'],
          visualStyle: 'cinematic',
          backgroundPreset: 'cinematic',
        },
      },
      {
        id: 't2',
        order: 2,
        title: 'AI Topic 2',
        targetMinutes: 25,
        notes: ['Parágrafo 2 do Word distribuído para o slide 2.'],
        slide: {
          topicId: 't2',
          layout: 'points',
          theme: 'gold',
          headline: 'AI Headline 2',
          keyPoints: ['Bullet IA'],
          visualStyle: 'dramatic',
          backgroundPreset: 'dramatic',
        },
      },
      {
        id: 'extra-ai-slide',
        order: 3,
        title: 'AI Extra Slide That Should Not Exist',
        targetMinutes: 5,
        notes: ['Extra'],
      },
    ],
  };

  const originalSlides: ExtractedOriginalSlide[] = [
    {
      slideNumber: 1,
      title: 'Slide Original 1',
      bodyLines: [],
      notesText: '',
      imageDataUrl: 'data:image/jpeg;base64,SLIDE1',
      isFullImageSlide: true,
    },
    {
      slideNumber: 2,
      title: 'Slide Original 2',
      bodyLines: ['Ponto fiel do PPTX A', 'Ponto fiel do PPTX B'],
      notesText: '',
    },
  ];

  const locked = applyOriginalDeckToSermon(aiSermon, originalSlides, { preserveVisual: true });

  assert.equal(locked.presentationVisualStyle, 'original');
  assert.equal(locked.presentationBackgroundMode, 'single');
  assert.equal(locked.topics.length, 2);

  // Word notes + Bible verse preserved on Slide 1, while Slide 1 visual is locked to attached image
  assert.deepEqual(locked.topics[0].notes, ['Parágrafo 1 do Word distribuído para o slide 1.']);
  assert.equal(locked.topics[0].scriptureReference, 'Efésios 2:8');
  assert.equal(locked.topics[0].slide?.preserveOriginalVisual, true);
  assert.equal(locked.topics[0].slide?.visualStyle, 'original');
  assert.equal(locked.topics[0].slide?.backgroundPreset, undefined);
  assert.equal(locked.topics[0].slide?.customBackgroundUrl, 'data:image/jpeg;base64,SLIDE1');
  assert.equal(locked.topics[0].slide?.headline, '');

  // Slide 2 preserves verbatim PPTX text + Word notes, ignores AI bullets
  assert.deepEqual(locked.topics[1].notes, ['Parágrafo 2 do Word distribuído para o slide 2.']);
  assert.equal(locked.topics[1].slide?.headline, 'Slide Original 2');
  assert.deepEqual(locked.topics[1].slide?.keyPoints, [
    'Ponto fiel do PPTX A',
    'Ponto fiel do PPTX B',
  ]);
  assert.equal(locked.topics[1].slide?.customBackgroundUrl, 'none');
});
