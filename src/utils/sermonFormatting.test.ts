import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectOutlineVerses,
  outlineVerseToBibleVerse,
  parseRichInlineTokens,
  stripFormattingMarkers,
  stripOuterQuotes,
} from './sermonFormatting';
import type { Sermon } from '../types';

test('parseRichInlineTokens splits highlight, underline, and bold cleanly', () => {
  const tokens = parseRichInlineTokens(
    'Houve um tipo de pessoa: ==os fariseus==. __Enquanto você permanece na fé, é vencedor__. **Amém**!'
  );

  assert.deepEqual(tokens, [
    { type: 'text', content: 'Houve um tipo de pessoa: ' },
    { type: 'highlight', content: 'os fariseus' },
    { type: 'text', content: '. ' },
    { type: 'underline', content: 'Enquanto você permanece na fé, é vencedor' },
    { type: 'text', content: '. ' },
    { type: 'bold', content: 'Amém' },
    { type: 'text', content: '!' },
  ]);
});

test('stripFormattingMarkers and stripOuterQuotes clean prose and verse text', () => {
  assert.equal(
    stripFormattingMarkers('Texto ==destacado== e __sublinhado__ e **forte**.'),
    'Texto destacado e sublinhado e forte.'
  );
  assert.equal(stripOuterQuotes('"Eu venci o mundo."'), 'Eu venci o mundo.');
  assert.equal(stripOuterQuotes('“Em paz me deito.”'), 'Em paz me deito.');
});

test('collectOutlineVerses prioritizes active topic verses and deduplicates', () => {
  const sermon: Sermon = {
    id: 's1',
    title: 'Sete Tipos de Pessoas',
    theme: 'Graça e fé',
    mainPassage: 'Números 13:30-31',
    targetTotalMinutes: 35,
    createdAt: '2026-11-25',
    updatedAt: '2026-11-25',
    topics: [
      {
        id: 't1',
        order: 1,
        title: '1. O Incrédulo',
        scriptureReference: 'Números 13:30-31',
        scriptureText: 'Então, Calebe fez calar o povo perante Moisés...',
        supportingScriptures: [
          { reference: 'Hebreus 11:6', text: 'Sem fé é impossível agradar a Deus.' },
        ],
        targetMinutes: 10,
        notes: ['Nota 1'],
      },
      {
        id: 't2',
        order: 2,
        title: '2. O Murmurador',
        scriptureReference: 'Filipenses 2:14',
        scriptureText: 'Fazei todas as coisas sem murmurações nem contendas.',
        supportingScriptures: [
          { reference: 'Números 13:30-31', text: 'Duplicado que deve ser ignorado' },
        ],
        targetMinutes: 10,
        notes: ['Nota 2'],
      },
    ],
  };

  const verses = collectOutlineVerses(sermon, 1, 'NVI');
  assert.equal(verses.length, 3);
  assert.equal(verses[0].reference, 'Filipenses 2:14');
  assert.equal(verses[0].isCurrentTopic, true);
  assert.equal(verses[1].reference, 'Números 13:30-31');
  assert.equal(verses[1].isCurrentTopic, true);
  assert.equal(verses[2].reference, 'Hebreus 11:6');
  assert.equal(verses[2].isCurrentTopic, false);

  const bv = outlineVerseToBibleVerse(verses[1]);
  assert.equal(bv.book, 'Números');
  assert.equal(bv.chapter, 13);
  assert.equal(bv.verse, 30);
  assert.equal(bv.version, 'NVI');
});
