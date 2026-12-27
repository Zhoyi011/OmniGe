import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyQuotaError,
  createSerializedRateLimitedRunner,
  extractConsumerProjectNumber,
  extractUpstreamQuotaDetails,
  formatAiRateLimitMessage,
  maskKeyHint,
  parseRetryAfterMs,
  parseRetryDelayStringMs,
  sanitizeDiagnosticText,
  shouldFallbackToNextModelOnRateLimit,
  shouldRetryGroupAiRateLimit,
  shouldUseSameOriginEdgeProxy,
  unwrapEdgeFunctionFetchError,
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

test('parseRetryDelayStringMs parses Google RetryInfo durations and clamps values', () => {
  assert.equal(parseRetryDelayStringMs('12s'), 12000);
  assert.equal(parseRetryDelayStringMs('7.5s'), 7500);
  assert.equal(parseRetryDelayStringMs('800ms'), 800);
  assert.equal(parseRetryDelayStringMs('99s', 30000), 30000);
  assert.equal(parseRetryDelayStringMs('invalid'), null);
});

test('extractUpstreamQuotaDetails and classifyQuotaError distinguish structured zero_limit and rpd from generic rpm', () => {
  const dailyModelError = {
    error: {
      code: 429,
      status: 'RESOURCE_EXHAUSTED',
      message: 'Resource has been exhausted (e.g. check quota).',
      details: [
        {
          '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
          violations: [
            {
              quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests',
              quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier',
              quotaDimensions: { model: 'gemini-3.6-flash', location: 'global' },
              quotaValue: '20',
            },
          ],
        },
        {
          '@type': 'type.googleapis.com/google.rpc.RetryInfo',
          retryDelay: '18s',
        },
      ],
    },
  };
  const dailyDetails = extractUpstreamQuotaDetails(dailyModelError);
  assert.equal(dailyDetails.upstreamStatus, 'RESOURCE_EXHAUSTED');
  assert.equal(dailyDetails.quotaId, 'GenerateRequestsPerDayPerProjectPerModel-FreeTier');
  assert.equal(dailyDetails.quotaValue, '20');
  assert.equal(dailyDetails.retryDelayMs, 18000);
  assert.equal(dailyDetails.isModelScoped, true);
  assert.equal(dailyDetails.isProjectWideLimit, false);
  assert.equal(classifyQuotaError(dailyModelError.error.message, dailyDetails), 'rpd');
  assert.equal(
    parseRetryAfterMs({ retryDelayMs: dailyDetails.retryDelayMs, message: dailyModelError.error.message }),
    18000
  );

  const zeroLimitError = {
    error: {
      code: 429,
      status: 'RESOURCE_EXHAUSTED',
      message: 'Quota exceeded.',
      details: [
        {
          violations: [
            {
              quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
              quotaDimensions: { model: 'gemini-3.6-flash' },
              quotaValue: '0',
            },
          ],
        },
      ],
    },
  };
  const zeroDetails = extractUpstreamQuotaDetails(zeroLimitError);
  assert.equal(classifyQuotaError(zeroLimitError.error.message, zeroDetails), 'zero_limit');
  assert.equal(
    shouldFallbackToNextModelOnRateLimit({ status: 429, quotaKind: 'zero_limit', details: zeroDetails }),
    true
  );

  const billingDisabledError = {
    error: {
      code: 429,
      status: 'RESOURCE_EXHAUSTED',
      message: 'Resource exhausted',
      details: [
        {
          reason: 'BILLING_DISABLED',
          metadata: { consumer: 'projects/421319023723' },
        },
      ],
    },
  };
  const billingDetails = extractUpstreamQuotaDetails(billingDisabledError);
  assert.equal(billingDetails.projectNumber, '421319023723');
  assert.equal(billingDetails.isBillingDisabled, true);
  assert.equal(classifyQuotaError(billingDisabledError.error.message, billingDetails), 'zero_limit');
  assert.equal(
    shouldFallbackToNextModelOnRateLimit({ status: 429, quotaKind: 'zero_limit', details: billingDetails }),
    false
  );
});

test('shouldFallbackToNextModelOnRateLimit blocks explicit project-wide limits without model scope', () => {
  const projectWide = extractUpstreamQuotaDetails({
    error: {
      status: 'RESOURCE_EXHAUSTED',
      message: 'Project quota exhausted',
      details: [
        {
          violations: [
            {
              quotaId: 'TotalRequestsPerProjectPerMinute',
              quotaValue: '100',
            },
          ],
        },
      ],
    },
  });
  assert.equal(projectWide.isModelScoped, false);
  assert.equal(projectWide.isProjectWideLimit, true);
  assert.equal(
    shouldFallbackToNextModelOnRateLimit({ status: 429, quotaKind: 'rpm', details: projectWide }),
    false
  );
});

test('sanitizeDiagnosticText redacts API keys and truncates oversized messages', () => {
  const secret = 'AIzaSyFakeTestSecretKey987654321';
  const raw = `Error calling https://example.com?key=${secret} with ${secret}`;
  const cleaned = sanitizeDiagnosticText(raw, secret, 120);
  assert.ok(!cleaned.includes(secret));
  assert.ok(cleaned.includes('[REDACTED_KEY]'));
});

test('shouldRetryGroupAiRateLimit skips blind retry when server already fell back or retryAfterMs is absent', () => {
  assert.deepEqual(
    shouldRetryGroupAiRateLimit({
      quotaKind: 'rpm',
      attempt: 0,
      maxRetries: 1,
      retryAfterMs: 5000,
      fallbackAttemptsCount: 2,
      requireRetryAfter: true,
    }),
    { retry: false, waitMs: 0 }
  );
  assert.deepEqual(
    shouldRetryGroupAiRateLimit({
      quotaKind: 'rpm',
      attempt: 0,
      maxRetries: 1,
      retryAfterMs: null,
      fallbackAttemptsCount: 1,
      requireRetryAfter: true,
    }),
    { retry: false, waitMs: 0 }
  );
  assert.deepEqual(
    shouldRetryGroupAiRateLimit({
      quotaKind: 'unknown',
      attempt: 0,
      maxRetries: 1,
      retryAfterMs: null,
    }),
    { retry: false, waitMs: 0 }
  );
  assert.deepEqual(
    shouldRetryGroupAiRateLimit({
      quotaKind: 'rpm',
      attempt: 0,
      maxRetries: 1,
      retryAfterMs: 4000,
      fallbackAttemptsCount: 1,
      requireRetryAfter: true,
    }),
    { retry: true, waitMs: 4000 }
  );
});

test('shouldUseSameOriginEdgeProxy enables proxy only for HTTPS *.run.app hosts', () => {
  assert.equal(
    shouldUseSameOriginEdgeProxy('ais-dev-abc123.asia-northeast1.run.app', 'https:'),
    true
  );
  assert.equal(
    shouldUseSameOriginEdgeProxy('ais-pre-abc123.asia-northeast1.run.app', 'https:'),
    true
  );
  assert.equal(shouldUseSameOriginEdgeProxy('omnige.ai.studio', 'https:'), false);
  assert.equal(shouldUseSameOriginEdgeProxy('localhost', 'http:'), false);
  assert.equal(shouldUseSameOriginEdgeProxy('evil-run.app', 'https:'), false);
  assert.equal(shouldUseSameOriginEdgeProxy('ais-dev-abc123.run.app', 'http:'), false);
});

test('unwrapEdgeFunctionFetchError extracts underlying TimeoutError or TypeError from FunctionsFetchError', () => {
  const timeoutCause = Object.assign(new Error('请求超时（>15s）'), {
    name: 'TimeoutError',
    code: 'REQUEST_TIMEOUT',
  });
  const fetchErr = Object.assign(new Error('Failed to send a request to the Edge Function'), {
    name: 'FunctionsFetchError',
    context: timeoutCause,
  });
  const unwrapped = unwrapEdgeFunctionFetchError(fetchErr);
  assert.equal(unwrapped.isFetchError, true);
  assert.equal(unwrapped.underlyingError, timeoutCause);
  assert.equal(unwrapped.message, '请求超时（>15s）');

  const httpErr = Object.assign(new Error('Edge Function returned a non-2xx status code'), {
    name: 'FunctionsHttpError',
    context: { status: 429, json: async () => ({ code: 'AI_RATE_LIMITED' }) },
  });
  const unwrappedHttp = unwrapEdgeFunctionFetchError(httpErr);
  assert.equal(unwrappedHttp.isFetchError, false);
  assert.equal(unwrappedHttp.underlyingError, httpErr);
});


