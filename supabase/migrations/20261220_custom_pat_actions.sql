-- 20261220_custom_pat_actions.sql
-- 为 profiles 表新增「自订拍一拍动作」持久化字段（单账号上限 50 条）
-- 可安全重复执行（幂等）

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS custom_pat_actions JSONB NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_custom_pat_actions_is_array'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_custom_pat_actions_is_array
      CHECK (
        jsonb_typeof(custom_pat_actions) = 'array'
        AND jsonb_array_length(custom_pat_actions) <= 50
      );
  END IF;
END $$;

COMMENT ON COLUMN public.profiles.custom_pat_actions IS
  '用户自订的拍一拍动作模板列表（JSON 数组，最多 50 条），每项含 id/icon/name/pattern/sortOrder/createdAt/updatedAt';
