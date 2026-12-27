// client/src/utils/networkResilience.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  stripTrailingSlashes,
  isRequestIdempotent,
  classifyNetworkError,
  fetchWithTimeoutRetry,
  resolveRequestTimeoutMs,
} from './networkResilience';

test('stripTrailingSlashes removes one or more trailing slashes cleanly', () => {
  assert.equal(stripTrailingSlashes('https://example.supabase.co///'), 'https://example.supabase.co');
  assert.equal(stripTrailingSlashes('  https://example.supabase.co/  '), 'https://example.supabase.co');
});

test('isRequestIdempotent only marks GET/HEAD/OPTIONS as retryable', () => {
  assert.equal(isRequestIdempotent('GET'), true);
  assert.equal(isRequestIdempotent('head'), true);
  assert.equal(isRequestIdempotent('POST'), false);
  assert.equal(isRequestIdempotent('DELETE'), false);
});

test('classifyNetworkError distinguishes offline, timeout, network/CORS, and 5xx', () => {
  assert.equal(classifyNetworkError(new Error('Failed to fetch'), { online: false }).kind, 'offline');
  const timeoutErr = Object.assign(new Error('请求超时'), { name: 'TimeoutError', code: 'REQUEST_TIMEOUT' });
  assert.equal(classifyNetworkError(timeoutErr, { online: true }).kind, 'timeout');
  assert.equal(classifyNetworkError(new TypeError('Failed to fetch'), { online: true }).kind, 'cors-or-network');
  assert.equal(classifyNetworkError(new Error('bad gateway'), { online: true, status: 503 }).kind, 'server-error');
});

test('fetchWithTimeoutRetry retries idempotent GET once on 503 and succeeds', async () => {
  let calls = 0;
  const mockFetch = (async () => {
    calls += 1;
    if (calls === 1) {
      return new Response('unavailable', { status: 503 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as unknown as typeof fetch;

  const res = await fetchWithTimeoutRetry(
    'https://example.com/rest/v1/rooms',
    { method: 'GET' },
    { fetchImpl: mockFetch, retries: 1, retryDelayMs: 50, isOnline: () => true }
  );
  assert.equal(res.status, 200);
  assert.equal(calls, 2);
});

test('fetchWithTimeoutRetry does not blindly retry POST on transient failure', async () => {
  let calls = 0;
  const mockFetch = (async () => {
    calls += 1;
    throw new TypeError('Failed to fetch');
  }) as unknown as typeof fetch;

  await assert.rejects(
    fetchWithTimeoutRetry(
      'https://example.com/functions/v1/auth-username',
      { method: 'POST' },
      { fetchImpl: mockFetch, retries: 2, retryDelayMs: 50, isOnline: () => true }
    ),
    /Failed to fetch/
  );
  assert.equal(calls, 1);
});

test('fetchWithTimeoutRetry aborts stalled request with TimeoutError', async () => {
  const mockFetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(init.signal?.reason || new Error('aborted'));
      });
    })) as unknown as typeof fetch;

  await assert.rejects(
    fetchWithTimeoutRetry(
      'https://example.com/slow',
      { method: 'POST' },
      { fetchImpl: mockFetch, timeoutMs: 1000, isOnline: () => true }
    ),
    (err: unknown) => {
      return (err as { code?: string })?.code === 'REQUEST_TIMEOUT';
    }
  );
});

test('resolveRequestTimeoutMs uses longer timeout only for Edge Functions URLs', () => {
  assert.equal(
    resolveRequestTimeoutMs('https://proj.supabase.co/functions/v1/ai-proxy', 15_000, 55_000),
    55_000
  );
  assert.equal(
    resolveRequestTimeoutMs('https://proj.supabase.co/rest/v1/messages', 15_000, 55_000),
    15_000
  );
  assert.equal(
    resolveRequestTimeoutMs(new URL('https://proj.supabase.co/functions/v1/sync-changelog'), 15_000, 55_000),
    55_000
  );
});

test('classifyNetworkError classifies FunctionsFetchError message as cors-or-network', () => {
  assert.equal(
    classifyNetworkError(new Error('Failed to send a request to the Edge Function'), { online: true }).kind,
    'cors-or-network'
  );
});
