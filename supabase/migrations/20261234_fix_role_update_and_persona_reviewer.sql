-- ============================================================================
-- 20261234_fix_role_update_and_persona_reviewer.sql
-- 1. 修复管理后台「更新角色等级失败」：统一 rpc_admin_update_user 重载，
--    支持事务内安全绕过 guard_profiles_sensitive_columns 触发器并返回更新后的用户行
-- 2. 补齐 public.personas 审核留痕字段（review_comment / reviewed_by / reviewed_at）
--    与外键约束、触发器自动填充审核人兜底，支撑管理后台展示「谁通过或拒绝了角色申请」
-- ============================================================================

-- 1. 加固 guard_profiles_sensitive_columns：允许经严格鉴权的 SECURITY DEFINER RPC 通过事务局部标记修改敏感列
CREATE OR REPLACE FUNCTION public.guard_profiles_sensitive_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_bypass BOOLEAN := current_setting('omnige.bypass_profile_guard', true) = '1';
BEGIN
  IF v_bypass THEN
    RETURN NEW;
  END IF;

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

REVOKE ALL ON FUNCTION public.guard_profiles_sensitive_columns() FROM PUBLIC, anon, authenticated;

-- 2. 清理 rpc_admin_update_user 历史重载（防止 schema.sql 3参版与 5参版共存触发 PGRST203）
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
  v_caller_role TEXT;
  v_target RECORD;
  v_target_role TEXT;
  v_next_status TEXT;
  v_next_role TEXT;
  v_freeze_until TIMESTAMPTZ;
  v_clean_reason TEXT;
  v_updated public.profiles%ROWTYPE;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION '未登录，请重新登录后再试';
  END IF;

  SELECT id, role, status, frozen_until
  INTO v_caller
  FROM public.profiles
  WHERE id = v_caller_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION '当前操作账号档案不存在';
  END IF;

  v_caller_role := LOWER(TRIM(COALESCE(v_caller.role, 'user')));
  IF v_caller_role = 'superadmin' THEN
    v_caller_role := 'super_admin';
  END IF;

  IF v_caller_role NOT IN ('owner', 'super_admin', 'admin') THEN
    RAISE EXCEPTION '权限不足（当前账号身份：%）', v_caller_role;
  END IF;

  IF COALESCE(v_caller.status, 'online') = 'banned'
     OR (
       COALESCE(v_caller.status, 'online') = 'muted'
       AND (v_caller.frozen_until IS NULL OR v_caller.frozen_until > NOW())
     ) THEN
    RAISE EXCEPTION '当前管理账号已被封禁或冻结，无法执行管理操作';
  END IF;

  SELECT id, role, status, frozen_until, freeze_reason
  INTO v_target
  FROM public.profiles
  WHERE id = p_target_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '目标用户不存在或已被移除';
  END IF;

  v_target_role := LOWER(TRIM(COALESCE(v_target.role, 'user')));
  IF v_target_role = 'superadmin' THEN
    v_target_role := 'super_admin';
  END IF;

  IF v_target_role = 'owner' THEN
    RAISE EXCEPTION '站长账号受系统最高级保护，不可冻结、封禁或更改权限';
  END IF;

  v_next_status := NULLIF(LOWER(TRIM(COALESCE(p_status, ''))), '');
  v_next_role := NULLIF(LOWER(TRIM(COALESCE(p_role, ''))), '');
  IF v_next_role = 'superadmin' THEN
    v_next_role := 'super_admin';
  END IF;
  v_clean_reason := NULLIF(TRIM(COALESCE(p_reason, '')), '');

  IF v_next_status IS NULL AND v_next_role IS NULL THEN
    RAISE EXCEPTION '未指定需要更新的账号状态或权限等级';
  END IF;

  IF v_next_status IS NOT NULL AND v_next_status NOT IN ('active', 'online', 'away', 'muted', 'banned') THEN
    RAISE EXCEPTION '无效的账号状态：%', v_next_status;
  END IF;

  IF v_next_role IS NOT NULL AND v_next_role NOT IN ('user', 'admin', 'super_admin', 'owner') THEN
    RAISE EXCEPTION '无效的角色权限等级：%', v_next_role;
  END IF;

  IF p_target_user_id = v_caller_id THEN
    IF v_next_status IN ('banned', 'muted')
       OR (v_next_role IS NOT NULL AND v_next_role <> v_caller_role) THEN
      RAISE EXCEPTION '不可对自己执行冻结、封禁或更改权限操作';
    END IF;
  END IF;

  IF v_caller_role = 'admin' THEN
    IF v_next_role IS NOT NULL THEN
      RAISE EXCEPTION '普通管理员无权调整其他账号的权限等级';
    END IF;
    IF v_target_role <> 'user' THEN
      RAISE EXCEPTION '普通管理员仅可操作普通用户账号';
    END IF;
    IF v_next_status = 'banned' THEN
      RAISE EXCEPTION '普通管理员无权永久封禁账号，仅可执行临时冻结';
    END IF;
  ELSIF v_caller_role = 'super_admin' THEN
    IF v_next_role IS NOT NULL THEN
      RAISE EXCEPTION '仅站长可在后台直接调整账号权限等级';
    END IF;
    IF v_target_role IN ('owner', 'super_admin') THEN
      RAISE EXCEPTION '超级管理员无权操作同级或站长账号';
    END IF;
    IF v_target_role = 'admin' THEN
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
      IF v_caller_role = 'admin' AND p_freeze_minutes > 43200 THEN
        RAISE EXCEPTION '普通管理员单次冻结时长不可超过 43200 分钟';
      END IF;
      v_freeze_until := NOW() + make_interval(mins => p_freeze_minutes);
    ELSE
      v_freeze_until := NULL;
    END IF;
  ELSE
    v_freeze_until := v_target.frozen_until;
  END IF;

  -- 允许本 RPC 在事务内安全更新受保护列
  PERFORM set_config('omnige.bypass_profile_guard', '1', true);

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
  WHERE id = p_target_user_id
  RETURNING * INTO v_updated;

  RETURN jsonb_build_object(
    'success', true,
    'user', to_jsonb(v_updated)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_update_user(UUID, TEXT, TEXT, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_update_user(UUID, TEXT, TEXT, INT, TEXT) TO authenticated;

-- 3. 补齐 public.personas 审核人留痕字段与命名外键（用于关联查询谁通过或拒绝了角色申请）
ALTER TABLE public.personas
  ADD COLUMN IF NOT EXISTS review_comment TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS reviewed_by UUID,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personas_reviewed_by_fkey') THEN
    BEGIN
      ALTER TABLE public.personas
        ADD CONSTRAINT personas_reviewed_by_fkey
        FOREIGN KEY (reviewed_by)
        REFERENCES public.profiles(id)
        ON DELETE SET NULL
        NOT VALID;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_personas_status_reviewed_at
  ON public.personas(status, reviewed_at DESC, created_at DESC);

-- 4. 升级 guard_persona_review_status：管理员通过/拒绝时自动兜底写入 reviewed_by 与 reviewed_at
CREATE OR REPLACE FUNCTION public.guard_persona_review_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN := public.is_app_admin(v_uid);
  v_bypass BOOLEAN := current_setting('omnige.bypass_persona_guard', true) = '1';
  v_consumed UUID;
BEGIN
  IF v_bypass THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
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
    ELSIF v_uid IS NOT NULL AND v_is_admin THEN
      IF NEW.status IN ('approved', 'rejected')
         AND (
           NEW.status IS DISTINCT FROM OLD.status
           OR NEW.review_comment IS DISTINCT FROM OLD.review_comment
         ) THEN
        NEW.reviewed_by := COALESCE(NEW.reviewed_by, v_uid);
        NEW.reviewed_at := COALESCE(NEW.reviewed_at, NOW());
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_persona_review_status() FROM PUBLIC, anon, authenticated;

-- 5. 角色申请审核 RPC（保证 reviewed_by / reviewed_at / review_comment 原子写入并返回审核人信息）
CREATE OR REPLACE FUNCTION public.rpc_review_persona_application(
  p_persona_id UUID,
  p_status TEXT,
  p_comment TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean_status TEXT := LOWER(TRIM(COALESCE(p_status, '')));
  v_clean_comment TEXT := LEFT(TRIM(COALESCE(p_comment, '')), 500);
  v_persona public.personas%ROWTYPE;
  v_reviewer JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '未登录，请重新登录后再试';
  END IF;

  IF NOT public.is_app_admin(v_uid) THEN
    RAISE EXCEPTION '仅活跃管理员可执行角色申请审核';
  END IF;

  IF v_clean_status NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION '无效的审核结果状态：%', v_clean_status;
  END IF;

  PERFORM set_config('omnige.bypass_persona_guard', '1', true);

  UPDATE public.personas
  SET
    status = v_clean_status,
    review_comment = v_clean_comment,
    reviewed_by = v_uid,
    reviewed_at = NOW(),
    updated_at = NOW()
  WHERE id = p_persona_id
  RETURNING * INTO v_persona;

  IF NOT FOUND THEN
    RAISE EXCEPTION '目标角色申请不存在或已被删除';
  END IF;

  IF v_clean_status = 'rejected' AND v_persona.linked_ai_persona_id IS NOT NULL THEN
    UPDATE public.ai_personas
    SET is_public = false, updated_at = NOW()
    WHERE id = v_persona.linked_ai_persona_id;
  END IF;

  SELECT jsonb_build_object(
    'id', p.id,
    'username', p.username,
    'display_name', p.display_name,
    'avatar_url', p.avatar_url
  )
  INTO v_reviewer
  FROM public.profiles p
  WHERE p.id = v_uid;

  RETURN jsonb_build_object(
    'persona', to_jsonb(v_persona),
    'reviewer', v_reviewer
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_review_persona_application(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_review_persona_application(UUID, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
