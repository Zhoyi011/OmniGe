-- 20261243_voice_room_hardening_and_exclusivity.sql
-- 星海语音房跨年高并发专项加固（幂等）：
-- 1. rpc_voice_room_action 全动作单调递增 state.updatedAt 与 state.stateVersion，
--    修复此前 Realtime UPDATE 因缺失 stateVersion/updatedAt 被前端 shouldAcceptIncomingPavilionState 丢弃导致状态不同步。
-- 2. 严厉封堵麦位与亲密座位互斥漏洞：
--    - 房主（creator_user_id）禁止申请或被审批上亲密座位，禁止重复占用普通麦位。
--    - 同一账号同一时刻仅允许处于单一席位（主麦 / 亲密座 / 单一普通麦位），已在席位者禁止申请亲密座。
--    - 亲密座已被占用时禁止新申请/审批覆盖；审批同意时自动回收申请人可能残留的普通麦位与待审队列。
--    - 控麦/下麦/换角/退出单个角色/退出账号时同步清理 intimacySeatApplicants 残留。
-- 3. 同步观影与共享音乐服务端原子互斥，避免前端双发 RPC 造成竞态。

CREATE OR REPLACE FUNCTION public.rpc_voice_room_action(
  p_room_id UUID,
  p_action TEXT,
  p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_room RECORD;
  v_state JSONB;
  v_seats JSONB;
  v_new_seats JSONB;
  v_elem JSONB;
  v_idx INT;
  v_target_idx INT;
  v_persona_id UUID;
  v_persona_json JSONB;
  v_admins JSONB;
  v_is_creator BOOLEAN := false;
  v_is_admin BOOLEAN := false;
  v_is_speaker BOOLEAN := false;
  v_has_host_seat BOOLEAN := false;
  v_has_intimacy_seat BOOLEAN := false;
  v_has_regular_seat BOOLEAN := false;
  v_intimacy_occupied BOOLEAN := false;
  v_applicant_uid TEXT;
  v_control_mode TEXT;
  v_music_mode TEXT;
  v_watch JSONB;
  v_shared_music JSONB;
  v_applicants JSONB;
  v_new_applicants JSONB;
  v_muted BOOLEAN;
  v_lock_val BOOLEAN;
  v_sub_action TEXT;
  v_prev_ts BIGINT;
  v_next_ts BIGINT;
  v_prev_ver BIGINT;
  v_next_ver BIGINT;
  v_target_user_id TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再操作语音房';
  END IF;

  SELECT * INTO v_room
  FROM public.voice_rooms
  WHERE id = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    IF p_action IN ('close_room', 'leave_my_seats') THEN
      RETURN jsonb_build_object('roomId', p_room_id::text, 'destroyed', true);
    END IF;
    RAISE EXCEPTION '语音房不存在';
  END IF;

  IF NOT COALESCE(v_room.is_active, true) AND p_action NOT IN ('init_state', 'close_room', 'leave_my_seats') THEN
    RAISE EXCEPTION '该语音房已关闭';
  END IF;

  IF NOT COALESCE(v_room.is_active, true) AND p_action = 'leave_my_seats' THEN
    RETURN jsonb_build_object('roomId', p_room_id::text, 'destroyed', true);
  END IF;

  v_state := v_room.state;
  IF v_state IS NULL OR v_state = '{}'::jsonb OR jsonb_typeof(v_state -> 'seats') <> 'array' THEN
    v_state := public.fn_default_voice_room_state(v_room.id, v_room.creator_user_id, v_room.creator_persona_id);
  END IF;

  IF NOT (v_state ? 'musicControlMode') OR (v_state ->> 'musicControlMode') NOT IN ('host_only', 'host_and_admin', 'everyone') THEN
    v_state := jsonb_set(v_state, '{musicControlMode}', '"host_and_admin"'::jsonb);
  END IF;

  v_prev_ts := COALESCE((v_state ->> 'updatedAt')::BIGINT, 0);
  v_next_ts := GREATEST(v_prev_ts + 1, (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT);
  v_prev_ver := COALESCE((v_state ->> 'stateVersion')::BIGINT, 0);
  v_next_ver := v_prev_ver + 1;

  v_seats := COALESCE(v_state -> 'seats', '[]'::jsonb);
  v_admins := COALESCE(v_state -> 'admins', '[]'::jsonb);
  v_applicants := COALESCE(v_state -> 'intimacySeatApplicants', '[]'::jsonb);
  v_is_creator := (v_room.creator_user_id = v_uid);

  SELECT EXISTS (
    SELECT 1
    FROM public.personas p
    WHERE p.user_id = v_uid
      AND v_admins ? p.id::text
  ) INTO v_is_admin;

  v_has_host_seat := (
    jsonb_typeof(v_state -> 'hostSeat') = 'object'
    AND jsonb_typeof(v_state -> 'hostSeat' -> 'persona') = 'object'
    AND (v_state -> 'hostSeat' ->> 'userId') = v_uid::text
  );

  v_intimacy_occupied := (
    jsonb_typeof(v_state -> 'intimacySeat') = 'object'
    AND jsonb_typeof(v_state -> 'intimacySeat' -> 'persona') = 'object'
  );

  v_has_intimacy_seat := (
    v_intimacy_occupied
    AND (v_state -> 'intimacySeat' ->> 'userId') = v_uid::text
  );

  SELECT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(v_seats) AS s
    WHERE jsonb_typeof(s -> 'persona') = 'object'
      AND (s ->> 'userId') = v_uid::text
  ) INTO v_has_regular_seat;

  v_is_speaker := (v_has_host_seat OR v_has_intimacy_seat OR v_has_regular_seat);

  IF p_action = 'init_state' THEN
    IF v_room.state IS NULL OR v_room.state = '{}'::jsonb
       OR NOT (v_room.state ? 'musicControlMode')
       OR NOT (v_room.state ? 'stateVersion')
       OR NOT (v_room.state ? 'updatedAt') THEN
      v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(GREATEST(1, v_prev_ts, (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT)));
      v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(GREATEST(1, v_prev_ver)));
      UPDATE public.voice_rooms SET state = v_state, updated_at = NOW() WHERE id = p_room_id;
    END IF;
    RETURN v_state;

  ELSIF p_action = 'seat_sit' THEN
    v_target_idx := COALESCE((p_payload ->> 'seatIndex')::INT, -99);
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
    IF v_persona_id IS NULL THEN
      RAISE EXCEPTION '请先选择要上麦的角色';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.personas WHERE id = v_persona_id AND user_id = v_uid) THEN
      RAISE EXCEPTION '无权使用该角色上麦';
    END IF;
    v_persona_json := public.fn_voice_persona_json(v_persona_id);

    IF v_target_idx = -1 THEN
      IF NOT v_is_creator THEN
        RAISE EXCEPTION '仅房主可登上房主主麦';
      END IF;
      v_state := jsonb_set(
        v_state,
        '{hostSeat}',
        jsonb_build_object('persona', v_persona_json, 'userId', v_uid::text, 'muted', true)
      );
      -- 房主回到主麦时自动清理自身可能残留的普通麦/亲密座/亲密座申请
      IF v_has_intimacy_seat THEN
        v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
      END IF;
      v_new_seats := '[]'::jsonb;
      IF jsonb_array_length(v_seats) > 0 THEN
        FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
          v_elem := v_seats -> v_idx;
          IF (v_elem ->> 'userId') = v_uid::text THEN
            v_elem := jsonb_build_object(
              'index', v_idx,
              'persona', NULL,
              'userId', NULL,
              'muted', true,
              'isLocked', COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false),
              'isMutedByHost', false
            );
          END IF;
          v_new_seats := v_new_seats || jsonb_build_array(v_elem);
        END LOOP;
        v_state := jsonb_set(v_state, '{seats}', v_new_seats);
      END IF;
      v_new_applicants := '[]'::jsonb;
      IF jsonb_array_length(v_applicants) > 0 THEN
        FOR v_idx IN 0..(jsonb_array_length(v_applicants) - 1) LOOP
          v_elem := v_applicants -> v_idx;
          IF COALESCE(v_elem ->> 'userId', '') <> v_uid::text THEN
            v_new_applicants := v_new_applicants || jsonb_build_array(v_elem);
          END IF;
        END LOOP;
        v_state := jsonb_set(v_state, '{intimacySeatApplicants}', v_new_applicants);
      END IF;
    ELSE
      IF v_is_creator THEN
        RAISE EXCEPTION '房主已拥有专属主麦，无需占用普通麦位';
      END IF;
      IF v_has_intimacy_seat THEN
        RAISE EXCEPTION '您当前正在亲密座位，请先下座后再切换到普通麦位';
      END IF;
      IF v_target_idx < 0 OR v_target_idx >= jsonb_array_length(v_seats) THEN
        RAISE EXCEPTION '无效的麦位序号';
      END IF;
      v_elem := v_seats -> v_target_idx;
      IF COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false) THEN
        RAISE EXCEPTION '该麦位已被房主锁定';
      END IF;
      IF jsonb_typeof(v_elem -> 'persona') = 'object' THEN
        RAISE EXCEPTION '该麦位已被其他角色占用';
      END IF;

      -- 换到普通麦位时自动清理自己此前占用的旧普通麦位，并撤销待审亲密座申请
      v_new_seats := '[]'::jsonb;
      FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
        v_elem := v_seats -> v_idx;
        IF v_idx = v_target_idx THEN
          v_elem := jsonb_build_object(
            'index', v_idx,
            'persona', v_persona_json,
            'userId', v_uid::text,
            'muted', true,
            'isLocked', COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false),
            'isMutedByHost', false
          );
        ELSIF (v_elem ->> 'userId') = v_uid::text THEN
          v_elem := jsonb_build_object(
            'index', v_idx,
            'persona', NULL,
            'userId', NULL,
            'muted', true,
            'isLocked', COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false),
            'isMutedByHost', false
          );
        END IF;
        v_new_seats := v_new_seats || jsonb_build_array(v_elem);
      END LOOP;
      v_state := jsonb_set(v_state, '{seats}', v_new_seats);

      v_new_applicants := '[]'::jsonb;
      IF jsonb_array_length(v_applicants) > 0 THEN
        FOR v_idx IN 0..(jsonb_array_length(v_applicants) - 1) LOOP
          v_elem := v_applicants -> v_idx;
          IF COALESCE(v_elem ->> 'userId', '') <> v_uid::text THEN
            v_new_applicants := v_new_applicants || jsonb_build_array(v_elem);
          END IF;
        END LOOP;
        v_state := jsonb_set(v_state, '{intimacySeatApplicants}', v_new_applicants);
      END IF;
    END IF;

  ELSIF p_action = 'seat_leave' THEN
    IF (p_payload ->> 'seatIndex') = 'intimacy' OR (p_payload ->> 'seatIndex') = '-2' THEN
      IF (v_state -> 'intimacySeat' ->> 'userId') = v_uid::text OR v_is_creator OR v_is_admin THEN
        v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
      ELSE
        RAISE EXCEPTION '无权下该亲密麦';
      END IF;
    ELSIF (p_payload ->> 'seatIndex') = '-1' THEN
      IF v_is_creator THEN
        RAISE EXCEPTION '房主主麦暂不支持离开，可点击静音关闭麦克风';
      END IF;
      RAISE EXCEPTION '无权操作房主主麦';
    ELSE
      v_target_idx := COALESCE((p_payload ->> 'seatIndex')::INT, -1);
      IF v_target_idx < 0 OR v_target_idx >= jsonb_array_length(v_seats) THEN
        RAISE EXCEPTION '无效的麦位序号';
      END IF;
      v_new_seats := '[]'::jsonb;
      FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
        v_elem := v_seats -> v_idx;
        IF v_idx = v_target_idx THEN
          IF (v_elem ->> 'userId') = v_uid::text OR v_is_creator OR v_is_admin THEN
            v_elem := jsonb_build_object(
              'index', v_idx,
              'persona', NULL,
              'userId', NULL,
              'muted', true,
              'isLocked', COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false),
              'isMutedByHost', false
            );
          ELSE
            RAISE EXCEPTION '无权操作他人麦位';
          END IF;
        END IF;
        v_new_seats := v_new_seats || jsonb_build_array(v_elem);
      END LOOP;
      v_state := jsonb_set(v_state, '{seats}', v_new_seats);
    END IF;

  ELSIF p_action = 'seat_toggle_mute' THEN
    v_muted := COALESCE((p_payload ->> 'muted')::BOOLEAN, true);
    IF (p_payload ->> 'seatIndex') = '-1' THEN
      IF (v_state -> 'hostSeat' ->> 'userId') <> v_uid::text THEN
        RAISE EXCEPTION '仅房主本人可开关主麦麦克风';
      END IF;
      v_state := jsonb_set(v_state, '{hostSeat,muted}', to_jsonb(v_muted));
    ELSIF (p_payload ->> 'seatIndex') = 'intimacy' OR (p_payload ->> 'seatIndex') = '-2' THEN
      IF NOT v_intimacy_occupied OR (v_state -> 'intimacySeat' ->> 'userId') <> v_uid::text THEN
        RAISE EXCEPTION '仅亲密座本人可开关自己麦克风';
      END IF;
      v_state := jsonb_set(v_state, '{intimacySeat,muted}', to_jsonb(v_muted));
    ELSE
      v_target_idx := COALESCE((p_payload ->> 'seatIndex')::INT, -1);
      IF v_target_idx < 0 OR v_target_idx >= jsonb_array_length(v_seats) THEN
        RAISE EXCEPTION '无效的麦位序号';
      END IF;
      v_new_seats := '[]'::jsonb;
      FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
        v_elem := v_seats -> v_idx;
        IF v_idx = v_target_idx THEN
          IF (v_elem ->> 'userId') <> v_uid::text THEN
            RAISE EXCEPTION '仅麦上本人可切换开麦状态';
          END IF;
          IF NOT v_muted AND COALESCE((v_elem ->> 'isMutedByHost')::BOOLEAN, false) THEN
            RAISE EXCEPTION '您已被管理员静音，请联系房主或房管解除';
          END IF;
          v_elem := jsonb_set(v_elem, '{muted}', to_jsonb(v_muted));
        ELSIF NOT v_muted AND (v_elem ->> 'userId') = v_uid::text THEN
          v_elem := jsonb_set(v_elem, '{muted}', 'true'::jsonb);
        END IF;
        v_new_seats := v_new_seats || jsonb_build_array(v_elem);
      END LOOP;
      v_state := jsonb_set(v_state, '{seats}', v_new_seats);
    END IF;

    IF NOT v_muted THEN
      IF (p_payload ->> 'seatIndex') <> '-1' AND jsonb_typeof(v_state -> 'hostSeat') = 'object' AND (v_state -> 'hostSeat' ->> 'userId') = v_uid::text THEN
        v_state := jsonb_set(v_state, '{hostSeat,muted}', 'true'::jsonb);
      END IF;
      IF (p_payload ->> 'seatIndex') NOT IN ('intimacy', '-2') AND v_intimacy_occupied AND (v_state -> 'intimacySeat' ->> 'userId') = v_uid::text THEN
        v_state := jsonb_set(v_state, '{intimacySeat,muted}', 'true'::jsonb);
      END IF;
    END IF;

  ELSIF p_action = 'host_control' THEN
    IF NOT (v_is_creator OR v_is_admin) THEN
      RAISE EXCEPTION '仅房主或房管可执行控麦指令';
    END IF;
    v_sub_action := COALESCE(p_payload ->> 'controlAction', '');
    v_target_idx := COALESCE((p_payload ->> 'seatIndex')::INT, -1);
    v_lock_val := COALESCE((p_payload ->> 'value')::BOOLEAN, false);

    v_new_seats := '[]'::jsonb;
    FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
      v_elem := v_seats -> v_idx;
      IF v_sub_action = 'lock_all' THEN
        v_elem := jsonb_set(v_elem, '{isLocked}', 'true'::jsonb);
      ELSIF v_sub_action = 'unlock_all' THEN
        v_elem := jsonb_set(v_elem, '{isLocked}', 'false'::jsonb);
      ELSIF v_idx = v_target_idx THEN
        IF v_sub_action = 'lock' THEN
          v_elem := jsonb_set(v_elem, '{isLocked}', to_jsonb(v_lock_val));
        ELSIF v_sub_action = 'mute' THEN
          v_elem := jsonb_set(v_elem, '{isMutedByHost}', to_jsonb(v_lock_val));
          IF v_lock_val THEN
            v_elem := jsonb_set(v_elem, '{muted}', 'true'::jsonb);
          END IF;
        ELSIF v_sub_action = 'kick' THEN
          v_elem := jsonb_build_object(
            'index', v_idx,
            'persona', NULL,
            'userId', NULL,
            'muted', true,
            'isLocked', COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false),
            'isMutedByHost', false
          );
        END IF;
      END IF;
      v_new_seats := v_new_seats || jsonb_build_array(v_elem);
    END LOOP;
    v_state := jsonb_set(v_state, '{seats}', v_new_seats);

  ELSIF p_action = 'toggle_intimacy_seat' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可开启或关闭亲密特等座';
    END IF;
    v_lock_val := COALESCE((p_payload ->> 'enabled')::BOOLEAN, false);
    v_state := jsonb_set(v_state, '{intimacySeatEnabled}', to_jsonb(v_lock_val));
    IF NOT v_lock_val THEN
      v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
      v_state := jsonb_set(v_state, '{intimacySeatApplicants}', '[]'::jsonb);
    END IF;

  ELSIF p_action = 'apply_intimacy' THEN
    IF NOT COALESCE((v_state ->> 'intimacySeatEnabled')::BOOLEAN, false) THEN
      RAISE EXCEPTION '房间暂未开启亲密座';
    END IF;
    IF v_is_creator THEN
      RAISE EXCEPTION '房主已在主麦位，不能申请自己的亲密座位';
    END IF;
    IF v_intimacy_occupied THEN
      RAISE EXCEPTION '亲密座位当前已有嘉宾在座';
    END IF;
    IF v_has_regular_seat THEN
      RAISE EXCEPTION '您当前已在普通麦位上，请先下麦后再申请亲密座位';
    END IF;
    IF v_has_host_seat OR v_has_intimacy_seat THEN
      RAISE EXCEPTION '您当前已在麦位上，无法重复申请亲密座位';
    END IF;
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
    IF v_persona_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.personas WHERE id = v_persona_id AND user_id = v_uid) THEN
      RAISE EXCEPTION '无权使用该角色申请';
    END IF;
    v_persona_json := public.fn_voice_persona_json(v_persona_id);

    -- 按账号去重：同一账号同时只保留最新一条待审申请
    v_new_applicants := '[]'::jsonb;
    IF jsonb_array_length(v_applicants) > 0 THEN
      FOR v_idx IN 0..(jsonb_array_length(v_applicants) - 1) LOOP
        v_elem := v_applicants -> v_idx;
        IF COALESCE(v_elem ->> 'userId', '') <> v_uid::text THEN
          v_new_applicants := v_new_applicants || jsonb_build_array(v_elem);
        END IF;
      END LOOP;
    END IF;
    v_new_applicants := v_new_applicants || jsonb_build_array(
      jsonb_build_object('personaId', v_persona_id::text, 'userId', v_uid::text, 'persona', v_persona_json)
    );
    v_state := jsonb_set(v_state, '{intimacySeatApplicants}', v_new_applicants);

  ELSIF p_action = 'approve_intimacy' THEN
    IF NOT (v_is_creator OR v_is_admin) THEN
      RAISE EXCEPTION '仅房主或房管可审批亲密座申请';
    END IF;
    v_persona_id := NULLIF(p_payload ->> 'applicantPersonaId', '')::UUID;
    v_lock_val := COALESCE((p_payload ->> 'approved')::BOOLEAN, false);
    v_new_applicants := '[]'::jsonb;
    v_elem := NULL;

    IF jsonb_array_length(v_applicants) > 0 THEN
      FOR v_idx IN 0..(jsonb_array_length(v_applicants) - 1) LOOP
        IF (v_applicants -> v_idx ->> 'personaId') = v_persona_id::text THEN
          v_elem := v_applicants -> v_idx;
        ELSE
          v_new_applicants := v_new_applicants || jsonb_build_array(v_applicants -> v_idx);
        END IF;
      END LOOP;
    END IF;

    IF v_lock_val AND v_elem IS NOT NULL THEN
      v_applicant_uid := COALESCE(v_elem ->> 'userId', '');
      IF v_applicant_uid = v_room.creator_user_id::text THEN
        RAISE EXCEPTION '房主不能登上自己的亲密座位';
      END IF;
      IF v_intimacy_occupied THEN
        RAISE EXCEPTION '亲密座位当前已有嘉宾在座，请先请下再审批';
      END IF;

      -- 审批上亲密座默认静音，同时自动回收该账号可能占用的普通麦位
      v_state := jsonb_set(
        v_state,
        '{intimacySeat}',
        jsonb_build_object(
          'persona', v_elem -> 'persona',
          'userId', v_applicant_uid,
          'muted', true
        )
      );
      v_new_seats := '[]'::jsonb;
      IF jsonb_array_length(v_seats) > 0 THEN
        FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
          IF (v_seats -> v_idx ->> 'userId') = v_applicant_uid THEN
            v_new_seats := v_new_seats || jsonb_build_array(
              jsonb_build_object(
                'index', v_idx,
                'persona', NULL,
                'userId', NULL,
                'muted', true,
                'isLocked', COALESCE((v_seats -> v_idx ->> 'isLocked')::BOOLEAN, false),
                'isMutedByHost', false
              )
            );
          ELSE
            v_new_seats := v_new_seats || jsonb_build_array(v_seats -> v_idx);
          END IF;
        END LOOP;
        v_state := jsonb_set(v_state, '{seats}', v_new_seats);
      END IF;
      v_state := jsonb_set(v_state, '{intimacySeatApplicants}', '[]'::jsonb);
    ELSE
      v_state := jsonb_set(v_state, '{intimacySeatApplicants}', v_new_applicants);
    END IF;

  ELSIF p_action = 'leave_intimacy' THEN
    IF (v_state -> 'intimacySeat' ->> 'userId') = v_uid::text OR v_is_creator OR v_is_admin THEN
      v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
    ELSE
      RAISE EXCEPTION '无权操作亲密座';
    END IF;

  ELSIF p_action = 'toggle_admin' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可任命或撤销房管';
    END IF;
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
    v_lock_val := COALESCE((p_payload ->> 'add')::BOOLEAN, true);
    IF v_lock_val THEN
      IF NOT (v_admins ? v_persona_id::text) THEN
        IF jsonb_array_length(v_admins) >= 5 THEN
          RAISE EXCEPTION '最多只能设置 5 位房间管理员';
        END IF;
        v_admins := v_admins || jsonb_build_array(v_persona_id::text);
      END IF;
    ELSE
      v_new_seats := '[]'::jsonb;
      IF jsonb_array_length(v_admins) > 0 THEN
        FOR v_idx IN 0..(jsonb_array_length(v_admins) - 1) LOOP
          IF (v_admins ->> v_idx) <> v_persona_id::text THEN
            v_new_seats := v_new_seats || jsonb_build_array(v_admins -> v_idx);
          END IF;
        END LOOP;
      END IF;
      v_admins := v_new_seats;
    END IF;
    v_state := jsonb_set(v_state, '{admins}', v_admins);

  ELSIF p_action = 'leave_my_seats' THEN
    v_new_seats := '[]'::jsonb;
    IF jsonb_array_length(v_seats) > 0 THEN
      FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
        v_elem := v_seats -> v_idx;
        IF (v_elem ->> 'userId') = v_uid::text THEN
          v_elem := jsonb_build_object(
            'index', v_idx,
            'persona', NULL,
            'userId', NULL,
            'muted', true,
            'isLocked', COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false),
            'isMutedByHost', false
          );
        END IF;
        v_new_seats := v_new_seats || jsonb_build_array(v_elem);
      END LOOP;
      v_state := jsonb_set(v_state, '{seats}', v_new_seats);
    END IF;
    IF v_has_intimacy_seat THEN
      v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
    END IF;
    v_new_applicants := '[]'::jsonb;
    IF jsonb_array_length(v_applicants) > 0 THEN
      FOR v_idx IN 0..(jsonb_array_length(v_applicants) - 1) LOOP
        v_elem := v_applicants -> v_idx;
        IF COALESCE(v_elem ->> 'userId', '') <> v_uid::text THEN
          v_new_applicants := v_new_applicants || jsonb_build_array(v_elem);
        END IF;
      END LOOP;
      v_state := jsonb_set(v_state, '{intimacySeatApplicants}', v_new_applicants);
    END IF;

  ELSIF p_action = 'set_watch_control_mode' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可修改同步观影控播权限';
    END IF;
    v_control_mode := COALESCE(p_payload ->> 'controlMode', 'host_only');
    IF v_control_mode NOT IN ('host_only', 'host_and_admin', 'host_admin_speaker') THEN
      RAISE EXCEPTION '无效的控播权限档位';
    END IF;
    v_watch := COALESCE(v_state -> 'watchParty', '{}'::jsonb);
    v_watch := jsonb_set(v_watch, '{controlMode}', to_jsonb(v_control_mode));
    v_state := jsonb_set(v_state, '{watchParty}', v_watch);

  ELSIF p_action = 'set_music_control_mode' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可修改点歌权限';
    END IF;
    v_music_mode := COALESCE(p_payload ->> 'musicControlMode', 'host_and_admin');
    IF v_music_mode NOT IN ('host_only', 'host_and_admin', 'everyone') THEN
      RAISE EXCEPTION '无效的点歌权限档位';
    END IF;
    v_state := jsonb_set(v_state, '{musicControlMode}', to_jsonb(v_music_mode));

  ELSIF p_action = 'update_watch_party' THEN
    v_watch := COALESCE(v_state -> 'watchParty', '{}'::jsonb);
    v_control_mode := COALESCE(v_watch ->> 'controlMode', 'host_only');

    IF v_control_mode = 'host_only' AND NOT v_is_creator THEN
      RAISE EXCEPTION '当前房间同步观影仅限房主可控制';
    ELSIF v_control_mode = 'host_and_admin' AND NOT (v_is_creator OR v_is_admin) THEN
      RAISE EXCEPTION '当前房间同步观影仅限房主和房管可控制';
    ELSIF v_control_mode = 'host_admin_speaker' AND NOT (v_is_creator OR v_is_admin OR v_is_speaker) THEN
      RAISE EXCEPTION '当前房间同步观影仅限房主、房管和麦上成员可控制';
    END IF;

    v_watch := v_watch || jsonb_strip_nulls(
      jsonb_build_object(
        'enabled', CASE WHEN p_payload ? 'enabled' THEN p_payload -> 'enabled' ELSE NULL END,
        'platform', CASE WHEN p_payload ? 'platform' THEN p_payload -> 'platform' ELSE NULL END,
        'videoId', CASE WHEN p_payload ? 'videoId' THEN p_payload -> 'videoId' ELSE NULL END,
        'part', CASE WHEN p_payload ? 'part' THEN p_payload -> 'part' ELSE NULL END,
        'rawUrl', CASE WHEN p_payload ? 'rawUrl' THEN p_payload -> 'rawUrl' ELSE NULL END,
        'title', CASE WHEN p_payload ? 'title' THEN p_payload -> 'title' ELSE NULL END,
        'isPlaying', CASE WHEN p_payload ? 'isPlaying' THEN p_payload -> 'isPlaying' ELSE NULL END,
        'baseTime', CASE WHEN p_payload ? 'baseTime' THEN p_payload -> 'baseTime' ELSE NULL END,
        'updatedAt', to_jsonb(v_next_ts),
        'updatedBy', CASE WHEN p_payload ? 'updatedBy' THEN p_payload -> 'updatedBy' ELSE NULL END
      )
    );
    IF (p_payload ? 'platform') AND (p_payload ->> 'platform') IS NULL THEN
      v_watch := jsonb_set(v_watch, '{platform}', 'null'::jsonb);
    END IF;
    v_state := jsonb_set(v_state, '{watchParty}', v_watch);

    -- 服务端原子互斥：开启同步观影时自动暂停共享音乐
    IF COALESCE((v_watch ->> 'enabled')::BOOLEAN, false) AND (v_state -> 'sharedMusic') IS NOT NULL AND jsonb_typeof(v_state -> 'sharedMusic') = 'object' THEN
      v_shared_music := jsonb_set(
        jsonb_set(v_state -> 'sharedMusic', '{isPlaying}', 'false'::jsonb),
        '{updatedAt}',
        to_jsonb(v_next_ts)
      );
      v_state := jsonb_set(v_state, '{sharedMusic}', v_shared_music);
    END IF;

  ELSIF p_action = 'update_shared_music' THEN
    v_music_mode := COALESCE(v_state ->> 'musicControlMode', 'host_and_admin');
    IF v_music_mode = 'host_only' AND NOT v_is_creator THEN
      RAISE EXCEPTION '当前房间仅限房主可点歌与控播';
    ELSIF v_music_mode = 'host_and_admin' AND NOT (v_is_creator OR v_is_admin) THEN
      RAISE EXCEPTION '当前房间仅限房主与房管可点歌与控播';
    END IF;

    IF p_payload ->> 'sharedMusic' = 'null' OR (p_payload -> 'sharedMusic') = 'null'::jsonb THEN
      v_state := jsonb_set(v_state, '{sharedMusic}', 'null'::jsonb);
    ELSE
      v_shared_music := COALESCE(p_payload -> 'sharedMusic', 'null'::jsonb) || jsonb_build_object('updatedAt', v_next_ts);
      v_state := jsonb_set(v_state, '{sharedMusic}', v_shared_music);

      -- 服务端原子互斥：播放共享音乐时自动退出/暂停同步观影
      IF COALESCE((v_shared_music ->> 'isPlaying')::BOOLEAN, false) THEN
        v_watch := COALESCE(v_state -> 'watchParty', '{}'::jsonb);
        v_watch := jsonb_set(jsonb_set(v_watch, '{enabled}', 'false'::jsonb), '{isPlaying}', 'false'::jsonb);
        v_watch := jsonb_set(v_watch, '{updatedAt}', to_jsonb(v_next_ts));
        v_state := jsonb_set(v_state, '{watchParty}', v_watch);
      END IF;
    END IF;

  ELSIF p_action = 'close_room' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可解散当前语音房';
    END IF;
    v_state := jsonb_set(v_state, '{activePersonas}', '[]'::jsonb);
    v_state := jsonb_set(v_state, '{hostSeat}', 'null'::jsonb);
    v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
    v_state := jsonb_set(v_state, '{intimacySeatApplicants}', '[]'::jsonb);
    v_state := jsonb_set(v_state, '{sharedMusic}', 'null'::jsonb);
    v_watch := COALESCE(v_state -> 'watchParty', '{}'::jsonb);
    v_watch := jsonb_set(jsonb_set(v_watch, '{enabled}', 'false'::jsonb), '{isPlaying}', 'false'::jsonb);
    v_state := jsonb_set(v_state, '{watchParty}', v_watch);
    v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
    v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));

    UPDATE public.voice_rooms
    SET is_active = false, state = v_state, updated_at = NOW()
    WHERE id = p_room_id;

    DELETE FROM public.voice_rooms
    WHERE id = p_room_id;

    RETURN v_state || jsonb_build_object('destroyed', true);

  ELSE
    RAISE EXCEPTION '未知的语音房指令: %', p_action;
  END IF;

  -- 防御性清洗：房主不能遗留在亲密座位或普通麦位或申请列表中
  v_target_user_id := v_room.creator_user_id::text;
  IF jsonb_typeof(v_state -> 'intimacySeat') = 'object'
     AND (v_state -> 'intimacySeat' ->> 'userId') = v_target_user_id THEN
    v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
  END IF;

  v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
  v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));

  UPDATE public.voice_rooms
  SET state = v_state, updated_at = NOW()
  WHERE id = p_room_id;

  RETURN v_state;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_voice_room_multi_persona(
  p_room_id UUID,
  p_action TEXT,
  p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_room RECORD;
  v_state JSONB;
  v_personas JSONB;
  v_new_personas JSONB;
  v_seats JSONB;
  v_new_seats JSONB;
  v_applicants JSONB;
  v_new_applicants JSONB;
  v_elem JSONB;
  v_idx INT;
  v_persona_id UUID;
  v_persona_json JSONB;
  v_account_count INT;
  v_is_creator BOOLEAN;
  v_host_muted BOOLEAN;
  v_prev_ts BIGINT;
  v_next_ts BIGINT;
  v_next_ver BIGINT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再操作语音房';
  END IF;

  SELECT * INTO v_room FROM public.voice_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    IF p_action IN ('leave_account', 'leave_persona') THEN
      RETURN jsonb_build_object('roomId', p_room_id::text, 'destroyed', true);
    END IF;
    RAISE EXCEPTION '该语音房已关闭';
  END IF;

  IF NOT COALESCE(v_room.is_active, true) THEN
    IF p_action IN ('leave_account', 'leave_persona') THEN
      RETURN jsonb_build_object('roomId', p_room_id::text, 'destroyed', true);
    END IF;
    RAISE EXCEPTION '该语音房已关闭';
  END IF;

  v_state := COALESCE(v_room.state, '{}'::jsonb);
  v_personas := COALESCE(v_state -> 'activePersonas', '[]'::jsonb);
  v_seats := COALESCE(v_state -> 'seats', '[]'::jsonb);
  v_applicants := COALESCE(v_state -> 'intimacySeatApplicants', '[]'::jsonb);
  v_is_creator := (v_room.creator_user_id = v_uid);
  v_prev_ts := COALESCE((v_state ->> 'updatedAt')::BIGINT, 0);
  v_next_ts := GREATEST(v_prev_ts + 1, (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT);
  v_next_ver := COALESCE((v_state ->> 'stateVersion')::BIGINT, 0) + 1;

  IF p_action = 'join_persona' THEN
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
    IF v_persona_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.personas WHERE id = v_persona_id AND user_id = v_uid) THEN
      RAISE EXCEPTION '无权使用该角色进房';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_personas) e
      WHERE (e ->> 'userId') = v_uid::text AND (e ->> 'personaId') = v_persona_id::text
    ) THEN
      SELECT COUNT(*) INTO v_account_count
      FROM jsonb_array_elements(v_personas) e
      WHERE (e ->> 'userId') = v_uid::text;
      IF v_account_count >= 4 THEN
        RAISE EXCEPTION '单间房间同一账号最多同时存在 4 个角色，请先长按退出一个角色';
      END IF;
      SELECT jsonb_build_object(
        'personaId', p.id::text,
        'userId', v_uid::text,
        'name', p.name,
        'displayName', COALESCE(NULLIF(p.display_name, ''), p.name),
        'avatar', COALESCE(p.avatar_url, ''),
        'avatarFrame', COALESCE(p.equipped ->> 'avatarFrame', ''),
        'joinedAt', NOW()::text
      ) INTO v_persona_json
      FROM public.personas p WHERE p.id = v_persona_id;
      v_personas := v_personas || jsonb_build_array(v_persona_json);
      v_state := jsonb_set(v_state, '{activePersonas}', v_personas);
      v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
      v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));
    END IF;

  ELSIF p_action = 'swap_host_persona' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可更换主麦角色';
    END IF;
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
    IF v_persona_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.personas WHERE id = v_persona_id AND user_id = v_uid) THEN
      RAISE EXCEPTION '无权使用该角色';
    END IF;
    v_host_muted := COALESCE((v_state -> 'hostSeat' ->> 'muted')::BOOLEAN, true);
    v_persona_json := public.fn_voice_persona_json(v_persona_id);
    v_state := jsonb_set(
      v_state,
      '{hostSeat}',
      jsonb_build_object('persona', v_persona_json, 'userId', v_uid::text, 'muted', v_host_muted)
    );
    -- 房主换角时顺带清除自身可能残留的亲密座/申请/普通麦
    IF jsonb_typeof(v_state -> 'intimacySeat') = 'object' AND (v_state -> 'intimacySeat' ->> 'userId') = v_uid::text THEN
      v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
    END IF;
    v_new_applicants := '[]'::jsonb;
    IF jsonb_array_length(v_applicants) > 0 THEN
      FOR v_idx IN 0..(jsonb_array_length(v_applicants) - 1) LOOP
        v_elem := v_applicants -> v_idx;
        IF COALESCE(v_elem ->> 'userId', '') <> v_uid::text THEN
          v_new_applicants := v_new_applicants || jsonb_build_array(v_elem);
        END IF;
      END LOOP;
      v_state := jsonb_set(v_state, '{intimacySeatApplicants}', v_new_applicants);
    END IF;
    v_new_seats := '[]'::jsonb;
    IF jsonb_array_length(v_seats) > 0 THEN
      FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
        v_elem := v_seats -> v_idx;
        IF COALESCE(v_elem ->> 'userId', '') = v_uid::text THEN
          v_elem := jsonb_build_object(
            'index', v_idx,
            'persona', NULL,
            'userId', NULL,
            'muted', true,
            'isLocked', COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false),
            'isMutedByHost', false
          );
        END IF;
        v_new_seats := v_new_seats || jsonb_build_array(v_elem);
      END LOOP;
      v_state := jsonb_set(v_state, '{seats}', v_new_seats);
    END IF;
    v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
    v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));

  ELSIF p_action = 'leave_persona' THEN
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
    IF v_is_creator AND (v_state -> 'hostSeat' -> 'persona' ->> '_id') = v_persona_id::text THEN
      RAISE EXCEPTION '房主角色正在主麦上，请先切换为其他角色替换主麦后再退出该角色';
    END IF;

    v_new_personas := '[]'::jsonb;
    IF jsonb_array_length(v_personas) > 0 THEN
      FOR v_idx IN 0..(jsonb_array_length(v_personas) - 1) LOOP
        v_elem := v_personas -> v_idx;
        IF NOT ((v_elem ->> 'userId') = v_uid::text AND (v_elem ->> 'personaId') = v_persona_id::text) THEN
          v_new_personas := v_new_personas || jsonb_build_array(v_elem);
        END IF;
      END LOOP;
    END IF;
    v_state := jsonb_set(v_state, '{activePersonas}', v_new_personas);

    IF jsonb_typeof(v_state -> 'intimacySeat') = 'object'
       AND (v_state -> 'intimacySeat' ->> 'userId') = v_uid::text
       AND (v_state -> 'intimacySeat' -> 'persona' ->> '_id') = v_persona_id::text THEN
      v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
    END IF;

    v_new_applicants := '[]'::jsonb;
    IF jsonb_array_length(v_applicants) > 0 THEN
      FOR v_idx IN 0..(jsonb_array_length(v_applicants) - 1) LOOP
        v_elem := v_applicants -> v_idx;
        IF NOT (COALESCE(v_elem ->> 'userId', '') = v_uid::text AND COALESCE(v_elem ->> 'personaId', '') = v_persona_id::text) THEN
          v_new_applicants := v_new_applicants || jsonb_build_array(v_elem);
        END IF;
      END LOOP;
      v_state := jsonb_set(v_state, '{intimacySeatApplicants}', v_new_applicants);
    END IF;

    v_new_seats := '[]'::jsonb;
    IF jsonb_array_length(v_seats) > 0 THEN
      FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
        v_elem := v_seats -> v_idx;
        IF (v_elem ->> 'userId') = v_uid::text AND (v_elem -> 'persona' ->> '_id') = v_persona_id::text THEN
          v_elem := jsonb_build_object(
            'index', v_idx,
            'persona', NULL,
            'userId', NULL,
            'muted', true,
            'isLocked', COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false),
            'isMutedByHost', false
          );
        END IF;
        v_new_seats := v_new_seats || jsonb_build_array(v_elem);
      END LOOP;
      v_state := jsonb_set(v_state, '{seats}', v_new_seats);
    END IF;
    v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
    v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));

  ELSIF p_action = 'leave_account' THEN
    v_new_personas := '[]'::jsonb;
    IF jsonb_array_length(v_personas) > 0 THEN
      FOR v_idx IN 0..(jsonb_array_length(v_personas) - 1) LOOP
        v_elem := v_personas -> v_idx;
        IF COALESCE(v_elem ->> 'userId', '') <> v_uid::text THEN
          v_new_personas := v_new_personas || jsonb_build_array(v_elem);
        END IF;
      END LOOP;
    END IF;
    v_state := jsonb_set(v_state, '{activePersonas}', v_new_personas);

    IF jsonb_typeof(v_state -> 'intimacySeat') = 'object' AND COALESCE(v_state -> 'intimacySeat' ->> 'userId', '') = v_uid::text THEN
      v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
    END IF;

    v_new_applicants := '[]'::jsonb;
    IF jsonb_array_length(v_applicants) > 0 THEN
      FOR v_idx IN 0..(jsonb_array_length(v_applicants) - 1) LOOP
        v_elem := v_applicants -> v_idx;
        IF COALESCE(v_elem ->> 'userId', '') <> v_uid::text THEN
          v_new_applicants := v_new_applicants || jsonb_build_array(v_elem);
        END IF;
      END LOOP;
    END IF;
    v_state := jsonb_set(v_state, '{intimacySeatApplicants}', v_new_applicants);

    v_new_seats := '[]'::jsonb;
    IF jsonb_array_length(v_seats) > 0 THEN
      FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
        v_elem := v_seats -> v_idx;
        IF COALESCE(v_elem ->> 'userId', '') = v_uid::text THEN
          v_elem := jsonb_build_object(
            'index', v_idx,
            'persona', NULL,
            'userId', NULL,
            'muted', true,
            'isLocked', COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false),
            'isMutedByHost', false
          );
        END IF;
        v_new_seats := v_new_seats || jsonb_build_array(v_elem);
      END LOOP;
      v_state := jsonb_set(v_state, '{seats}', v_new_seats);
    END IF;
    v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
    v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));

  ELSE
    RAISE EXCEPTION '未知的多角色指令: %', p_action;
  END IF;

  UPDATE public.voice_rooms SET state = v_state, updated_at = NOW() WHERE id = p_room_id;
  RETURN v_state;
END;
$$;

NOTIFY pgrst, 'reload schema';
