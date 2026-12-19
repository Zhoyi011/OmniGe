-- ============================================================================
-- 万物阁 (OmniGe) 增量迁移：
-- 1. 群组自定义敏感词 (rooms.banned_words)
-- 2. 消息与动态图片审核状态字段 (moderation_status, media_public_ids, image_items, moderation_meta)
-- 3. 动态真实评论表 (post_comments) 与计数触发器
-- 4. 图片审核审计日志表 (moderation_logs)
-- 可安全重复执行（幂等）
-- ============================================================================

-- 1. 群组表：新增自定义敏感词字段（最多 200 词）
ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS banned_words TEXT[] NOT NULL DEFAULT '{}'::text[];

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'rooms_banned_words_max_len'
      AND conrelid = 'public.rooms'::regclass
  ) THEN
    ALTER TABLE public.rooms
      ADD CONSTRAINT rooms_banned_words_max_len
      CHECK (coalesce(array_length(banned_words, 1), 0) <= 200);
  END IF;
END $$;

-- 2. 消息表：新增审核状态、Cloudinary public_id 与审核元信息
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'safe',
  ADD COLUMN IF NOT EXISTS media_public_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS moderation_meta JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'messages_moderation_status_check'
      AND conrelid = 'public.messages'::regclass
  ) THEN
    ALTER TABLE public.messages
      ADD CONSTRAINT messages_moderation_status_check
      CHECK (moderation_status IN ('safe', 'pending', 'warning', 'blocked'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_messages_moderation_status
  ON public.messages (moderation_status)
  WHERE moderation_status IN ('pending', 'warning', 'blocked');

-- 3. 动态表：新增结构化图片审核列表 image_items 与审核状态字段
ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS image_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'safe',
  ADD COLUMN IF NOT EXISTS moderation_meta JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'posts_moderation_status_check'
      AND conrelid = 'public.posts'::regclass
  ) THEN
    ALTER TABLE public.posts
      ADD CONSTRAINT posts_moderation_status_check
      CHECK (moderation_status IN ('safe', 'pending', 'warning', 'blocked'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_posts_moderation_status
  ON public.posts (moderation_status)
  WHERE moderation_status IN ('pending', 'warning', 'blocked');

-- 4. 动态评论表 (post_comments) 及 comments_count 自动同步触发器
CREATE TABLE IF NOT EXISTS public.post_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  persona_id UUID REFERENCES public.personas(id) ON DELETE SET NULL,
  content TEXT NOT NULL CHECK (char_length(trim(content)) BETWEEN 1 AND 1000),
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_post_comments_post_created
  ON public.post_comments (post_id, created_at ASC)
  WHERE is_deleted = false;

ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "post_comments_select_policy" ON public.post_comments;
DROP POLICY IF EXISTS "post_comments_insert_policy" ON public.post_comments;
DROP POLICY IF EXISTS "post_comments_update_policy" ON public.post_comments;
DROP POLICY IF EXISTS "post_comments_delete_policy" ON public.post_comments;

CREATE POLICY "post_comments_select_policy" ON public.post_comments
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "post_comments_insert_policy" ON public.post_comments
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "post_comments_update_policy" ON public.post_comments
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_app_admin());

CREATE POLICY "post_comments_delete_policy" ON public.post_comments
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.post_comments TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_post_comments_count()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_post_id UUID;
BEGIN
  v_post_id := COALESCE(NEW.post_id, OLD.post_id);
  UPDATE public.posts
  SET comments_count = (
    SELECT COUNT(*)::int
    FROM public.post_comments
    WHERE post_id = v_post_id
      AND is_deleted = false
  )
  WHERE id = v_post_id;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_post_comments_count ON public.post_comments;
CREATE TRIGGER trg_sync_post_comments_count
  AFTER INSERT OR UPDATE OR DELETE ON public.post_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_post_comments_count();

-- 5. 审核审计日志表 (moderation_logs) — 仅服务端 service_role 写入，管理员只读
CREATE TABLE IF NOT EXISTS public.moderation_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type TEXT NOT NULL CHECK (target_type IN ('message', 'post')),
  target_id UUID NOT NULL,
  sender_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  provider TEXT NOT NULL DEFAULT 'none',
  decision TEXT NOT NULL CHECK (decision IN ('safe', 'pending', 'warning', 'blocked')),
  reason TEXT,
  scores JSONB NOT NULL DEFAULT '{}'::jsonb,
  cloudinary_public_id TEXT,
  cloudinary_deleted BOOLEAN NOT NULL DEFAULT false,
  degraded BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_moderation_logs_target
  ON public.moderation_logs (target_type, target_id, created_at DESC);

ALTER TABLE public.moderation_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "moderation_logs_admin_read" ON public.moderation_logs;
CREATE POLICY "moderation_logs_admin_read" ON public.moderation_logs
  FOR SELECT TO authenticated
  USING (public.is_app_admin());

GRANT SELECT ON public.moderation_logs TO authenticated;
GRANT ALL ON public.moderation_logs TO service_role;

-- 6. Realtime 补全（确保 post_comments 与 rooms 更新广播可用）
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.post_comments;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
