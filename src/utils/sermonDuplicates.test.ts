import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Sermon } from '../types/index.ts';
import {
  buildFreshSermonCopy,
  computeNextVersionTitle,
  findDuplicateSermon,
} from './sermonDuplicates.ts';

function makeSermon(overrides: Partial<Sermon>): Sermon {
  return {
    id: overrides.id || 'sermon-1',
    title: overrides.title || 'A Graça de Deus',
    theme: overrides.theme || 'Tema',
    mainPassage: overrides.mainPassage || 'Efésios 2:8',
    targetTotalMinutes: overrides.targetTotalMinutes || 30,
    createdAt: overrides.createdAt || '2026-12-01',
    updatedAt: overrides.updatedAt || '2026-12-01T10:00:00.000Z',
    topics: overrides.topics || [
      {
        id: 'top-1',
        order: 1,
        title: '1. Introdução',
        targetMinutes: 10,
        notes: ['Nota inicial'],
        completed: true,
      },
    ],
    ...overrides,
  };
}

describe('sermonDuplicates detection and versioning', () => {
  it('detects duplicate sermon titles ignoring case, accents, and extra spaces', () => {
    const existing = [makeSermon({ id: 's-1', title: 'A Graça Transformadora' })];
    const match = findDuplicateSermon(existing, { title: '  a graca   transformadora  ' });

    assert.ok(match);
    assert.equal(match.existing.id, 's-1');
    assert.equal(match.reason, 'title');
    assert.equal(match.nextVersionTitle, 'a graca transformadora versão 2');
    // Clean canonical version label preserves user input trimmed:
    const cleanMatch = findDuplicateSermon(existing, { title: 'A Graça Transformadora' });
    assert.equal(cleanMatch?.nextVersionTitle, 'A Graça Transformadora versão 2');
    assert.equal(cleanMatch?.nextVersionNumber, 2);
  });

  it('detects duplicate source fileName even when the sermon title is different', () => {
    const existing = [
      makeSermon({
        id: 's-pdf-1',
        title: 'Mensagem de Domingo',
        importAudit: {
          fileName: 'Culto_Esperança.pdf',
          fileFormat: 'pdf',
          extractedCharacters: 1200,
          totalBibleVersesDetected: 4,
          totalBibleVersesPreserved: 4,
          reconciledCount: 4,
          verses: [],
        },
      }),
    ];

    const match = findDuplicateSermon(existing, {
      title: 'Título Novo Diferente',
      importAudit: {
        fileName: 'culto_esperanca.pdf',
        fileFormat: 'pdf',
        extractedCharacters: 1500,
        totalBibleVersesDetected: 5,
        totalBibleVersesPreserved: 5,
        reconciledCount: 5,
        verses: [],
      },
    });

    assert.ok(match);
    assert.equal(match.existing.id, 's-pdf-1');
    assert.equal(match.reason, 'file');
    assert.equal(match.matchedFileName, 'culto_esperanca.pdf');
    assert.equal(match.nextVersionTitle, 'Título Novo Diferente versão 2');
  });

  it('increments versão 2, versão 3, versão 4 sequentially without colliding', () => {
    const s1 = makeSermon({ id: 's-1', title: 'Fé que Vence' });
    const v2 = computeNextVersionTitle([s1], 'Fé que Vence');
    assert.equal(v2.title, 'Fé que Vence versão 2');
    assert.equal(v2.versionNumber, 2);

    const s2 = makeSermon({ id: 's-2', title: 'Fé que Vence versão 2' });
    const v3 = computeNextVersionTitle([s1, s2], 'Fé que Vence');
    assert.equal(v3.title, 'Fé que Vence versão 3');
    assert.equal(v3.versionNumber, 3);

    const s3 = makeSermon({ id: 's-3', title: 'Fé que Vence versão 3' });
    const v4 = computeNextVersionTitle([s1, s2, s3], 'Fé que Vence versão 2');
    assert.equal(v4.title, 'Fé que Vence versão 4');
    assert.equal(v4.versionNumber, 4);
  });

  it('returns null when neither title nor filename matches', () => {
    const existing = [makeSermon({ id: 's-1', title: 'Salmo 23' })];
    assert.equal(findDuplicateSermon(existing, { title: 'Salmo 91' }), null);
  });

  it('builds a 100% fresh sermon copy with new unique IDs and zero carried-over data from old sermon', () => {
    const oldSermon = makeSermon({
      id: 'sermon-shared',
      title: 'Palavra Antiga',
      speakerNotes: 'Anotação velha',
      isFavorite: true,
      preachedRecords: [{ id: 'rec-old', date: '2026-01-10', locationNotes: 'Igreja Antiga' }],
      topics: [
        {
          id: 'top-shared',
          order: 1,
          title: 'Tópico Antigo',
          targetMinutes: 15,
          notes: ['Velho'],
          completed: true,
        },
      ],
    });

    const incomingNew = makeSermon({
      id: 'sermon-shared', // Simulate ID collision
      title: 'Palavra Antiga',
      speakerNotes: '',
      isFavorite: false,
      topics: [
        {
          id: 'top-shared',
          order: 1,
          title: 'Tópico Novo',
          targetMinutes: 20,
          notes: ['Conteúdo 100% novo'],
          completed: true,
          slide: {
            topicId: 'top-shared',
            layout: 'hero',
            theme: 'gold',
            headline: 'Slide Novo',
            keyPoints: ['Ponto A'],
          },
        },
      ],
    });

    const fresh = buildFreshSermonCopy(incomingNew, [oldSermon], {
      overrideTitle: 'Palavra Antiga versão 2',
      nowIso: '2026-12-19T20:00:00.000Z',
    });

    assert.notEqual(fresh.id, oldSermon.id);
    assert.equal(fresh.title, 'Palavra Antiga versão 2');
    assert.equal(fresh.speakerNotes, '');
    assert.equal(fresh.isFavorite, false);
    assert.equal(fresh.preachedRecords, undefined);
    assert.notEqual(fresh.topics[0].id, oldSermon.topics[0].id);
    assert.equal(fresh.topics[0].title, 'Tópico Novo');
    assert.equal(fresh.topics[0].slide?.topicId, fresh.topics[0].id);
    assert.equal(fresh.topics[0].completed, false);
    assert.equal(fresh.createdAt, '2026-12-19');
    assert.equal(fresh.updatedAt, '2026-12-19T20:00:00.000Z');
  });
});
