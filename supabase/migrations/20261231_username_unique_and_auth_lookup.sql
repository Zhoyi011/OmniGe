-- supabase/migrations/20261231_username_unique_and_auth_lookup.sql
-- 1. public.profiles 用户名格式规范约束 + 忽略大小写唯一索引（先安全消解历史重复行）
-- 2. 用户名登录防爆破/防滥用频率限制表（仅 service_role 可读写）
-- 3. 安全 RPC：
--    - rpc_check_username_available(p_username, p_exclude_user_id)：校验用户名格式与唯一性（不泄露他人信息）
--    - rpc_resolve_login_email_by_username(p_username)：仅限 service_role 调用，用于服务端 Edge Function 登录
--    - rpc_auth_rate_limit_check / rpc_auth_rate_limit_bump / rpc_auth_rate_limit_reset：仅限 service_role 调用

-- ============================================================
-- 1. 历史重复用户名安全消解 & 大小写无关唯一索引 + 格式 CHECK 约束
-- ============================================================
DO $$
DECLARE
  r RECORD;
  v_candidate TEXT;
  v_suffix TEXT;
  v_seq INT := 0;
BEGIN
  -- 对历史大小写重复的用户名保留最早创建的一条，其余追加短后缀避免唯一索引创建失败
  FOR r IN
    WITH ranked AS (
      SELECT
        id,
        btrim(username) AS clean_name,
        lower(btrim(username)) AS norm_name,
        ROW_NUMBER() OVER (
          PARTITION BY lower(btrim(username))
          ORDER BY created_at ASC NULLS LAST, id ASC
        ) AS rn
      FROM public.profiles
      WHERE username IS NOT NULL AND btrim(username) <> ''
    )
    SELECT id, clean_name, norm_name
    FROM ranked
    WHERE rn > 1
  LOOP
    v_seq := v_seq + 1;
    v_suffix := '_' || substr(replace(r.id::text, '-', ''), 1, 4);
    IF r.clean_name ~ '^[a-zA-Z0-9._-]+$' THEN
      v_candidate := left(r.clean_name, 20 - length(v_suffix)) || v_suffix;
    ELSE
      v_candidate := 'user_' || substr(replace(r.id::text, '-', ''), 1, 8);
    END IF;

    -- 确保候选名不与现有记录冲突
    WHILE EXISTS (
      SELECT 1 FROM public.profiles
      WHERE lower(btrim(username)) = lower(v_candidate)
        AND id <> r.id
    ) LOOP
      v_seq := v_seq + 1;
      v_suffix := '_' || lpad((v_seq % 9999)::text, 4, '0');
      v_candidate := 'user_' || substr(replace(r.id::text, '-', ''), 1, 6) || v_suffix;
    END LOOP;

    UPDATE public.profiles
    SET username = v_candidate
    WHERE id = r.id;
  END LOOP;
END $$;

-- 忽略大小写的唯一索引：允许空值跳过，非空用户名严格唯一（防止并发写入重复）
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_username_lower_unique
  ON public.profiles (lower(btrim(username)))
  WHERE username IS NOT NULL AND btrim(username) <> '';

-- 格式约束：使用 NOT VALID 保证历史异常存量数据不阻塞迁移，但所有新增/更新写入均由数据库强校验
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_profiles_username_format'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT chk_profiles_username_format
      CHECK (
        username IS NULL
        OR btrim(username) = ''
        OR btrim(username) ~ '^[a-zA-Z0-9._-]{3,20}$'
      ) NOT VALID;
  END IF;
END $$;

-- ============================================================
-- 2. 用户名登录与查重频率限制表（仅 service_role 可读写）
-- ============================================================
CREATE TABLE IF NOT EXISTS public.auth_identifier_attempts (
  bucket_key TEXT PRIMARY KEY,
  attempt_count INT NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.auth_identifier_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_identifier_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.auth_identifier_attempts TO service_role;

DROP POLICY IF EXISTS "auth_identifier_attempts_deny_all" ON public.auth_identifier_attempts;
CREATE POLICY "auth_identifier_attempts_deny_all"
  ON public.auth_identifier_attempts
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- ============================================================
-- 3. 频率限制辅助 RPC（仅限 service_role）
-- ============================================================
CREATE OR REPLACE FUNCTION public.rpc_auth_rate_limit_check(
  p_bucket_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.auth_identifier_attempts%ROWTYPE;
  v_retry_after INT := 0;
BEGIN
  IF p_bucket_key IS NULL OR length(btrim(p_bucket_key)) = 0 THEN
    RETURN jsonb_build_object('allowed', true, 'retry_after', 0);
  END IF;

  SELECT * INTO v_row
  FROM public.auth_identifier_attempts
  WHERE bucket_key = p_bucket_key;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed', true, 'retry_after', 0);
  END IF;

  IF v_row.locked_until IS NOT NULL AND v_row.locked_until > NOW() THEN
    v_retry_after := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_row.locked_until - NOW())))::INT);
    RETURN jsonb_build_object('allowed', false, 'retry_after', v_retry_after);
  END IF;

  RETURN jsonb_build_object('allowed', true, 'retry_after', 0);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_auth_rate_limit_check(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_auth_rate_limit_check(TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.rpc_auth_rate_limit_bump(
  p_bucket_key TEXT,
  p_max_attempts INT DEFAULT 10,
  p_window_seconds INT DEFAULT 300,
  p_lock_seconds INT DEFAULT 300
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_row public.auth_identifier_attempts%ROWTYPE;
  v_count INT := 1;
  v_locked_until TIMESTAMPTZ := NULL;
  v_retry_after INT := 0;
  v_max INT := GREATEST(1, LEAST(COALESCE(p_max_attempts, 10), 1000));
  v_win INT := GREATEST(10, LEAST(COALESCE(p_window_seconds, 300), 86400));
  v_lock INT := GREATEST(10, LEAST(COALESCE(p_lock_seconds, 300), 86400));
BEGIN
  IF p_bucket_key IS NULL OR length(btrim(p_bucket_key)) = 0 THEN
    RETURN jsonb_build_object('allowed', true, 'attempt_count', 0, 'retry_after', 0);
  END IF;

  INSERT INTO public.auth_identifier_attempts AS a (
    bucket_key,
    attempt_count,
    window_started_at,
    locked_until,
    updated_at
  )
  VALUES (p_bucket_key, 1, v_now, NULL, v_now)
  ON CONFLICT (bucket_key) DO UPDATE SET
    attempt_count = CASE
      WHEN a.locked_until IS NOT NULL AND a.locked_until > v_now THEN a.attempt_count + 1
      WHEN a.window_started_at + make_interval(secs => v_win) <= v_now THEN 1
      ELSE a.attempt_count + 1
    END,
    window_started_at = CASE
      WHEN a.locked_until IS NOT NULL AND a.locked_until > v_now THEN a.window_started_at
      WHEN a.window_started_at + make_interval(secs => v_win) <= v_now THEN v_now
      ELSE a.window_started_at
    END,
    locked_until = CASE
      WHEN a.locked_until IS NOT NULL AND a.locked_until > v_now THEN a.locked_until
      WHEN (
        CASE
          WHEN a.window_started_at + make_interval(secs => v_win) <= v_now THEN 1
          ELSE a.attempt_count + 1
        END
      ) >= v_max THEN v_now + make_interval(secs => v_lock)
      ELSE NULL
    END,
    updated_at = v_now
  RETURNING * INTO v_row;

  v_count := v_row.attempt_count;
  v_locked_until := v_row.locked_until;

  IF v_locked_until IS NOT NULL AND v_locked_until > v_now THEN
    v_retry_after := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_locked_until - v_now)))::INT);
    RETURN jsonb_build_object(
      'allowed', false,
      'attempt_count', v_count,
      'retry_after', v_retry_after
    );
  END IF;

  RETURN jsonb_build_object(
    'allowed', true,
    'attempt_count', v_count,
    'retry_after', 0
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_auth_rate_limit_bump(TEXT, INT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_auth_rate_limit_bump(TEXT, INT, INT, INT) TO service_role;

CREATE OR REPLACE FUNCTION public.rpc_auth_rate_limit_reset(
  p_bucket_key TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.auth_identifier_attempts
  WHERE bucket_key = p_bucket_key;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_auth_rate_limit_reset(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_auth_rate_limit_reset(TEXT) TO service_role;

-- ============================================================
-- 4. 用户名查重 RPC（仅返回 valid/available/error，不泄露任何其他字段）
--    - authenticated 调用时自动排除当前 auth.uid()
--    - service_role（Edge Function）可传入 p_exclude_user_id
-- ============================================================
CREATE OR REPLACE FUNCTION public.rpc_check_username_available(
  p_username TEXT,
  p_exclude_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean TEXT := btrim(COALESCE(p_username, ''));
  v_norm TEXT := lower(v_clean);
  v_exclude UUID;
  v_taken BOOLEAN := false;
BEGIN
  IF v_clean = '' THEN
    RETURN jsonb_build_object('valid', false, 'available', false, 'error', '请输入用户名');
  END IF;

  IF v_clean !~ '^[a-zA-Z0-9._-]{3,20}$' THEN
    RETURN jsonb_build_object(
      'valid', false,
      'available', false,
      'error', '用户名仅允许 3-20 位英文字母、数字以及 . _ - 符号'
    );
  END IF;

  -- SECURITY DEFINER 下 current_user 为函数属主，必须按 JWT role 判定是否为 service_role
  IF COALESCE(auth.role(), '') = 'service_role' THEN
    v_exclude := p_exclude_user_id;
  ELSE
    v_exclude := auth.uid();
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE username IS NOT NULL
      AND lower(btrim(username)) = v_norm
      AND (v_exclude IS NULL OR id <> v_exclude)
  ) INTO v_taken;

  IF v_taken THEN
    RETURN jsonb_build_object(
      'valid', true,
      'available', false,
      'error', '该用户名已被占用，请更换其他用户名'
    );
  END IF;

  RETURN jsonb_build_object(
    'valid', true,
    'available', true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_check_username_available(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_check_username_available(TEXT, UUID) TO authenticated, service_role;

-- ============================================================
-- 5. 服务端登录反查邮箱 RPC（严格仅限 service_role 调用，永不向前端暴露）
-- ============================================================
CREATE OR REPLACE FUNCTION public.rpc_resolve_login_email_by_username(
  p_username TEXT
)
RETURNS TABLE(user_id UUID, email TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_clean TEXT := btrim(COALESCE(p_username, ''));
  v_norm TEXT := lower(v_clean);
BEGIN
  IF v_clean !~ '^[a-zA-Z0-9._-]{3,20}$' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT p.id AS user_id, u.email::TEXT AS email
  FROM public.profiles p
  INNER JOIN auth.users u ON u.id = p.id
  WHERE p.username IS NOT NULL
    AND lower(btrim(p.username)) = v_norm
    AND u.email IS NOT NULL
    AND btrim(u.email) <> ''
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_resolve_login_email_by_username(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_resolve_login_email_by_username(TEXT) TO service_role;
