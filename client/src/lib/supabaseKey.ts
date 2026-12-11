// client/src/lib/supabaseKey.ts
// 纯逻辑工具：解析最新 Supabase Publishable Key 与 Edge Functions 的 SUPABASE_PUBLISHABLE_KEYS 格式

export interface SupabaseClientEnvLike {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
}

/**
 * 解析前端 Supabase 客户端 Key：
 * 优先使用新版 VITE_SUPABASE_PUBLISHABLE_KEY，向下兼容 VITE_SUPABASE_ANON_KEY
 */
export function resolveSupabaseClientKey(env: SupabaseClientEnvLike): {
  url: string;
  key: string;
  source: 'publishable' | 'anon' | 'missing';
} {
  const url = (env.VITE_SUPABASE_URL || '').trim();
  const publishable = (env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
  if (publishable) {
    return { url, key: publishable, source: 'publishable' };
  }
  const anon = (env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (anon) {
    return { url, key: anon, source: 'anon' };
  }
  return { url, key: '', source: 'missing' };
}

/**
 * 解析 Edge Function 环境变量 SUPABASE_PUBLISHABLE_KEYS：
 * 支持：
 * 1. JSON 字典（如 {"default":"sb_publishable_..."} 或 {"key1":"sb_publishable_..."}）
 * 2. JSON 字符串数组（如 ["sb_publishable_..."]）
 * 3. 纯字符串 / 逗号分隔 Key
 */
export function parseSupabasePublishableKeysValue(rawValue?: string | null): string {
  const raw = (rawValue || '').trim();
  if (!raw) return '';

  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.default === 'string' && parsed.default.trim()) {
          return parsed.default.trim();
        }
        for (const val of Object.values(parsed)) {
          if (typeof val === 'string' && val.trim()) {
            return val.trim();
          }
          if (val && typeof val === 'object') {
            const nested = val as Record<string, unknown>;
            if (typeof nested.key === 'string' && nested.key.trim()) {
              return nested.key.trim();
            }
            if (typeof nested.apiKey === 'string' && nested.apiKey.trim()) {
              return nested.apiKey.trim();
            }
          }
        }
      }
    } catch {
      // fall through
    }
  }

  if (raw.startsWith('[')) {
    try {
      const arr = JSON.parse(raw) as unknown[];
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (typeof item === 'string' && item.trim()) {
            return item.trim();
          }
        }
      }
    } catch {
      // fall through
    }
  }

  if (raw.includes(',')) {
    const first = raw
      .split(',')
      .map((s) => s.trim())
      .find(Boolean);
    if (first) return first;
  }

  return raw;
}
