import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendRingBufferLog,
  filterClientLogs,
  formatLogsBundleForCopy,
  isMissingClientLogSchemaError,
  redactSensitiveText,
  sanitizeLogValue,
  summarizeLogsForUpload,
  trimLogsToByteBudget,
  type ClientLogEntry,
} from './clientLogHelpers.ts';

function makeEntry(overrides: Partial<ClientLogEntry> = {}): ClientLogEntry {
  return {
    id: overrides.id || 'log_1',
    timestamp: overrides.timestamp || '2026-12-20T06:00:00.000Z',
    level: overrides.level || 'info',
    module: overrides.module || 'test',
    message: overrides.message || 'hello',
    route: overrides.route || { pathname: '/chat', search: '', hash: '' },
    platform: overrides.platform || 'web',
    appVersion: overrides.appVersion || '1.0.0',
    ...overrides,
  };
}

test('redactSensitiveText masks Bearer tokens, JWTs, API keys, passwords, cookies, emails, and phones', () => {
  const input = [
    'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig1234567890',
    'password="mySuperSecretPassword"',
    'token=abc123456789xyz',
    '{"api_key":"sk-1234567890abcdefghijklmnop","secret":"topsecret"}',
    'cookie: session=xyz999',
    'key=AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz1234',
    'sb_secret_1234567890abcdef',
    'user email alice.smith@example.com phone 13812345678',
  ].join('\n');

  const redacted = redactSensitiveText(input);

  assert.doesNotMatch(redacted, /mySuperSecretPassword/);
  assert.doesNotMatch(redacted, /abc123456789xyz/);
  assert.doesNotMatch(redacted, /sk-1234567890abcdefghijklmnop/);
  assert.doesNotMatch(redacted, /topsecret/);
  assert.doesNotMatch(redacted, /AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz1234/);
  assert.doesNotMatch(redacted, /sb_secret_1234567890abcdef/);
  assert.doesNotMatch(redacted, /alice\.smith@example\.com/);
  assert.doesNotMatch(redacted, /13812345678/);
  assert.match(redacted, /Bearer \[REDACTED\]/);
  assert.match(redacted, /a\*\*\*@example\.com/);
  assert.match(redacted, /138\*\*\*\*5678/);
});

test('sanitizeLogValue redacts sensitive object keys and handles circular references safely', () => {
  const obj: Record<string, unknown> = {
    action: 'login',
    access_token: 'secret-value-1',
    nested: {
      password: 'pw',
      email: 'bob@domain.org',
    },
  };
  obj.self = obj;

  const clean = sanitizeLogValue(obj) as Record<string, unknown>;
  assert.equal(clean.action, 'login');
  assert.equal(clean.access_token, '[REDACTED]');
  assert.equal((clean.nested as Record<string, unknown>).password, '[REDACTED]');
  assert.equal((clean.nested as Record<string, unknown>).email, 'b***@domain.org');
  assert.equal(clean.self, '[Circular]');
});

test('appendRingBufferLog enforces max cap by evicting oldest entries immutably', () => {
  let buf: ClientLogEntry[] = [];
  for (let i = 1; i <= 5; i += 1) {
    buf = appendRingBufferLog(buf, makeEntry({ id: `log_${i}`, message: `m${i}` }), 3);
  }
  assert.equal(buf.length, 3);
  assert.deepEqual(
    buf.map((item) => item.id),
    ['log_3', 'log_4', 'log_5']
  );
});

test('filterClientLogs filters by level and keyword across module, message, and route', () => {
  const logs = [
    makeEntry({ id: '1', level: 'info', module: 'router', message: 'entered chat' }),
    makeEntry({
      id: '2',
      level: 'warn',
      module: 'permission',
      message: 'camera unavailable',
      route: { pathname: '/scan', search: '', hash: '' },
    }),
    makeEntry({
      id: '3',
      level: 'error',
      module: 'ErrorBoundary',
      message: 'Cannot read properties of undefined',
      stack: 'TypeError at ChatHome.tsx:42',
    }),
  ];

  assert.equal(filterClientLogs(logs, { level: 'error' }).length, 1);
  assert.equal(filterClientLogs(logs, { query: 'camera' })[0].id, '2');
  assert.equal(filterClientLogs(logs, { query: 'ChatHome.tsx' })[0].id, '3');
  assert.equal(filterClientLogs(logs, { level: 'info', query: 'camera' }).length, 0);
});

test('formatLogsBundleForCopy and summarizeLogsForUpload produce structured output', () => {
  const logs = [
    makeEntry({ id: '1', level: 'info', module: 'boot', message: 'started' }),
    makeEntry({ id: '2', level: 'error', module: 'qr', message: 'camera failed' }),
  ];

  const text = formatLogsBundleForCopy(logs, {
    platform: 'capacitor-android',
    os: 'android',
    appVersion: '1.2.3',
    viewport: '412x915@2x',
    userAgent: 'TestUA',
    online: true,
    timestamp: '2026-12-20T06:00:00.000Z',
  });
  assert.match(text, /capacitor-android/);
  assert.match(text, /camera failed/);
  assert.match(text, /#2/);

  const summary = summarizeLogsForUpload(logs);
  assert.equal(summary.triggerLevel, 'error');
  assert.equal(summary.summary, '[qr] camera failed');
});

test('isMissingClientLogSchemaError accurately detects unapplied migration errors', () => {
  assert.equal(
    isMissingClientLogSchemaError({
      code: 'PGRST202',
      message: 'Could not find the function public.rpc_submit_client_log in the schema cache',
    }),
    true
  );
  assert.equal(
    isMissingClientLogSchemaError({
      code: '42501',
      message: 'permission denied for table client_logs',
    }),
    false
  );
});

test('redactSensitiveText and sanitizeLogValue mask expanded header/supabase/session secrets', () => {
  const input = [
    'x-api-key: custom-key-abc123',
    'x-auth-token=auth-tok-xyz789',
    'session_id=sess-secret-001',
    '{"private_key":"-----BEGIN TEST-----","service_role":"sr_value_999","supabase_key":"supa_val_888","anon_key":"anon_val_777"}',
  ].join('\n');

  const redacted = redactSensitiveText(input);
  assert.doesNotMatch(redacted, /custom-key-abc123/);
  assert.doesNotMatch(redacted, /auth-tok-xyz789/);
  assert.doesNotMatch(redacted, /sess-secret-001/);
  assert.doesNotMatch(redacted, /BEGIN TEST/);
  assert.doesNotMatch(redacted, /sr_value_999/);
  assert.doesNotMatch(redacted, /supa_val_888/);
  assert.doesNotMatch(redacted, /anon_val_777/);

  const clean = sanitizeLogValue({
    'x-api-key': 'k1',
    'x-auth-token': 't1',
    session_id: 's1',
    private_key: 'p1',
    service_role: 'sr1',
    supabase_key: 'sk1',
    anon_key: 'ak1',
    safeField: 'visible',
  }) as Record<string, unknown>;

  assert.equal(clean['x-api-key'], '[REDACTED]');
  assert.equal(clean['x-auth-token'], '[REDACTED]');
  assert.equal(clean.session_id, '[REDACTED]');
  assert.equal(clean.private_key, '[REDACTED]');
  assert.equal(clean.service_role, '[REDACTED]');
  assert.equal(clean.supabase_key, '[REDACTED]');
  assert.equal(clean.anon_key, '[REDACTED]');
  assert.equal(clean.safeField, 'visible');
});

test('trimLogsToByteBudget trims older long stacks and drops oldest entries to fit byte cap', () => {
  const longStack = 'Error: boom\n' + '    at fn (app.tsx:10:5)\n'.repeat(40);
  const logs: ClientLogEntry[] = Array.from({ length: 30 }, (_, idx) =>
    makeEntry({
      id: `log_${idx + 1}`,
      message: `entry ${idx + 1} ` + 'x'.repeat(200),
      stack: longStack,
      componentStack: '    in Comp\n'.repeat(40),
    })
  );

  // Use a tight byte budget (minimum clamped inside helper is 4096 bytes)
  const trimmed = trimLogsToByteBudget(logs, 6000, 2);
  const bytes = new TextEncoder().encode(JSON.stringify(trimmed)).length;

  assert.ok(bytes <= 6000, `expected trimmed bytes (${bytes}) <= 6000`);
  assert.ok(trimmed.length < logs.length, 'expected oldest entries to be evicted');
  assert.equal(trimmed[trimmed.length - 1].id, 'log_30');

  // Verify older stacks get truncated while most recent full stacks are preserved when budget allows
  const generousTrim = trimLogsToByteBudget(logs, 256 * 1024, 2);
  assert.equal(generousTrim.length, 30);
  assert.ok((generousTrim[0].stack || '').length < longStack.length);
  assert.equal(generousTrim[29].stack, longStack);
});
