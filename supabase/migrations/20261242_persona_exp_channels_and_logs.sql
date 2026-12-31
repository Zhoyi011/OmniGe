-- supabase/migrations/20261242_persona_exp_channels_and_logs.sql
-- 角色经验系统扩展：打通「发布动态 (post)」与「礼物互动 (gift)」每日渠道计数与上限、
-- 提供「近期经验流水」安全查询 RPC，并让 rpc_send_gift 返回 giftRecordId 供幂等经验结算
-- 幂等脚本：可重复安全执行，不破坏现有登录、OTP、背包、头像框与维护模式

-- 1. 扩展 persona_daily_exp 分渠道列
ALTER TABLE public.persona_daily_exp
  ADD COLUMN IF NOT EXISTS post_count INT NOT NULL DEFAULT 0 CHECK (post_count >= 0),
  ADD COLUMN IF NOT EXISTS post_exp_gained INT NOT NULL DEFAULT 0 CHECK (post_exp_gained >= 0),
  ADD COLUMN IF NOT EXISTS gift_count INT NOT NULL DEFAULT 0 CHECK (gift_count >= 0),
  ADD COLUMN IF NOT EXISTS gift_exp_gained INT NOT NULL DEFAULT 0 CHECK (gift_exp_gained >= 0);

-- 为「近期有效经验记录」按角色时间倒序查询建立部分索引
CREATE INDEX IF NOT EXISTS idx_persona_exp_logs_persona_positive
  ON public.persona_exp_logs(persona_id, created_at DESC)
  WHERE exp_delta > 0;

-- 2. 更新 rpc_send_gift 返回 giftRecordId（不改变入参与原有返回结构，仅新增 giftRecordId 字段）
CREATE OR REPLACE FUNCTION public.rpc_send_gift(
  p_target_persona_id UUID,
  p_item_id UUID,
  p_quantity INT DEFAULT 1,
  p_message TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_item RECORD;
  v_profile RECORD;
  v_qty INT := GREATEST(1, p_quantity);
  v_cost INT;
  v_free INT;
  v_paid INT;
  v_use_free INT;
  v_guard INT;
  v_gift_id UUID;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '请先登录'; END IF;
  SELECT * INTO v_item FROM public.shop_items WHERE id = p_item_id;
  IF v_item IS NULL THEN RAISE EXCEPTION '礼物不存在'; END IF;

  v_cost := GREATEST(0, v_item.price_diamonds * v_qty);
  SELECT free_diamonds, paid_diamonds INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  v_free := COALESCE(v_profile.free_diamonds, 0);
  v_paid := COALESCE(v_profile.paid_diamonds, 0);

  IF (v_free + v_paid) < v_cost THEN
    RAISE EXCEPTION '钻石余额不足';
  END IF;

  v_use_free := LEAST(v_free, v_cost);
  v_free := v_free - v_use_free;
  v_paid := v_paid - (v_cost - v_use_free);

  UPDATE public.profiles SET free_diamonds = v_free, paid_diamonds = v_paid WHERE id = v_uid;
  UPDATE public.personas SET guardian_value = guardian_value + v_cost WHERE id = p_target_persona_id
  RETURNING guardian_value INTO v_guard;

  INSERT INTO public.gift_records(sender_user_id, target_persona_id, item_id, quantity, diamond_value, message)
  VALUES (v_uid, p_target_persona_id, p_item_id, v_qty, v_cost, COALESCE(p_message, ''))
  RETURNING id INTO v_gift_id;

  RETURN jsonb_build_object(
    'success', true,
    'giftRecordId', v_gift_id,
    'guardianValue', COALESCE(v_guard, v_cost),
    'wallet', jsonb_build_object('spent', v_cost, 'freeDiamonds', v_free, 'paidDiamonds', v_paid)
  );
END;
$$;

-- 3. 更新 rpc_get_persona_exp_state：返回完整分渠道今日进度（聊天10 + 签到5 + 动态6 + 礼物4 = 25）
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
  v_post_count INT;
  v_post_exp INT;
  v_gift_count INT;
  v_gift_exp INT;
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
  v_post_count := CASE WHEN v_has_daily THEN COALESCE(v_daily.post_count, 0) ELSE 0 END;
  v_post_exp := CASE WHEN v_has_daily THEN COALESCE(v_daily.post_exp_gained, 0) ELSE 0 END;
  v_gift_count := CASE WHEN v_has_daily THEN COALESCE(v_daily.gift_count, 0) ELSE 0 END;
  v_gift_exp := CASE WHEN v_has_daily THEN COALESCE(v_daily.gift_exp_gained, 0) ELSE 0 END;
  v_other_exp := v_post_exp + v_gift_exp;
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
    'postCount', v_post_count,
    'postExpGained', v_post_exp,
    'postDailyLimit', 6,
    'giftCount', v_gift_count,
    'giftExpGained', v_gift_exp,
    'giftDailyLimit', 4,
    'otherExpGained', v_other_exp,
    'dailyExpGained', v_chat_exp + v_checkin_exp + v_post_exp + v_gift_exp,
    'dailyTotalLimit', 25
  );
END;
$$;

-- 4. 更新 rpc_settle_persona_exp：启用 post (+2/次, 每日上限6) 与 gift (+2/次, 每日上限4)
--    voice_room 与 music_pavilion 暂保持预留关闭（source_disabled）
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

  -- 行锁角色，防止并发聊天/签到/动态/送礼导致计数或升级竞争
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

  -- voice_room / music_pavilion 暂缺低频防刷的完成结算事件，保持预留关闭
  IF v_source IN ('voice_room', 'music_pavilion') THEN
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
      v_cap_reached := (
        (v_source IN ('chat_group', 'chat_dm') AND v_daily.chat_exp_gained >= 10) OR
        (v_source = 'post' AND COALESCE(v_daily.post_exp_gained, 0) >= 6) OR
        (v_source = 'gift' AND COALESCE(v_daily.gift_exp_gained, 0) >= 4)
      );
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
          other_exp_gained = COALESCE(v_daily.post_exp_gained, 0) + COALESCE(v_daily.gift_exp_gained, 0),
          total_exp_gained = v_daily.chat_exp_gained + v_daily.checkin_exp_gained + COALESCE(v_daily.post_exp_gained, 0) + COALESCE(v_daily.gift_exp_gained, 0),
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
            other_exp_gained = COALESCE(v_daily.post_exp_gained, 0) + COALESCE(v_daily.gift_exp_gained, 0),
            total_exp_gained = v_daily.chat_exp_gained + 5 + COALESCE(v_daily.post_exp_gained, 0) + COALESCE(v_daily.gift_exp_gained, 0),
            updated_at = NOW()
        WHERE persona_id = p_persona_id AND stat_date = v_today;
      END IF;
    ELSIF v_source = 'post' THEN
      v_daily.post_count := COALESCE(v_daily.post_count, 0) + 1;
      v_daily.post_exp_gained := COALESCE(v_daily.post_exp_gained, 0);
      IF v_daily.post_exp_gained >= 6 THEN
        v_cap_reached := true;
        v_reason := 'daily_cap_reached';
      ELSE
        v_exp_delta := LEAST(2, 6 - v_daily.post_exp_gained);
        v_daily.post_exp_gained := v_daily.post_exp_gained + v_exp_delta;
        v_cap_reached := v_daily.post_exp_gained >= 6;
        v_reason := 'ok';
      END IF;
      v_daily.other_exp_gained := v_daily.post_exp_gained + COALESCE(v_daily.gift_exp_gained, 0);

      UPDATE public.persona_daily_exp
      SET post_count = v_daily.post_count,
          post_exp_gained = v_daily.post_exp_gained,
          other_exp_gained = v_daily.other_exp_gained,
          total_exp_gained = v_daily.chat_exp_gained + v_daily.checkin_exp_gained + v_daily.other_exp_gained,
          updated_at = NOW()
      WHERE persona_id = p_persona_id AND stat_date = v_today;
    ELSIF v_source = 'gift' THEN
      v_daily.gift_count := COALESCE(v_daily.gift_count, 0) + 1;
      v_daily.gift_exp_gained := COALESCE(v_daily.gift_exp_gained, 0);
      IF v_daily.gift_exp_gained >= 4 THEN
        v_cap_reached := true;
        v_reason := 'daily_cap_reached';
      ELSE
        v_exp_delta := LEAST(2, 4 - v_daily.gift_exp_gained);
        v_daily.gift_exp_gained := v_daily.gift_exp_gained + v_exp_delta;
        v_cap_reached := v_daily.gift_exp_gained >= 4;
        v_reason := 'ok';
      END IF;
      v_daily.other_exp_gained := COALESCE(v_daily.post_exp_gained, 0) + v_daily.gift_exp_gained;

      UPDATE public.persona_daily_exp
      SET gift_count = v_daily.gift_count,
          gift_exp_gained = v_daily.gift_exp_gained,
          other_exp_gained = v_daily.other_exp_gained,
          total_exp_gained = v_daily.chat_exp_gained + v_daily.checkin_exp_gained + v_daily.other_exp_gained,
          updated_at = NOW()
      WHERE persona_id = p_persona_id AND stat_date = v_today;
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
    'postCount', COALESCE(v_daily.post_count, 0),
    'postExpGained', COALESCE(v_daily.post_exp_gained, 0),
    'postDailyLimit', 6,
    'giftCount', COALESCE(v_daily.gift_count, 0),
    'giftExpGained', COALESCE(v_daily.gift_exp_gained, 0),
    'giftDailyLimit', 4,
    'otherExpGained', COALESCE(v_daily.post_exp_gained, 0) + COALESCE(v_daily.gift_exp_gained, 0),
    'dailyExpGained', v_daily.chat_exp_gained + v_daily.checkin_exp_gained + COALESCE(v_daily.post_exp_gained, 0) + COALESCE(v_daily.gift_exp_gained, 0),
    'dailyTotalLimit', 25
  );
END;
$$;

-- 5. 查询当前角色近期有效经验流水 RPC（仅限角色所属账号查询，按时间倒序最多 20 条）
CREATE OR REPLACE FUNCTION public.rpc_get_persona_exp_logs(
  p_persona_id UUID,
  p_limit INT DEFAULT 15
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_service BOOLEAN := COALESCE(auth.role(), '') = 'service_role';
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 15), 1), 20);
  v_persona public.personas%ROWTYPE;
  v_logs JSONB := '[]'::jsonb;
BEGIN
  IF p_persona_id IS NULL THEN
    RAISE EXCEPTION '缺少角色 ID';
  END IF;

  IF NOT v_is_service AND v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再查询经验流水';
  END IF;

  SELECT * INTO v_persona
  FROM public.personas
  WHERE id = p_persona_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION '角色不存在';
  END IF;

  IF NOT v_is_service AND v_persona.user_id <> v_uid THEN
    RAISE EXCEPTION '仅可查询自己名下角色的经验记录';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'personaId', l.persona_id,
        'statDate', l.stat_date::TEXT,
        'source', l.source,
        'eventKey', l.event_key,
        'expDelta', l.exp_delta,
        'levelBefore', l.level_before,
        'levelAfter', l.level_after,
        'meta', l.meta,
        'createdAt', l.created_at
      )
      ORDER BY l.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_logs
  FROM (
    SELECT id, persona_id, stat_date, source, event_key, exp_delta, level_before, level_after, meta, created_at
    FROM public.persona_exp_logs
    WHERE persona_id = p_persona_id
      AND exp_delta > 0
    ORDER BY created_at DESC
    LIMIT v_limit
  ) l;

  RETURN jsonb_build_object('logs', v_logs);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_persona_exp_logs(UUID, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_persona_exp_logs(UUID, INT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
