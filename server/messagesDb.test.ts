import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ensureMessagesSchema,
  getDatabaseConfigDiagnostic,
  getDatabaseUrl,
  listMessages,
  sanitizeBackgroundRecord,
  sanitizeDatabaseErrorMessage,
  sanitizeEventRecord,
  sanitizePreferencesRecord,
  sanitizeSermonRecord,
  softDeleteMessage,
  upsertMessages,
  verifyOptionalAccessKey,
  type SqlRunner,
} from './messagesDb';
import { sendApiError, type VercelLikeResponse } from '../api/_helpers';

function createMockSql(handler: (queryText: string, params: unknown[]) => unknown) {
  const calls: Array<{ text: string; values: unknown[] }> = [];
  const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?');
    calls.push({ text, values });
    return Promise.resolve(handler(text, values));
  }) as unknown as SqlRunner;
  return { sql: fn, calls };
}

describe('messagesDb (Neon Postgres)', () => {
  it('validates and sanitizes sermon, event, background, and preference records', () => {
    const bad = sanitizeSermonRecord({ title: 'Missing ID' });
    assert.equal(bad, null);

    const validSermon = sanitizeSermonRecord({
      id: 'sermon-123/bad',
      title: '  A Graça  ',
      topics: [],
    });
    assert.ok(validSermon);
    assert.equal(validSermon?.title, 'A Graça');
    assert.ok(!validSermon?.id.includes('/'));

    assert.equal(sanitizeEventRecord({ title: 'No ID' }), null);
    assert.ok(sanitizeEventRecord({ id: 'ev-1', title: 'Culto' }));

    assert.equal(
      sanitizeBackgroundRecord({ id: 'bg-1', name: 'XSS', dataUrl: 'javascript:alert(1)' }),
      null
    );
    assert.ok(
      sanitizeBackgroundRecord({
        id: 'bg-1',
        name: 'Fundo',
        dataUrl: 'https://example.public.blob.vercel-storage.com/bg.webp',
      })
    );

    const prefs = sanitizePreferencesRecord({
      bibleVersion: 'NVT',
      slideTheme: 'invalid-theme',
      uiTheme: 'dark',
      folders: ['Cultos', '', 'Estudos'],
    });
    assert.deepEqual(prefs, {
      bibleVersion: 'NVT',
      uiTheme: 'dark',
      folders: ['Cultos', 'Estudos'],
    });
  });

  it('auto-creates schema tables idempotently using parameterized SQL', async () => {
    const { sql, calls } = createMockSql(() => []);
    await ensureMessagesSchema(sql);
    const joined = calls.map((c) => c.text).join('\n');
    assert.match(joined, /CREATE TABLE IF NOT EXISTS yeshua_messages/i);
    assert.match(joined, /CREATE TABLE IF NOT EXISTS yeshua_events/i);
    assert.match(joined, /CREATE TABLE IF NOT EXISTS yeshua_backgrounds/i);
    assert.match(joined, /CREATE TABLE IF NOT EXISTS yeshua_preferences/i);
  });

  it('upserts messages, lists active vs deleted tombstones, and soft-deletes safely', async () => {
    const { sql, calls } = createMockSql((text) => {
      if (/SELECT id, data, deleted/i.test(text)) {
        return [
          {
            id: 'msg-1',
            deleted: false,
            data: { id: 'msg-1', title: 'Fé Viva', topics: [], createdAt: '2026-01-01', updatedAt: '2026-01-02' },
          },
          {
            id: 'msg-2',
            deleted: true,
            data: { id: 'msg-2', deleted: true },
          },
        ];
      }
      return [];
    });

    const upsertRes = await upsertMessages(
      [
        { id: 'msg-1', title: 'Fé Viva', topics: [] },
        { invalid: true },
      ],
      'default',
      sql
    );
    assert.equal(upsertRes.saved.length, 1);
    assert.equal(upsertRes.skipped, 1);
    assert.ok(calls.some((c) => /INSERT INTO yeshua_messages/i.test(c.text)));

    const listRes = await listMessages('default', sql);
    assert.equal(listRes.messages.length, 1);
    assert.equal(listRes.messages[0].title, 'Fé Viva');
    assert.deepEqual(listRes.deletedMessageIds, ['msg-2']);

    const deleted = await softDeleteMessage('msg-1', 'default', sql);
    assert.equal(deleted, true);
    assert.ok(calls.some((c) => /deleted = TRUE/i.test(c.text)));
  });

  it('allows open access when APP_ACCESS_KEY is unset and enforces timing-safe match when set', () => {
    const prev = process.env.APP_ACCESS_KEY;
    try {
      delete process.env.APP_ACCESS_KEY;
      assert.equal(verifyOptionalAccessKey(undefined), true);

      process.env.APP_ACCESS_KEY = 'igreja-segredo-2026';
      assert.equal(verifyOptionalAccessKey(undefined), false);
      assert.equal(verifyOptionalAccessKey('Bearer errada'), false);
      assert.equal(verifyOptionalAccessKey('Bearer igreja-segredo-2026'), true);
      assert.equal(verifyOptionalAccessKey('igreja-segredo-2026'), true);
    } finally {
      if (prev === undefined) delete process.env.APP_ACCESS_KEY;
      else process.env.APP_ACCESS_KEY = prev;
    }
  });

  it('resolves DATABASE_URL with POSTGRES_URL and POSTGRES_PRISMA_URL fallbacks without leaking secrets', () => {
    const keys = [
      'DATABASE_URL',
      'POSTGRES_URL',
      'POSTGRES_PRISMA_URL',
      'DATABASE_URL_UNPOOLED',
      'POSTGRES_URL_NON_POOLING',
      'NEON_DATABASE_URL',
    ] as const;
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    try {
      for (const k of keys) delete process.env[k];
      assert.equal(getDatabaseUrl(), '');
      assert.equal(getDatabaseConfigDiagnostic().configured, false);

      process.env.POSTGRES_PRISMA_URL = 'postgresql://user:pass@host/db?sslmode=require';
      assert.equal(getDatabaseUrl(), 'postgresql://user:pass@host/db?sslmode=require');
      assert.equal(getDatabaseConfigDiagnostic().envSource, 'POSTGRES_PRISMA_URL');

      process.env.POSTGRES_URL = 'postgres://user:pass@pooler/db?sslmode=require';
      assert.equal(getDatabaseUrl(), 'postgres://user:pass@pooler/db?sslmode=require');
      assert.equal(getDatabaseConfigDiagnostic().envSource, 'POSTGRES_URL');

      process.env.DATABASE_URL = 'postgresql://user:pass@primary/db?sslmode=require';
      assert.equal(getDatabaseConfigDiagnostic().envSource, 'DATABASE_URL');

      const scrubbed = sanitizeDatabaseErrorMessage(
        'Connection refused for postgresql://admin:supersecret@ep-xyz.neon.tech/neondb'
      );
      assert.ok(!scrubbed.includes('supersecret'));
      assert.match(scrubbed, /\[DATABASE_URL_OCULTADA\]/);
    } finally {
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  it('does not mask real runtime DB errors containing DATABASE_URL as 503 DATABASE_NOT_CONFIGURED', () => {
    let statusCode = 0;
    let body: unknown = null;
    const mockRes = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: unknown) {
        body = payload;
        return this;
      },
      setHeader() {
        return this;
      },
      end() {},
    } as unknown as VercelLikeResponse;

    const realErr = Object.assign(
      new Error('invalid ssl param in DATABASE_URL postgres://u:secret@host/db'),
      { code: '08006' }
    );
    sendApiError(mockRes, realErr, 'Fallback');
    assert.equal(statusCode, 500);
    assert.equal((body as { code?: string }).code, '08006');
    assert.ok(!String((body as { error?: string }).error).includes('secret'));
    assert.match(String((body as { error?: string }).error), /invalid ssl param/i);
  });
});
