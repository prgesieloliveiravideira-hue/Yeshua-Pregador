import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyInlineFormattingToSelection,
  collectOutlineVerses,
  getFormatsAtRange,
  hasFormattingMarkers,
  notesToStyledChars,
  outlineVerseToBibleVerse,
  parseRichInlineStyledRuns,
  parseRichInlineTokens,
  stripFormattingMarkers,
  stripOuterQuotes,
  styledCharsToNotes,
  toggleRichStyleOnRange,
} from './sermonFormatting';
import type { Sermon } from '../types';

test('WYSIWYG StyledChar model toggles bold, highlight, and underline cleanly with overlapping/multi-line ranges', () => {
  const initialNotes = [
    'Quando olhamos para as tempestades do cotidiano.',
    'Deus trabalha em todas as coisas.',
  ];
  let chars = notesToStyledChars(initialNotes);

  // Highlight "tempestades" (index 23..34)
  const text = chars.map((c) => c.ch).join('');
  const tStart = text.indexOf('tempestades');
  const tEnd = tStart + 'tempestades'.length;

  let res = toggleRichStyleOnRange(chars, tStart, tEnd, 'highlight');
  assert.equal(res.applied, true);
  chars = res.nextChars;
  assert.deepEqual(getFormatsAtRange(chars, tStart, tEnd), {
    bold: false,
    highlight: true,
    underline: false,
  });
  assert.equal(
    styledCharsToNotes(chars)[0],
    'Quando olhamos para as ==tempestades== do cotidiano.'
  );

  // Partially overlap bold on "estades do" (crossing highlight boundary!)
  const bStart = text.indexOf('estades do');
  const bEnd = bStart + 'estades do'.length;
  res = toggleRichStyleOnRange(chars, bStart, bEnd, 'bold');
  assert.equal(res.applied, true);
  chars = res.nextChars;

  // Roundtrip through markup and back into StyledChar[] must preserve exact per-char flags
  const roundtripped = notesToStyledChars(styledCharsToNotes(chars));
  assert.deepEqual(roundtripped, chars);

  // Toggle highlight OFF ("desgrifar") on "tempestades"
  res = toggleRichStyleOnRange(chars, tStart, tEnd, 'highlight');
  assert.equal(res.applied, false);
  chars = res.nextChars;
  assert.equal(
    styledCharsToNotes(chars)[0],
    'Quando olhamos para as temp**estades do** cotidiano.'
  );
  assert.equal(
    stripFormattingMarkers(styledCharsToNotes(chars)[0]),
    'Quando olhamos para as tempestades do cotidiano.'
  );

  // Multi-line underline across both lines
  res = toggleRichStyleOnRange(chars, tStart, chars.length, 'underline');
  assert.equal(res.applied, true);
  const finalNotes = styledCharsToNotes(res.nextChars);
  assert.equal(finalNotes.length, 2);
  assert.equal(finalNotes[1], '__Deus trabalha em todas as coisas.__');
  assert.deepEqual(notesToStyledChars(finalNotes), res.nextChars);
});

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

test('applyInlineFormattingToSelection wraps, toggles, stacks, and handles collapsed cursors and multi-line selections', () => {
  // 1. Wrap selected word (preserving outer trailing space)
  const base = 'A prosperidade bíblica vai além';
  const boldRes = applyInlineFormattingToSelection(base, 2, 15, 'bold'); // "prosperidade "
  assert.equal(boldRes.nextText, 'A **prosperidade** bíblica vai além');
  assert.equal(
    boldRes.nextText.slice(boldRes.nextSelectionStart, boldRes.nextSelectionEnd),
    'prosperidade'
  );

  // 2. Stack highlight onto the same kept selection
  const stackedRes = applyInlineFormattingToSelection(
    boldRes.nextText,
    boldRes.nextSelectionStart,
    boldRes.nextSelectionEnd,
    'highlight'
  );
  assert.equal(stackedRes.nextText, 'A **==prosperidade==** bíblica vai além');
  assert.equal(
    stackedRes.nextText.slice(stackedRes.nextSelectionStart, stackedRes.nextSelectionEnd),
    'prosperidade'
  );

  // 3. Toggle highlight back off when inner word is selected
  const toggledOffHighlight = applyInlineFormattingToSelection(
    stackedRes.nextText,
    stackedRes.nextSelectionStart,
    stackedRes.nextSelectionEnd,
    'highlight'
  );
  assert.equal(toggledOffHighlight.nextText, 'A **prosperidade** bíblica vai além');

  // 4. Toggle bold off when outer **prosperidade** is selected
  const toggledOffOuter = applyInlineFormattingToSelection(
    toggledOffHighlight.nextText,
    2,
    18,
    'bold'
  );
  assert.equal(toggledOffOuter.nextText, 'A prosperidade bíblica vai além');

  // 5. Collapsed cursor inserts placeholder and selects it
  const collapsed = applyInlineFormattingToSelection('Deus é bom.', 11, 11, 'underline');
  assert.equal(collapsed.nextText, 'Deus é bom.__texto sublinhado__');
  assert.equal(
    collapsed.nextText.slice(collapsed.nextSelectionStart, collapsed.nextSelectionEnd),
    'texto sublinhado'
  );

  // 6. Multi-line selection wraps each non-empty line independently
  const multi = applyInlineFormattingToSelection('Linha 1\n\nLinha 2', 0, 16, 'highlight');
  assert.equal(multi.nextText, '==Linha 1==\n\n==Linha 2==');
});

test('parseRichInlineStyledRuns and hasFormattingMarkers handle combined and nested styles', () => {
  assert.equal(hasFormattingMarkers('Texto simples'), false);
  assert.equal(hasFormattingMarkers('Texto ==destacado=='), true);

  const runs = parseRichInlineStyledRuns('Palavra **==viva== e __forte__**!');
  assert.deepEqual(runs, [
    { content: 'Palavra ', bold: false, highlight: false, underline: false },
    { content: 'viva', bold: true, highlight: true, underline: false },
    { content: ' e ', bold: true, highlight: false, underline: false },
    { content: 'forte', bold: true, highlight: false, underline: true },
    { content: '!', bold: false, highlight: false, underline: false },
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
