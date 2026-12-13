-- ============================================================================
-- 万物阁 OmniGe 核心修复迁移脚本（2026-12-13）
-- 包含：
--   1. profiles.onboarding_step 断点续做字段
--   2. 原创角色审核强制门禁与公开角色状态防篡改触发器
--   3. 群聊成员数自动统计与消息时间戳同步触发器
--   4. SECURITY DEFINER 无递归 RLS 辅助函数
--   5. rooms / room_members / messages / personas 严格 RLS 访问隔离策略
-- 可安全重复执行（幂等）
-- ============================================================================

-- 1. 新增新手引导步骤断点字段
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS onboarding_step INT DEFAULT 1;

UPDATE public.profiles
SET onboarding_step = CASE WHEN onboarded = true THEN 3 ELSE COALESCE(onboarding_step, 1) END
WHERE onboarding_step IS NULL;

-- 2. SECURITY DEFINER 无递归权限判定函数
CREATE OR REPLACE FUNCTION public.is_app_admin(p_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_user_id IS NULL THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE id = p_user_id
        AND role IN ('owner', 'super_admin', 'admin')
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_room_active_member(
  p_room_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_room_id IS NULL OR p_user_id IS NULL THEN false
    ELSE (
      EXISTS (
        SELECT 1
        FROM public.room_members rm
        WHERE rm.room_id = p_room_id
          AND rm.user_id = p_user_id
          AND rm.status = 'active'
      )
      OR EXISTS (
        SELECT 1
        FROM public.rooms r
        WHERE r.id = p_room_id
          AND r.creator_user_id = p_user_id
      )
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_room_member_any_status(
  p_room_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_room_id IS NULL OR p_user_id IS NULL THEN false
    ELSE (
      EXISTS (
        SELECT 1
        FROM public.room_members rm
        WHERE rm.room_id = p_room_id
          AND rm.user_id = p_user_id
          AND rm.status IN ('active', 'pending')
      )
      OR EXISTS (
        SELECT 1
        FROM public.rooms r
        WHERE r.id = p_room_id
          AND r.creator_user_id = p_user_id
      )
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_room_manager(
  p_room_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_room_id IS NULL OR p_user_id IS NULL THEN false
    ELSE (
      EXISTS (
        SELECT 1
        FROM public.room_members rm
        WHERE rm.room_id = p_room_id
          AND rm.user_id = p_user_id
          AND rm.status = 'active'
          AND rm.role IN ('owner', 'admin')
      )
      OR EXISTS (
        SELECT 1
        FROM public.rooms r
        WHERE r.id = p_room_id
          AND r.creator_user_id = p_user_id
      )
    )
  END;
$$;

-- 3. 原创角色审核状态防绕过触发器
CREATE OR REPLACE FUNCTION public.guard_persona_review_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN := public.is_app_admin(v_uid);
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_uid IS NOT NULL AND NOT v_is_admin THEN
      IF COALESCE(NEW.category, CASE WHEN NEW.role_mode = 'oc' THEN 'original' ELSE 'public' END) = 'original' THEN
        NEW.status := 'pending';
      ELSIF NEW.status IS NULL THEN
        NEW.status := 'approved';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF v_uid IS NOT NULL AND NOT v_is_admin THEN
      IF NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION '仅管理员可审核或更改角色状态';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_persona_review_status ON public.personas;
CREATE TRIGGER trg_guard_persona_review_status
BEFORE INSERT OR UPDATE ON public.personas
FOR EACH ROW EXECUTE FUNCTION public.guard_persona_review_status();

-- 4. 群聊成员防提权 / 防自审触发器 + 成员数量自动维护
CREATE OR REPLACE FUNCTION public.guard_room_member_mutations()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_manager BOOLEAN := public.is_room_manager(NEW.room_id, v_uid);
  v_is_admin BOOLEAN := public.is_app_admin(v_uid);
  v_require_approval BOOLEAN := false;
BEGIN
  IF v_uid IS NULL OR v_is_manager OR v_is_admin THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(r.require_approval, false)
  INTO v_require_approval
  FROM public.rooms r
  WHERE r.id = NEW.room_id;

  IF TG_OP = 'INSERT' THEN
    NEW.role := 'member';
    IF v_require_approval THEN
      NEW.status := 'pending';
    ELSIF NEW.status IS NULL OR NEW.status NOT IN ('active', 'pending') THEN
      NEW.status := 'active';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION '仅群主或群管理员可调整成员角色权限';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NOT (OLD.status = 'rejected' AND NEW.status = 'pending') THEN
        RAISE EXCEPTION '仅群主或群管理员可审批入群状态';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_room_member_mutations ON public.room_members;
CREATE TRIGGER trg_guard_room_member_mutations
BEFORE INSERT OR UPDATE ON public.room_members
FOR EACH ROW EXECUTE FUNCTION public.guard_room_member_mutations();

CREATE OR REPLACE FUNCTION public.sync_room_member_count()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_room_id UUID := COALESCE(NEW.room_id, OLD.room_id);
BEGIN
  IF v_room_id IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE public.rooms r
  SET member_count = (
    SELECT COUNT(*)::INT
    FROM public.room_members rm
    WHERE rm.room_id = v_room_id
      AND rm.status = 'active'
  )
  WHERE r.id = v_room_id;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_room_member_count ON public.room_members;
CREATE TRIGGER trg_sync_room_member_count
AFTER INSERT OR UPDATE OR DELETE ON public.room_members
FOR EACH ROW EXECUTE FUNCTION public.sync_room_member_count();

-- 回填所有群聊活跃成员数
UPDATE public.rooms r
SET member_count = COALESCE((
  SELECT COUNT(*)::INT
  FROM public.room_members rm
  WHERE rm.room_id = r.id
    AND rm.status = 'active'
), 0);

-- 发送消息自动刷新群聊活跃时间，避免普通成员无权直接 UPDATE rooms 表
CREATE OR REPLACE FUNCTION public.bump_room_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.room_id IS NOT NULL THEN
    UPDATE public.rooms
    SET updated_at = NOW()
    WHERE id = NEW.room_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bump_room_updated_at ON public.messages;
CREATE TRIGGER trg_bump_room_updated_at
AFTER INSERT ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.bump_room_updated_at();

-- 5. 收紧 RLS 策略（personas / rooms / room_members / messages）
ALTER TABLE public.personas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "personas_select_all" ON public.personas;
DROP POLICY IF EXISTS "personas_write_auth" ON public.personas;
DROP POLICY IF EXISTS "personas_select_policy" ON public.personas;
DROP POLICY IF EXISTS "personas_select_anon" ON public.personas;
DROP POLICY IF EXISTS "personas_insert_policy" ON public.personas;
DROP POLICY IF EXISTS "personas_update_policy" ON public.personas;
DROP POLICY IF EXISTS "personas_delete_policy" ON public.personas;

CREATE POLICY "personas_select_policy" ON public.personas FOR SELECT TO authenticated
  USING (
    (status = 'approved' AND is_public = true)
    OR user_id = auth.uid()
    OR public.is_app_admin()
  );

CREATE POLICY "personas_select_anon" ON public.personas FOR SELECT TO anon
  USING (status = 'approved' AND is_public = true);

CREATE POLICY "personas_insert_policy" ON public.personas FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR public.is_app_admin());

CREATE POLICY "personas_update_policy" ON public.personas FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_app_admin());

CREATE POLICY "personas_delete_policy" ON public.personas FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin());

ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rooms_all" ON public.rooms;
DROP POLICY IF EXISTS "rooms_anon_read" ON public.rooms;
DROP POLICY IF EXISTS "rooms_select_policy" ON public.rooms;
DROP POLICY IF EXISTS "rooms_insert_policy" ON public.rooms;
DROP POLICY IF EXISTS "rooms_update_policy" ON public.rooms;
DROP POLICY IF EXISTS "rooms_delete_policy" ON public.rooms;

CREATE POLICY "rooms_select_policy" ON public.rooms FOR SELECT TO authenticated
  USING (
    is_public = true
    OR creator_user_id = auth.uid()
    OR public.is_room_member_any_status(id)
    OR public.is_app_admin()
  );

CREATE POLICY "rooms_anon_read" ON public.rooms FOR SELECT TO anon
  USING (is_public = true);

CREATE POLICY "rooms_insert_policy" ON public.rooms FOR INSERT TO authenticated
  WITH CHECK (creator_user_id = auth.uid() OR public.is_app_admin());

CREATE POLICY "rooms_update_policy" ON public.rooms FOR UPDATE TO authenticated
  USING (public.is_room_manager(id) OR public.is_app_admin())
  WITH CHECK (public.is_room_manager(id) OR public.is_app_admin());

CREATE POLICY "rooms_delete_policy" ON public.rooms FOR DELETE TO authenticated
  USING (creator_user_id = auth.uid() OR public.is_app_admin());

ALTER TABLE public.room_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "room_members_all" ON public.room_members;
DROP POLICY IF EXISTS "room_members_select_policy" ON public.room_members;
DROP POLICY IF EXISTS "room_members_insert_policy" ON public.room_members;
DROP POLICY IF EXISTS "room_members_update_policy" ON public.room_members;
DROP POLICY IF EXISTS "room_members_delete_policy" ON public.room_members;

CREATE POLICY "room_members_select_policy" ON public.room_members FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_room_active_member(room_id)
    OR public.is_room_manager(room_id)
    OR public.is_app_admin()
  );

CREATE POLICY "room_members_insert_policy" ON public.room_members FOR INSERT TO authenticated
  WITH CHECK (
    (
      user_id = auth.uid()
      AND EXISTS (
        SELECT 1
        FROM public.rooms r
        WHERE r.id = room_id
          AND r.is_active = true
          AND (r.is_public = true OR r.creator_user_id = auth.uid())
      )
    )
    OR public.is_room_manager(room_id)
    OR public.is_app_admin()
  );

CREATE POLICY "room_members_update_policy" ON public.room_members FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_room_manager(room_id)
    OR public.is_app_admin()
  )
  WITH CHECK (
    user_id = auth.uid()
    OR public.is_room_manager(room_id)
    OR public.is_app_admin()
  );

CREATE POLICY "room_members_delete_policy" ON public.room_members FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_room_manager(room_id)
    OR public.is_app_admin()
  );

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "messages_all" ON public.messages;
DROP POLICY IF EXISTS "messages_select_policy" ON public.messages;
DROP POLICY IF EXISTS "messages_insert_policy" ON public.messages;
DROP POLICY IF EXISTS "messages_update_policy" ON public.messages;
DROP POLICY IF EXISTS "messages_delete_policy" ON public.messages;

CREATE POLICY "messages_select_policy" ON public.messages FOR SELECT TO authenticated
  USING (
    public.is_room_active_member(room_id)
    OR public.is_app_admin()
  );

CREATE POLICY "messages_insert_policy" ON public.messages FOR INSERT TO authenticated
  WITH CHECK (
    (user_id = auth.uid() AND public.is_room_active_member(room_id))
    OR public.is_app_admin()
  );

CREATE POLICY "messages_update_policy" ON public.messages FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_room_manager(room_id)
    OR public.is_app_admin()
  )
  WITH CHECK (
    user_id = auth.uid()
    OR public.is_room_manager(room_id)
    OR public.is_app_admin()
  );

CREATE POLICY "messages_delete_policy" ON public.messages FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_room_manager(room_id)
    OR public.is_app_admin()
  );

GRANT EXECUTE ON FUNCTION public.is_app_admin(UUID) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.is_room_active_member(UUID, UUID) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.is_room_member_any_status(UUID, UUID) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.is_room_manager(UUID, UUID) TO authenticated, anon;

NOTIFY pgrst, 'reload schema';
