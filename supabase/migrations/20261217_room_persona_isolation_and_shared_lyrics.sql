-- ============================================================================
-- OmniGe 2026-12-17:
--   1. 支持同账号多角色分别入群（room_members 升级为 (room_id, user_id, persona_id) 唯一）
--   2. 群成员发言隔离触发器（messages 强制校验字符模式下角色必须为当前群 active 成员）
--   3. 全局共享歌词表 public.shared_lyrics（支持 track_key 唯一主键、全站复用与安全 upsert RPC）
-- ============================================================================

-- 1. 升级 room_members 唯一约束，支持同一用户在同一个群加入多个角色
DO $$
DECLARE
  v_con_name TEXT;
BEGIN
  FOR v_con_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'room_members'
      AND con.contype = 'u'
      AND (
        SELECT array_agg(att.attname::text ORDER BY att.attnum)
        FROM unnest(con.conkey) AS k(attnum)
        JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = k.attnum
      ) = ARRAY['room_id', 'user_id']
  LOOP
    EXECUTE format('ALTER TABLE public.room_members DROP CONSTRAINT IF EXISTS %I', v_con_name);
  END LOOP;
END $$;

DROP INDEX IF EXISTS public.uq_room_members_room_user_persona;
CREATE UNIQUE INDEX uq_room_members_room_user_persona
  ON public.room_members (room_id, user_id, persona_id)
  WHERE persona_id IS NOT NULL;

DROP INDEX IF EXISTS public.uq_room_members_room_user_null_persona;
CREATE UNIQUE INDEX uq_room_members_room_user_null_persona
  ON public.room_members (room_id, user_id)
  WHERE persona_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_room_members_room_user_persona_active
  ON public.room_members (room_id, user_id, persona_id)
  WHERE status = 'active';

-- 同步群成员人数时按去重 user_id 计数，避免同一用户多个角色入群导致人数虚增
CREATE OR REPLACE FUNCTION public.sync_room_member_count()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_room_id UUID := COALESCE(NEW.room_id, OLD.room_id);
BEGIN
  IF v_room_id IS NULL THEN
    RETURN NULL;
  END IF;
  UPDATE public.rooms r
  SET member_count = (
    SELECT COUNT(DISTINCT rm.user_id)::INT
    FROM public.room_members rm
    WHERE rm.room_id = v_room_id AND rm.status = 'active'
  )
  WHERE r.id = v_room_id;
  RETURN NULL;
END;
$$;

-- 强化 room_members 变更守卫：校验 persona_id 归属本人且已审核通过
CREATE OR REPLACE FUNCTION public.guard_room_member_mutations()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_manager BOOLEAN := public.is_room_manager(NEW.room_id, v_uid);
  v_is_admin BOOLEAN := public.is_app_admin(v_uid);
  v_require_approval BOOLEAN := false;
  v_persona_valid BOOLEAN := false;
BEGIN
  IF NEW.persona_id IS NOT NULL AND v_uid IS NOT NULL AND NOT v_is_admin THEN
    SELECT EXISTS (
      SELECT 1 FROM public.personas p
      WHERE p.id = NEW.persona_id
        AND p.user_id = NEW.user_id
        AND p.status = 'approved'
    )
    INTO v_persona_valid;

    IF NOT v_persona_valid THEN
      RAISE EXCEPTION '仅可使用本人名下已通过审核的角色加入群聊';
    END IF;
  END IF;

  IF v_uid IS NULL OR v_is_manager OR v_is_admin THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(r.require_approval, false)
  INTO v_require_approval
  FROM public.rooms r
  WHERE r.id = NEW.room_id;

  IF TG_OP = 'INSERT' THEN
    NEW.role := 'member';
    IF v_require_approval THEN
      NEW.status := 'pending';
    ELSIF NEW.status IS NULL OR NEW.status NOT IN ('active', 'pending') THEN
      NEW.status := 'active';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION '仅群主或群管理员可调整成员角色权限';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NOT (OLD.status = 'rejected' AND NEW.status = 'pending') THEN
        RAISE EXCEPTION '仅群主或群管理员可审批入群状态';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

-- 2. 群内发言角色隔离：严格校验该角色是否已正式加入当前群聊
CREATE OR REPLACE FUNCTION public.is_persona_active_in_room(
  p_room_id UUID,
  p_user_id UUID,
  p_persona_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_room_id IS NULL OR p_user_id IS NULL OR p_persona_id IS NULL THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.room_members rm
      JOIN public.personas p ON p.id = rm.persona_id
      WHERE rm.room_id = p_room_id
        AND rm.user_id = p_user_id
        AND rm.persona_id = p_persona_id
        AND rm.status = 'active'
        AND p.user_id = p_user_id
        AND p.status = 'approved'
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.guard_message_persona_membership()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_speak_mode TEXT := COALESCE(NEW.speak_mode, 'character');
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  -- AI 共演角色发言由 room_ai_members 控制，不走人类角色成员校验
  IF NEW.ai_persona_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_room_active_member(NEW.room_id, NEW.user_id) THEN
    RAISE EXCEPTION '您尚未正式加入该群聊，无法发送消息';
  END IF;

  IF v_speak_mode = 'character' THEN
    IF NEW.persona_id IS NULL THEN
      RAISE EXCEPTION '请先选择已正式加入当前群聊的角色再发言';
    END IF;
    IF NOT public.is_persona_active_in_room(NEW.room_id, NEW.user_id, NEW.persona_id) THEN
      RAISE EXCEPTION '该角色尚未加入当前群聊，请先申请入群后再发言';
    END IF;
  ELSIF NEW.persona_id IS NOT NULL THEN
    -- 本人模式若附带 persona_id，也必须确保归属本人且已在本群激活，防止借用未入群角色身份
    IF NOT public.is_persona_active_in_room(NEW.room_id, NEW.user_id, NEW.persona_id) THEN
      RAISE EXCEPTION '不可使用未加入当前群聊的角色发送消息';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_message_persona_membership ON public.messages;
CREATE TRIGGER trg_guard_message_persona_membership
BEFORE INSERT ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.guard_message_persona_membership();

REVOKE ALL ON FUNCTION public.is_persona_active_in_room(UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_persona_active_in_room(UUID, UUID, UUID) TO authenticated;

-- 3. 全局共享歌词表 public.shared_lyrics（查一次，全站复用）
CREATE TABLE IF NOT EXISTS public.shared_lyrics (
  track_key TEXT PRIMARY KEY,
  meta_key TEXT,
  canonical_url TEXT,
  platform TEXT NOT NULL DEFAULT 'external',
  title TEXT NOT NULL DEFAULT '',
  artist TEXT NOT NULL DEFAULT '',
  normalized_title TEXT,
  normalized_artist TEXT,
  lyrics_text TEXT NOT NULL DEFAULT '',
  synced_lyrics TEXT,
  plain_lyrics TEXT,
  matched_track_name TEXT,
  matched_artist_name TEXT,
  source TEXT NOT NULL DEFAULT 'ai' CHECK (source IN ('ai', 'ai+lrclib', 'lrclib', 'manual')),
  used_ai BOOLEAN NOT NULL DEFAULT true,
  duration_seconds INTEGER,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT shared_lyrics_track_key_len CHECK (char_length(track_key) BETWEEN 2 AND 320),
  CONSTRAINT shared_lyrics_content_nonempty CHECK (
    COALESCE(
      NULLIF(btrim(lyrics_text), ''),
      NULLIF(btrim(synced_lyrics), ''),
      NULLIF(btrim(plain_lyrics), '')
    ) IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_shared_lyrics_meta_key
  ON public.shared_lyrics (meta_key)
  WHERE meta_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_shared_lyrics_updated_at
  ON public.shared_lyrics (updated_at DESC);

-- 若此前已有 shared_music_lyrics 数据，无缝迁入 shared_lyrics
DO $$
BEGIN
  IF to_regclass('public.shared_music_lyrics') IS NOT NULL THEN
    INSERT INTO public.shared_lyrics (
      track_key,
      meta_key,
      canonical_url,
      platform,
      title,
      artist,
      normalized_title,
      normalized_artist,
      lyrics_text,
      synced_lyrics,
      plain_lyrics,
      matched_track_name,
      matched_artist_name,
      source,
      used_ai,
      duration_seconds,
      updated_by,
      created_at,
      updated_at
    )
    SELECT
      s.track_key,
      s.meta_key,
      s.canonical_url,
      s.platform,
      s.title,
      s.artist,
      s.normalized_title,
      s.normalized_artist,
      COALESCE(NULLIF(btrim(s.synced_lyrics), ''), NULLIF(btrim(s.plain_lyrics), ''), ''),
      s.synced_lyrics,
      s.plain_lyrics,
      s.matched_track_name,
      s.matched_artist_name,
      s.source,
      s.used_ai,
      s.duration_seconds,
      s.updated_by,
      s.created_at,
      s.updated_at
    FROM public.shared_music_lyrics s
    WHERE COALESCE(NULLIF(btrim(s.synced_lyrics), ''), NULLIF(btrim(s.plain_lyrics), '')) IS NOT NULL
    ON CONFLICT (track_key) DO NOTHING;
  END IF;
END $$;

ALTER TABLE public.shared_lyrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "shared_lyrics_select_policy" ON public.shared_lyrics;
CREATE POLICY "shared_lyrics_select_policy"
  ON public.shared_lyrics
  FOR SELECT
  TO authenticated, anon
  USING (true);

DROP POLICY IF EXISTS "shared_lyrics_insert_policy" ON public.shared_lyrics;
CREATE POLICY "shared_lyrics_insert_policy"
  ON public.shared_lyrics
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND COALESCE(
      NULLIF(btrim(lyrics_text), ''),
      NULLIF(btrim(synced_lyrics), ''),
      NULLIF(btrim(plain_lyrics), '')
    ) IS NOT NULL
  );

DROP POLICY IF EXISTS "shared_lyrics_update_policy" ON public.shared_lyrics;
CREATE POLICY "shared_lyrics_update_policy"
  ON public.shared_lyrics
  FOR UPDATE
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND COALESCE(
      NULLIF(btrim(lyrics_text), ''),
      NULLIF(btrim(synced_lyrics), ''),
      NULLIF(btrim(plain_lyrics), '')
    ) IS NOT NULL
  );

CREATE OR REPLACE FUNCTION public.rpc_get_shared_lyrics(
  p_track_key TEXT,
  p_meta_key TEXT DEFAULT NULL
)
RETURNS SETOF public.shared_lyrics
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT s.*
  FROM public.shared_lyrics s
  WHERE s.track_key = p_track_key
     OR (p_meta_key IS NOT NULL AND p_meta_key <> '' AND s.meta_key = p_meta_key)
  ORDER BY
    CASE WHEN s.track_key = p_track_key THEN 0 ELSE 1 END,
    s.updated_at DESC
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.rpc_upsert_shared_lyrics(
  p_track_key TEXT,
  p_meta_key TEXT DEFAULT NULL,
  p_canonical_url TEXT DEFAULT NULL,
  p_platform TEXT DEFAULT 'external',
  p_title TEXT DEFAULT '',
  p_artist TEXT DEFAULT '',
  p_normalized_title TEXT DEFAULT NULL,
  p_normalized_artist TEXT DEFAULT NULL,
  p_synced_lyrics TEXT DEFAULT NULL,
  p_plain_lyrics TEXT DEFAULT NULL,
  p_matched_track_name TEXT DEFAULT NULL,
  p_matched_artist_name TEXT DEFAULT NULL,
  p_source TEXT DEFAULT 'ai',
  p_used_ai BOOLEAN DEFAULT true,
  p_duration_seconds INTEGER DEFAULT NULL
)
RETURNS public.shared_lyrics
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean_key TEXT := left(btrim(COALESCE(p_track_key, '')), 320);
  v_clean_meta TEXT := NULLIF(left(btrim(COALESCE(p_meta_key, '')), 240), '');
  v_synced TEXT := NULLIF(btrim(COALESCE(p_synced_lyrics, '')), '');
  v_plain TEXT := NULLIF(btrim(COALESCE(p_plain_lyrics, '')), '');
  v_lyrics_text TEXT := COALESCE(v_synced, v_plain);
  v_source TEXT := CASE
    WHEN p_source IN ('ai', 'ai+lrclib', 'lrclib', 'manual') THEN p_source
    ELSE 'ai'
  END;
  v_row public.shared_lyrics;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再保存共享歌词';
  END IF;

  IF char_length(v_clean_key) < 2 THEN
    RAISE EXCEPTION '无效的歌曲标识 track_key';
  END IF;

  IF v_lyrics_text IS NULL THEN
    RAISE EXCEPTION '歌词内容不能为空';
  END IF;

  INSERT INTO public.shared_lyrics (
    track_key,
    meta_key,
    canonical_url,
    platform,
    title,
    artist,
    normalized_title,
    normalized_artist,
    lyrics_text,
    synced_lyrics,
    plain_lyrics,
    matched_track_name,
    matched_artist_name,
    source,
    used_ai,
    duration_seconds,
    updated_by,
    updated_at
  )
  VALUES (
    v_clean_key,
    v_clean_meta,
    NULLIF(btrim(COALESCE(p_canonical_url, '')), ''),
    COALESCE(NULLIF(btrim(COALESCE(p_platform, '')), ''), 'external'),
    COALESCE(btrim(p_title), ''),
    COALESCE(btrim(p_artist), ''),
    NULLIF(btrim(COALESCE(p_normalized_title, '')), ''),
    NULLIF(btrim(COALESCE(p_normalized_artist, '')), ''),
    v_lyrics_text,
    v_synced,
    v_plain,
    NULLIF(btrim(COALESCE(p_matched_track_name, '')), ''),
    NULLIF(btrim(COALESCE(p_matched_artist_name, '')), ''),
    v_source,
    COALESCE(p_used_ai, true),
    CASE WHEN p_duration_seconds IS NOT NULL AND p_duration_seconds > 0 THEN p_duration_seconds ELSE NULL END,
    v_uid,
    NOW()
  )
  ON CONFLICT (track_key) DO UPDATE SET
    meta_key = COALESCE(EXCLUDED.meta_key, public.shared_lyrics.meta_key),
    canonical_url = COALESCE(EXCLUDED.canonical_url, public.shared_lyrics.canonical_url),
    platform = COALESCE(NULLIF(EXCLUDED.platform, ''), public.shared_lyrics.platform),
    title = CASE WHEN EXCLUDED.title <> '' THEN EXCLUDED.title ELSE public.shared_lyrics.title END,
    artist = CASE WHEN EXCLUDED.artist <> '' THEN EXCLUDED.artist ELSE public.shared_lyrics.artist END,
    normalized_title = COALESCE(EXCLUDED.normalized_title, public.shared_lyrics.normalized_title),
    normalized_artist = COALESCE(EXCLUDED.normalized_artist, public.shared_lyrics.normalized_artist),
    lyrics_text = EXCLUDED.lyrics_text,
    synced_lyrics = EXCLUDED.synced_lyrics,
    plain_lyrics = EXCLUDED.plain_lyrics,
    matched_track_name = COALESCE(EXCLUDED.matched_track_name, public.shared_lyrics.matched_track_name),
    matched_artist_name = COALESCE(EXCLUDED.matched_artist_name, public.shared_lyrics.matched_artist_name),
    source = EXCLUDED.source,
    used_ai = EXCLUDED.used_ai,
    duration_seconds = COALESCE(EXCLUDED.duration_seconds, public.shared_lyrics.duration_seconds),
    updated_by = v_uid,
    updated_at = NOW()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

GRANT SELECT ON public.shared_lyrics TO authenticated, anon;
GRANT INSERT, UPDATE ON public.shared_lyrics TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_get_shared_lyrics(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_shared_lyrics(TEXT, TEXT) TO authenticated, anon;

REVOKE ALL ON FUNCTION public.rpc_upsert_shared_lyrics(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, INTEGER
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_upsert_shared_lyrics(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, INTEGER
) TO authenticated;
