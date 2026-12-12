-- ============================================================================
-- 万物阁 OmniGe 增量修复迁移脚本（幂等可执行）
-- 请在 Supabase Dashboard -> SQL Editor 中执行本脚本
-- ============================================================================

-- 1. 修复 messages.sender_user_id 非空报错并双向同步 user_id
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS sender_user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE;

UPDATE public.messages
SET sender_user_id = user_id
WHERE sender_user_id IS NULL AND user_id IS NOT NULL;

UPDATE public.messages
SET user_id = sender_user_id
WHERE user_id IS NULL AND sender_user_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.fn_sync_message_sender_user_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.user_id := COALESCE(NEW.user_id, NEW.sender_user_id, auth.uid());
  NEW.sender_user_id := COALESCE(NEW.sender_user_id, NEW.user_id, auth.uid());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_message_sender_user_id ON public.messages;
CREATE TRIGGER trg_sync_message_sender_user_id
BEFORE INSERT OR UPDATE ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.fn_sync_message_sender_user_id();

-- 2. 加固 rpc_admin_update_user：保护 OWNER 与角色层级、禁止自封自降
CREATE OR REPLACE FUNCTION public.rpc_admin_update_user(
  p_target_user_id UUID,
  p_status TEXT DEFAULT NULL,
  p_role TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_caller_role TEXT;
  v_target RECORD;
  v_next_status TEXT;
  v_next_role TEXT;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION '未登录';
  END IF;

  SELECT role INTO v_caller_role FROM public.profiles WHERE id = v_caller_id;
  IF v_caller_role NOT IN ('owner', 'super_admin', 'admin') THEN
    RAISE EXCEPTION '权限不足';
  END IF;

  SELECT id, role, status INTO v_target
  FROM public.profiles
  WHERE id = p_target_user_id
  FOR UPDATE;

  IF v_target.id IS NULL THEN
    RAISE EXCEPTION '目标用户不存在';
  END IF;

  IF v_target.role = 'owner' THEN
    RAISE EXCEPTION '站长账号受系统最高级保护，不可封禁、禁言或更改角色';
  END IF;

  v_next_status := NULLIF(LOWER(TRIM(COALESCE(p_status, ''))), '');
  v_next_role := NULLIF(LOWER(TRIM(COALESCE(p_role, ''))), '');

  IF v_next_status IS NOT NULL AND v_next_status NOT IN ('active', 'online', 'away', 'muted', 'banned') THEN
    RAISE EXCEPTION '无效的账号状态';
  END IF;

  IF v_next_role IS NOT NULL AND v_next_role NOT IN ('user', 'admin', 'super_admin') THEN
    RAISE EXCEPTION '无效的角色身份';
  END IF;

  IF p_target_user_id = v_caller_id THEN
    IF v_next_status IN ('banned', 'muted') OR (v_next_role IS NOT NULL AND v_next_role <> v_caller_role) THEN
      RAISE EXCEPTION '不可对自己执行封禁、禁言或降级操作';
    END IF;
  END IF;

  IF v_caller_role = 'admin' THEN
    IF v_target.role IN ('owner', 'super_admin', 'admin') THEN
      RAISE EXCEPTION '普通管理员无权操作同级或上级账号';
    END IF;
    IF v_next_role IS NOT NULL THEN
      RAISE EXCEPTION '普通管理员无权修改用户角色身份';
    END IF;
  ELSIF v_caller_role = 'super_admin' THEN
    IF v_target.role IN ('owner', 'super_admin') THEN
      RAISE EXCEPTION '仅站长可管理超级管理员账号';
    END IF;
    IF v_next_role = 'super_admin' THEN
      RAISE EXCEPTION '仅站长可任命超级管理员';
    END IF;
  END IF;

  UPDATE public.profiles
  SET
    status = COALESCE(v_next_status, status),
    role = COALESCE(v_next_role, role),
    updated_at = NOW()
  WHERE id = p_target_user_id;

  RETURN jsonb_build_object('success', true);
END;
$$;

-- 3. 邀请码配额查询与创建（普通管理员每月最多 1 个管理员邀请码，超管/站长不限；无钻石奖励）
CREATE OR REPLACE FUNCTION public.rpc_get_invite_quota()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_used INT := 0;
  v_month_start TIMESTAMPTZ := date_trunc('month', NOW());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '未登录';
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  IF v_role NOT IN ('owner', 'super_admin', 'admin') THEN
    RAISE EXCEPTION '权限不足';
  END IF;

  SELECT COUNT(*)::INT INTO v_used
  FROM public.invite_codes
  WHERE created_by_user_id = v_uid
    AND type = 'admin'
    AND created_at >= v_month_start;

  RETURN jsonb_build_object(
    'role', v_role,
    'adminInviteMonthlyLimit', CASE WHEN v_role IN ('owner', 'super_admin') THEN NULL ELSE 1 END,
    'adminInviteUsedThisMonth', v_used,
    'adminInviteRemaining', CASE WHEN v_role IN ('owner', 'super_admin') THEN NULL ELSE GREATEST(0, 1 - v_used) END,
    'monthStart', v_month_start
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_create_invite_code(
  p_type TEXT DEFAULT 'user',
  p_custom_code TEXT DEFAULT NULL,
  p_max_uses INT DEFAULT 1,
  p_expires_in_days INT DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_caller_role TEXT;
  v_type TEXT;
  v_code TEXT;
  v_max_uses INT;
  v_days INT;
  v_expires_at TIMESTAMPTZ;
  v_month_count INT := 0;
  v_inserted RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录';
  END IF;

  SELECT role INTO v_caller_role FROM public.profiles WHERE id = v_uid;
  IF v_caller_role NOT IN ('owner', 'super_admin', 'admin') THEN
    RAISE EXCEPTION '仅管理员可生成邀请码';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('invite_quota:' || v_uid::TEXT));

  v_type := LOWER(TRIM(COALESCE(p_type, 'user')));
  IF v_type IN ('beta', 'user_referral', 'member') THEN
    v_type := 'user';
  END IF;

  IF v_type NOT IN ('user', 'admin', 'super_admin') THEN
    RAISE EXCEPTION '无效的邀请码类型';
  END IF;

  IF v_caller_role = 'admin' THEN
    IF v_type = 'super_admin' THEN
      RAISE EXCEPTION '普通管理员不可创建超级管理员邀请码';
    END IF;
    IF v_type = 'admin' THEN
      SELECT COUNT(*)::INT INTO v_month_count
      FROM public.invite_codes
      WHERE created_by_user_id = v_uid
        AND type = 'admin'
        AND created_at >= date_trunc('month', NOW());

      IF v_month_count >= 1 THEN
        RAISE EXCEPTION '普通管理员每月最多创建 1 个管理员邀请码，本月配额已用完';
      END IF;
    END IF;
  END IF;

  v_code := UPPER(REGEXP_REPLACE(COALESCE(p_custom_code, ''), '\s+', '', 'g'));
  IF v_code = '' THEN
    v_code := 'OMNI-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 8));
  ELSIF LENGTH(v_code) < 4 OR LENGTH(v_code) > 30 THEN
    RAISE EXCEPTION '自定义邀请码长度需在 4 至 30 位之间';
  END IF;

  IF EXISTS (SELECT 1 FROM public.invite_codes WHERE code = v_code) THEN
    RAISE EXCEPTION '邀请码 % 已存在，请更换', v_code;
  END IF;

  v_max_uses := LEAST(1000, GREATEST(1, COALESCE(p_max_uses, 1)));
  v_days := LEAST(365, GREATEST(1, COALESCE(p_expires_in_days, 30)));
  v_expires_at := NOW() + make_interval(days => v_days);

  INSERT INTO public.invite_codes (
    code, type, created_by_user_id, max_uses, uses_count, expires_at, is_active
  ) VALUES (
    v_code, v_type, v_uid, v_max_uses, 0, v_expires_at, true
  )
  RETURNING * INTO v_inserted;

  RETURN jsonb_build_object(
    'success', true,
    'id', v_inserted.id,
    'code', v_inserted.code,
    'type', v_inserted.type,
    'maxUses', v_inserted.max_uses,
    'expiresAt', v_inserted.expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_redeem_invite_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_code RECORD;
  v_referrer UUID;
  v_current_role TEXT;
  v_next_role TEXT;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '未登录'; END IF;

  SELECT id INTO v_referrer
  FROM public.profiles
  WHERE my_referral_code = UPPER(TRIM(p_code)) AND id <> v_uid
  LIMIT 1;

  IF v_referrer IS NOT NULL THEN
    UPDATE public.profiles
    SET referred_by = v_referrer, has_access = true
    WHERE id = v_uid;
    RETURN jsonb_build_object('success', true, 'message', '已绑定邀请人并激活账号 ✨');
  END IF;

  SELECT * INTO v_code
  FROM public.invite_codes
  WHERE code = UPPER(TRIM(p_code)) AND is_active = true
  FOR UPDATE;

  IF v_code IS NULL THEN
    RAISE EXCEPTION '邀请码无效或已失效';
  END IF;

  IF v_code.expires_at IS NOT NULL AND v_code.expires_at < NOW() THEN
    UPDATE public.invite_codes SET is_active = false WHERE id = v_code.id;
    RAISE EXCEPTION '邀请码已过期';
  END IF;

  IF v_code.uses_count >= v_code.max_uses THEN
    RAISE EXCEPTION '邀请码使用次数已达上限';
  END IF;

  UPDATE public.invite_codes
  SET uses_count = uses_count + 1,
      used_by_user_id = v_uid,
      used_at = NOW(),
      is_active = CASE WHEN uses_count + 1 >= max_uses THEN false ELSE true END
  WHERE id = v_code.id;

  SELECT role INTO v_current_role FROM public.profiles WHERE id = v_uid;
  v_next_role := COALESCE(v_current_role, 'user');
  IF v_code.type = 'super_admin' AND v_next_role <> 'owner' THEN
    v_next_role := 'super_admin';
  ELSIF v_code.type = 'admin' AND v_next_role = 'user' THEN
    v_next_role := 'admin';
  END IF;

  UPDATE public.profiles
  SET has_access = true,
      role = v_next_role,
      updated_at = NOW()
  WHERE id = v_uid;

  RETURN jsonb_build_object('success', true, 'message', '邀请码验证成功 ✨');
END;
$$;

-- 4. 收紧 invite_codes 表 RLS 权限（仅管理员可读/按权限删除，创建统一走 rpc_create_invite_code）
ALTER TABLE public.invite_codes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "invite_codes_all" ON public.invite_codes;
DROP POLICY IF EXISTS "invite_codes_admin_select" ON public.invite_codes;
DROP POLICY IF EXISTS "invite_codes_admin_delete" ON public.invite_codes;

CREATE POLICY "invite_codes_admin_select" ON public.invite_codes FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role IN ('owner', 'super_admin', 'admin')
    )
  );

CREATE POLICY "invite_codes_admin_delete" ON public.invite_codes FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND (
        role IN ('owner', 'super_admin')
        OR (role = 'admin' AND created_by_user_id = auth.uid())
      )
    )
  );

GRANT EXECUTE ON FUNCTION public.rpc_admin_update_user(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_get_invite_quota() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_create_invite_code(TEXT, TEXT, INT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_redeem_invite_code(TEXT) TO authenticated;
