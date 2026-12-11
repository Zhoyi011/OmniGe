import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSupabasePublishableKeysValue,
  resolveSupabaseClientKey,
} from './supabaseKey.ts';

test('resolveSupabaseClientKey prefers VITE_SUPABASE_PUBLISHABLE_KEY over ANON_KEY', () => {
  const res = resolveSupabaseClientKey({
    VITE_SUPABASE_URL: 'https://wjoyyjqaqsxkpzhvurlp.supabase.co',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_new_key',
    VITE_SUPABASE_ANON_KEY: 'legacy_anon_key',
  });
  assert.equal(res.source, 'publishable');
  assert.equal(res.key, 'sb_publishable_new_key');
  assert.equal(res.url, 'https://wjoyyjqaqsxkpzhvurlp.supabase.co');
});

test('resolveSupabaseClientKey falls back to ANON_KEY and handles missing keys', () => {
  const fallback = resolveSupabaseClientKey({
    VITE_SUPABASE_URL: 'https://example.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'legacy_anon_key',
  });
  assert.equal(fallback.source, 'anon');
  assert.equal(fallback.key, 'legacy_anon_key');

  const missing = resolveSupabaseClientKey({});
  assert.equal(missing.source, 'missing');
  assert.equal(missing.key, '');
});

test('parseSupabasePublishableKeysValue handles JSON dict, nested object, array, and CSV', () => {
  assert.equal(
    parseSupabasePublishableKeysValue('{"default":"sb_publishable_def","alt":"sb_publishable_alt"}'),
    'sb_publishable_def'
  );
  assert.equal(
    parseSupabasePublishableKeysValue('{"primary":{"key":"sb_publishable_nested"}}'),
    'sb_publishable_nested'
  );
  assert.equal(
    parseSupabasePublishableKeysValue('["sb_publishable_arr1","sb_publishable_arr2"]'),
    'sb_publishable_arr1'
  );
  assert.equal(
    parseSupabasePublishableKeysValue('sb_publishable_csv1, sb_publishable_csv2'),
    'sb_publishable_csv1'
  );
  assert.equal(parseSupabasePublishableKeysValue(''), '');
});
