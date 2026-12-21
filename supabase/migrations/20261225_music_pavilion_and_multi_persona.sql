-- 20261225_music_pavilion_and_multi_persona.sql
-- 1. 新增「乐音阁」纯听歌聊天房间体系（music_pavilion_rooms / music_pavilion_messages / music_pavilion_playlists）
-- 2. 私有待播列表严格 RLS 隔离（auth.uid() = user_id）
-- 3. 升级 rpc_voice_room_action：支持多角色共在（单房单账号 <= 4 个）、切角不顶麦不静音、房主换角原地更新不下座

-- ============================================================
-- A. 乐音阁房间表
-- ============================================================
CREATE TABLE IF NOT EXISTS public.music_pavilion_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 40),
  description TEXT NOT NULL DEFAULT '',
  creator_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  creator_persona_id UUID NULL REFERENCES public.personas(id) ON DELETE SET NULL,
  is_public BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true,
  state JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.music_pavilion_rooms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "music_pavilion_rooms_select" ON public.music_pavilion_rooms;
CREATE POLICY "music_pavilion_rooms_select"
  ON public.music_pavilion_rooms
  FOR SELECT
  TO authenticated
  USING (is_active = true AND (is_public = true OR creator_user_id = auth.uid()));

DROP POLICY IF EXISTS "music_pavilion_rooms_insert" ON public.music_pavilion_rooms;
CREATE POLICY "music_pavilion_rooms_insert"
  ON public.music_pavilion_rooms
  FOR INSERT
  TO authenticated
  WITH CHECK (creator_user_id = auth.uid());

DROP POLICY IF EXISTS "music_pavilion_rooms_delete" ON public.music_pavilion_rooms;
CREATE POLICY "music_pavilion_rooms_delete"
  ON public.music_pavilion_rooms
  FOR DELETE
  TO authenticated
  USING (creator_user_id = auth.uid());

-- ============================================================
-- B. 乐音阁聊天消息表（支持 text / system / music_card）
-- ============================================================
CREATE TABLE IF NOT EXISTS public.music_pavilion_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.music_pavilion_rooms(id) ON DELETE CASCADE,
  user_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  persona_id UUID NULL REFERENCES public.personas(id) ON DELETE SET NULL,
  sender_name TEXT NOT NULL DEFAULT '旅人',
  sender_avatar TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  msg_type TEXT NOT NULL DEFAULT 'text' CHECK (msg_type IN ('text', 'system', 'music_card')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_music_pavilion_messages_room_created
  ON public.music_pavilion_messages (room_id, created_at DESC);

ALTER TABLE public.music_pavilion_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "music_pavilion_messages_select" ON public.music_pavilion_messages;
CREATE POLICY "music_pavilion_messages_select"
  ON public.music_pavilion_messages
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.music_pavilion_rooms r
      WHERE r.id = room_id
        AND r.is_active = true
        AND (r.is_public = true OR r.creator_user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "music_pavilion_messages_insert" ON public.music_pavilion_messages;
CREATE POLICY "music_pavilion_messages_insert"
  ON public.music_pavilion_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.music_pavilion_rooms r
      WHERE r.id = room_id AND r.is_active = true
    )
  );

-- ============================================================
-- C. 账号级私有待播列表（严格 RLS：仅本人可读写删）
-- ============================================================
CREATE TABLE IF NOT EXISTS public.music_pavilion_playlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 60),
  tracks JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_music_pavilion_playlists_user
  ON public.music_pavilion_playlists (user_id, updated_at DESC);

ALTER TABLE public.music_pavilion_playlists ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "music_pavilion_playlists_owner_all" ON public.music_pavilion_playlists;
CREATE POLICY "music_pavilion_playlists_owner_all"
  ON public.music_pavilion_playlists
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ============================================================
-- D. 辅助函数：默认乐音阁状态
-- ============================================================
CREATE OR REPLACE FUNCTION public.fn_default_music_pavilion_state(
  p_room_id UUID,
  p_creator_user_id UUID
)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'roomId', p_room_id::text,
    'creatorId', p_creator_user_id::text,
    'admins', '[]'::jsonb,
    'musicControlMode', 'host_and_admin',
    'volumeControlMode', 'host_and_admin',
    'unifiedVolume', 0.45,
    'loopMode', 'list',
    'currentIndex', -1,
    'isPlaying', false,
    'baseTime', 0,
    'updatedAt', (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
    'queue', '[]'::jsonb,
    'activePersonas', '[]'::jsonb
  );
$$;

-- ============================================================
-- E. 乐音阁权威状态 RPC
-- ============================================================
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
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再进入乐音阁';
  END IF;

  SELECT * INTO v_room
  FROM public.music_pavilion_rooms
  WHERE id = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    IF p_action = 'close_room' THEN
      RETURN jsonb_build_object('roomId', p_room_id::text, 'destroyed', true);
    END IF;
    RAISE EXCEPTION '乐音阁房间不存在';
  END IF;

  IF NOT COALESCE(v_room.is_active, true) AND p_action NOT IN ('init_state', 'close_room') THEN
    RAISE EXCEPTION '该乐音阁房间已关闭';
  END IF;

  v_state := COALESCE(v_room.state, '{}'::jsonb);
  IF NOT (v_state ? 'queue') OR jsonb_typeof(v_state -> 'queue') <> 'array' THEN
    v_state := public.fn_default_music_pavilion_state(v_room.id, v_room.creator_user_id) || v_state;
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
    IF v_room.state IS NULL OR v_room.state = '{}'::jsonb OR NOT (v_room.state ? 'unifiedVolume') THEN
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
    END IF;

  ELSIF p_action = 'leave_persona' THEN
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
    v_new_personas := '[]'::jsonb;
    FOR v_idx IN 0..(jsonb_array_length(v_personas) - 1) LOOP
      v_elem := v_personas -> v_idx;
      IF NOT ((v_elem ->> 'userId') = v_uid::text AND (v_elem ->> 'personaId') = v_persona_id::text) THEN
        v_new_personas := v_new_personas || jsonb_build_array(v_elem);
      END IF;
    END LOOP;
    v_state := jsonb_set(v_state, '{activePersonas}', v_new_personas);

  ELSIF p_action = 'leave_account' THEN
    v_new_personas := '[]'::jsonb;
    FOR v_idx IN 0..(jsonb_array_length(v_personas) - 1) LOOP
      v_elem := v_personas -> v_idx;
      IF (v_elem ->> 'userId') <> v_uid::text THEN
        v_new_personas := v_new_personas || jsonb_build_array(v_elem);
      END IF;
    END LOOP;
    v_state := jsonb_set(v_state, '{activePersonas}', v_new_personas);

  ELSIF p_action = 'set_music_control_mode' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可修改点歌权限';
    END IF;
    v_mode := COALESCE(p_payload ->> 'musicControlMode', 'host_and_admin');
    IF v_mode NOT IN ('host_only', 'host_and_admin', 'everyone') THEN
      RAISE EXCEPTION '无效的点歌权限档位';
    END IF;
    v_state := jsonb_set(v_state, '{musicControlMode}', to_jsonb(v_mode));

  ELSIF p_action = 'set_volume_control_mode' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可修改统一音量调整权限';
    END IF;
    v_mode := COALESCE(p_payload ->> 'volumeControlMode', 'host_and_admin');
    IF v_mode NOT IN ('host_only', 'host_and_admin', 'everyone') THEN
      RAISE EXCEPTION '无效的音量权限档位';
    END IF;
    v_state := jsonb_set(v_state, '{volumeControlMode}', to_jsonb(v_mode));

  ELSIF p_action = 'set_unified_volume' THEN
    v_mode := COALESCE(v_state ->> 'volumeControlMode', 'host_and_admin');
    IF v_mode = 'host_only' AND NOT v_is_creator THEN
      RAISE EXCEPTION '当前房间仅限房主调整统一音量';
    ELSIF v_mode = 'host_and_admin' AND NOT (v_is_creator OR v_is_admin) THEN
      RAISE EXCEPTION '当前房间仅限房主与房管调整统一音量';
    END IF;
    v_vol := GREATEST(0, LEAST(1, COALESCE((p_payload ->> 'unifiedVolume')::NUMERIC, 0.45)));
    v_state := jsonb_set(v_state, '{unifiedVolume}', to_jsonb(round(v_vol, 2)));
    v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb((EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT));

  ELSIF p_action IN ('set_loop_mode', 'update_playback', 'queue_add', 'queue_remove', 'queue_reorder', 'queue_play_index', 'load_playlist') THEN
    v_mode := COALESCE(v_state ->> 'musicControlMode', 'host_and_admin');
    IF v_mode = 'host_only' AND NOT v_is_creator THEN
      RAISE EXCEPTION '当前房间仅限房主点歌与控播';
    ELSIF v_mode = 'host_and_admin' AND NOT (v_is_creator OR v_is_admin) THEN
      RAISE EXCEPTION '当前房间仅限房主与房管点歌与控播';
    END IF;

    IF p_action = 'set_loop_mode' THEN
      v_loop := CASE WHEN p_payload ->> 'loopMode' = 'single' THEN 'single' ELSE 'list' END;
      v_state := jsonb_set(v_state, '{loopMode}', to_jsonb(v_loop));
      v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb((EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT));

    ELSIF p_action = 'update_playback' THEN
      IF p_payload ? 'isPlaying' THEN
        v_state := jsonb_set(v_state, '{isPlaying}', p_payload -> 'isPlaying');
      END IF;
      IF p_payload ? 'baseTime' THEN
        v_state := jsonb_set(v_state, '{baseTime}', to_jsonb(GREATEST(0, COALESCE((p_payload ->> 'baseTime')::NUMERIC, 0))));
      END IF;
      IF p_payload ? 'currentIndex' THEN
        v_state := jsonb_set(v_state, '{currentIndex}', p_payload -> 'currentIndex');
      END IF;
      v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb((EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT));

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
      END IF;
      v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb((EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT));

    ELSIF p_action = 'queue_remove' THEN
      v_target_idx := COALESCE((p_payload ->> 'index')::INT, -1);
      v_new_queue := '[]'::jsonb;
      FOR v_idx IN 0..(jsonb_array_length(v_queue) - 1) LOOP
        IF v_idx <> v_target_idx THEN
          v_new_queue := v_new_queue || jsonb_build_array(v_queue -> v_idx);
        END IF;
      END LOOP;
      v_state := jsonb_set(v_state, '{queue}', v_new_queue);
      IF jsonb_array_length(v_new_queue) = 0 THEN
        v_state := jsonb_set(v_state, '{currentIndex}', '-1'::jsonb);
        v_state := jsonb_set(v_state, '{isPlaying}', 'false'::jsonb);
        v_state := jsonb_set(v_state, '{baseTime}', '0'::jsonb);
      ELSIF COALESCE((v_state ->> 'currentIndex')::INT, -1) >= jsonb_array_length(v_new_queue) THEN
        v_state := jsonb_set(v_state, '{currentIndex}', to_jsonb(jsonb_array_length(v_new_queue) - 1));
      END IF;
      v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb((EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT));

    ELSIF p_action = 'queue_reorder' THEN
      v_from_idx := COALESCE((p_payload ->> 'fromIndex')::INT, -1);
      v_to_idx := COALESCE((p_payload ->> 'toIndex')::INT, -1);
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
        v_state := jsonb_set(v_state, '{queue}', v_queue);
        v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb((EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT));
      END IF;

    ELSIF p_action = 'queue_play_index' THEN
      v_target_idx := COALESCE((p_payload ->> 'index')::INT, -1);
      IF v_target_idx >= 0 AND v_target_idx < jsonb_array_length(v_queue) THEN
        v_state := jsonb_set(v_state, '{currentIndex}', to_jsonb(v_target_idx));
        v_state := jsonb_set(v_state, '{baseTime}', '0'::jsonb);
        v_state := jsonb_set(v_state, '{isPlaying}', 'true'::jsonb);
        v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb((EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT));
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
          v_state := jsonb_set(v_state, '{isPlaying}', 'false'::jsonb);
        END IF;
        v_state := jsonb_set(v_state, '{updatedAt}', to_jsonb((EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT));
      END IF;
    END IF;

  ELSIF p_action = 'toggle_admin' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可任命或撤销房管';
    END IF;
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
    v_add := COALESCE((p_payload ->> 'add')::BOOLEAN, true);
    IF v_add THEN
      IF NOT (v_admins ? v_persona_id::text) AND jsonb_array_length(v_admins) < 5 THEN
        v_admins := v_admins || jsonb_build_array(v_persona_id::text);
      END IF;
    ELSE
      v_new_queue := '[]'::jsonb;
      FOR v_idx IN 0..(jsonb_array_length(v_admins) - 1) LOOP
        IF (v_admins ->> v_idx) <> v_persona_id::text THEN
          v_new_queue := v_new_queue || jsonb_build_array(v_admins -> v_idx);
        END IF;
      END LOOP;
      v_admins := v_new_queue;
    END IF;
    v_state := jsonb_set(v_state, '{admins}', v_admins);

  ELSIF p_action = 'close_room' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可解散乐音阁房间';
    END IF;
    v_state := jsonb_set(v_state, '{isPlaying}', 'false'::jsonb);
    v_state := jsonb_set(v_state, '{queue}', '[]'::jsonb);
    v_state := jsonb_set(v_state, '{currentIndex}', '-1'::jsonb);
    v_state := jsonb_set(v_state, '{activePersonas}', '[]'::jsonb);
    UPDATE public.music_pavilion_rooms SET is_active = false, state = v_state, updated_at = NOW() WHERE id = p_room_id;
    DELETE FROM public.music_pavilion_rooms WHERE id = p_room_id;
    RETURN v_state || jsonb_build_object('destroyed', true);

  ELSE
    RAISE EXCEPTION '未知的乐音阁指令: %', p_action;
  END IF;

  UPDATE public.music_pavilion_rooms SET state = v_state, updated_at = NOW() WHERE id = p_room_id;
  RETURN v_state;
END;
$$;

-- ============================================================
-- F. 升级星海语音房 RPC：追加 join_persona / leave_persona / swap_host_persona
-- （不破坏既有 seat_sit / seat_leave / music / watchParty 逻辑）
-- ============================================================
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
  v_elem JSONB;
  v_idx INT;
  v_persona_id UUID;
  v_persona_json JSONB;
  v_account_count INT;
  v_is_creator BOOLEAN;
  v_host_muted BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再操作语音房';
  END IF;

  SELECT * INTO v_room FROM public.voice_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND OR NOT COALESCE(v_room.is_active, true) THEN
    RAISE EXCEPTION '该语音房已关闭';
  END IF;

  v_state := COALESCE(v_room.state, '{}'::jsonb);
  v_personas := COALESCE(v_state -> 'activePersonas', '[]'::jsonb);
  v_seats := COALESCE(v_state -> 'seats', '[]'::jsonb);
  v_is_creator := (v_room.creator_user_id = v_uid);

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

  ELSIF p_action = 'leave_persona' THEN
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
    IF v_is_creator AND (v_state -> 'hostSeat' -> 'persona' ->> '_id') = v_persona_id::text THEN
      RAISE EXCEPTION '房主角色正在主麦上，请先切换为其他角色替换主麦后再退出该角色';
    END IF;

    -- 移除该角色在 activePersonas 中的记录
    v_new_personas := '[]'::jsonb;
    FOR v_idx IN 0..(jsonb_array_length(v_personas) - 1) LOOP
      v_elem := v_personas -> v_idx;
      IF NOT ((v_elem ->> 'userId') = v_uid::text AND (v_elem ->> 'personaId') = v_persona_id::text) THEN
        v_new_personas := v_new_personas || jsonb_build_array(v_elem);
      END IF;
    END LOOP;
    v_state := jsonb_set(v_state, '{activePersonas}', v_new_personas);

    -- 若该角色正在普通麦或亲密麦，仅释放该角色麦位，保留账号其他角色
    IF (v_state -> 'intimacySeat' ->> 'userId') = v_uid::text AND (v_state -> 'intimacySeat' -> 'persona' ->> '_id') = v_persona_id::text THEN
      v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
    END IF;

    v_new_seats := '[]'::jsonb;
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

  ELSE
    RAISE EXCEPTION '未知的多角色指令: %', p_action;
  END IF;

  UPDATE public.voice_rooms SET state = v_state, updated_at = NOW() WHERE id = p_room_id;
  RETURN v_state;
END;
$$;

-- Realtime 发布订阅
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.music_pavilion_rooms;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.music_pavilion_messages;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
