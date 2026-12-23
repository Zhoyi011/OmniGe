import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyQuotaError,
  createSerializedRateLimitedRunner,
  extractConsumerProjectNumber,
  formatAiRateLimitMessage,
  maskKeyHint,
  parseRetryAfterMs,
  shouldRetryGroupAiRateLimit,
} from './aiProxyHelpers.ts';

test('maskKeyHint only exposes last 4 chars and never reveals full key', () => {
  assert.equal(maskKeyHint('AIzaSyFakeExampleKey1234'), '...1234');
  assert.equal(maskKeyHint('  short  '), '****');
  assert.equal(maskKeyHint(''), '');
  assert.equal(maskKeyHint(null), '');
  assert.ok(!maskKeyHint('AIzaSyFakeExampleKey1234').includes('AIza'));
});

test('extractConsumerProjectNumber extracts project number from Gemini quota error', () => {
  const err =
    "Quota exceeded for quota metric 'Generate Content API requests per minute' of service 'generativelanguage.googleapis.com' for consumer 'project_number:421319023723'.";
  assert.equal(extractConsumerProjectNumber(err), '421319023723');
  assert.equal(extractConsumerProjectNumber('projects/987654321 quota'), '987654321');
  assert.equal(extractConsumerProjectNumber('generic network error'), null);
});

test('classifyQuotaError distinguishes rpm, rpd, zero_limit, and unknown', () => {
  assert.equal(
    classifyQuotaError("Quota exceeded for metric 'requests per minute'"),
    'rpm'
  );
  assert.equal(
    classifyQuotaError("Quota exceeded for metric 'requests per day'"),
    'rpd'
  );
  assert.equal(
    classifyQuotaError('Quota exceeded, limit: 0 for model gemini-3-flash'),
    'zero_limit'
  );
  assert.equal(classifyQuotaError('some unexpected 429 error'), 'unknown');
});

test('parseRetryAfterMs handles numeric header, message hint, and clamps bounds', () => {
  assert.equal(parseRetryAfterMs({ retryAfterHeader: '12' }), 12000);
  assert.equal(parseRetryAfterMs({ retryAfterHeader: '120', maxMs: 30000 }), 30000);
  assert.equal(
    parseRetryAfterMs({ message: 'Please retry in 7.5s.' }),
    7500
  );
  assert.equal(
    parseRetryAfterMs({ message: 'try again in 800ms' }),
    800
  );
  assert.equal(parseRetryAfterMs({ message: 'no hint' }), null);
});

test('formatAiRateLimitMessage accurately distinguishes byok vs system key source', () => {
  const byokMsg = formatAiRateLimitMessage({
    keySource: 'byok',
    keyHint: '...9988',
    model: 'gemini-3-flash',
    projectNumber: '421319023723',
    quotaKind: 'rpm',
    retryAfterMs: 12000,
    rawMessage: 'Quota exceeded per minute',
  });
  assert.match(byokMsg, /个人 API 密钥（尾号 \.\.\.9988）/);
  assert.match(byokMsg, /模型：gemini-3-flash/);
  assert.match(byokMsg, /项目编号：421319023723/);
  assert.match(byokMsg, /gemini-3\.5-flash-lite/);

  const sysMsg = formatAiRateLimitMessage({
    keySource: 'system',
    keyHint: '...1122',
    model: 'gemini-3-flash',
    projectNumber: '111222333',
    quotaKind: 'rpm',
  });
  assert.match(sysMsg, /系统默认密钥（尾号 \.\.\.1122）/);
  assert.ok(!sysMsg.includes('个人 API 密钥'));
});

test('shouldRetryGroupAiRateLimit retries transient rpm once and skips rpd/zero_limit/too-long waits', () => {
  assert.deepEqual(
    shouldRetryGroupAiRateLimit({
      quotaKind: 'rpm',
      attempt: 0,
      maxRetries: 1,
      retryAfterMs: 5000,
    }),
    { retry: true, waitMs: 5000 }
  );
  assert.deepEqual(
    shouldRetryGroupAiRateLimit({
      quotaKind: 'rpm',
      attempt: 1,
      maxRetries: 1,
      retryAfterMs: 5000,
    }),
    { retry: false, waitMs: 0 }
  );
  assert.deepEqual(
    shouldRetryGroupAiRateLimit({
      quotaKind: 'rpd',
      attempt: 0,
      maxRetries: 1,
      retryAfterMs: 5000,
    }),
    { retry: false, waitMs: 0 }
  );
  assert.deepEqual(
    shouldRetryGroupAiRateLimit({
      quotaKind: 'zero_limit',
      attempt: 0,
      maxRetries: 1,
      retryAfterMs: 5000,
    }),
    { retry: false, waitMs: 0 }
  );
  assert.deepEqual(
    shouldRetryGroupAiRateLimit({
      quotaKind: 'rpm',
      attempt: 0,
      maxRetries: 1,
      retryAfterMs: 30000,
      maxWaitMs: 15000,
    }),
    { retry: false, waitMs: 0 }
  );
});

test('createSerializedRateLimitedRunner runs first call immediately and spaces subsequent calls', async () => {
  let clock = 1000;
  const sleeps: number[] = [];
  const order: string[] = [];

  const run = createSerializedRateLimitedRunner({
    minIntervalMs: 4000,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
  });

  const p1 = run(async () => {
    order.push('start-1');
    clock += 500;
    order.push('end-1');
    return 'one';
  });
  const p2 = run(async () => {
    order.push('start-2');
    clock += 200;
    order.push('end-2');
    return 'two';
  });

  const results = await Promise.all([p1, p2]);
  assert.deepEqual(results, ['one', 'two']);
  assert.deepEqual(order, ['start-1', 'end-1', 'start-2', 'end-2']);
  assert.deepEqual(sleeps, [3500]);
});
