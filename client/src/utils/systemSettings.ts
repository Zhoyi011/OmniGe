// client/src/utils/systemSettings.ts
import { supabase } from '../lib/supabase';

export function isSchemaCacheMissingError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; message?: string; details?: string };
  const msg = `${err.message || ''} ${err.details || ''}`.toLowerCase();
  return (
    err.code === 'PGRST205' ||
    err.code === '42P01' ||
    msg.includes('schema cache') ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

export async function readSystemSetting<T = Record<string, unknown>>(
  key: string,
  fallback: T
): Promise<{ data: T; missingTable: boolean }> {
  try {
    const { data, error } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', key)
      .maybeSingle();

    if (error) {
      if (isSchemaCacheMissingError(error)) {
        return { data: fallback, missingTable: true };
      }
      throw error;
    }

    if (data?.value !== undefined && data?.value !== null) {
      return { data: data.value as T, missingTable: false };
    }
    return { data: fallback, missingTable: false };
  } catch (err) {
    if (isSchemaCacheMissingError(err)) {
      return { data: fallback, missingTable: true };
    }
    return { data: fallback, missingTable: false };
  }
}

export async function upsertSystemSetting(
  key: string,
  value: Record<string, unknown>
): Promise<{ ok: boolean; errorMessage?: string; missingTable?: boolean }> {
  const { error } = await supabase.from('system_settings').upsert(
    {
      key,
      value,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key' }
  );

  if (error) {
    if (isSchemaCacheMissingError(error)) {
      return {
        ok: false,
        missingTable: true,
        errorMessage: '数据库尚未初始化 system_settings 表，请在 Supabase SQL Editor 中执行最新 schema.sql',
      };
    }
    return { ok: false, errorMessage: error.message || '保存系统配置失败' };
  }

  return { ok: true };
}
