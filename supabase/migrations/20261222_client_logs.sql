-- ============================================================================
-- 万物阁 OmniGe 2026-12-22 客户端运行日志采集与审核表（幂等）
-- 说明：
--   1. 与社区内容举报表 public.reports 物理分离，固定 source = 'client_log'，
--      避免破坏 public.reports 的 target_type 约束与自审保护触发器。
--   2. 禁止匿名/普通用户直插或查看他人日志；统一走 SECURITY DEFINER RPC
--      public.rpc_submit_client_log 校验并写入（兼容未登录防崩溃页一键上报）。
--   3. 仅活跃管理员（public.is_app_admin）可查询与更新处置状态；仅站长可删除。
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.client_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL DEFAULT 'client_log' CHECK (source = 'client_log'),
  reporter_user_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  anonymous_id TEXT NOT NULL DEFAULT '',
  level TEXT NOT NULL DEFAULT 'error' CHECK (level IN ('info', 'warn', 'error')),
  summary TEXT NOT NULL,
  user_note TEXT NOT NULL DEFAULT '',
  error_name TEXT NOT NULL DEFAULT '',
  error_stack TEXT NOT NULL DEFAULT '',
  component_stack TEXT NOT NULL DEFAULT '',
  route_pathname TEXT NOT NULL DEFAULT '/',
  route_search TEXT NOT NULL DEFAULT '',
  route_hash TEXT NOT NULL DEFAULT '',
  app_version TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT 'web',
  env_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  context_logs JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'resolved')),
  admin_note TEXT NOT NULL DEFAULT '',
  reviewed_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_client_logs_status_created_at
  ON public.client_logs (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_client_logs_level_created_at
  ON public.client_logs (level, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_client_logs_created_at
  ON public.client_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_client_logs_reporter_created_at
  ON public.client_logs (reporter_user_id, created_at DESC)
  WHERE reporter_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_client_logs_anon_created_at
  ON public.client_logs (anonymous_id, created_at DESC)
  WHERE anonymous_id <> '';

ALTER TABLE public.client_logs ENABLE ROW LEVEL SECURITY;

-- 收口默认直接权限：不允许 anon / authenticated 直接 INSERT
REVOKE ALL ON TABLE public.client_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON TABLE public.client_logs TO authenticated;

DROP POLICY IF EXISTS "client_logs_select_admin" ON public.client_logs;
CREATE POLICY "client_logs_select_admin"
  ON public.client_logs
  FOR SELECT
  TO authenticated
  USING (public.is_app_admin(auth.uid()));

DROP POLICY IF EXISTS "client_logs_update_admin" ON public.client_logs;
CREATE POLICY "client_logs_update_admin"
  ON public.client_logs
  FOR UPDATE
  TO authenticated
  USING (public.is_app_admin(auth.uid()))
  WITH CHECK (public.is_app_admin(auth.uid()));

DROP POLICY IF EXISTS "client_logs_delete_owner_only" ON public.client_logs;
CREATE POLICY "client_logs_delete_owner_only"
  ON public.client_logs
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role = 'owner' AND status <> 'banned'
    )
  );

-- 防止管理员在更新状态时篡改日志原始事实字段
CREATE OR REPLACE FUNCTION public.guard_client_log_review()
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
      RAISE EXCEPTION '仅活跃管理员可查看与处置客户端日志';
    END IF;
    IF NEW.source IS DISTINCT FROM OLD.source
       OR NEW.reporter_user_id IS DISTINCT FROM OLD.reporter_user_id
       OR NEW.anonymous_id IS DISTINCT FROM OLD.anonymous_id
       OR NEW.level IS DISTINCT FROM OLD.level
       OR NEW.summary IS DISTINCT FROM OLD.summary
       OR NEW.user_note IS DISTINCT FROM OLD.user_note
       OR NEW.error_name IS DISTINCT FROM OLD.error_name
       OR NEW.error_stack IS DISTINCT FROM OLD.error_stack
       OR NEW.component_stack IS DISTINCT FROM OLD.component_stack
       OR NEW.route_pathname IS DISTINCT FROM OLD.route_pathname
       OR NEW.route_search IS DISTINCT FROM OLD.route_search
       OR NEW.route_hash IS DISTINCT FROM OLD.route_hash
       OR NEW.app_version IS DISTINCT FROM OLD.app_version
       OR NEW.platform IS DISTINCT FROM OLD.platform
       OR NEW.env_snapshot IS DISTINCT FROM OLD.env_snapshot
       OR NEW.context_logs IS DISTINCT FROM OLD.context_logs
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION '不可篡改客户端日志原始记录字段';
    END IF;
    NEW.reviewed_by := v_uid;
    NEW.reviewed_at := NOW();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_client_log_review ON public.client_logs;
CREATE TRIGGER trg_guard_client_log_review
BEFORE UPDATE ON public.client_logs
FOR EACH ROW EXECUTE FUNCTION public.guard_client_log_review();

REVOKE ALL ON FUNCTION public.guard_client_log_review() FROM PUBLIC, anon, authenticated;

-- 统一安全上报 RPC（兼容已登录用户与未登录防崩溃页）
CREATE OR REPLACE FUNCTION public.rpc_submit_client_log(
  p_level TEXT DEFAULT 'error',
  p_summary TEXT DEFAULT '',
  p_user_note TEXT DEFAULT '',
  p_error_name TEXT DEFAULT '',
  p_error_stack TEXT DEFAULT '',
  p_component_stack TEXT DEFAULT '',
  p_route_pathname TEXT DEFAULT '/',
  p_route_search TEXT DEFAULT '',
  p_route_hash TEXT DEFAULT '',
  p_app_version TEXT DEFAULT '',
  p_platform TEXT DEFAULT 'web',
  p_anonymous_id TEXT DEFAULT '',
  p_env_snapshot JSONB DEFAULT '{}'::jsonb,
  p_context_logs JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_level TEXT := LOWER(TRIM(COALESCE(p_level, 'error')));
  v_summary TEXT := LEFT(TRIM(COALESCE(p_summary, '')), 500);
  v_user_note TEXT := LEFT(TRIM(COALESCE(p_user_note, '')), 1000);
  v_error_name TEXT := LEFT(TRIM(COALESCE(p_error_name, '')), 200);
  v_error_stack TEXT := LEFT(COALESCE(p_error_stack, ''), 16000);
  v_component_stack TEXT := LEFT(COALESCE(p_component_stack, ''), 12000);
  v_pathname TEXT := LEFT(COALESCE(NULLIF(TRIM(p_route_pathname), ''), '/'), 500);
  v_search TEXT := LEFT(COALESCE(p_route_search, ''), 1000);
  v_hash TEXT := LEFT(COALESCE(p_route_hash, ''), 500);
  v_app_version TEXT := LEFT(COALESCE(p_app_version, ''), 64);
  v_platform TEXT := LEFT(COALESCE(NULLIF(TRIM(p_platform), ''), 'web'), 64);
  v_anon_id TEXT := LEFT(COALESCE(p_anonymous_id, ''), 128);
  v_env JSONB := CASE
    WHEN jsonb_typeof(COALESCE(p_env_snapshot, '{}'::jsonb)) = 'object'
      THEN p_env_snapshot
    ELSE '{}'::jsonb
  END;
  v_logs JSONB := CASE
    WHEN jsonb_typeof(COALESCE(p_context_logs, '[]'::jsonb)) = 'array'
      THEN p_context_logs
    ELSE '[]'::jsonb
  END;
  v_inserted RECORD;
BEGIN
  IF v_level NOT IN ('info', 'warn', 'error') THEN
    v_level := 'error';
  END IF;

  IF v_summary = '' THEN
    RAISE EXCEPTION '日志摘要不能为空';
  END IF;

  -- 上报频次限制：防止匿名接口被高频刷库膨胀
  IF v_uid IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.client_logs
      WHERE reporter_user_id = v_uid
        AND created_at > NOW() - INTERVAL '5 seconds'
    ) THEN
      RAISE EXCEPTION '提交过于频繁，请稍候几秒再试';
    END IF;
    IF (
      SELECT COUNT(*) FROM public.client_logs
      WHERE reporter_user_id = v_uid
        AND created_at > NOW() - INTERVAL '60 seconds'
    ) >= 5 THEN
      RAISE EXCEPTION '每分钟最多提交 5 次诊断日志，请稍后再试';
    END IF;
  ELSE
    IF v_anon_id <> '' AND (
      SELECT COUNT(*) FROM public.client_logs
      WHERE reporter_user_id IS NULL
        AND anonymous_id = v_anon_id
        AND created_at > NOW() - INTERVAL '60 seconds'
    ) >= 3 THEN
      RAISE EXCEPTION '提交过于频繁，请稍后再试';
    END IF;
    IF (
      SELECT COUNT(*) FROM public.client_logs
      WHERE reporter_user_id IS NULL
        AND created_at > NOW() - INTERVAL '60 seconds'
    ) >= 30 THEN
      RAISE EXCEPTION '当前上报请求较多，请稍后再试或先复制日志到本地';
    END IF;
  END IF;

  -- 防止单次上报体积过大导致数据库膨胀
  IF octet_length(v_env::text) > 16384 THEN
    v_env := jsonb_build_object('truncated', true);
  END IF;
  IF octet_length(v_logs::text) > 262144 THEN
    v_logs := jsonb_build_array(
      jsonb_build_object(
        'level', 'warn',
        'module', 'rpc_submit_client_log',
        'message', 'context_logs exceeded 256KB and was truncated server-side'
      )
    );
  END IF;

  INSERT INTO public.client_logs (
    source,
    reporter_user_id,
    anonymous_id,
    level,
    summary,
    user_note,
    error_name,
    error_stack,
    component_stack,
    route_pathname,
    route_search,
    route_hash,
    app_version,
    platform,
    env_snapshot,
    context_logs,
    status,
    admin_note,
    reviewed_by,
    reviewed_at
  ) VALUES (
    'client_log',
    v_uid,
    v_anon_id,
    v_level,
    v_summary,
    v_user_note,
    v_error_name,
    v_error_stack,
    v_component_stack,
    v_pathname,
    v_search,
    v_hash,
    v_app_version,
    v_platform,
    v_env,
    v_logs,
    'pending',
    '',
    NULL,
    NULL
  )
  RETURNING id, created_at, status, source INTO v_inserted;

  RETURN jsonb_build_object(
    'id', v_inserted.id,
    'createdAt', v_inserted.created_at,
    'status', v_inserted.status,
    'source', v_inserted.source
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_submit_client_log(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, JSONB
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.rpc_submit_client_log(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, JSONB
) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
