-- ============================================================================
-- 万物阁 OmniGe 2026-12-16 共享音乐歌词缓存表与 RPC
-- 目标：
--   1. 为每首音乐的规范化唯一标识（清理后的链接/ID 或标准化歌名+歌手）提供云端共享歌词持久化
--   2. 同一首歌/链接只需 AI 查找一次并写入共享存储，所有用户与设备直接复用，不再重复调用 AI
--   3. 支持“重新让 AI 找”手动刷新覆盖，带长度校验与封禁/冻结防刷保护
-- 可安全重复执行（幂等）
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.shared_music_lyrics (
  track_key TEXT PRIMARY KEY,
  meta_key TEXT,
  canonical_url TEXT,
  platform TEXT NOT NULL DEFAULT 'external',
  title TEXT NOT NULL DEFAULT '',
  artist TEXT NOT NULL DEFAULT '',
  normalized_title TEXT,
  normalized_artist TEXT,
  synced_lyrics TEXT,
  plain_lyrics TEXT,
  matched_track_name TEXT,
  matched_artist_name TEXT,
  source TEXT NOT NULL DEFAULT 'ai',
  used_ai BOOLEAN NOT NULL DEFAULT true,
  duration_seconds NUMERIC,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT shared_music_lyrics_track_key_len CHECK (char_length(track_key) BETWEEN 2 AND 320),
  CONSTRAINT shared_music_lyrics_content_nonempty CHECK (
    NULLIF(TRIM(COALESCE(synced_lyrics, '')), '') IS NOT NULL
    OR NULLIF(TRIM(COALESCE(plain_lyrics, '')), '') IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_shared_music_lyrics_meta_key
  ON public.shared_music_lyrics (meta_key)
  WHERE meta_key IS NOT NULL AND meta_key <> '';

CREATE INDEX IF NOT EXISTS idx_shared_music_lyrics_updated_at
  ON public.shared_music_lyrics (updated_at DESC);

ALTER TABLE public.shared_music_lyrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "shared_music_lyrics_select_policy" ON public.shared_music_lyrics;
CREATE POLICY "shared_music_lyrics_select_policy"
  ON public.shared_music_lyrics
  FOR SELECT
  TO authenticated, anon
  USING (true);

DROP POLICY IF EXISTS "shared_music_lyrics_insert_policy" ON public.shared_music_lyrics;
CREATE POLICY "shared_music_lyrics_insert_policy"
  ON public.shared_music_lyrics
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND (
      to_regprocedure('public.is_user_active_not_restricted(uuid)') IS NULL
      OR public.is_user_active_not_restricted(auth.uid())
    )
  );

DROP POLICY IF EXISTS "shared_music_lyrics_update_policy" ON public.shared_music_lyrics;
CREATE POLICY "shared_music_lyrics_update_policy"
  ON public.shared_music_lyrics
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND (
      to_regprocedure('public.is_user_active_not_restricted(uuid)') IS NULL
      OR public.is_user_active_not_restricted(auth.uid())
    )
  )
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND (
      to_regprocedure('public.is_user_active_not_restricted(uuid)') IS NULL
      OR public.is_user_active_not_restricted(auth.uid())
    )
  );

CREATE OR REPLACE FUNCTION public.rpc_get_shared_music_lyrics(
  p_track_key TEXT,
  p_meta_key TEXT DEFAULT NULL
)
RETURNS SETOF public.shared_music_lyrics
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.*
  FROM public.shared_music_lyrics s
  WHERE s.track_key = TRIM(COALESCE(p_track_key, ''))
     OR (
       NULLIF(TRIM(COALESCE(p_meta_key, '')), '') IS NOT NULL
       AND s.meta_key = TRIM(p_meta_key)
     )
  ORDER BY
    CASE WHEN s.track_key = TRIM(COALESCE(p_track_key, '')) THEN 0 ELSE 1 END,
    s.updated_at DESC
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.rpc_upsert_shared_music_lyrics(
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
  p_duration_seconds NUMERIC DEFAULT NULL
)
RETURNS public.shared_music_lyrics
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean_key TEXT := LEFT(TRIM(COALESCE(p_track_key, '')), 320);
  v_clean_meta TEXT := NULLIF(LEFT(TRIM(COALESCE(p_meta_key, '')), 320), '');
  v_synced TEXT := NULLIF(LEFT(TRIM(COALESCE(p_synced_lyrics, '')), 40000), '');
  v_plain TEXT := NULLIF(LEFT(TRIM(COALESCE(p_plain_lyrics, '')), 40000), '');
  v_row public.shared_music_lyrics;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后保存共享歌词';
  END IF;

  IF to_regprocedure('public.is_user_active_not_restricted(uuid)') IS NOT NULL
     AND NOT public.is_user_active_not_restricted(v_uid) THEN
    RAISE EXCEPTION '当前账号已被封禁或冻结，无法写入共享歌词库';
  END IF;

  IF char_length(v_clean_key) < 2 THEN
    RAISE EXCEPTION '无效的歌曲唯一标识';
  END IF;

  IF v_synced IS NULL AND v_plain IS NULL THEN
    RAISE EXCEPTION '歌词内容不能为空';
  END IF;

  INSERT INTO public.shared_music_lyrics (
    track_key,
    meta_key,
    canonical_url,
    platform,
    title,
    artist,
    normalized_title,
    normalized_artist,
    synced_lyrics,
    plain_lyrics,
    matched_track_name,
    matched_artist_name,
    source,
    used_ai,
    duration_seconds,
    created_by,
    updated_by,
    created_at,
    updated_at
  )
  VALUES (
    v_clean_key,
    v_clean_meta,
    NULLIF(LEFT(TRIM(COALESCE(p_canonical_url, '')), 500), ''),
    COALESCE(NULLIF(LEFT(TRIM(COALESCE(p_platform, '')), 40), ''), 'external'),
    LEFT(TRIM(COALESCE(p_title, '')), 300),
    LEFT(TRIM(COALESCE(p_artist, '')), 200),
    NULLIF(LEFT(TRIM(COALESCE(p_normalized_title, '')), 200), ''),
    NULLIF(LEFT(TRIM(COALESCE(p_normalized_artist, '')), 200), ''),
    v_synced,
    v_plain,
    NULLIF(LEFT(TRIM(COALESCE(p_matched_track_name, '')), 200), ''),
    NULLIF(LEFT(TRIM(COALESCE(p_matched_artist_name, '')), 200), ''),
    COALESCE(NULLIF(LEFT(TRIM(COALESCE(p_source, '')), 40), ''), 'ai'),
    COALESCE(p_used_ai, true),
    p_duration_seconds,
    v_uid,
    v_uid,
    NOW(),
    NOW()
  )
  ON CONFLICT (track_key) DO UPDATE SET
    meta_key = COALESCE(EXCLUDED.meta_key, public.shared_music_lyrics.meta_key),
    canonical_url = COALESCE(EXCLUDED.canonical_url, public.shared_music_lyrics.canonical_url),
    platform = EXCLUDED.platform,
    title = CASE WHEN EXCLUDED.title <> '' THEN EXCLUDED.title ELSE public.shared_music_lyrics.title END,
    artist = CASE WHEN EXCLUDED.artist <> '' THEN EXCLUDED.artist ELSE public.shared_music_lyrics.artist END,
    normalized_title = COALESCE(EXCLUDED.normalized_title, public.shared_music_lyrics.normalized_title),
    normalized_artist = COALESCE(EXCLUDED.normalized_artist, public.shared_music_lyrics.normalized_artist),
    synced_lyrics = EXCLUDED.synced_lyrics,
    plain_lyrics = EXCLUDED.plain_lyrics,
    matched_track_name = EXCLUDED.matched_track_name,
    matched_artist_name = EXCLUDED.matched_artist_name,
    source = EXCLUDED.source,
    used_ai = EXCLUDED.used_ai,
    duration_seconds = COALESCE(EXCLUDED.duration_seconds, public.shared_music_lyrics.duration_seconds),
    updated_by = v_uid,
    updated_at = NOW()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

GRANT SELECT ON public.shared_music_lyrics TO authenticated, anon;
GRANT INSERT, UPDATE ON public.shared_music_lyrics TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_get_shared_music_lyrics(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_shared_music_lyrics(TEXT, TEXT) TO authenticated, anon;

REVOKE ALL ON FUNCTION public.rpc_upsert_shared_music_lyrics(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, NUMERIC
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_upsert_shared_music_lyrics(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, NUMERIC
) TO authenticated;

NOTIFY pgrst, 'reload schema';
