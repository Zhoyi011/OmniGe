-- ============================================================================
-- 万物阁 OmniGe 2026-12-14 安全加固最小补丁（幂等，按序执行）
-- ============================================================================

-- 0. 确保 profiles 基础风控字段存在
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS frozen_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS freeze_reason TEXT DEFAULT '';

-- 0.5 确保 reports 举报表存在
CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('room', 'persona', 'post', 'comment', 'user')),
  target_id TEXT NOT NULL,
  target_name TEXT DEFAULT '',
  reason TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'dismissed')),
  resolution_note TEXT DEFAULT '',
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 1. 账号状态校验与权限助手（禁止 banned / 生效中 muted 账号继续行权）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_user_active_not_restricted(p_user_id UUID DEFAULT auth.uid())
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
        AND status <> 'banned'
        AND NOT (
          status = 'muted'
          AND (frozen_until IS NULL OR frozen_until > NOW())
        )
    )
  END;
$$;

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
        AND status <> 'banned'
        AND NOT (
          status = 'muted'
          AND (frozen_until IS NULL OR frozen_until > NOW())
        )
    )
  END;
$$;

-- ----------------------------------------------------------------------------
-- 2. [A1] profiles 敏感列防客户端直连篡改触发器（必须为 SECURITY INVOKER）
--    说明：客户端走 PostgREST 时 current_user 为 'authenticated'/'anon'，
--          而 SECURITY DEFINER RPC 内部调用时 current_user 为函数属主(postgres)。
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_profiles_sensitive_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.role := 'user';
      NEW.status := 'online';
      NEW.frozen_until := NULL;
      NEW.freeze_reason := '';
      NEW.paid_diamonds := 0;
      NEW.free_diamonds := 0;
      NEW.coins := 1000;
      NEW.referred_by := NULL;
      RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
      IF NEW.role IS DISTINCT FROM OLD.role
         OR NEW.status IS DISTINCT FROM OLD.status
         OR NEW.frozen_until IS DISTINCT FROM OLD.frozen_until
         OR NEW.freeze_reason IS DISTINCT FROM OLD.freeze_reason
         OR NEW.paid_diamonds IS DISTINCT FROM OLD.paid_diamonds
         OR NEW.free_diamonds IS DISTINCT FROM OLD.free_diamonds
         OR NEW.coins IS DISTINCT FROM OLD.coins
         OR NEW.has_access IS DISTINCT FROM OLD.has_access
         OR NEW.referred_by IS DISTINCT FROM OLD.referred_by
         OR NEW.my_referral_code IS DISTINCT FROM OLD.my_referral_code THEN
        RAISE EXCEPTION '无权直接修改账号权限、封禁状态或资产数值';
      END IF;
      RETURN NEW;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profiles_sensitive_columns ON public.profiles;
CREATE TRIGGER trg_guard_profiles_sensitive_columns
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_profiles_sensitive_columns();

-- ----------------------------------------------------------------------------
-- 3. [1, 2, 10, 11, 12, A4] 角色审核一次性票据表 + 触发器 + 安全领用 RPC
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.persona_review_bypass_tokens (
  persona_id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  template_id UUID NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + interval '30 seconds'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.persona_review_bypass_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.persona_review_bypass_tokens FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_persona_review_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN := public.is_app_admin(v_uid);
  v_consumed UUID;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- 仅当客户端/用户调用 rpc_adopt_public_persona 生成的一次性票据匹配时允许直通 approved
    IF NEW.id IS NOT NULL AND v_uid IS NOT NULL AND NEW.user_id = v_uid THEN
      DELETE FROM public.persona_review_bypass_tokens
      WHERE persona_id = NEW.id
        AND user_id = v_uid
        AND expires_at >= NOW()
      RETURNING persona_id INTO v_consumed;

      IF v_consumed IS NOT NULL
         AND NEW.category = 'public'
         AND COALESCE(NEW.role_mode, 'normal') = 'normal'
         AND NEW.status = 'approved' THEN
        NEW.review_comment := '';
        NEW.reviewed_by := NULL;
        NEW.reviewed_at := NULL;
        NEW.guardian_value := 0;
        NEW.level := 1;
        NEW.exp := 0;
        NEW.usage_count := 0;
        NEW.view_count := 0;
        NEW.like_count := 0;
        NEW.posts_count := 0;
        RETURN NEW;
      END IF;
    END IF;

    IF v_uid IS NOT NULL AND NOT v_is_admin THEN
      IF NOT public.is_user_active_not_restricted(v_uid) THEN
        RAISE EXCEPTION '当前账号已被封禁或冻结，无法创建角色';
      END IF;
      NEW.status := 'pending';
      NEW.review_comment := '';
      NEW.reviewed_by := NULL;
      NEW.reviewed_at := NULL;
      NEW.linked_ai_persona_id := NULL;
      NEW.guardian_value := 0;
      NEW.level := 1;
      NEW.exp := 0;
      NEW.usage_count := 0;
      NEW.view_count := 0;
      NEW.like_count := 0;
      NEW.posts_count := 0;
    ELSIF NEW.status IS NULL THEN
      NEW.status := 'approved';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- 若为服务端内部 SECURITY DEFINER RPC（非管理员客户端直连，如礼物增加 guardian_value / 发帖计数），
    -- 但排除普通管理员/普通用户在客户端调用场景：仅当非客户端角色或明确管理员放行
    IF v_uid IS NOT NULL AND NOT v_is_admin THEN
      IF NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION '仅管理员可审核或更改角色状态';
      END IF;
      IF NEW.review_comment IS DISTINCT FROM OLD.review_comment
         OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
         OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at THEN
        RAISE EXCEPTION '仅管理员可写入或修改审核意见与审核痕迹';
      END IF;
      IF NEW.user_id IS DISTINCT FROM OLD.user_id
         OR NEW.category IS DISTINCT FROM OLD.category
         OR NEW.ai_origin IS DISTINCT FROM OLD.ai_origin
         OR NEW.base_character_key IS DISTINCT FROM OLD.base_character_key
         OR NEW.instance_number IS DISTINCT FROM OLD.instance_number
         OR NEW.same_name_number IS DISTINCT FROM OLD.same_name_number
         OR NEW.linked_ai_persona_id IS DISTINCT FROM OLD.linked_ai_persona_id
         OR NEW.guardian_value IS DISTINCT FROM OLD.guardian_value
         OR NEW.level IS DISTINCT FROM OLD.level
         OR NEW.exp IS DISTINCT FROM OLD.exp
         OR NEW.usage_count IS DISTINCT FROM OLD.usage_count
         OR NEW.view_count IS DISTINCT FROM OLD.view_count
         OR NEW.like_count IS DISTINCT FROM OLD.like_count
         OR NEW.posts_count IS DISTINCT FROM OLD.posts_count THEN
        RAISE EXCEPTION '无权修改角色归属、分类编号或守护成长数值';
      END IF;

      -- 防止已过审角色被直接改写核心设定绕过审核：实质字段变更时自动回退待审
      IF OLD.status = 'approved' AND (
        NEW.name IS DISTINCT FROM OLD.name
        OR NEW.display_name IS DISTINCT FROM OLD.display_name
        OR NEW.description IS DISTINCT FROM OLD.description
        OR NEW.tags IS DISTINCT FROM OLD.tags
        OR NEW.speech_style_config IS DISTINCT FROM OLD.speech_style_config
      ) THEN
        NEW.status := 'pending';
        NEW.review_comment := '';
        NEW.reviewed_by := NULL;
        NEW.reviewed_at := NULL;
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

CREATE OR REPLACE FUNCTION public.rpc_adopt_public_persona(p_template_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_src RECORD;
  v_new_id UUID;
  v_friend_code TEXT;
  v_inserted RECORD;
  v_constraint TEXT;
  v_attempt INT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录';
  END IF;
  IF NOT public.is_user_active_not_restricted(v_uid) THEN
    RAISE EXCEPTION '当前账号已被封禁或冻结，无法领用角色';
  END IF;

  SELECT * INTO v_src
  FROM public.personas
  WHERE id = p_template_id
    AND status = 'approved'
    AND is_public = true
    AND COALESCE(category, 'public') = 'public'
    AND COALESCE(role_mode, 'normal') <> 'oc';

  IF NOT FOUND THEN
    RAISE EXCEPTION '公开角色模板不存在或不支持领用';
  END IF;

  DELETE FROM public.persona_review_bypass_tokens WHERE expires_at < NOW();

  v_new_id := gen_random_uuid();
  INSERT INTO public.persona_review_bypass_tokens (persona_id, user_id, template_id)
  VALUES (v_new_id, v_uid, p_template_id);

  FOR v_attempt IN 1..5 LOOP
    v_friend_code := 'OG-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 8));
    BEGIN
      INSERT INTO public.personas (
        id,
        user_id,
        name,
        display_name,
        description,
        avatar_url,
        role_mode,
        category,
        ai_origin,
        base_character_key,
        speech_style_config,
        is_public,
        status,
        tags,
        friend_code
      ) VALUES (
        v_new_id,
        v_uid,
        v_src.name,
        COALESCE(v_src.display_name, v_src.name),
        COALESCE(v_src.description, ''),
        v_src.avatar_url,
        'normal',
        'public',
        NULL,
        COALESCE(NULLIF(v_src.base_character_key, ''), LOWER(REGEXP_REPLACE(v_src.name, '\s+', '', 'g'))),
        COALESCE(v_src.speech_style_config, '{}'::jsonb),
        true,
        'approved',
        COALESCE(v_src.tags, ARRAY['星海旅人']),
        v_friend_code
      )
      RETURNING * INTO v_inserted;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
      IF COALESCE(v_constraint, '') ILIKE '%friend_code%' OR SQLERRM ILIKE '%friend_code%' THEN
        IF v_attempt = 5 THEN
          DELETE FROM public.persona_review_bypass_tokens WHERE persona_id = v_new_id;
          RAISE EXCEPTION '生成好友码冲突，请稍后重试';
        END IF;
      ELSE
        DELETE FROM public.persona_review_bypass_tokens WHERE persona_id = v_new_id;
        RAISE;
      END IF;
    END;
  END LOOP;

  RETURN to_jsonb(v_inserted);
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. [8, 10] 到期自解冻 RPC（原子条件更新 + IF NOT FOUND + 统一回退 'active'）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_sync_my_freeze_status()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_updated_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('synced', false);
  END IF;

  UPDATE public.profiles
  SET status = 'active',
      frozen_until = NULL,
      freeze_reason = '',
      updated_at = NOW()
  WHERE id = v_uid
    AND status = 'muted'
    AND frozen_until IS NOT NULL
    AND frozen_until <= NOW()
  RETURNING id INTO v_updated_id;

  RETURN jsonb_build_object('synced', true, 'unfrozen', v_updated_id IS NOT NULL);
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. [4, 9, 10, A2] 4 级权限管理 RPC（全重载清理 + 自身态校验 + 强制冻结时长）
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT oid::regprocedure AS sig
    FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace
      AND proname = 'rpc_admin_update_user'
  LOOP
    EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.rpc_admin_update_user(
  p_target_user_id UUID,
  p_status TEXT DEFAULT NULL,
  p_role TEXT DEFAULT NULL,
  p_freeze_minutes INT DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_caller RECORD;
  v_target RECORD;
  v_next_status TEXT;
  v_next_role TEXT;
  v_freeze_until TIMESTAMPTZ;
  v_clean_reason TEXT;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION '未登录';
  END IF;

  SELECT id, role, status, frozen_until INTO v_caller
  FROM public.profiles
  WHERE id = v_caller_id;

  IF NOT FOUND OR v_caller.role NOT IN ('owner', 'super_admin', 'admin') THEN
    RAISE EXCEPTION '权限不足';
  END IF;

  IF v_caller.status = 'banned'
     OR (v_caller.status = 'muted' AND (v_caller.frozen_until IS NULL OR v_caller.frozen_until > NOW())) THEN
    RAISE EXCEPTION '当前管理账号已被封禁或冻结，无法执行管理操作';
  END IF;

  SELECT id, role, status, frozen_until, freeze_reason INTO v_target
  FROM public.profiles
  WHERE id = p_target_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '目标用户不存在';
  END IF;

  IF v_target.role = 'owner' THEN
    RAISE EXCEPTION '站长账号受系统最高级保护，不可冻结、封禁或更改权限';
  END IF;

  v_next_status := NULLIF(LOWER(TRIM(COALESCE(p_status, ''))), '');
  v_next_role := NULLIF(LOWER(TRIM(COALESCE(p_role, ''))), '');
  v_clean_reason := NULLIF(TRIM(COALESCE(p_reason, '')), '');

  IF v_next_status IS NOT NULL AND v_next_status NOT IN ('active', 'online', 'away', 'muted', 'banned') THEN
    RAISE EXCEPTION '无效的账号状态';
  END IF;

  IF v_next_role IS NOT NULL AND v_next_role NOT IN ('user', 'admin', 'super_admin', 'owner') THEN
    RAISE EXCEPTION '无效的角色身份';
  END IF;

  IF p_target_user_id = v_caller_id THEN
    IF v_next_status IN ('banned', 'muted') OR (v_next_role IS NOT NULL AND v_next_role <> v_caller.role) THEN
      RAISE EXCEPTION '不可对自己执行冻结、封禁或更改权限操作';
    END IF;
  END IF;

  IF v_caller.role = 'admin' THEN
    IF v_next_role IS NOT NULL THEN
      RAISE EXCEPTION '普通管理员无权调整其他账号的权限等级';
    END IF;
    IF v_target.role <> 'user' THEN
      RAISE EXCEPTION '普通管理员仅可操作普通用户账号';
    END IF;
    IF v_next_status = 'banned' THEN
      RAISE EXCEPTION '普通管理员无权永久封禁账号，仅可执行临时冻结';
    END IF;
  ELSIF v_caller.role = 'super_admin' THEN
    IF v_next_role IS NOT NULL THEN
      RAISE EXCEPTION '仅站长可在后台直接调整账号权限等级';
    END IF;
    IF v_target.role IN ('owner', 'super_admin') THEN
      RAISE EXCEPTION '超级管理员无权操作同级或站长账号';
    END IF;
    IF v_target.role = 'admin' THEN
      IF v_next_status = 'banned' THEN
        RAISE EXCEPTION '超级管理员无权永久封禁管理员，仅可冻结最高 1 小时';
      END IF;
      IF v_next_status = 'muted' AND (p_freeze_minutes IS NULL OR p_freeze_minutes <= 0 OR p_freeze_minutes > 60) THEN
        RAISE EXCEPTION '超级管理员冻结管理员账号时长必须为 1 至 60 分钟';
      END IF;
    END IF;
  END IF;

  IF v_next_status IS NOT NULL THEN
    IF v_next_status = 'muted' THEN
      IF p_freeze_minutes IS NULL OR p_freeze_minutes <= 0 THEN
        RAISE EXCEPTION '临时冻结（muted）必须指定大于 0 的冻结分钟数；永久封禁请使用 banned';
      END IF;
      IF v_caller.role = 'admin' AND p_freeze_minutes > 43200 THEN
        RAISE EXCEPTION '普通管理员单次冻结时长不可超过 43200 分钟';
      END IF;
      v_freeze_until := NOW() + make_interval(mins => p_freeze_minutes);
    ELSE
      v_freeze_until := NULL;
    END IF;
  ELSE
    v_freeze_until := v_target.frozen_until;
  END IF;

  UPDATE public.profiles
  SET
    status = COALESCE(v_next_status, status),
    role = COALESCE(v_next_role, role),
    frozen_until = CASE
      WHEN v_next_status IN ('active', 'online', 'away', 'banned') THEN NULL
      WHEN v_next_status = 'muted' THEN v_freeze_until
      ELSE frozen_until
    END,
    freeze_reason = CASE
      WHEN v_next_status IN ('active', 'online', 'away') THEN ''
      WHEN v_next_status IN ('muted', 'banned') THEN COALESCE(v_clean_reason, freeze_reason, '')
      ELSE freeze_reason
    END,
    updated_at = NOW()
  WHERE id = p_target_user_id;

  RETURN jsonb_build_object('success', true);
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. [3, 5, 6, 13, A3] 邀请码配额防删审计 + 共享函数 + 兑换校验加固
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invite_quota_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_code_id UUID UNIQUE,
  creator_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  invite_type TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.invite_quota_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invite_quota_logs FROM PUBLIC, anon, authenticated;

INSERT INTO public.invite_quota_logs (invite_code_id, creator_user_id, invite_type, created_at)
SELECT id, created_by_user_id, type, COALESCE(created_at, NOW())
FROM public.invite_codes
WHERE created_by_user_id IS NOT NULL
  AND type = 'admin'
ON CONFLICT (invite_code_id) DO NOTHING;

-- 收紧 invite_codes_admin_delete：仅 owner 可删邀请码，彻底堵死 super_admin 删码重置配额
DROP POLICY IF EXISTS "invite_codes_admin_delete" ON public.invite_codes;
CREATE POLICY "invite_codes_admin_delete" ON public.invite_codes FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid()
        AND role = 'owner'
        AND status <> 'banned'
    )
  );

CREATE OR REPLACE FUNCTION public.fn_calc_admin_invite_quota(p_user_id UUID)
RETURNS TABLE(
  caller_role TEXT,
  monthly_limit INT,
  used_this_month INT,
  remaining INT,
  month_start TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_used INT := 0;
  v_month_start TIMESTAMPTZ := date_trunc('month', NOW() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai';
BEGIN
  SELECT role INTO v_role FROM public.profiles WHERE id = p_user_id;

  SELECT COUNT(*)::INT INTO v_used
  FROM public.invite_quota_logs
  WHERE creator_user_id = p_user_id
    AND invite_type = 'admin'
    AND created_at >= v_month_start;

  RETURN QUERY SELECT
    v_role,
    CASE
      WHEN v_role = 'owner' THEN NULL
      WHEN v_role = 'super_admin' THEN 1
      ELSE 0
    END,
    v_used,
    CASE
      WHEN v_role = 'owner' THEN NULL
      WHEN v_role = 'super_admin' THEN GREATEST(0, 1 - v_used)
      ELSE 0
    END,
    v_month_start;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_calc_admin_invite_quota(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_get_invite_quota()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_q RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '未登录';
  END IF;
  IF NOT public.is_app_admin(v_uid) THEN
    RAISE EXCEPTION '权限不足';
  END IF;

  SELECT * INTO v_q FROM public.fn_calc_admin_invite_quota(v_uid);

  RETURN jsonb_build_object(
    'role', v_q.caller_role,
    'adminInviteMonthlyLimit', v_q.monthly_limit,
    'adminInviteUsedThisMonth', v_q.used_this_month,
    'adminInviteRemaining', v_q.remaining,
    'monthStart', v_q.month_start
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
  v_q RECORD;
  v_type TEXT;
  v_code TEXT;
  v_max_uses INT;
  v_days INT;
  v_expires_at TIMESTAMPTZ;
  v_inserted RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录';
  END IF;
  IF NOT public.is_app_admin(v_uid) THEN
    RAISE EXCEPTION '当前账号无有效管理员权限或已被冻结/封禁';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('invite_quota'), hashtext(v_uid::TEXT));

  SELECT * INTO v_q FROM public.fn_calc_admin_invite_quota(v_uid);

  v_type := LOWER(TRIM(COALESCE(p_type, 'user')));
  IF v_type IN ('beta', 'user_referral', 'member') THEN
    v_type := 'user';
  END IF;
  IF v_type NOT IN ('user', 'admin', 'super_admin', 'owner') THEN
    RAISE EXCEPTION '无效的邀请码类型';
  END IF;

  IF v_q.caller_role = 'admin' THEN
    IF v_type <> 'user' THEN
      RAISE EXCEPTION '普通管理员仅允许创建普通用户邀请码';
    END IF;
  ELSIF v_q.caller_role = 'super_admin' THEN
    IF v_type IN ('super_admin', 'owner') THEN
      RAISE EXCEPTION '仅站长可创建超级管理员或站长邀请码';
    END IF;
    IF v_type = 'admin' AND COALESCE(v_q.remaining, 0) <= 0 THEN
      RAISE EXCEPTION '超级管理员每月最多创建 1 个管理员邀请码，本月配额已用完';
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

  -- 高权限角色邀请码强制单次有效，防止 1 码多用放大权限泄露
  IF v_type IN ('admin', 'super_admin', 'owner') THEN
    v_max_uses := 1;
  ELSE
    v_max_uses := LEAST(1000, GREATEST(1, COALESCE(p_max_uses, 1)));
  END IF;

  v_days := LEAST(365, GREATEST(1, COALESCE(p_expires_in_days, 30)));
  v_expires_at := NOW() + make_interval(days => v_days);

  INSERT INTO public.invite_codes (
    code, type, created_by_user_id, max_uses, uses_count, expires_at, is_active
  ) VALUES (
    v_code, v_type, v_uid, v_max_uses, 0, v_expires_at, true
  )
  RETURNING * INTO v_inserted;

  IF v_type = 'admin' THEN
    INSERT INTO public.invite_quota_logs (invite_code_id, creator_user_id, invite_type, created_at)
    VALUES (v_inserted.id, v_uid, v_type, v_inserted.created_at)
    ON CONFLICT (invite_code_id) DO NOTHING;
  END IF;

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
  v_caller RECORD;
  v_code RECORD;
  v_creator RECORD;
  v_referrer UUID;
  v_next_role TEXT;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '未登录'; END IF;

  SELECT id, role, status, frozen_until, referred_by INTO v_caller
  FROM public.profiles
  WHERE id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION '账号档案不存在'; END IF;
  IF v_caller.status = 'banned'
     OR (v_caller.status = 'muted' AND (v_caller.frozen_until IS NULL OR v_caller.frozen_until > NOW())) THEN
    RAISE EXCEPTION '当前账号已被封禁或冻结，无法兑换邀请码';
  END IF;

  -- 1. 个人推荐码（禁止重复覆盖已有推荐人）
  SELECT id INTO v_referrer
  FROM public.profiles
  WHERE my_referral_code = UPPER(TRIM(COALESCE(p_code, ''))) AND id <> v_uid
  LIMIT 1;

  IF v_referrer IS NOT NULL THEN
    IF v_caller.referred_by IS NOT NULL THEN
      RAISE EXCEPTION '您已绑定过邀请人，不可重复修改';
    END IF;
    UPDATE public.profiles
    SET referred_by = v_referrer, has_access = true, updated_at = NOW()
    WHERE id = v_uid;
    RETURN jsonb_build_object('success', true, 'message', '已绑定邀请人并激活账号 ✨');
  END IF;

  -- 2. 系统邀请码
  SELECT * INTO v_code
  FROM public.invite_codes
  WHERE code = UPPER(TRIM(COALESCE(p_code, ''))) AND is_active = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '邀请码无效或已失效';
  END IF;

  IF v_code.expires_at IS NOT NULL AND v_code.expires_at < NOW() THEN
    UPDATE public.invite_codes SET is_active = false WHERE id = v_code.id;
    RAISE EXCEPTION '邀请码已过期';
  END IF;

  IF v_code.uses_count >= v_code.max_uses THEN
    RAISE EXCEPTION '邀请码使用次数已达上限';
  END IF;

  -- [3] 特权邀请码兑换时二次校验创建者当前权限与状态
  IF v_code.type IN ('owner', 'super_admin', 'admin') THEN
    IF v_code.created_by_user_id IS NULL THEN
      RAISE EXCEPTION '该特权邀请码创建者已失效，无法兑换';
    END IF;
    SELECT role, status, frozen_until INTO v_creator
    FROM public.profiles
    WHERE id = v_code.created_by_user_id;

    IF NOT FOUND
       OR v_creator.status = 'banned'
       OR (v_creator.status = 'muted' AND (v_creator.frozen_until IS NULL OR v_creator.frozen_until > NOW())) THEN
      RAISE EXCEPTION '该特权邀请码创建者已失效或被封禁，无法兑换';
    END IF;
    IF v_code.type IN ('owner', 'super_admin') AND v_creator.role <> 'owner' THEN
      RAISE EXCEPTION '创建者已不具备站长权限，该邀请码已失效';
    END IF;
    IF v_code.type = 'admin' AND v_creator.role NOT IN ('owner', 'super_admin') THEN
      RAISE EXCEPTION '创建者已不具备签发管理员权限，该邀请码已失效';
    END IF;
  END IF;

  UPDATE public.invite_codes
  SET uses_count = uses_count + 1,
      used_by_user_id = v_uid,
      used_at = NOW(),
      is_active = CASE WHEN uses_count + 1 >= max_uses THEN false ELSE true END
  WHERE id = v_code.id;

  v_next_role := COALESCE(v_caller.role, 'user');
  IF v_code.type = 'owner' THEN
    v_next_role := 'owner';
  ELSIF v_code.type = 'super_admin' AND v_next_role <> 'owner' THEN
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

-- ----------------------------------------------------------------------------
-- 7. [7, A5] reports 表 RLS 与安全创建 RPC（禁直插 + 禁删单 + 禁自审）
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "reports_insert_own" ON public.reports;
DROP POLICY IF EXISTS "reports_delete_admin" ON public.reports;
REVOKE INSERT ON public.reports FROM authenticated;

CREATE POLICY "reports_delete_owner_only" ON public.reports FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role = 'owner' AND status <> 'banned'
    )
  );

CREATE OR REPLACE FUNCTION public.guard_report_review()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NOT NULL THEN
    IF NOT public.is_app_admin(v_uid) THEN
      RAISE EXCEPTION '仅活跃管理员可审核举报';
    END IF;
    IF NEW.target_type = 'user' AND NEW.target_id = v_uid::TEXT THEN
      RAISE EXCEPTION '不可审核针对自己的举报记录';
    END IF;
    IF NEW.reporter_user_id IS DISTINCT FROM OLD.reporter_user_id
       OR NEW.target_type IS DISTINCT FROM OLD.target_type
       OR NEW.target_id IS DISTINCT FROM OLD.target_id
       OR NEW.target_name IS DISTINCT FROM OLD.target_name
       OR NEW.reason IS DISTINCT FROM OLD.reason
       OR NEW.description IS DISTINCT FROM OLD.description THEN
      RAISE EXCEPTION '不可篡改举报原始事实字段';
    END IF;
    NEW.reviewed_by := v_uid;
    NEW.reviewed_at := COALESCE(NEW.reviewed_at, NOW());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_report_review ON public.reports;
CREATE TRIGGER trg_guard_report_review
BEFORE UPDATE ON public.reports
FOR EACH ROW EXECUTE FUNCTION public.guard_report_review();

CREATE OR REPLACE FUNCTION public.rpc_create_report(
  p_target_type TEXT,
  p_target_id TEXT,
  p_reason TEXT,
  p_description TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_type TEXT := LOWER(TRIM(COALESCE(p_target_type, '')));
  v_clean_id TEXT := TRIM(COALESCE(p_target_id, ''));
  v_reason TEXT := TRIM(COALESCE(p_reason, ''));
  v_desc TEXT := TRIM(COALESCE(p_description, ''));
  v_target_uuid UUID;
  v_target_name TEXT;
  v_inserted RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再提交举报';
  END IF;
  IF NOT public.is_user_active_not_restricted(v_uid) THEN
    RAISE EXCEPTION '当前账号已被封禁或冻结，无法提交举报';
  END IF;
  IF v_type NOT IN ('room', 'persona', 'post', 'comment', 'user') THEN
    RAISE EXCEPTION '不支持的举报类型';
  END IF;
  IF v_reason = '' OR v_desc = '' THEN
    RAISE EXCEPTION '请填写完整的举报原因与描述';
  END IF;
  IF v_clean_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION '举报目标 ID 格式无效';
  END IF;

  v_target_uuid := v_clean_id::UUID;

  IF v_type = 'room' THEN
    SELECT NULLIF(TRIM(name), '') INTO v_target_name FROM public.rooms WHERE id = v_target_uuid;
    IF NOT FOUND THEN RAISE EXCEPTION '举报的房间不存在'; END IF;
  ELSIF v_type = 'persona' THEN
    SELECT COALESCE(NULLIF(TRIM(display_name), ''), NULLIF(TRIM(name), ''), '角色')
    INTO v_target_name FROM public.personas WHERE id = v_target_uuid;
    IF NOT FOUND THEN RAISE EXCEPTION '举报的角色不存在'; END IF;
  ELSIF v_type = 'post' THEN
    SELECT COALESCE(NULLIF(LEFT(TRIM(content), 80), ''), '动态帖子')
    INTO v_target_name FROM public.posts WHERE id = v_target_uuid AND COALESCE(is_deleted, false) = false;
    IF NOT FOUND THEN RAISE EXCEPTION '举报的动态不存在'; END IF;
  ELSIF v_type = 'user' THEN
    IF v_target_uuid = v_uid THEN RAISE EXCEPTION '不可举报自己'; END IF;
    SELECT COALESCE(NULLIF(TRIM(display_name), ''), NULLIF(TRIM(username), ''), '用户')
    INTO v_target_name FROM public.profiles WHERE id = v_target_uuid;
    IF NOT FOUND THEN RAISE EXCEPTION '举报的用户不存在'; END IF;
  ELSIF v_type = 'comment' THEN
    IF to_regclass('public.post_comments') IS NOT NULL THEN
      EXECUTE 'SELECT LEFT(TRIM(content), 80) FROM public.post_comments WHERE id = $1'
        INTO v_target_name USING v_target_uuid;
    ELSIF to_regclass('public.comments') IS NOT NULL THEN
      EXECUTE 'SELECT LEFT(TRIM(content), 80) FROM public.comments WHERE id = $1'
        INTO v_target_name USING v_target_uuid;
    ELSE
      RAISE EXCEPTION '评论表未启用，暂不支持评论类型举报';
    END IF;
    IF v_target_name IS NULL THEN
      RAISE EXCEPTION '举报的评论不存在';
    END IF;
  END IF;

  INSERT INTO public.reports (
    reporter_user_id, target_type, target_id, target_name,
    reason, description, status, resolution_note, reviewed_by, reviewed_at
  ) VALUES (
    v_uid, v_type, v_clean_id, COALESCE(v_target_name, ''),
    LEFT(v_reason, 200), LEFT(v_desc, 2000), 'pending', '', NULL, NULL
  )
  RETURNING * INTO v_inserted;

  RETURN to_jsonb(v_inserted);
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. 最小权限收口与 PostgREST Schema 刷新
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.guard_profiles_sensitive_columns() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_persona_review_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_report_review() FROM PUBLIC, anon, authenticated;
DO $$
BEGIN
  IF to_regprocedure('public.allocate_persona_instance_number(text)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.allocate_persona_instance_number(TEXT) FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.rpc_adopt_public_persona(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_sync_my_freeze_status() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_admin_update_user(UUID, TEXT, TEXT, INT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_get_invite_quota() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_create_invite_code(TEXT, TEXT, INT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_redeem_invite_code(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_create_report(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.rpc_adopt_public_persona(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_sync_my_freeze_status() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_update_user(UUID, TEXT, TEXT, INT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_get_invite_quota() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_create_invite_code(TEXT, TEXT, INT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_redeem_invite_code(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_create_report(TEXT, TEXT, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';