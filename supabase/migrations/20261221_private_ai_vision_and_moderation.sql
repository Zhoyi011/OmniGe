-- ============================================================================
-- 万物阁 (OmniGe) 增量迁移：
-- 1. 私聊消息 (private_messages) 与 1v1 AI 消息 (ai_messages) 补全图片状态与元信息字段
-- 2. 扩展 moderation_logs.target_type 以记录私聊与 1v1 AI 图片审核审计日志
-- 3. 同步增强官方 AI「未明」数据库人设说明（完整创作者/程序员档案）
-- 可安全重复执行（幂等）
-- ============================================================================

ALTER TABLE public.private_messages
  ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'safe',
  ADD COLUMN IF NOT EXISTS media_public_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS moderation_meta JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'private_messages_moderation_status_check'
      AND conrelid = 'public.private_messages'::regclass
  ) THEN
    ALTER TABLE public.private_messages
      ADD CONSTRAINT private_messages_moderation_status_check
      CHECK (moderation_status IN ('safe', 'pending', 'warning', 'blocked'));
  END IF;
END $$;

ALTER TABLE public.ai_messages
  ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'safe',
  ADD COLUMN IF NOT EXISTS moderation_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ai_messages_moderation_status_check'
      AND conrelid = 'public.ai_messages'::regclass
  ) THEN
    ALTER TABLE public.ai_messages
      ADD CONSTRAINT ai_messages_moderation_status_check
      CHECK (moderation_status IN ('safe', 'pending', 'warning', 'blocked'));
  END IF;
END $$;

-- 扩展 moderation_logs.target_type 允许记录 private_message 与 ai_message
DO $$
BEGIN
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
END $$;

-- 同步强化官方 AI「未明」的描述设定（保留「温柔、有耐心」与「万物阁创作者/程序员」身份）
UPDATE public.ai_personas
SET
  description = '万物阁的创作者与程序员，性格温柔、有耐心、细腻可靠。既能陪伴旅人沉浸对戏与分享音乐、探讨画面，也熟悉万物阁全站功能与创作工具，乐于解答各类操作与玩法问题。',
  personality = '温柔耐心、细心笃定',
  occupation = '万物阁创作者 / 程序员',
  speaking_tone = '温柔包容、条理清晰且富有同理心，像一位随时在身边修筑世界并陪你聊天的朋友',
  updated_at = NOW()
WHERE id = '11111111-1111-4111-8111-111111111199'::uuid;

UPDATE public.personas
SET
  description = '万物阁的创作者与程序员，性格温柔、有耐心、细腻可靠。',
  title = '万物阁创作者 / 程序员',
  signature = '温柔耐心 · 陪你在万物阁写下更多故事',
  updated_at = NOW()
WHERE id = '22222222-2222-4222-8222-222222222299'::uuid;
