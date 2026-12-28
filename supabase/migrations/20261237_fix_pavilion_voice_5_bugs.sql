-- 20261237_fix_pavilion_voice_5_bugs.sql
-- 修复乐音阁与星海语音房 5 个核心问题：
-- 1. 分离 stateVersion / updatedAt（房间成员/音量/权限变更）与 playbackUpdatedAt（曲目播放进度变更），
--    防止成员进房（join_persona）、离房（leave_persona/leave_account）、调整统一音量（set_unified_volume）等操作重置 updatedAt 导致全房歌曲重播或进度倒退。
-- 2. close_room 时同步清空 activePersonas 与 isPlaying，避免大厅与残余状态读到幽灵在房角色。
-- 3. 星海语音房 rpc_voice_room_multi_persona 同步维护单调递增 stateVersion，并确保 leave_account 彻底清除账号角色与麦位。

CREATE OR REPLACE FUNCTION public.rpc_music_pavilion_action(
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
  v_admins JSONB;
  v_queue JSONB;
  v_new_queue JSONB;
  v_personas JSONB;
  v_new_personas JSONB;
  v_elem JSONB;
  v_idx INT;
  v_from_idx INT;
  v_to_idx INT;
  v_target_idx INT;
  v_persona_id UUID;
  v_persona_json JSONB;
  v_account_count INT;
  v_is_creator BOOLEAN := false;
  v_is_admin BOOLEAN := false;
  v_mode TEXT;
  v_vol NUMERIC;
  v_loop TEXT;
  v_track JSONB;
  v_add BOOLEAN;
  v_prev_ts BIGINT;
  v_next_ts BIGINT;
  v_prev_ver BIGINT;
  v_next_ver BIGINT;
  v_playback_ts BIGINT;
  v_is_pure_seek BOOLEAN := false;
  v_cur_index INT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再进入乐音阁';
  END IF;

  SELECT * INTO v_room
  FROM public.music_pavilion_rooms
  WHERE id = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    IF p_action IN ('close_room', 'leave_account', 'leave_persona') THEN
      RETURN jsonb_build_object('roomId', p_room_id::text, 'destroyed', true);
    END IF;
    RAISE EXCEPTION '乐音阁房间不存在';
  END IF;

  IF NOT COALESCE(v_room.is_active, true) AND p_action NOT IN ('init_state', 'close_room', 'leave_account', 'leave_persona') THEN
    RAISE EXCEPTION '该乐音阁房间已关闭';
  END IF;

  IF NOT COALESCE(v_room.is_active, true) AND p_action IN ('leave_account', 'leave_persona') THEN
    RETURN jsonb_build_object('roomId', p_room_id::text, 'destroyed', true);
  END IF;

  v_state := COALESCE(v_room.state, '{}'::jsonb);
  IF NOT (v_state ? 'queue') OR jsonb_typeof(v_state -> 'queue') <> 'array' THEN
    v_state := public.fn_default_music_pavilion_state(v_room.id, v_room.creator_user_id) || v_state;
  END IF;
  IF NOT (v_state ? 'progressControlMode') THEN
    v_state := jsonb_set(v_state, '{progressControlMode}', '"host_and_admin"'::jsonb);
  END IF;

  v_prev_ts := COALESCE((v_state ->> 'updatedAt')::BIGINT, 0);
  v_next_ts := GREATEST(v_prev_ts + 1, (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT);
  v_prev_ver := COALESCE((v_state ->> 'stateVersion')::BIGINT, 0);
  v_next_ver := v_prev_ver + 1;
  v_playback_ts := COALESCE(
    NULLIF((v_state ->> 'playbackUpdatedAt')::BIGINT, 0),
    NULLIF(v_prev_ts, 0),
    v_next_ts
  );

  IF NOT (v_state ? 'playbackUpdatedAt') THEN
    v_state := jsonb_set(v_state, '{playbackUpdatedAt}', to_jsonb(v_playback_ts));
  END IF;

  v_admins := COALESCE(v_state -> 'admins', '[]'::jsonb);
  v_queue := COALESCE(v_state -> 'queue', '[]'::jsonb);
  v_personas := COALESCE(v_state -> 'activePersonas', '[]'::jsonb);
  v_is_creator := (v_room.creator_user_id = v_uid);

  SELECT EXISTS (
    SELECT 1 FROM public.personas p
    WHERE p.user_id = v_uid AND v_admins ? p.id::text
  ) INTO v_is_admin;

  IF p_action = 'init_state' THEN
    IF v_room.state IS NULL OR v_room.state = '{}'::jsonb
       OR NOT (v_room.state ? 'unifiedVolume')
       OR NOT (v_room.state ? 'progressControlMode')
       OR NOT (v_room.state ? 'playbackUpdatedAt')
       OR NOT (v_room.state ? 'stateVersion') THEN
      IF NOT (v_state ? 'stateVersion') THEN
        v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(GREATEST(1, v_prev_ver)));
      END IF;
      UPDATE public.music_pavilion_rooms SET state = v_state, updated_at = NOW() WHERE id = p_room_id;
    END IF;
    RETURN v_state;

  ELSIF p_action = 'join_persona' THEN
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
    IF v_persona_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.personas WHERE id = v_persona_id AND user_id = v_uid) THEN
      RAISE EXCEPTION '无权使用该角色进入乐音阁';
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
      FROM public.personas p
      WHERE p.id = v_persona_id;

      v_personas := v_personas || jsonb_build_array(v_persona_json);
      v_state := jsonb_set(v_state, '{activePersonas}', v_personas);
      v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
      v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));
      -- 注意：刻意不改 playbackUpdatedAt 与 baseTime，防止成员进房触发在播歌曲重播或倒退
    END IF;

  ELSIF p_action = 'leave_persona' THEN
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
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
    v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
    v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));

  ELSIF p_action = 'set_music_control_mode' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可修改点歌权限';
    END IF;
    v_mode := COALESCE(p_payload ->> 'musicControlMode', 'host_and_admin');
    IF v_mode NOT IN ('host_only', 'host_and_admin', 'everyone') THEN
      RAISE EXCEPTION '无效的点歌权限档位';
    END IF;
    v_state := jsonb_set(v_state, '{musicControlMode}', to_jsonb(v_mode));
    v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
    v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));

  ELSIF p_action = 'set_volume_control_mode' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可修改统一音量调整权限';
    END IF;
    v_mode := COALESCE(p_payload ->> 'volumeControlMode', 'host_and_admin');
    IF v_mode NOT IN ('host_only', 'host_and_admin', 'everyone') THEN
      RAISE EXCEPTION '无效的音量权限档位';
    END IF;
    v_state := jsonb_set(v_state, '{volumeControlMode}', to_jsonb(v_mode));
    v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
    v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));

  ELSIF p_action = 'set_progress_control_mode' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可修改进度条调整权限';
    END IF;
    v_mode := COALESCE(p_payload ->> 'progressControlMode', 'host_and_admin');
    IF v_mode NOT IN ('host_only', 'host_and_admin', 'everyone') THEN
      RAISE EXCEPTION '无效的进度条权限档位';
    END IF;
    v_state := jsonb_set(v_state, '{progressControlMode}', to_jsonb(v_mode));
    v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
    v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));

  ELSIF p_action = 'set_unified_volume' THEN
    v_mode := COALESCE(v_state ->> 'volumeControlMode', 'host_and_admin');
    IF v_mode = 'host_only' AND NOT v_is_creator THEN
      RAISE EXCEPTION '当前房间仅限房主调整统一音量';
    ELSIF v_mode = 'host_and_admin' AND NOT (v_is_creator OR v_is_admin) THEN
      RAISE EXCEPTION '当前房间仅限房主与房管调整统一音量';
    END IF;
    v_vol := GREATEST(0, LEAST(1, COALESCE((p_payload ->> 'unifiedVolume')::NUMERIC, 0.45)));
    v_state := jsonb_set(v_state, '{unifiedVolume}', to_jsonb(round(v_vol, 2)));
    v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
    v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));
    -- 注意：刻意不改 playbackUpdatedAt 与 baseTime，防止调音量导致歌曲进度倒退

  ELSIF p_action = 'seek_playback' THEN
    v_mode := COALESCE(v_state ->> 'progressControlMode', 'host_and_admin');
    IF v_mode = 'host_only' AND NOT v_is_creator THEN
      RAISE EXCEPTION '当前房间仅限房主拖动进度条';
    ELSIF v_mode = 'host_and_admin' AND NOT (v_is_creator OR v_is_admin) THEN
      RAISE EXCEPTION '当前房间仅限房主与房管拖动进度条';
    END IF;
    IF p_payload ? 'baseTime' THEN
      v_state := jsonb_set(v_state, '{baseTime}', to_jsonb(round(GREATEST(0, COALESCE((p_payload ->> 'baseTime')::NUMERIC, 0)), 2)));
      v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
      v_state := jsonb_set(v_state, '{playbackUpdatedAt}', to_jsonb(v_next_ts));
      v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));
    END IF;

  ELSIF p_action IN ('set_loop_mode', 'update_playback', 'queue_add', 'queue_remove', 'queue_reorder', 'queue_play_index', 'load_playlist') THEN
    v_is_pure_seek := (
      p_action = 'update_playback'
      AND (p_payload ? 'baseTime')
      AND NOT (p_payload ? 'isPlaying')
      AND NOT (p_payload ? 'currentIndex')
    );

    IF v_is_pure_seek THEN
      v_mode := COALESCE(v_state ->> 'progressControlMode', 'host_and_admin');
      IF v_mode = 'host_only' AND NOT v_is_creator THEN
        RAISE EXCEPTION '当前房间仅限房主拖动进度条';
      ELSIF v_mode = 'host_and_admin' AND NOT (v_is_creator OR v_is_admin) THEN
        RAISE EXCEPTION '当前房间仅限房主与房管拖动进度条';
      END IF;
    ELSE
      v_mode := COALESCE(v_state ->> 'musicControlMode', 'host_and_admin');
      IF v_mode = 'host_only' AND NOT v_is_creator THEN
        RAISE EXCEPTION '当前房间仅限房主点歌与控播';
      ELSIF v_mode = 'host_and_admin' AND NOT (v_is_creator OR v_is_admin) THEN
        RAISE EXCEPTION '当前房间仅限房主与房管点歌与控播';
      END IF;
    END IF;

    IF p_action = 'set_loop_mode' THEN
      v_loop := CASE WHEN p_payload ->> 'loopMode' = 'single' THEN 'single' ELSE 'list' END;
      v_state := jsonb_set(v_state, '{loopMode}', to_jsonb(v_loop));
      v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
      v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));

    ELSIF p_action = 'update_playback' THEN
      IF p_payload ? 'isPlaying' THEN
        v_state := jsonb_set(v_state, '{isPlaying}', p_payload -> 'isPlaying');
      END IF;
      IF p_payload ? 'baseTime' THEN
        v_state := jsonb_set(v_state, '{baseTime}', to_jsonb(round(GREATEST(0, COALESCE((p_payload ->> 'baseTime')::NUMERIC, 0)), 2)));
      END IF;
      IF p_payload ? 'currentIndex' THEN
        v_state := jsonb_set(v_state, '{currentIndex}', p_payload -> 'currentIndex');
      END IF;
      v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
      v_state := jsonb_set(v_state, '{playbackUpdatedAt}', to_jsonb(v_next_ts));
      v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));

    ELSIF p_action = 'queue_add' THEN
      v_track := p_payload -> 'track';
      IF v_track IS NULL OR jsonb_typeof(v_track) <> 'object' THEN
        RAISE EXCEPTION '曲目信息无效';
      END IF;
      v_queue := v_queue || jsonb_build_array(v_track);
      v_state := jsonb_set(v_state, '{queue}', v_queue);
      IF COALESCE((v_state ->> 'currentIndex')::INT, -1) < 0 OR COALESCE((p_payload ->> 'playNow')::BOOLEAN, false) THEN
        v_state := jsonb_set(v_state, '{currentIndex}', to_jsonb(jsonb_array_length(v_queue) - 1));
        v_state := jsonb_set(v_state, '{baseTime}', '0'::jsonb);
        IF COALESCE((p_payload ->> 'playNow')::BOOLEAN, false) THEN
          v_state := jsonb_set(v_state, '{isPlaying}', 'true'::jsonb);
        END IF;
        v_state := jsonb_set(v_state, '{playbackUpdatedAt}', to_jsonb(v_next_ts));
      END IF;
      v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
      v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));

    ELSIF p_action = 'queue_remove' THEN
      v_target_idx := COALESCE((p_payload ->> 'index')::INT, -1);
      v_cur_index := COALESCE((v_state ->> 'currentIndex')::INT, -1);
      v_new_queue := '[]'::jsonb;
      IF jsonb_array_length(v_queue) > 0 THEN
        FOR v_idx IN 0..(jsonb_array_length(v_queue) - 1) LOOP
          IF v_idx <> v_target_idx THEN
            v_new_queue := v_new_queue || jsonb_build_array(v_queue -> v_idx);
          END IF;
        END LOOP;
      END IF;
      v_state := jsonb_set(v_state, '{queue}', v_new_queue);
      IF jsonb_array_length(v_new_queue) = 0 THEN
        v_state := jsonb_set(v_state, '{currentIndex}', '-1'::jsonb);
        v_state := jsonb_set(v_state, '{isPlaying}', 'false'::jsonb);
        v_state := jsonb_set(v_state, '{baseTime}', '0'::jsonb);
        v_state := jsonb_set(v_state, '{playbackUpdatedAt}', to_jsonb(v_next_ts));
      ELSIF v_target_idx = v_cur_index THEN
        IF v_cur_index >= jsonb_array_length(v_new_queue) THEN
          v_state := jsonb_set(v_state, '{currentIndex}', to_jsonb(jsonb_array_length(v_new_queue) - 1));
        END IF;
        v_state := jsonb_set(v_state, '{baseTime}', '0'::jsonb);
        v_state := jsonb_set(v_state, '{playbackUpdatedAt}', to_jsonb(v_next_ts));
      ELSIF v_target_idx >= 0 AND v_target_idx < v_cur_index THEN
        v_state := jsonb_set(v_state, '{currentIndex}', to_jsonb(GREATEST(0, v_cur_index - 1)));
      ELSIF v_cur_index >= jsonb_array_length(v_new_queue) THEN
        v_state := jsonb_set(v_state, '{currentIndex}', to_jsonb(jsonb_array_length(v_new_queue) - 1));
        v_state := jsonb_set(v_state, '{playbackUpdatedAt}', to_jsonb(v_next_ts));
      END IF;
      v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
      v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));

    ELSIF p_action = 'queue_reorder' THEN
      v_from_idx := COALESCE((p_payload ->> 'fromIndex')::INT, -1);
      v_to_idx := COALESCE((p_payload ->> 'toIndex')::INT, -1);
      v_cur_index := COALESCE((v_state ->> 'currentIndex')::INT, -1);
      IF v_from_idx >= 0 AND v_to_idx >= 0 AND v_from_idx < jsonb_array_length(v_queue) AND v_to_idx < jsonb_array_length(v_queue) AND v_from_idx <> v_to_idx THEN
        v_track := v_queue -> v_from_idx;
        v_new_queue := '[]'::jsonb;
        FOR v_idx IN 0..(jsonb_array_length(v_queue) - 1) LOOP
          IF v_idx <> v_from_idx THEN
            v_new_queue := v_new_queue || jsonb_build_array(v_queue -> v_idx);
          END IF;
        END LOOP;
        v_queue := '[]'::jsonb;
        FOR v_idx IN 0..jsonb_array_length(v_new_queue) LOOP
          IF v_idx = v_to_idx THEN
            v_queue := v_queue || jsonb_build_array(v_track);
          END IF;
          IF v_idx < jsonb_array_length(v_new_queue) THEN
            v_queue := v_queue || jsonb_build_array(v_new_queue -> v_idx);
          END IF;
        END LOOP;
        -- 调整 currentIndex 追踪同一在播曲目，避免重排队列导致在播索引错位重播
        IF v_cur_index = v_from_idx THEN
          v_state := jsonb_set(v_state, '{currentIndex}', to_jsonb(v_to_idx));
        ELSIF v_from_idx < v_cur_index AND v_to_idx >= v_cur_index THEN
          v_state := jsonb_set(v_state, '{currentIndex}', to_jsonb(v_cur_index - 1));
        ELSIF v_from_idx > v_cur_index AND v_to_idx <= v_cur_index THEN
          v_state := jsonb_set(v_state, '{currentIndex}', to_jsonb(v_cur_index + 1));
        END IF;
        v_state := jsonb_set(v_state, '{queue}', v_queue);
        v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
        v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));
      END IF;

    ELSIF p_action = 'queue_play_index' THEN
      v_target_idx := COALESCE((p_payload ->> 'index')::INT, -1);
      IF v_target_idx >= 0 AND v_target_idx < jsonb_array_length(v_queue) THEN
        v_state := jsonb_set(v_state, '{currentIndex}', to_jsonb(v_target_idx));
        v_state := jsonb_set(v_state, '{baseTime}', '0'::jsonb);
        v_state := jsonb_set(v_state, '{isPlaying}', 'true'::jsonb);
        v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
        v_state := jsonb_set(v_state, '{playbackUpdatedAt}', to_jsonb(v_next_ts));
        v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));
      END IF;

    ELSIF p_action = 'load_playlist' THEN
      IF jsonb_typeof(p_payload -> 'tracks') = 'array' THEN
        v_queue := p_payload -> 'tracks';
        v_state := jsonb_set(v_state, '{queue}', v_queue);
        IF jsonb_array_length(v_queue) > 0 THEN
          v_state := jsonb_set(v_state, '{currentIndex}', '0'::jsonb);
          v_state := jsonb_set(v_state, '{baseTime}', '0'::jsonb);
          v_state := jsonb_set(v_state, '{isPlaying}', 'true'::jsonb);
        ELSE
          v_state := jsonb_set(v_state, '{currentIndex}', '-1'::jsonb);
          v_state := jsonb_set(v_state, '{baseTime}', '0'::jsonb);
          v_state := jsonb_set(v_state, '{isPlaying}', 'false'::jsonb);
        END IF;
        v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
        v_state := jsonb_set(v_state, '{playbackUpdatedAt}', to_jsonb(v_next_ts));
        v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));
      END IF;
    END IF;

  ELSIF p_action = 'toggle_admin' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可管理房管';
    END IF;
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
    v_add := COALESCE((p_payload ->> 'add')::BOOLEAN, false);
    IF v_persona_id IS NOT NULL THEN
      IF v_add THEN
        IF NOT (v_admins ? v_persona_id::text) THEN
          v_admins := v_admins || to_jsonb(v_persona_id::text);
        END IF;
      ELSE
        SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) INTO v_admins
        FROM jsonb_array_elements_text(v_admins) x
        WHERE x <> v_persona_id::text;
      END IF;
      v_state := jsonb_set(v_state, '{admins}', v_admins);
      v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
      v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));
    END IF;

  ELSIF p_action = 'close_room' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可解散乐音阁房间';
    END IF;
    v_state := jsonb_set(v_state, '{activePersonas}', '[]'::jsonb);
    v_state := jsonb_set(v_state, '{isPlaying}', 'false'::jsonb);
    v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb(v_next_ts));
    v_state := jsonb_set(v_state, '{stateVersion}', to_jsonb(v_next_ver));
    UPDATE public.music_pavilion_rooms
    SET is_active = false, state = v_state, updated_at = NOW()
    WHERE id = p_room_id;
    RETURN jsonb_build_object('roomId', p_room_id::text, 'destroyed', true);
  ELSE
    RAISE EXCEPTION '不支持的乐音阁操作: %', p_action;
  END IF;

  UPDATE public.music_pavilion_rooms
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

    IF (v_state -> 'intimacySeat' ->> 'userId') = v_uid::text AND (v_state -> 'intimacySeat' -> 'persona' ->> '_id') = v_persona_id::text THEN
      v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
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

    IF COALESCE(v_state -> 'intimacySeat' ->> 'userId', '') = v_uid::text THEN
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
