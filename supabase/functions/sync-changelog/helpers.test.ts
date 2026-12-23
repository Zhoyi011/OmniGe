import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AI_ATTEMPT_TIMEOUT_MS,
  AI_MAX_TIMEOUT_MS,
  AI_MIN_TIMEOUT_MS,
  clampAiTimeoutMs,
  classifyGeminiError,
  compactChangelogLines,
  computeNextAttemptTimeoutMs,
  extractCommitMessages,
  isNoiseChangelogLine,
  isValidDiscordWebhookUrl,
  normalizeContentLines,
  parseGeminiJsonPayload,
  pickGeminiApiKeyOrder,
  redactForLog,
  sanitizeVersion,
  stripSensitiveRepoInfo,
} from './helpers.ts';

test('stripSensitiveRepoInfo and isValidDiscordWebhookUrl preserve security invariants', () => {
  const dirty =
    'feat: fix [link](https://github.com/org/repo/commit/abcdef1234567) by dev@example.com sha:abcdef1234567890 Co-authored-by: Alice <a@b.com> 仓库：org/repo';
  const cleaned = stripSensitiveRepoInfo(dirty);
  assert.ok(!cleaned.includes('github.com'));
  assert.ok(!cleaned.includes('dev@example.com'));
  assert.ok(!cleaned.includes('abcdef1234567'));
  assert.ok(!cleaned.includes('Co-authored-by'));
  assert.ok(!cleaned.includes('org/repo'));

  assert.equal(isValidDiscordWebhookUrl('https://discord.com/api/webhooks/123/abc'), true);
  assert.equal(isValidDiscordWebhookUrl('https://canary.discord.com/api/webhooks/123/abc'), true);
  assert.equal(isValidDiscordWebhookUrl('http://discord.com/api/webhooks/123/abc'), false);
  assert.equal(isValidDiscordWebhookUrl('https://evil.example/api/webhooks/123/abc'), false);
  assert.equal(isValidDiscordWebhookUrl('https://discord.com/other/path'), false);

  assert.equal(sanitizeVersion('v1.2.3'), 'v1.2.3');
  assert.equal(sanitizeVersion('deadbeef1234'), undefined);
});

test('compactChangelogLines, extractCommitMessages, and normalizeContentLines deduplicate, drop noise, and cap size', () => {
  assert.equal(isNoiseChangelogLine('Merge pull request #12 from main'), true);
  assert.equal(isNoiseChangelogLine('chore(release): 1.2.0 [skip ci]'), true);
  assert.equal(isNoiseChangelogLine('diff --git a/foo.ts b/foo.ts'), true);
  assert.equal(isNoiseChangelogLine('@@ -1,5 +1,6 @@'), true);
  assert.equal(isNoiseChangelogLine('feat: 新增代码沙箱预览'), false);

  const commits = extractCommitMessages([
    { message: 'Merge branch main into dev', url: 'https://github.com/secret/repo', sha: '1234567890' },
    { message: 'feat: 优化更新检测\n详细内部备注' },
    { message: 'feat: 优化更新检测' },
    { message: 'fix: 修复登录状态\ncommit deadbeef12' },
  ]);
  assert.deepEqual(commits, ['feat: 优化更新检测', 'fix: 修复登录状态']);

  const massiveContent = Array.from({ length: 80 }, (_, idx) => `feat: 第 ${idx + 1} 条改动 ${'A'.repeat(250)}`).join('\n');
  const normalized = normalizeContentLines(massiveContent);
  assert.ok(normalized.length <= 25);
  assert.ok(normalized.every((line) => line.length <= 220));

  const compacted = compactChangelogLines(
    [
      'feat: 改动一',
      'FEAT: 改动一',
      'Merge branch x',
      'fix: ' + '长'.repeat(200),
      'perf: 改动三',
    ],
    { maxLines: 2, maxLineChars: 40, maxTotalChars: 100 }
  );
  assert.equal(compacted.lines.length, 2);
  assert.equal(compacted.truncated, true);
  assert.equal(compacted.droppedCount, 1);
  assert.ok(compacted.totalChars <= 100);
});

test('clampAiTimeoutMs and computeNextAttemptTimeoutMs enforce safe Edge Function budgets', () => {
  assert.equal(clampAiTimeoutMs(undefined), AI_ATTEMPT_TIMEOUT_MS);
  assert.equal(clampAiTimeoutMs('abc'), AI_ATTEMPT_TIMEOUT_MS);
  assert.equal(clampAiTimeoutMs('1000'), AI_MIN_TIMEOUT_MS);
  assert.equal(clampAiTimeoutMs('999999'), AI_MAX_TIMEOUT_MS);
  assert.equal(clampAiTimeoutMs('32000'), 32_000);

  // Attempt 1 在 28s 超时，总预算 50s -> 重试留有 ~21.2s（扣除 800ms 退避）
  assert.equal(
    computeNextAttemptTimeoutMs({
      attemptTimeoutMs: 28_000,
      totalBudgetMs: 50_000,
      elapsedMs: 28_000,
      backoffMs: 800,
      minRemainingMs: 12_000,
      nextAttempt: 2,
      maxAttempts: 2,
    }),
    21_200
  );

  // Attempt 1 快速 429 失败 (1s) -> 重试仍获完整 28s
  assert.equal(
    computeNextAttemptTimeoutMs({
      attemptTimeoutMs: 28_000,
      totalBudgetMs: 50_000,
      elapsedMs: 1_000,
      backoffMs: 800,
      minRemainingMs: 12_000,
      nextAttempt: 2,
      maxAttempts: 2,
    }),
    28_000
  );

  // 剩余预算不足 minRemainingMs -> 放弃重试
  assert.equal(
    computeNextAttemptTimeoutMs({
      attemptTimeoutMs: 28_000,
      totalBudgetMs: 50_000,
      elapsedMs: 40_000,
      backoffMs: 800,
      minRemainingMs: 12_000,
      nextAttempt: 2,
      maxAttempts: 2,
    }),
    0
  );

  // 超过最大重试次数 -> 放弃重试
  assert.equal(
    computeNextAttemptTimeoutMs({
      attemptTimeoutMs: 28_000,
      totalBudgetMs: 50_000,
      elapsedMs: 1_000,
      nextAttempt: 3,
      maxAttempts: 2,
    }),
    0
  );
});

test('classifyGeminiError accurately separates AI timeout, external abort, HTTP statuses, and network errors', () => {
  const abortErr = new DOMException('The signal has been aborted', 'AbortError');
  assert.equal(classifyGeminiError({ err: abortErr, timedOut: true }).code, 'AI_TIMEOUT');
  assert.equal(classifyGeminiError({ err: abortErr, timedOut: true }).retryable, true);

  assert.equal(classifyGeminiError({ err: abortErr, timedOut: false }).code, 'ABORT_EXTERNAL');
  assert.equal(classifyGeminiError({ err: abortErr, timedOut: false }).retryable, false);

  assert.equal(classifyGeminiError({ httpStatus: 429 }).code, 'UPSTREAM_RATE_LIMIT');
  assert.equal(classifyGeminiError({ httpStatus: 429 }).retryable, true);

  assert.equal(classifyGeminiError({ httpStatus: 503 }).code, 'UPSTREAM_SERVER_ERROR');
  assert.equal(classifyGeminiError({ httpStatus: 503 }).retryable, true);

  assert.equal(classifyGeminiError({ httpStatus: 403 }).code, 'UPSTREAM_AUTH_ERROR');
  assert.equal(classifyGeminiError({ httpStatus: 403 }).retryable, false);

  assert.equal(classifyGeminiError({ httpStatus: 400 }).code, 'UPSTREAM_CLIENT_ERROR');
  assert.equal(classifyGeminiError({ httpStatus: 400 }).retryable, false);

  assert.equal(classifyGeminiError({ err: new TypeError('fetch failed') }).code, 'NETWORK_ERROR');
  assert.equal(classifyGeminiError({ err: new TypeError('fetch failed') }).retryable, true);
});

test('redactForLog, pickGeminiApiKeyOrder, and parseGeminiJsonPayload handle edge cases safely', () => {
  const redacted = redactForLog(
    'Failed calling https://example.com?key=AIzaSySecret1234567890abcdef Bearer eyJhbGciOiJIUzI1NiJ9.abc.def'
  );
  assert.ok(!redacted.includes('AIzaSySecret'));
  assert.ok(!redacted.includes('eyJhbGciOiJIUzI1NiJ9'));

  const rotated = pickGeminiApiKeyOrder(['key_alpha_12345', 'key_beta_123456', 'key_gamma_12345'], 1);
  assert.deepEqual(rotated, ['key_beta_123456', 'key_gamma_12345', 'key_alpha_12345']);

  assert.deepEqual(
    parseGeminiJsonPayload('```json\n{"title":"更新标题","category":"fix","bullets":["修复问题"]}\n```'),
    { title: '更新标题', category: 'fix', bullets: ['修复问题'] }
  );
  assert.deepEqual(
    parseGeminiJsonPayload('说明前缀 {"title":"OK","category":"feat","bullets":["新增"]} 尾注'),
    { title: 'OK', category: 'feat', bullets: ['新增'] }
  );
  assert.equal(parseGeminiJsonPayload('not valid json'), null);
});
