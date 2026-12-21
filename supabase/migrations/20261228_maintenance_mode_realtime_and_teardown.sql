-- 20261228_maintenance_mode_realtime_and_teardown.sql
-- 维护模式全链路升级：
-- 1. system_settings / voice_rooms / music_pavilion_rooms 开启 Realtime 与 REPLICA IDENTITY FULL
-- 2. 统一配置字段 allow_admin_during_maintenance（兼容旧字段 exemptAdmin）
-- 3. 私密表 system_private_settings 存储 24h 通行密码哈希，避免匿名读取泄露明文密码
-- 4. SECURITY DEFINER RPC：verify_maintenance_passcode / set_maintenance_passcode / destroy_all_active_rooms_for_maintenance
-- 5. 维护模式由关转开时，触发器自动幂等清理并销毁所有活跃语音房与乐音房

-- ============================================================
-- 1. 开启 Realtime 与 REPLICA IDENTITY FULL
-- ============================================================
ALTER TABLE public.system_settings REPLICA IDENTITY FULL;
ALTER TABLE public.voice_rooms REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'music_pavilion_rooms'
  ) THEN
    ALTER TABLE public.music_pavilion_rooms REPLICA IDENTITY FULL;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.system_settings;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.voice_rooms;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'music_pavilion_rooms'
    ) THEN
      BEGIN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.music_pavilion_rooms;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END;
    END IF;
  END IF;
END $$;

-- ============================================================
-- 2. 私密系统配置表（禁止 anon / 普通 authenticated 直接读取）
-- ============================================================
CREATE TABLE IF NOT EXISTS public.system_private_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.system_private_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.system_private_settings FROM anon, authenticated;
GRANT ALL ON TABLE public.system_private_settings TO service_role;

DROP POLICY IF EXISTS "system_private_settings_deny_all" ON public.system_private_settings;
CREATE POLICY "system_private_settings_deny_all"
  ON public.system_private_settings
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- ============================================================
-- 3. 迁移旧版明文 passcode（若存在）并补齐 allow_admin_during_maintenance 字段
-- ============================================================
DO $$
DECLARE
  v_val JSONB;
  v_legacy_passcode TEXT;
  v_salt TEXT;
  v_allow_admin BOOLEAN;
BEGIN
  SELECT value INTO v_val
  FROM public.system_settings
  WHERE key = 'maintenance';

  IF v_val IS NULL THEN
    INSERT INTO public.system_settings (key, value, updated_at)
    VALUES (
      'maintenance',
      jsonb_build_object(
        'enabled', false,
        'message', '系统正在常规巡检中，请稍后再试。',
        'estimatedEnd', NULL,
        'allow_admin_during_maintenance', true,
        'exemptAdmin', true,
        'updatedAt', NOW()
      ),
      NOW()
    )
    ON CONFLICT (key) DO NOTHING;
  ELSE
    v_legacy_passcode := NULLIF(BTRIM(COALESCE(v_val ->> 'passcode', '')), '');
    IF v_legacy_passcode IS NOT NULL THEN
      v_salt := md5(random()::text || clock_timestamp()::text);
      INSERT INTO public.system_private_settings (key, value, updated_at)
      VALUES (
        'maintenance_passcode',
        jsonb_build_object(
          'salt', v_salt,
          'hash', encode(sha256(convert_to(v_salt || ':' || v_legacy_passcode, 'UTF8')), 'hex'),
          'updatedAt', NOW()
        ),
        NOW()
      )
      ON CONFLICT (key) DO NOTHING;
    END IF;

    v_allow_admin := COALESCE(
      CASE WHEN v_val ? 'allow_admin_during_maintenance' THEN (v_val ->> 'allow_admin_during_maintenance')::BOOLEAN ELSE NULL END,
      CASE WHEN v_val ? 'exemptAdmin' THEN (v_val ->> 'exemptAdmin')::BOOLEAN ELSE NULL END,
      true
    );

    UPDATE public.system_settings
    SET
      value = (v_val - 'passcode') || jsonb_build_object(
        'allow_admin_during_maintenance', v_allow_admin,
        'exemptAdmin', v_allow_admin,
        'updatedAt', COALESCE(v_val -> 'updatedAt', to_jsonb(NOW()))
      ),
      updated_at = NOW()
    WHERE key = 'maintenance';
  END IF;
END $$;

-- ============================================================
-- 4. 通行密码尝试限流表 + 哈希辅助 + 设置/校验 RPC（SECURITY DEFINER）
-- ============================================================
CREATE TABLE IF NOT EXISTS public.maintenance_passcode_attempts (
  bucket_key TEXT PRIMARY KEY,
  fail_count INT NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.maintenance_passcode_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.maintenance_passcode_attempts FROM anon, authenticated;
GRANT ALL ON TABLE public.maintenance_passcode_attempts TO service_role;

DROP POLICY IF EXISTS "maintenance_passcode_attempts_deny_all" ON public.maintenance_passcode_attempts;
CREATE POLICY "maintenance_passcode_attempts_deny_all"
  ON public.maintenance_passcode_attempts
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

CREATE OR REPLACE FUNCTION public.fn_hash_maintenance_passcode(
  p_salt TEXT,
  p_passcode TEXT,
  p_rounds INT DEFAULT 1000
)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_rounds INT := GREATEST(1, LEAST(COALESCE(p_rounds, 1), 10000));
  v_digest BYTEA;
  v_i INT;
BEGIN
  v_digest := sha256(convert_to(COALESCE(p_salt, '') || ':' || COALESCE(p_passcode, ''), 'UTF8'));
  IF v_rounds > 1 THEN
    FOR v_i IN 2..v_rounds LOOP
      v_digest := sha256(v_digest);
    END LOOP;
  END IF;
  RETURN encode(v_digest, 'hex');
END;
$$;

REVOKE ALL ON FUNCTION public.fn_hash_maintenance_passcode(TEXT, TEXT, INT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.set_maintenance_passcode(p_passcode TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_clean TEXT := BTRIM(COALESCE(p_passcode, ''));
  v_salt TEXT;
  v_rounds INT := 1000;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再操作';
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  IF v_role NOT IN ('owner', 'super_admin', 'superadmin') THEN
    RAISE EXCEPTION '仅站长或超级管理员可修改维护通行密码';
  END IF;

  IF char_length(v_clean) < 4 OR char_length(v_clean) > 64 THEN
    RAISE EXCEPTION '通行密码长度需在 4 至 64 位之间';
  END IF;

  v_salt := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  INSERT INTO public.system_private_settings (key, value, updated_at)
  VALUES (
    'maintenance_passcode',
    jsonb_build_object(
      'salt', v_salt,
      'hash', public.fn_hash_maintenance_passcode(v_salt, v_clean, v_rounds),
      'rounds', v_rounds,
      'updatedAt', NOW()
    ),
    NOW()
  )
  ON CONFLICT (key) DO UPDATE SET
    value = EXCLUDED.value,
    updated_at = NOW();

  -- 清除 public.system_settings 中可能残留的旧明文 passcode 并重置限流计数
  UPDATE public.system_settings
  SET value = value - 'passcode', updated_at = NOW()
  WHERE key = 'maintenance' AND value ? 'passcode';

  DELETE FROM public.maintenance_passcode_attempts;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.set_maintenance_passcode(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_maintenance_passcode(TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.verify_maintenance_passcode(p_passcode TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean TEXT := BTRIM(COALESCE(p_passcode, ''));
  v_headers JSONB := '{}'::jsonb;
  v_raw_headers TEXT;
  v_client_source TEXT;
  v_client_bucket TEXT;
  v_global_bucket TEXT := '__global__';
  v_now TIMESTAMPTZ := NOW();
  v_client_row public.maintenance_passcode_attempts%ROWTYPE;
  v_global_row public.maintenance_passcode_attempts%ROWTYPE;
  v_secret JSONB;
  v_salt TEXT;
  v_hash TEXT;
  v_rounds INT := 1;
  v_computed TEXT;
  v_legacy TEXT;
  v_valid BOOLEAN := false;
  v_retry_after INT;
  v_client_fail INT;
  v_global_fail INT;
BEGIN
  IF v_clean = '' OR char_length(v_clean) > 64 THEN
    RETURN jsonb_build_object('valid', false);
  END IF;

  -- 基于调用者 ID 或请求来源 IP 计算匿名分桶键，避免明文存储 IP
  BEGIN
    v_raw_headers := current_setting('request.headers', true);
    IF v_raw_headers IS NOT NULL AND v_raw_headers <> '' THEN
      v_headers := v_raw_headers::jsonb;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_headers := '{}'::jsonb;
  END;

  v_client_source := COALESCE(
    auth.uid()::text,
    NULLIF(BTRIM(split_part(COALESCE(v_headers ->> 'cf-connecting-ip', v_headers ->> 'x-forwarded-for', v_headers ->> 'x-real-ip', ''), ',', 1)), ''),
    'anon_unknown'
  );
  v_client_bucket := encode(sha256(convert_to('mp:' || v_client_source, 'UTF8')), 'hex');

  SELECT * INTO v_global_row
  FROM public.maintenance_passcode_attempts
  WHERE bucket_key = v_global_bucket;

  IF FOUND AND v_global_row.locked_until IS NOT NULL AND v_global_row.locked_until > v_now THEN
    v_retry_after := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_global_row.locked_until - v_now)))::INT);
    RETURN jsonb_build_object('valid', false, 'locked', true, 'retryAfterSeconds', v_retry_after);
  END IF;

  SELECT * INTO v_client_row
  FROM public.maintenance_passcode_attempts
  WHERE bucket_key = v_client_bucket;

  IF FOUND AND v_client_row.locked_until IS NOT NULL AND v_client_row.locked_until > v_now THEN
    v_retry_after := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_client_row.locked_until - v_now)))::INT);
    RETURN jsonb_build_object('valid', false, 'locked', true, 'retryAfterSeconds', v_retry_after);
  END IF;

  SELECT value INTO v_secret
  FROM public.system_private_settings
  WHERE key = 'maintenance_passcode';

  IF v_secret IS NOT NULL THEN
    v_salt := COALESCE(v_secret ->> 'salt', '');
    v_hash := COALESCE(v_secret ->> 'hash', '');
    v_rounds := COALESCE(NULLIF(v_secret ->> 'rounds', '')::INT, 1);
    IF v_salt <> '' AND v_hash <> '' THEN
      v_computed := public.fn_hash_maintenance_passcode(v_salt, v_clean, v_rounds);
      v_valid := (v_computed = v_hash);
    END IF;
  ELSE
    -- 兼容尚未通过 RPC 重设密码的旧库记录
    SELECT NULLIF(BTRIM(COALESCE(value ->> 'passcode', '')), '') INTO v_legacy
    FROM public.system_settings
    WHERE key = 'maintenance';

    IF v_legacy IS NOT NULL THEN
      v_valid := (v_clean = v_legacy);
    END IF;
  END IF;

  IF v_valid THEN
    DELETE FROM public.maintenance_passcode_attempts WHERE bucket_key = v_client_bucket;
    RETURN jsonb_build_object('valid', true);
  END IF;

  -- 单来源：15 分钟内最多允许 5 次失败，超过则锁定 15 分钟
  IF v_client_row.bucket_key IS NULL OR v_client_row.window_started_at < v_now - INTERVAL '15 minutes' THEN
    v_client_fail := 1;
    INSERT INTO public.maintenance_passcode_attempts (bucket_key, fail_count, window_started_at, locked_until, updated_at)
    VALUES (v_client_bucket, v_client_fail, v_now, NULL, v_now)
    ON CONFLICT (bucket_key) DO UPDATE SET
      fail_count = 1,
      window_started_at = v_now,
      locked_until = NULL,
      updated_at = v_now;
  ELSE
    v_client_fail := v_client_row.fail_count + 1;
    UPDATE public.maintenance_passcode_attempts
    SET
      fail_count = v_client_fail,
      locked_until = CASE WHEN v_client_fail >= 5 THEN v_now + INTERVAL '15 minutes' ELSE NULL END,
      updated_at = v_now
    WHERE bucket_key = v_client_bucket;
  END IF;

  -- 全局兜底：10 分钟内最多允许 40 次失败，防止伪造请求头穷举
  IF v_global_row.bucket_key IS NULL OR v_global_row.window_started_at < v_now - INTERVAL '10 minutes' THEN
    v_global_fail := 1;
    INSERT INTO public.maintenance_passcode_attempts (bucket_key, fail_count, window_started_at, locked_until, updated_at)
    VALUES (v_global_bucket, v_global_fail, v_now, NULL, v_now)
    ON CONFLICT (bucket_key) DO UPDATE SET
      fail_count = 1,
      window_started_at = v_now,
      locked_until = NULL,
      updated_at = v_now;
  ELSE
    v_global_fail := v_global_row.fail_count + 1;
    UPDATE public.maintenance_passcode_attempts
    SET
      fail_count = v_global_fail,
      locked_until = CASE WHEN v_global_fail >= 40 THEN v_now + INTERVAL '10 minutes' ELSE NULL END,
      updated_at = v_now
    WHERE bucket_key = v_global_bucket;
  END IF;

  IF v_client_fail >= 5 THEN
    RETURN jsonb_build_object('valid', false, 'locked', true, 'retryAfterSeconds', 900);
  END IF;

  RETURN jsonb_build_object('valid', false);
END;
$$;

REVOKE ALL ON FUNCTION public.verify_maintenance_passcode(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_maintenance_passcode(TEXT) TO anon, authenticated;

-- ============================================================
-- 5. 维护模式销毁所有活跃语音房与乐音房（内部函数 + 鉴权 RPC + 自动触发器）
-- ============================================================
CREATE OR REPLACE FUNCTION public.fn_internal_destroy_all_rooms_for_maintenance()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_voice_ids UUID[];
  v_music_ids UUID[];
  v_voice_count INT := 0;
  v_music_count INT := 0;
  v_has_music_table BOOLEAN := false;
BEGIN
  -- 1. 清理并销毁语音房：拆分为独立顺序语句，确保先广播 Realtime UPDATE 再确定性 DELETE
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'voice_rooms'
  ) THEN
    SELECT array_agg(id) INTO v_voice_ids
    FROM public.voice_rooms;

    IF v_voice_ids IS NOT NULL AND array_length(v_voice_ids, 1) > 0 THEN
      UPDATE public.voice_rooms
      SET
        is_active = false,
        state = jsonb_build_object(
          'roomId', id::text,
          'creatorId', COALESCE(creator_user_id::text, ''),
          'hostSeat', NULL,
          'intimacySeat', NULL,
          'intimacySeatApplicants', '[]'::jsonb,
          'sharedMusic', NULL,
          'seats', '[]'::jsonb,
          'watchParty', jsonb_build_object('enabled', false, 'isPlaying', false),
          'maintenanceClosed', true
        ),
        updated_at = NOW()
      WHERE id = ANY(v_voice_ids);

      DELETE FROM public.voice_rooms
      WHERE id = ANY(v_voice_ids);

      GET DIAGNOSTICS v_voice_count = ROW_COUNT;
    END IF;
  END IF;

  -- 2. 清理并销毁乐音阁房间（若表已创建）：同样拆分为顺序 UPDATE + DELETE
  SELECT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'music_pavilion_rooms'
  ) INTO v_has_music_table;

  IF v_has_music_table THEN
    SELECT array_agg(id) INTO v_music_ids
    FROM public.music_pavilion_rooms;

    IF v_music_ids IS NOT NULL AND array_length(v_music_ids, 1) > 0 THEN
      UPDATE public.music_pavilion_rooms
      SET
        is_active = false,
        state = jsonb_build_object(
          'roomId', id::text,
          'creatorId', COALESCE(creator_user_id::text, ''),
          'isPlaying', false,
          'currentIndex', -1,
          'queue', '[]'::jsonb,
          'activePersonas', '[]'::jsonb,
          'maintenanceClosed', true
        ),
        updated_at = NOW()
      WHERE id = ANY(v_music_ids);

      DELETE FROM public.music_pavilion_rooms
      WHERE id = ANY(v_music_ids);

      GET DIAGNOSTICS v_music_count = ROW_COUNT;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'destroyedVoiceRooms', v_voice_count,
    'destroyedMusicRooms', v_music_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_internal_destroy_all_rooms_for_maintenance() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.destroy_all_active_rooms_for_maintenance()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再执行房间清理';
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  IF v_role NOT IN ('owner', 'super_admin', 'superadmin') THEN
    RAISE EXCEPTION '仅站长或超级管理员可执行维护清房操作';
  END IF;

  RETURN public.fn_internal_destroy_all_rooms_for_maintenance();
END;
$$;

REVOKE ALL ON FUNCTION public.destroy_all_active_rooms_for_maintenance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.destroy_all_active_rooms_for_maintenance() TO authenticated;

CREATE OR REPLACE FUNCTION public.trg_on_maintenance_enabled()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_was_enabled BOOLEAN := false;
  v_is_enabled BOOLEAN := false;
BEGIN
  IF NEW.key <> 'maintenance' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.value IS NOT NULL THEN
    v_was_enabled := COALESCE((OLD.value ->> 'enabled')::BOOLEAN, false);
  END IF;

  v_is_enabled := COALESCE((NEW.value ->> 'enabled')::BOOLEAN, false);

  IF v_is_enabled AND NOT v_was_enabled THEN
    PERFORM public.fn_internal_destroy_all_rooms_for_maintenance();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_system_settings_maintenance_cleanup ON public.system_settings;
CREATE TRIGGER trg_system_settings_maintenance_cleanup
  AFTER INSERT OR UPDATE ON public.system_settings
  FOR EACH ROW
  WHEN (NEW.key = 'maintenance')
  EXECUTE FUNCTION public.trg_on_maintenance_enabled();
