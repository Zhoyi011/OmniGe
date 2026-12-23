-- supabase/migrations/20261232_harden_function_search_path.sql
-- 幂等加固：为剩余 3 个缺少显式 search_path 的 public schema 函数补齐 SET search_path = public
-- 不修改历史已执行迁移文件，安全可重复执行

DO $$
BEGIN
  IF to_regprocedure('public.fn_default_music_pavilion_state(uuid,uuid)') IS NOT NULL THEN
    ALTER FUNCTION public.fn_default_music_pavilion_state(UUID, UUID)
      SET search_path = public;
  END IF;

  IF to_regprocedure('public.fn_push_tokens_touch_updated_at()') IS NOT NULL THEN
    ALTER FUNCTION public.fn_push_tokens_touch_updated_at()
      SET search_path = public;
  END IF;

  IF to_regprocedure('public.fn_changelogs_touch_updated_at()') IS NOT NULL THEN
    ALTER FUNCTION public.fn_changelogs_touch_updated_at()
      SET search_path = public;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
