-- supabase/migrations/20261241_persona_exp_level_system.sql
-- 角色独立经验值、等级进度、每日聊天上限（每5条+1，每日最多10点）与每日签到（+5点/角色/日）
-- 幂等脚本：可重复安全执行，不破坏现有 personas 数据、登录、OTP、背包、头像框与维护模式

-- 1. 角色每日经验进度与签到记录表（按 persona_id + stat_date 严格独立隔离）
CREATE TABLE IF NOT EXISTS public.persona_daily_exp (
  persona_id UUID NOT NULL REFERENCES public.personas(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  stat_date DATE NOT NULL,
  chat_message_count INT NOT NULL DEFAULT 0 CHECK (chat_message_count >= 0),
  chat_exp_gained INT NOT NULL DEFAULT 0 CHECK (chat_exp_gained >= 0),
  checkin_exp_gained INT NOT NULL DEFAULT 0 CHECK (checkin_exp_gained >= 0),
  other_exp_gained INT NOT NULL DEFAULT 0 CHECK (other_exp_gained >= 0),
  checked_in BOOLEAN NOT NULL DEFAULT false,
  checked_in_at TIMESTAMPTZ,
  total_exp_gained INT NOT NULL DEFAULT 0 CHECK (total_exp_gained >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (persona_id, stat_date)
);

CREATE INDEX IF NOT EXISTS idx_persona_daily_exp_user_date
  ON public.persona_daily_exp(user_id, stat_date DESC);

-- 2. 经验变更幂等流水表（防止消息/签到重复统计，并预留多渠道扩展审计）
CREATE TABLE IF NOT EXISTS public.persona_exp_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  persona_id UUID NOT NULL REFERENCES public.personas(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  stat_date DATE NOT NULL,
  source TEXT NOT NULL CHECK (
    source IN ('chat_group', 'chat_dm', 'daily_checkin', 'post', 'voice_room', 'music_pavilion', 'gift')
  ),
  event_key TEXT NOT NULL,
  exp_delta INT NOT NULL DEFAULT 0,
  level_before INT NOT NULL DEFAULT 1,
  level_after INT NOT NULL DEFAULT 1,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (persona_id, source, event_key)
);

CREATE INDEX IF NOT EXISTS idx_persona_exp_logs_persona_date
  ON public.persona_exp_logs(persona_id, stat_date DESC, created_at DESC);

-- 3. 启用 RLS 并收紧直写权限（所有写入仅经 SECURITY DEFINER RPC 执行）
ALTER TABLE public.persona_daily_exp ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.persona_exp_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "persona_daily_exp_select_own" ON public.persona_daily_exp;
CREATE POLICY "persona_daily_exp_select_own"
  ON public.persona_daily_exp
  FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "persona_exp_logs_select_own" ON public.persona_exp_logs;
CREATE POLICY "persona_exp_logs_select_own"
  ON public.persona_exp_logs
  FOR SELECT
  USING (auth.uid() = user_id);

REVOKE ALL ON TABLE public.persona_daily_exp FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.persona_exp_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.persona_daily_exp TO authenticated;
GRANT SELECT ON TABLE public.persona_exp_logs TO authenticated;

-- 4. 统一等级公式与阶段称号纯函数（与 client/src/utils/expHelpers.ts 1:1 对齐）
CREATE OR REPLACE FUNCTION public.fn_exp_needed_for_level(p_level INT)
RETURNS INT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_lv INT := GREATEST(1, LEAST(100, COALESCE(p_level, 1)));
BEGIN
  RETURN 50 + (v_lv - 1) * 25;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_resolve_persona_level_title(
  p_level INT,
  p_current_title TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_clean TEXT := TRIM(COALESCE(p_current_title, ''));
  v_lv INT := GREATEST(1, COALESCE(p_level, 1));
BEGIN
  IF v_clean <> '' AND v_clean NOT IN (
    '初入星海', '海风旅人', '星潮行者', '万象拾光',
    '灯塔守望', '星海引路', '万物领航', '初入万物', '🌱 初入万物'
  ) THEN
    RETURN v_clean;
  END IF;

  IF v_lv >= 50 THEN RETURN '万物领航'; END IF;
  IF v_lv >= 40 THEN RETURN '星海引路'; END IF;
  IF v_lv >= 30 THEN RETURN '灯塔守望'; END IF;
  IF v_lv >= 20 THEN RETURN '万象拾光'; END IF;
  IF v_lv >= 10 THEN RETURN '星潮行者'; END IF;
  IF v_lv >= 5 THEN RETURN '海风旅人'; END IF;
  RETURN '初入星海';
END;
$$;

-- 5. 计算从 Lv.1 累计至当前等级+经验的总经验
CREATE OR REPLACE FUNCTION public.fn_compute_persona_total_exp(
  p_level INT,
  p_exp INT
)
RETURNS INT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_lv INT := GREATEST(1, LEAST(100, COALESCE(p_level, 1)));
  v_total INT := GREATEST(0, COALESCE(p_exp, 0));
  v_i INT;
BEGIN
  FOR v_i IN 1..(v_lv - 1) LOOP
    v_total := v_total + public.fn_exp_needed_for_level(v_i);
  END LOOP;
  RETURN v_total;
END;
$$;

-- 6. 查询单个角色的等级、升级进度、今日聊天计数与签到状态
CREATE OR REPLACE FUNCTION public.rpc_get_persona_exp_state(
  p_persona_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_service BOOLEAN := COALESCE(auth.role(), '') = 'service_role';
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Shanghai')::date;
  v_persona public.personas%ROWTYPE;
  v_daily public.persona_daily_exp%ROWTYPE;
  v_has_daily BOOLEAN := false;
  v_level INT;
  v_exp INT;
  v_needed INT;
  v_chat_count INT;
  v_chat_exp INT;
  v_checkin_exp INT;
  v_other_exp INT;
  v_checked_in BOOLEAN;
  v_checked_in_at TIMESTAMPTZ;
  v_until_next INT;
BEGIN
  IF p_persona_id IS NULL THEN
    RAISE EXCEPTION '缺少角色 ID';
  END IF;

  IF NOT v_is_service AND v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再查询角色经验状态';
  END IF;

  SELECT * INTO v_persona
  FROM public.personas
  WHERE id = p_persona_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION '角色不存在';
  END IF;

  IF NOT v_is_service AND v_persona.user_id <> v_uid THEN
    RAISE EXCEPTION '仅可查询自己名下角色的经验详情';
  END IF;

  SELECT * INTO v_daily
  FROM public.persona_daily_exp
  WHERE persona_id = p_persona_id AND stat_date = v_today;

  v_has_daily := FOUND;
  v_level := GREATEST(1, LEAST(100, COALESCE(v_persona.level, 1)));
  v_exp := GREATEST(0, COALESCE(v_persona.exp, 0));

  WHILE v_level < 100 AND v_exp >= public.fn_exp_needed_for_level(v_level) LOOP
    v_exp := v_exp - public.fn_exp_needed_for_level(v_level);
    v_level := v_level + 1;
  END LOOP;

  v_needed := public.fn_exp_needed_for_level(v_level);
  v_chat_count := CASE WHEN v_has_daily THEN v_daily.chat_message_count ELSE 0 END;
  v_chat_exp := CASE WHEN v_has_daily THEN v_daily.chat_exp_gained ELSE 0 END;
  v_checkin_exp := CASE WHEN v_has_daily THEN v_daily.checkin_exp_gained ELSE 0 END;
  v_other_exp := CASE WHEN v_has_daily THEN v_daily.other_exp_gained ELSE 0 END;
  v_checked_in := CASE WHEN v_has_daily THEN v_daily.checked_in ELSE false END;
  v_checked_in_at := CASE WHEN v_has_daily THEN v_daily.checked_in_at ELSE NULL END;

  IF v_chat_exp >= 10 THEN
    v_until_next := 0;
  ELSIF v_chat_count % 5 = 0 THEN
    v_until_next := 5;
  ELSE
    v_until_next := 5 - (v_chat_count % 5);
  END IF;

  RETURN jsonb_build_object(
    'personaId', p_persona_id,
    'statDate', v_today::TEXT,
    'level', v_level,
    'exp', v_exp,
    'expNeeded', v_needed,
    'totalExp', public.fn_compute_persona_total_exp(v_level, v_exp),
    'title', public.fn_resolve_persona_level_title(v_level, v_persona.title),
    'chatMessageCount', v_chat_count,
    'chatMessagesUntilNextExp', v_until_next,
    'chatExpGained', v_chat_exp,
    'chatDailyLimit', 10,
    'checkedIn', v_checked_in,
    'checkedInAt', v_checked_in_at,
    'checkinExpGained', v_checkin_exp,
    'otherExpGained', v_other_exp,
    'dailyExpGained', v_chat_exp + v_checkin_exp + v_other_exp,
    'dailyTotalLimit', 15
  );
END;
$$;

-- 7. 统一经验结算 RPC（幂等防重 + 角色行锁 + 安全绕过触发器更新 level/exp/title）
CREATE OR REPLACE FUNCTION public.rpc_settle_persona_exp(
  p_persona_id UUID,
  p_source TEXT,
  p_event_key TEXT,
  p_meta JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_service BOOLEAN := COALESCE(auth.role(), '') = 'service_role';
  v_source TEXT := LOWER(TRIM(COALESCE(p_source, '')));
  v_event_key TEXT := TRIM(COALESCE(p_event_key, ''));
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Shanghai')::date;
  v_persona public.personas%ROWTYPE;
  v_daily public.persona_daily_exp%ROWTYPE;
  v_level_before INT;
  v_level INT;
  v_exp INT;
  v_needed INT;
  v_title TEXT;
  v_exp_delta INT := 0;
  v_duplicate BOOLEAN := false;
  v_already_checked_in BOOLEAN := false;
  v_cap_reached BOOLEAN := false;
  v_reason TEXT := 'ok';
  v_until_next INT;
  v_log_id UUID;
BEGIN
  IF p_persona_id IS NULL OR v_event_key = '' THEN
    RAISE EXCEPTION '缺少角色 ID 或幂等事件键';
  END IF;

  IF v_source NOT IN (
    'chat_group', 'chat_dm', 'daily_checkin', 'post', 'voice_room', 'music_pavilion', 'gift'
  ) THEN
    RAISE EXCEPTION '不支持的经验来源：%', v_source;
  END IF;

  IF NOT v_is_service AND v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再结算经验';
  END IF;

  -- 行锁角色，防止并发聊天/签到导致计数或升级竞争
  SELECT * INTO v_persona
  FROM public.personas
  WHERE id = p_persona_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '角色不存在';
  END IF;

  IF NOT v_is_service AND v_persona.user_id <> v_uid THEN
    RAISE EXCEPTION '无权为其他账号的角色结算经验';
  END IF;

  -- 确保今日记录存在并加锁
  INSERT INTO public.persona_daily_exp (persona_id, user_id, stat_date)
  VALUES (p_persona_id, v_persona.user_id, v_today)
  ON CONFLICT (persona_id, stat_date) DO NOTHING;

  SELECT * INTO v_daily
  FROM public.persona_daily_exp
  WHERE persona_id = p_persona_id AND stat_date = v_today
  FOR UPDATE;

  v_level_before := GREATEST(1, LEAST(100, COALESCE(v_persona.level, 1)));
  v_level := v_level_before;
  v_exp := GREATEST(0, COALESCE(v_persona.exp, 0));

  WHILE v_level < 100 AND v_exp >= public.fn_exp_needed_for_level(v_level) LOOP
    v_exp := v_exp - public.fn_exp_needed_for_level(v_level);
    v_level := v_level + 1;
  END LOOP;

  v_title := public.fn_resolve_persona_level_title(v_level, v_persona.title);
  v_already_checked_in := v_daily.checked_in;

  -- 预留扩展渠道（默认不发放经验）
  IF v_source IN ('post', 'voice_room', 'music_pavilion', 'gift') THEN
    v_reason := 'source_disabled';
  ELSE
    -- 幂等检查：相同 (persona_id, source, event_key) 不重复结算
    INSERT INTO public.persona_exp_logs (
      persona_id, user_id, stat_date, source, event_key, exp_delta, level_before, level_after, meta
    )
    VALUES (
      p_persona_id, v_persona.user_id, v_today, v_source, v_event_key, 0, v_level_before, v_level,
      COALESCE(p_meta, '{}'::jsonb)
    )
    ON CONFLICT (persona_id, source, event_key) DO NOTHING
    RETURNING id INTO v_log_id;

    IF v_log_id IS NULL THEN
      v_duplicate := true;
      v_reason := CASE WHEN v_source = 'daily_checkin' THEN 'already_checked_in' ELSE 'duplicate' END;
      v_cap_reached := (v_source IN ('chat_group', 'chat_dm') AND v_daily.chat_exp_gained >= 10);
    ELSIF v_source IN ('chat_group', 'chat_dm') THEN
      v_daily.chat_message_count := v_daily.chat_message_count + 1;
      IF v_daily.chat_exp_gained >= 10 THEN
        v_cap_reached := true;
        v_reason := 'daily_cap_reached';
      ELSIF v_daily.chat_message_count % 5 = 0 THEN
        v_exp_delta := LEAST(1, 10 - v_daily.chat_exp_gained);
        v_daily.chat_exp_gained := v_daily.chat_exp_gained + v_exp_delta;
        v_cap_reached := v_daily.chat_exp_gained >= 10;
        v_reason := 'ok';
      ELSE
        v_reason := 'counting';
      END IF;

      UPDATE public.persona_daily_exp
      SET chat_message_count = v_daily.chat_message_count,
          chat_exp_gained = v_daily.chat_exp_gained,
          total_exp_gained = v_daily.chat_exp_gained + v_daily.checkin_exp_gained + v_daily.other_exp_gained,
          updated_at = NOW()
      WHERE persona_id = p_persona_id AND stat_date = v_today;
    ELSIF v_source = 'daily_checkin' THEN
      IF v_daily.checked_in THEN
        v_already_checked_in := true;
        v_reason := 'already_checked_in';
        DELETE FROM public.persona_exp_logs WHERE id = v_log_id;
      ELSE
        v_exp_delta := 5;
        v_already_checked_in := true;
        v_daily.checked_in := true;
        v_daily.checked_in_at := NOW();
        v_daily.checkin_exp_gained := 5;
        v_reason := 'ok';

        UPDATE public.persona_daily_exp
        SET checked_in = true,
            checked_in_at = v_daily.checked_in_at,
            checkin_exp_gained = 5,
            total_exp_gained = v_daily.chat_exp_gained + 5 + v_daily.other_exp_gained,
            updated_at = NOW()
        WHERE persona_id = p_persona_id AND stat_date = v_today;
      END IF;
    END IF;
  END IF;

  -- 经验增长与自动升级
  IF v_exp_delta > 0 THEN
    v_exp := v_exp + v_exp_delta;
    WHILE v_level < 100 AND v_exp >= public.fn_exp_needed_for_level(v_level) LOOP
      v_exp := v_exp - public.fn_exp_needed_for_level(v_level);
      v_level := v_level + 1;
    END LOOP;

    IF v_level >= 100 THEN
      v_exp := LEAST(v_exp, public.fn_exp_needed_for_level(100));
    END IF;

    v_title := public.fn_resolve_persona_level_title(v_level, v_persona.title);

    PERFORM set_config('omnige.bypass_persona_guard', '1', true);
    UPDATE public.personas
    SET level = v_level,
        exp = v_exp,
        title = v_title,
        updated_at = NOW()
    WHERE id = p_persona_id;
    PERFORM set_config('omnige.bypass_persona_guard', '0', true);

    IF v_log_id IS NOT NULL THEN
      UPDATE public.persona_exp_logs
      SET exp_delta = v_exp_delta,
          level_after = v_level
      WHERE id = v_log_id;
    END IF;
  END IF;

  v_needed := public.fn_exp_needed_for_level(v_level);
  IF v_daily.chat_exp_gained >= 10 THEN
    v_until_next := 0;
  ELSIF v_daily.chat_message_count % 5 = 0 THEN
    v_until_next := 5;
  ELSE
    v_until_next := 5 - (v_daily.chat_message_count % 5);
  END IF;

  RETURN jsonb_build_object(
    'personaId', p_persona_id,
    'statDate', v_today::TEXT,
    'level', v_level,
    'exp', v_exp,
    'expNeeded', v_needed,
    'totalExp', public.fn_compute_persona_total_exp(v_level, v_exp),
    'title', v_title,
    'expDelta', v_exp_delta,
    'levelBefore', v_level_before,
    'leveledUp', v_level > v_level_before,
    'duplicate', v_duplicate,
    'alreadyCheckedIn', v_already_checked_in,
    'capReached', v_cap_reached,
    'source', v_source,
    'reason', v_reason,
    'chatMessageCount', v_daily.chat_message_count,
    'chatMessagesUntilNextExp', v_until_next,
    'chatExpGained', v_daily.chat_exp_gained,
    'chatDailyLimit', 10,
    'checkedIn', v_daily.checked_in,
    'checkedInAt', v_daily.checked_in_at,
    'checkinExpGained', v_daily.checkin_exp_gained,
    'otherExpGained', v_daily.other_exp_gained,
    'dailyExpGained', v_daily.chat_exp_gained + v_daily.checkin_exp_gained + v_daily.other_exp_gained,
    'dailyTotalLimit', 15
  );
END;
$$;

-- 8. 角色每日签到语义化 RPC（按角色独立领取，每日 +5 XP）
CREATE OR REPLACE FUNCTION public.rpc_claim_persona_checkin(
  p_persona_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Shanghai')::date;
BEGIN
  RETURN public.rpc_settle_persona_exp(
    p_persona_id,
    'daily_checkin',
    'checkin:' || v_today::TEXT,
    jsonb_build_object('checkinDate', v_today::TEXT)
  );
END;
$$;

-- 9. 严格授权并刷新 Schema Cache
REVOKE ALL ON FUNCTION public.fn_exp_needed_for_level(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_exp_needed_for_level(INT) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.fn_resolve_persona_level_title(INT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_resolve_persona_level_title(INT, TEXT) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.fn_compute_persona_total_exp(INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_compute_persona_total_exp(INT, INT) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_get_persona_exp_state(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_persona_exp_state(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_settle_persona_exp(UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_settle_persona_exp(UUID, TEXT, TEXT, JSONB) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_claim_persona_checkin(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_claim_persona_checkin(UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
