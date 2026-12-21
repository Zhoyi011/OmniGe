-- 20261229_security_rls_and_grants_hardening.sql
-- 第二批数据库安全加固（幂等可重复执行）：
-- 1. 收紧 public.profiles：禁止 anon 全表读取，仅本人或平台管理员可读取完整资料；新增公开聚合统计与脱敏邀请列表 RPC
-- 2. 收紧 public.transactions / public.gift_records：禁止客户端直写（仅允许 SECURITY DEFINER RPC 与 service_role 记账/送礼）
-- 3. 收紧 public.feedbacks：仅本人/管理员可读，仅本人可提交，仅管理员可修改或删除
-- 4. 收紧 public.posts / public.post_likes：按作者与管理员划分写权限，点赞仅本人可增删
-- 5. 收紧 public.room_ai_members：仅群成员可见、仅群管理或管理员可审批/移除（普通成员仅可申请 pending，且角色锁定 member）
-- 6. 收回 anon / PUBLIC 对 public schema 函数的默认执行权限，仅放行明确需要的公开只读/校验 RPC

-- ============================================================
-- 1. 公开聚合统计 RPC & 我的邀请记录脱敏 RPC
-- ============================================================
CREATE OR REPLACE FUNCTION public.rpc_get_public_platform_stats()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'userCount', (SELECT COUNT(*)::INT FROM public.profiles),
    'personaCount', (SELECT COUNT(*)::INT FROM public.personas WHERE status = 'approved' AND is_public = true),
    'roomCount', (SELECT COUNT(*)::INT FROM public.rooms WHERE is_public = true)
  );
$$;

REVOKE ALL ON FUNCTION public.rpc_get_public_platform_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_public_platform_stats() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_get_my_referrals()
RETURNS TABLE (
  id UUID,
  username TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    COALESCE(NULLIF(BTRIM(p.username), ''), '旅人') AS username,
    p.created_at
  FROM public.profiles p
  WHERE auth.uid() IS NOT NULL
    AND p.referred_by = auth.uid()
  ORDER BY p.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_my_referrals() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_my_referrals() TO authenticated;

-- ============================================================
-- 2. 收紧 public.profiles（禁止 anon 直查，仅本人或管理员可读）
-- ============================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

REVOKE SELECT ON public.profiles FROM anon;

DROP POLICY IF EXISTS "profiles_select_all" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.is_app_admin());

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- ============================================================
-- 3. 收紧 public.transactions（禁止客户端直写，仅本人或管理员可读）
-- ============================================================
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

REVOKE INSERT, UPDATE, DELETE ON public.transactions FROM anon, authenticated;

DROP POLICY IF EXISTS "transactions_all" ON public.transactions;
DROP POLICY IF EXISTS "transactions_select_own_or_admin" ON public.transactions;
CREATE POLICY "transactions_select_own_or_admin"
  ON public.transactions
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin());

-- ============================================================
-- 4. 收紧 public.gift_records（禁止客户端直写，仅发送者/收礼角色主人/管理员/公开已审核角色守护榜可读）
-- ============================================================
ALTER TABLE public.gift_records ENABLE ROW LEVEL SECURITY;

REVOKE INSERT, UPDATE, DELETE ON public.gift_records FROM anon, authenticated;

DROP POLICY IF EXISTS "gift_records_all" ON public.gift_records;
DROP POLICY IF EXISTS "gift_records_select_scoped" ON public.gift_records;
CREATE POLICY "gift_records_select_scoped"
  ON public.gift_records
  FOR SELECT
  TO authenticated
  USING (
    sender_user_id = auth.uid()
    OR public.is_app_admin()
    OR EXISTS (
      SELECT 1
      FROM public.personas p
      WHERE p.id = gift_records.target_persona_id
        AND (
          p.user_id = auth.uid()
          OR (p.is_public = true AND p.status = 'approved')
        )
    )
  );

-- ============================================================
-- 5. 收紧 public.feedbacks（仅本人/管理员可读，仅本人可提交，仅管理员可改删）
-- ============================================================
ALTER TABLE public.feedbacks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.feedbacks FROM anon;

DROP POLICY IF EXISTS "feedbacks_all" ON public.feedbacks;
DROP POLICY IF EXISTS "feedbacks_select_own_or_admin" ON public.feedbacks;
DROP POLICY IF EXISTS "feedbacks_insert_own" ON public.feedbacks;
DROP POLICY IF EXISTS "feedbacks_update_admin" ON public.feedbacks;
DROP POLICY IF EXISTS "feedbacks_delete_admin" ON public.feedbacks;

CREATE POLICY "feedbacks_select_own_or_admin"
  ON public.feedbacks
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin());

CREATE POLICY "feedbacks_insert_own"
  ON public.feedbacks
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "feedbacks_update_admin"
  ON public.feedbacks
  FOR UPDATE
  TO authenticated
  USING (public.is_app_admin())
  WITH CHECK (public.is_app_admin());

CREATE POLICY "feedbacks_delete_admin"
  ON public.feedbacks
  FOR DELETE
  TO authenticated
  USING (public.is_app_admin());

-- ============================================================
-- 6. 收紧 public.posts 与 public.post_likes
-- ============================================================
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "posts_all" ON public.posts;
DROP POLICY IF EXISTS "posts_select_visible" ON public.posts;
DROP POLICY IF EXISTS "posts_insert_own" ON public.posts;
DROP POLICY IF EXISTS "posts_update_own_or_admin" ON public.posts;
DROP POLICY IF EXISTS "posts_delete_own_or_admin" ON public.posts;

CREATE POLICY "posts_select_visible"
  ON public.posts
  FOR SELECT
  TO authenticated
  USING (is_deleted = false OR user_id = auth.uid() OR public.is_app_admin());

CREATE POLICY "posts_insert_own"
  ON public.posts
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND (
      persona_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.personas p
        WHERE p.id = posts.persona_id
          AND p.user_id = auth.uid()
      )
    )
  );

CREATE POLICY "posts_update_own_or_admin"
  ON public.posts
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_app_admin());

CREATE POLICY "posts_delete_own_or_admin"
  ON public.posts
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin());

ALTER TABLE public.post_likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "post_likes_all" ON public.post_likes;
DROP POLICY IF EXISTS "post_likes_select_auth" ON public.post_likes;
DROP POLICY IF EXISTS "post_likes_insert_own" ON public.post_likes;
DROP POLICY IF EXISTS "post_likes_delete_own" ON public.post_likes;

CREATE POLICY "post_likes_select_auth"
  ON public.post_likes
  FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "post_likes_insert_own"
  ON public.post_likes
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "post_likes_delete_own"
  ON public.post_likes
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin());

-- ============================================================
-- 7. 收紧 public.room_ai_members
-- ============================================================
ALTER TABLE public.room_ai_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "room_ai_members_all" ON public.room_ai_members;
DROP POLICY IF EXISTS "room_ai_members_select_members" ON public.room_ai_members;
DROP POLICY IF EXISTS "room_ai_members_insert_members" ON public.room_ai_members;
DROP POLICY IF EXISTS "room_ai_members_update_managers" ON public.room_ai_members;
DROP POLICY IF EXISTS "room_ai_members_delete_managers_or_adder" ON public.room_ai_members;

CREATE POLICY "room_ai_members_select_members"
  ON public.room_ai_members
  FOR SELECT
  TO authenticated
  USING (
    public.is_room_active_member(room_id)
    OR public.is_room_manager(room_id)
    OR added_by_user_id = auth.uid()
    OR public.is_app_admin()
  );

CREATE POLICY "room_ai_members_insert_members"
  ON public.room_ai_members
  FOR INSERT
  TO authenticated
  WITH CHECK (
    role = 'member'
    AND (
      public.is_room_manager(room_id)
      OR public.is_app_admin()
      OR (
        added_by_user_id = auth.uid()
        AND status = 'pending'
        AND public.is_room_active_member(room_id)
      )
    )
  );

CREATE POLICY "room_ai_members_update_managers"
  ON public.room_ai_members
  FOR UPDATE
  TO authenticated
  USING (public.is_room_manager(room_id) OR public.is_app_admin())
  WITH CHECK (
    role = 'member'
    AND (public.is_room_manager(room_id) OR public.is_app_admin())
  );

CREATE POLICY "room_ai_members_delete_managers_or_adder"
  ON public.room_ai_members
  FOR DELETE
  TO authenticated
  USING (
    public.is_room_manager(room_id)
    OR added_by_user_id = auth.uid()
    OR public.is_app_admin()
  );

-- ============================================================
-- 8. 收回 anon / PUBLIC 对 public schema 函数的默认执行权限，仅按白名单显式授权
-- ============================================================
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;

-- 公开只读/校验白名单 RPC（若函数已存在则授权）
DO $$
BEGIN
  IF to_regprocedure('public.rpc_get_public_platform_stats()') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.rpc_get_public_platform_stats() TO anon, authenticated;
  END IF;

  IF to_regprocedure('public.verify_maintenance_passcode(text)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.verify_maintenance_passcode(TEXT) TO anon, authenticated;
  END IF;

  IF to_regprocedure('public.rpc_get_shared_music_lyrics(text,text)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.rpc_get_shared_music_lyrics(TEXT, TEXT) TO anon, authenticated;
  END IF;

  IF to_regprocedure('public.rpc_get_shared_lyrics(text,text)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.rpc_get_shared_lyrics(TEXT, TEXT) TO anon, authenticated;
  END IF;

  IF to_regprocedure('public.rpc_submit_client_log(text,text,text,text,text,text,text,text,text,text,text,text,jsonb,jsonb)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.rpc_submit_client_log(
      TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, JSONB
    ) TO anon, authenticated;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
