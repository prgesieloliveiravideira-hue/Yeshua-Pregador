import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alignVerbatimParagraphsToTopics,
  auditVerbatimCoverage,
  groupVerbatimLinesIntoSections,
  splitVerbatimLines,
} from './verbatimOutline';

test('splitVerbatimLines preserves every word, punctuation mark, and line order without markdown injection', () => {
  const raw = '  Título da Mensagem  \r\n\r\nPrimeiro parágrafo com fé, esperança e amor (1 Coríntios 13:13).\r\n   \nÚltima frase exata!  ';
  const lines = splitVerbatimLines(raw);
  assert.deepEqual(lines, [
    'Título da Mensagem',
    'Primeiro parágrafo com fé, esperança e amor (1 Coríntios 13:13).',
    'Última frase exata!',
  ]);
});

test('groupVerbatimLinesIntoSections keeps the first line and 100% of long documents without truncating at 20 lines', () => {
  const bodyLines = Array.from({ length: 35 }, (_, i) => `Parágrafo número ${i + 1} exatamente como no Word original.`);
  const raw = ['A Graça Que Transforma', ...bodyLines].join('\n');

  const { sermonTitle, sections } = groupVerbatimLinesIntoSections(raw, 'Fallback');
  assert.equal(sermonTitle, 'A Graça Que Transforma');
  const allNotes = sections.map((s) => s.notes);
  const audit = auditVerbatimCoverage(raw, allNotes);

  assert.equal(audit.isExact, true);
  assert.equal(audit.missingWords, 0);
  assert.equal(audit.addedWords, 0);
  assert.equal(allNotes.flat().length, 36);
});

test('groupVerbatimLinesIntoSections handles numbered headings while preserving heading text verbatim in notes', () => {
  const raw = [
    'Fidelidade no Deserto',
    '1. A Promessa Mantida',
    'Deus não esquece suas alianças mesmo em tempos secos.',
    '2. O Pão do Céu',
    'Cada manhã traz nova misericórdia segundo Lamentações 3:22-23.',
  ].join('\n');

  const { sermonTitle, sections } = groupVerbatimLinesIntoSections(raw);
  assert.equal(sermonTitle, 'Fidelidade no Deserto');
  assert.equal(sections.length, 3);
  const audit = auditVerbatimCoverage(raw, sections.map((s) => s.notes));
  assert.equal(audit.isExact, true);
  assert.equal(audit.missingWords, 0);
  assert.equal(audit.addedWords, 0);
});

test('alignVerbatimParagraphsToTopics maps 100% of original paragraphs monotonically and discards AI rewrites/additions', () => {
  const sourceDoc = [
    'Introdução: hoje vamos refletir sobre coragem e obediência diante da tempestade.',
    'Quando Pedro saiu do barco, os olhos dele estavam fixos em Jesus.',
    'A primeira lição é que a tempestade nunca cancela o chamado do Mestre.',
    'Mesmo com o vento contrário, a voz de Cristo traz paz ao coração.',
    'Conclusão: dê o próximo passo de fé agora e confie totalmente no Senhor.',
  ].join('\n');

  // Simulated AI output that summarized, dropped paragraph 4, and added invented words!
  const aiTopics = [
    {
      title: 'Capa',
      notes: ['TEXTO INVENTADO PELA IA: coragem e tempestade em Pedro no barco.'],
    },
    {
      title: 'Lição 1',
      notes: ['Resumo feito pela IA sobre tempestade e chamado.'],
    },
    {
      title: 'Apelo',
      notes: ['Frase extra adicionada pela IA: dê o passo de fé agora.'],
    },
  ];

  const aligned = alignVerbatimParagraphsToTopics(sourceDoc, aiTopics);
  assert.equal(aligned.length, 3);

  // Every single paragraph must be 100% verbatim in exact order, with ZERO AI words
  const audit = auditVerbatimCoverage(sourceDoc, aligned);
  assert.equal(audit.isExact, true);
  assert.equal(audit.missingWords, 0);
  assert.equal(audit.addedWords, 0);

  const flat = aligned.flat();
  assert.ok(flat.includes('Mesmo com o vento contrário, a voz de Cristo traz paz ao coração.'));
  assert.ok(!flat.some((l) => l.includes('TEXTO INVENTADO')));
  assert.ok(!flat.some((l) => l.includes('Resumo feito pela IA')));
  assert.ok(!flat.some((l) => l.includes('Frase extra adicionada')));
});

test('alignVerbatimParagraphsToTopics allows empty slide topics when there are more slides than paragraphs without inventing text', () => {
  const sourceDoc = ['Abertura única.', 'Fechamento final.'].join('\n');
  const aligned = alignVerbatimParagraphsToTopics(sourceDoc, [
    { title: 'Slide 1', notes: ['Abertura única.'] },
    { title: 'Slide 2', notes: ['Transição vazia'] },
    { title: 'Slide 3', notes: ['Transição visual'] },
    { title: 'Slide 4', notes: ['Fechamento final.'] },
  ]);

  assert.equal(aligned.length, 4);
  const audit = auditVerbatimCoverage(sourceDoc, aligned);
  assert.equal(audit.isExact, true);
  assert.equal(audit.addedWords, 0);
  assert.equal(audit.missingWords, 0);
});
