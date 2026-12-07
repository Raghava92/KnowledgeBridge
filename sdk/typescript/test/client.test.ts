import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KnowledgeBridge, KnowledgeBridgeError } from '../src/index.ts';

type Seen = { url: string; method: string; headers: Record<string, string>; body: string | undefined };

/** A fetch stand-in that records each request and answers with {@code status} and {@code body}. */
function fakeFetch(status: number, body: unknown, headers: Record<string, string> = {}) {
  const seen: Seen[] = [];
  const fetcher = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    seen.push({ url: String(url), method: init?.method ?? 'GET', headers: init?.headers as Record<string, string>,
      body: init?.body as string | undefined });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  };
  return { seen, fetcher: fetcher as typeof fetch };
}

const TOKEN = 'kbp_test_only';

test('ask posts the question with the bearer token', async () => {
  const { seen, fetcher } = fakeFetch(200, { kind: 'answer', answer: '25 days.', citations: [] });
  const kb = new KnowledgeBridge({ baseUrl: 'https://kb.example.com/', token: TOKEN, fetch: fetcher });
  const answer = await kb.ask('Leave?');
  assert.equal(answer.answer, '25 days.');
  assert.equal(seen[0]?.url, 'https://kb.example.com/api/v1/ask');
  assert.equal(seen[0]?.method, 'POST');
  assert.equal(seen[0]?.headers['Authorization'], 'Bearer ' + TOKEN);
  assert.equal(seen[0]?.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(seen[0]?.body ?? '{}'), { question: 'Leave?' });
});

test('search, item, folders and me call their paths and unwrap the lists', async () => {
  const search = fakeFetch(200, { results: [{ id: 'a', title: 'HR', passages: ['p'] }] });
  const hits = await new KnowledgeBridge({ baseUrl: 'https://kb', token: TOKEN, fetch: search.fetcher }).search('leave days', 3);
  assert.equal(hits[0]?.title, 'HR');
  assert.equal(search.seen[0]?.url, 'https://kb/api/v1/search?q=leave+days&limit=3');
  assert.equal(search.seen[0]?.headers['Content-Type'], undefined);

  const item = fakeFetch(200, { id: 'x/y', title: 'T', markdown: '# T', truncated: false });
  await new KnowledgeBridge({ baseUrl: 'https://kb', token: TOKEN, fetch: item.fetcher }).item('x/y');
  assert.equal(item.seen[0]?.url, 'https://kb/api/v1/items/x%2Fy');

  const folders = fakeFetch(200, { folders: [{ id: 'f', name: 'Policies', items: 4 }] });
  const list = await new KnowledgeBridge({ baseUrl: 'https://kb', token: TOKEN, fetch: folders.fetcher }).folders();
  assert.equal(list[0]?.items, 4);

  const me = fakeFetch(200, { id: 7, name: 'Dev', email: 'dev@example.com', role: 'user' });
  const owner = await new KnowledgeBridge({ baseUrl: 'https://kb', token: TOKEN, fetch: me.fetcher }).me();
  assert.equal(owner.email, 'dev@example.com');
  assert.equal(me.seen[0]?.url, 'https://kb/api/v1/me');
});

test('a refused call raises KnowledgeBridgeError with the code and Retry-After', async () => {
  const limited = fakeFetch(429, { error: 'rate-limited' }, { 'Retry-After': '12' });
  const kb = new KnowledgeBridge({ baseUrl: 'https://kb', token: TOKEN, fetch: limited.fetcher });
  await assert.rejects(kb.ask('q'), (error: unknown) => error instanceof KnowledgeBridgeError
    && error.status === 429 && error.code === 'rate-limited' && error.retryAfter === 12);

  const denied = fakeFetch(401, { error: 'unauthorized' });
  await assert.rejects(new KnowledgeBridge({ baseUrl: 'https://kb', token: TOKEN, fetch: denied.fetcher }).me(),
    (error: unknown) => error instanceof KnowledgeBridgeError && error.status === 401 && error.retryAfter === undefined);
});

test('a slow server is abandoned after timeoutMs', async () => {
  const hanging = ((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  })) as unknown as typeof fetch;
  const kb = new KnowledgeBridge({ baseUrl: 'https://kb', token: TOKEN, fetch: hanging, timeoutMs: 20 });
  await assert.rejects(kb.folders(), (error: unknown) => error instanceof KnowledgeBridgeError && error.code === 'timeout');
});

test('the address and token are required', () => {
  assert.throws(() => new KnowledgeBridge({ baseUrl: '', token: TOKEN }), /baseUrl/);
  assert.throws(() => new KnowledgeBridge({ baseUrl: 'https://kb', token: '' }), /token/);
});
