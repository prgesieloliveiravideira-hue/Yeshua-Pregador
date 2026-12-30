import test from 'node:test';
import assert from 'node:assert/strict';
import type { Sermon, ScheduleEvent } from '../types';
import {
  deleteMessageInApi,
  fetchWorkspaceFromApi,
  mergeServerAndLocalEvents,
  mergeServerAndLocalSermons,
  resolveMessagesApiUrl,
  saveMessagesToApi,
} from './messagesApiClient';

function makeSermon(overrides: Partial<Sermon>): Sermon {
  return {
    id: overrides.id || 's-1',
    title: overrides.title || 'Mensagem',
    theme: overrides.theme || 'Fé',
    mainPassage: overrides.mainPassage || 'João 3:16',
    targetTotalMinutes: overrides.targetTotalMinutes ?? 40,
    topics: overrides.topics || [],
    createdAt: overrides.createdAt || '2026-12-29T10:00:00.000Z',
    updatedAt: overrides.updatedAt || '2026-12-29T10:00:00.000Z',
    ...overrides,
  };
}

test('mergeServerAndLocalSermons prefers newer updatedAt and respects tombstones', () => {
  const serverOlder = makeSermon({
    id: 'msg-1',
    title: 'Versão antiga servidor',
    updatedAt: '2026-12-29T10:00:00.000Z',
  });
  const localNewer = makeSermon({
    id: 'msg-1',
    title: 'Versão nova celular',
    updatedAt: '2026-12-29T12:00:00.000Z',
  });
  const serverOnlyNewer = makeSermon({
    id: 'msg-2',
    title: 'Do computador',
    updatedAt: '2026-12-29T11:00:00.000Z',
  });
  const deletedLocallyElsewhere = makeSermon({
    id: 'msg-deleted',
    title: 'Não pode ressuscitar',
    updatedAt: '2026-12-29T13:00:00.000Z',
  });
  const localOnly = makeSermon({
    id: 'msg-local',
    title: 'Criada offline',
    updatedAt: '2026-12-29T11:30:00.000Z',
  });

  const { merged, localOnlyToPush } = mergeServerAndLocalSermons({
    serverMessages: [serverOlder, serverOnlyNewer],
    localMessages: [localNewer, deletedLocallyElsewhere, localOnly],
    deletedMessageIds: ['msg-deleted'],
  });

  assert.equal(merged.length, 3);
  assert.equal(merged.find((m) => m.id === 'msg-1')?.title, 'Versão nova celular');
  assert.equal(merged.find((m) => m.id === 'msg-2')?.title, 'Do computador');
  assert.equal(merged.find((m) => m.id === 'msg-deleted'), undefined);
  assert.deepEqual(
    localOnlyToPush.map((m) => m.id).sort(),
    ['msg-1', 'msg-local']
  );
});

test('mergeServerAndLocalEvents omits deleted events and queues local-only additions', () => {
  const evServer: ScheduleEvent = {
    id: 'ev-1',
    title: 'Culto Domingo',
    date: '2026-12-29',
    time: '19:00',
    churchOrLocation: 'Igreja',
    durationMinutes: 60,
    status: 'scheduled',
  };
  const evDeleted: ScheduleEvent = {
    id: 'ev-del',
    title: 'Excluído',
    date: '2026-12-30',
    time: '20:00',
    churchOrLocation: 'Sede',
    durationMinutes: 60,
    status: 'scheduled',
  };
  const evLocal: ScheduleEvent = {
    id: 'ev-new',
    title: 'Vigília',
    date: '2026-12-31',
    time: '22:00',
    churchOrLocation: 'Templo',
    durationMinutes: 120,
    status: 'scheduled',
  };

  const result = mergeServerAndLocalEvents({
    serverEvents: [evServer],
    localEvents: [evDeleted, evLocal],
    deletedEventIds: ['ev-del'],
  });

  assert.deepEqual(
    result.merged.map((e) => e.id).sort(),
    ['ev-1', 'ev-new']
  );
  assert.deepEqual(
    result.localOnlyToPush.map((e) => e.id),
    ['ev-new']
  );
});

test('fetchWorkspaceFromApi handles 503 DATABASE_NOT_CONFIGURED gracefully', async () => {
  const fakeFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        ok: false,
        code: 'DATABASE_NOT_CONFIGURED',
        error: 'Defina DATABASE_URL',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );

  const res = await fetchWorkspaceFromApi(fakeFetch);
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 503);
    assert.equal(res.code, 'DATABASE_NOT_CONFIGURED');
  }
});

test('saveMessagesToApi and deleteMessageInApi succeed with mocked responses', async () => {
  const calls: Array<{ url: string; method?: string }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), method: init?.method });
    if (init?.method === 'DELETE') {
      return new Response(
        JSON.stringify({ ok: true, id: 'm1', serverTime: '2026-12-29T12:00:00.000Z' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({ ok: true, savedCount: 1, serverTime: '2026-12-29T12:00:00.000Z' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const saveRes = await saveMessagesToApi([makeSermon({ id: 'm1' })], fakeFetch);
  assert.equal(saveRes.ok, true);
  const delRes = await deleteMessageInApi('m1', fakeFetch);
  assert.equal(delRes.ok, true);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[1].method, 'DELETE');
  assert.match(calls[1].url, /\/api\/messages\/m1$/);
});

test('resolveMessagesApiUrl always uses same-origin /api/* unless explicitly overridden', () => {
  assert.equal(resolveMessagesApiUrl('/api/sync'), '/api/sync');
  assert.equal(resolveMessagesApiUrl('/api/messages', ''), '/api/messages');
  assert.equal(
    resolveMessagesApiUrl('/api/sync', 'https://custom-messages.example.com/'),
    'https://custom-messages.example.com/api/sync'
  );
});

test('fetchWorkspaceFromApi preserves real HTTP status and error code without masking', async () => {
  const fakeFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        ok: false,
        code: '28P01',
        error: 'password authentication failed for user neondb_owner',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );

  const res = await fetchWorkspaceFromApi(fakeFetch);
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 500);
    assert.equal(res.code, '28P01');
    assert.match(res.error, /password authentication failed/i);
    assert.match(res.error, /HTTP 500/);
    assert.match(res.error, /28P01/);
  }
});
