import test from 'node:test';
import assert from 'node:assert/strict';
import { createDualPdfJobStore } from './dualPdfJobs';
import type { OutlineImportAudit, Sermon } from '../src/types';

const sampleSermon: Sermon = {
  id: 'sermon-test-1',
  title: 'Esperança Viva',
  theme: 'Fé',
  mainPassage: 'Hebreus 11:1',
  targetTotalMinutes: 35,
  createdAt: '2026-12-15',
  updatedAt: '2026-12-15',
  speakerNotes: '',
  tags: ['PowerPoint + Word'],
  topics: [
    {
      id: 'top-1',
      order: 1,
      title: 'Introdução',
      targetMinutes: 35,
      notes: ['Ponto 1'],
      completed: false,
    },
  ],
};

const sampleAudit: OutlineImportAudit = {
  fileName: 'slides.pptx + esboco.docx',
  fileFormat: 'pdf',
  extractedCharacters: 120,
  totalBibleVersesDetected: 1,
  totalBibleVersesPreserved: 1,
  reconciledCount: 0,
  verses: [],
};

test('createDualPdfJobStore tracks processing -> stage updates -> completed cleanly', () => {
  const store = createDualPdfJobStore();
  const job = store.createJob('Iniciando cruzamento...');
  assert.equal(job.status, 'processing');
  assert.equal(job.stageLabel, 'Iniciando cruzamento...');

  store.updateStage(job.id, 'Analisando slides...');
  assert.equal(store.getJob(job.id)?.stageLabel, 'Analisando slides...');

  const done = store.completeJob(job.id, { sermon: sampleSermon, audit: sampleAudit });
  assert.equal(done?.status, 'completed');
  assert.equal(store.getJob(job.id)?.sermon?.title, 'Esperança Viva');
  assert.equal(store.getJob(job.id)?.audit?.fileName, 'slides.pptx + esboco.docx');

  // updateStage after completion must be a no-op
  store.updateStage(job.id, 'Não deve sobrescrever');
  assert.equal(store.getJob(job.id)?.status, 'completed');
});

test('createDualPdfJobStore tracks failures with status codes and prunes bounded/expired jobs', () => {
  const store = createDualPdfJobStore({ ttlMs: 10, maxJobs: 2 });
  const j1 = store.createJob('Job 1');
  store.failJob(j1.id, 'Arquivo inválido', 400);
  assert.equal(store.getJob(j1.id)?.status, 'failed');
  assert.equal(store.getJob(j1.id)?.statusCode, 400);
  assert.equal(store.getJob(j1.id)?.error, 'Arquivo inválido');

  const j2 = store.createJob('Job 2');
  const j3 = store.createJob('Job 3');
  assert.equal(store.size(), 2);
  assert.equal(store.getJob(j1.id), null);
  assert.ok(store.getJob(j2.id));
  assert.ok(store.getJob(j3.id));

  store.pruneExpired(Date.now() + 100);
  assert.equal(store.size(), 0);
});
