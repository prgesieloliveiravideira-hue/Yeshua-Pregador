import crypto from 'crypto';
import type { OutlineImportAudit, Sermon } from '../src/types';

export type DualPdfJobStatus = 'processing' | 'completed' | 'failed';

export interface DualPdfJobRecord {
  id: string;
  status: DualPdfJobStatus;
  stageLabel: string;
  createdAt: number;
  updatedAt: number;
  finishedAt?: number;
  sermon?: Sermon;
  audit?: OutlineImportAudit;
  error?: string;
  statusCode?: number;
}

const DEFAULT_JOB_TTL_MS = 15 * 60 * 1000;
const MAX_STORED_JOBS = 60;

export function createDualPdfJobStore(options?: { ttlMs?: number; maxJobs?: number }) {
  const ttlMs = options?.ttlMs ?? DEFAULT_JOB_TTL_MS;
  const maxJobs = options?.maxJobs ?? MAX_STORED_JOBS;
  const jobs = new Map<string, DualPdfJobRecord>();

  const pruneExpired = (now = Date.now()) => {
    for (const [id, job] of jobs.entries()) {
      const refTime = job.finishedAt ?? job.updatedAt;
      if (now - refTime > ttlMs) {
        jobs.delete(id);
      }
    }
    if (jobs.size > maxJobs) {
      const oldestFirst = Array.from(jobs.values()).sort((a, b) => a.createdAt - b.createdAt);
      const toRemove = jobs.size - maxJobs;
      for (let i = 0; i < toRemove; i++) {
        jobs.delete(oldestFirst[i].id);
      }
    }
  };

  const createJob = (initialStage = 'Cruzando slides e mensagem com a IA...'): DualPdfJobRecord => {
    const now = Date.now();
    const record: DualPdfJobRecord = {
      id: crypto.randomUUID(),
      status: 'processing',
      stageLabel: initialStage,
      createdAt: now,
      updatedAt: now,
    };
    jobs.set(record.id, record);
    pruneExpired(now);
    return record;
  };

  const updateStage = (jobId: string, stageLabel: string): void => {
    const existing = jobs.get(jobId);
    if (!existing || existing.status !== 'processing') return;
    existing.stageLabel = stageLabel;
    existing.updatedAt = Date.now();
  };

  const completeJob = (
    jobId: string,
    payload: { sermon: Sermon; audit: OutlineImportAudit }
  ): DualPdfJobRecord | null => {
    const existing = jobs.get(jobId);
    if (!existing) return null;
    const now = Date.now();
    existing.status = 'completed';
    existing.stageLabel = 'Cruzamento concluído!';
    existing.sermon = payload.sermon;
    existing.audit = payload.audit;
    existing.updatedAt = now;
    existing.finishedAt = now;
    return existing;
  };

  const failJob = (
    jobId: string,
    error: string,
    statusCode = 502
  ): DualPdfJobRecord | null => {
    const existing = jobs.get(jobId);
    if (!existing) return null;
    const now = Date.now();
    existing.status = 'failed';
    existing.error = error;
    existing.statusCode = statusCode;
    existing.updatedAt = now;
    existing.finishedAt = now;
    return existing;
  };

  const getJob = (jobId: string): DualPdfJobRecord | null => {
    pruneExpired();
    return jobs.get(jobId) ?? null;
  };

  const size = () => jobs.size;

  return {
    createJob,
    updateStage,
    completeJob,
    failJob,
    getJob,
    pruneExpired,
    size,
  };
}
