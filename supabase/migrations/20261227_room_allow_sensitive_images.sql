-- ============================================================================
-- 万物阁 (OmniGe) 增量迁移：
-- 1. 群组表 (rooms) 新增 allow_sensitive_images 开关（默认 false，仅群主/管理员可改）
-- 2. 幂等确认 moderation_logs.target_type 约束覆盖 message / post / private_message / ai_message
-- 3. 确保 rooms 表纳入 supabase_realtime 以实时同步群安全开关变更
-- 可安全重复执行（幂等）
-- ============================================================================

ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS allow_sensitive_images BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'moderation_logs'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conname = 'moderation_logs_target_type_check'
        AND conrelid = 'public.moderation_logs'::regclass
    ) THEN
      ALTER TABLE public.moderation_logs
        DROP CONSTRAINT moderation_logs_target_type_check;
    END IF;
    ALTER TABLE public.moderation_logs
      ADD CONSTRAINT moderation_logs_target_type_check
      CHECK (target_type IN ('message', 'post', 'private_message', 'ai_message'));
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.rooms;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
