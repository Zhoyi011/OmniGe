-- ============================================================================
-- 20261233_persona_management_and_appeals.sql
-- 角色管理增强（super_admin / owner 权限收紧、全字段管理、编号制角色删除联动与群聊清理）
-- 与用户角色申诉闭环（persona_appeals 表、严格 RLS、审核同意时除 signature 外全部同步）
-- ============================================================================

-- 1. 权限辅助函数：判定是否为平台级 super_admin / superadmin / owner（且未被封禁/冻结）
CREATE OR REPLACE FUNCTION public.is_super_admin_or_owner(p_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_user_id IS NULL THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE id = p_user_id
        AND role IN ('owner', 'super_admin', 'superadmin')
        AND COALESCE(status, 'active') <> 'banned'
        AND NOT (
          status = 'muted'
          AND frozen_until IS NOT NULL
          AND frozen_until > NOW()
        )
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.is_super_admin_or_owner(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_super_admin_or_owner(UUID) TO authenticated;

-- 2. 更新角色守卫触发器：允许本迁移中经严格鉴权的 SECURITY DEFINER RPC 通过事务局部标记执行
CREATE OR REPLACE FUNCTION public.guard_persona_review_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN := public.is_app_admin(v_uid);
  v_bypass BOOLEAN := current_setting('omnige.bypass_persona_guard', true) = '1';
  v_consumed UUID;
BEGIN
  IF v_bypass THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.id IS NOT NULL AND v_uid IS NOT NULL AND NEW.user_id = v_uid THEN
      DELETE FROM public.persona_review_bypass_tokens
      WHERE persona_id = NEW.id
        AND user_id = v_uid
        AND expires_at >= NOW()
      RETURNING persona_id INTO v_consumed;

      IF v_consumed IS NOT NULL
         AND NEW.category = 'public'
         AND COALESCE(NEW.role_mode, 'normal') = 'normal'
         AND NEW.status = 'approved' THEN
        NEW.review_comment := '';
        NEW.reviewed_by := NULL;
        NEW.reviewed_at := NULL;
        NEW.guardian_value := 0;
        NEW.level := 1;
        NEW.exp := 0;
        NEW.usage_count := 0;
        NEW.view_count := 0;
        NEW.like_count := 0;
        NEW.posts_count := 0;
        RETURN NEW;
      END IF;
    END IF;

    IF v_uid IS NOT NULL AND NOT v_is_admin THEN
      IF NOT public.is_user_active_not_restricted(v_uid) THEN
        RAISE EXCEPTION '当前账号已被封禁或冻结，无法创建角色';
      END IF;
      NEW.status := 'pending';
      NEW.review_comment := '';
      NEW.reviewed_by := NULL;
      NEW.reviewed_at := NULL;
      NEW.linked_ai_persona_id := NULL;
      NEW.guardian_value := 0;
      NEW.level := 1;
      NEW.exp := 0;
      NEW.usage_count := 0;
      NEW.view_count := 0;
      NEW.like_count := 0;
      NEW.posts_count := 0;
    ELSIF NEW.status IS NULL THEN
      NEW.status := 'approved';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF v_uid IS NOT NULL AND NOT v_is_admin THEN
      IF NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION '仅管理员可审核或更改角色状态';
      END IF;
      IF NEW.review_comment IS DISTINCT FROM OLD.review_comment
         OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
         OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at THEN
        RAISE EXCEPTION '仅管理员可写入或修改审核意见与审核痕迹';
      END IF;
      IF NEW.user_id IS DISTINCT FROM OLD.user_id
         OR NEW.category IS DISTINCT FROM OLD.category
         OR NEW.ai_origin IS DISTINCT FROM OLD.ai_origin
         OR NEW.base_character_key IS DISTINCT FROM OLD.base_character_key
         OR NEW.instance_number IS DISTINCT FROM OLD.instance_number
         OR NEW.same_name_number IS DISTINCT FROM OLD.same_name_number
         OR NEW.linked_ai_persona_id IS DISTINCT FROM OLD.linked_ai_persona_id
         OR NEW.guardian_value IS DISTINCT FROM OLD.guardian_value
         OR NEW.level IS DISTINCT FROM OLD.level
         OR NEW.exp IS DISTINCT FROM OLD.exp
         OR NEW.usage_count IS DISTINCT FROM OLD.usage_count
         OR NEW.view_count IS DISTINCT FROM OLD.view_count
         OR NEW.like_count IS DISTINCT FROM OLD.like_count
         OR NEW.posts_count IS DISTINCT FROM OLD.posts_count THEN
        RAISE EXCEPTION '无权修改角色归属、分类编号或守护成长数值';
      END IF;

      IF OLD.status = 'approved' AND (
        NEW.name IS DISTINCT FROM OLD.name
        OR NEW.display_name IS DISTINCT FROM OLD.display_name
        OR NEW.description IS DISTINCT FROM OLD.description
        OR NEW.tags IS DISTINCT FROM OLD.tags
        OR NEW.speech_style_config IS DISTINCT FROM OLD.speech_style_config
      ) THEN
        NEW.status := 'pending';
        NEW.review_comment := '';
        NEW.reviewed_by := NULL;
        NEW.reviewed_at := NULL;
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

-- 3. 收紧 personas 删除策略：仅角色拥有者本人或 super_admin/owner 可删除（禁止普通 admin 直删）
DROP POLICY IF EXISTS "personas_delete_policy" ON public.personas;
CREATE POLICY "personas_delete_policy" ON public.personas FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_super_admin_or_owner());

-- 4. 新增角色申诉表 (persona_appeals)
CREATE TABLE IF NOT EXISTS public.persona_appeals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  persona_id UUID REFERENCES public.personas(id) ON DELETE SET NULL,
  persona_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  submitter_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (char_length(trim(reason)) > 0),
  proposed_changes JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewer_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_persona_appeals_status_created
  ON public.persona_appeals (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_persona_appeals_persona_id
  ON public.persona_appeals (persona_id);
CREATE INDEX IF NOT EXISTS idx_persona_appeals_submitter
  ON public.persona_appeals (submitter_user_id, created_at DESC);

ALTER TABLE public.persona_appeals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "persona_appeals_select_policy" ON public.persona_appeals;
CREATE POLICY "persona_appeals_select_policy" ON public.persona_appeals
  FOR SELECT TO authenticated
  USING (
    submitter_user_id = auth.uid()
    OR public.is_super_admin_or_owner()
    OR EXISTS (
      SELECT 1 FROM public.personas p
      WHERE p.id = persona_appeals.persona_id
        AND p.user_id = auth.uid()
    )
  );

-- 禁客户端直写：全部申诉提交与审核必须走严格校验的 SECURITY DEFINER RPC
REVOKE INSERT, UPDATE, DELETE ON public.persona_appeals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.persona_appeals TO authenticated;

-- 5. 内部辅助函数：构造角色快照 JSON（供申诉记录与删除留痕使用）
CREATE OR REPLACE FUNCTION public.fn_build_persona_snapshot(p_row public.personas)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'id', p_row.id,
    'user_id', p_row.user_id,
    'name', p_row.name,
    'display_name', COALESCE(NULLIF(p_row.display_name, ''), p_row.name),
    'description', COALESCE(p_row.description, ''),
    'bio', COALESCE(p_row.bio, ''),
    'signature', COALESCE(p_row.signature, ''),
    'title', COALESCE(p_row.title, ''),
    'avatar_url', COALESCE(p_row.avatar_url, ''),
    'category', COALESCE(p_row.category, 'public'),
    'role_mode', COALESCE(p_row.role_mode, 'normal'),
    'ai_origin', p_row.ai_origin,
    'base_character_key', COALESCE(p_row.base_character_key, ''),
    'instance_number', p_row.instance_number,
    'same_name_number', p_row.same_name_number,
    'tags', COALESCE(to_jsonb(p_row.tags), '[]'::jsonb),
    'speech_style_config', COALESCE(p_row.speech_style_config, '{}'::jsonb),
    'is_public', COALESCE(p_row.is_public, true),
    'status', COALESCE(p_row.status, 'approved')
  );
$$;

-- 6. RPC: super_admin / owner（或角色拥有者本人）安全编辑角色
CREATE OR REPLACE FUNCTION public.rpc_update_persona_managed(
  p_persona_id UUID,
  p_updates JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_super BOOLEAN := public.is_super_admin_or_owner(v_uid);
  v_old public.personas%ROWTYPE;
  v_updated public.personas%ROWTYPE;
  v_is_owner BOOLEAN;
  v_next_name TEXT;
  v_next_display_name TEXT;
  v_next_description TEXT;
  v_next_bio TEXT;
  v_next_signature TEXT;
  v_next_title TEXT;
  v_next_avatar_url TEXT;
  v_next_category TEXT;
  v_next_ai_origin TEXT;
  v_next_role_mode TEXT;
  v_next_base_key TEXT;
  v_next_instance_num INT;
  v_next_same_name_num INT;
  v_next_tags TEXT[];
  v_next_speech JSONB;
  v_next_homepage JSONB;
  v_next_is_public BOOLEAN;
  v_next_status TEXT;
  v_is_numbered_old BOOLEAN;
  v_is_numbered_new BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再操作';
  END IF;

  IF p_persona_id IS NULL THEN
    RAISE EXCEPTION '缺少目标角色 ID';
  END IF;

  SELECT * INTO v_old
  FROM public.personas
  WHERE id = p_persona_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '当前角色不存在或已被删除';
  END IF;

  v_is_owner := (v_old.user_id IS NOT NULL AND v_old.user_id = v_uid);
  IF NOT v_is_super AND NOT v_is_owner THEN
    RAISE EXCEPTION '无权限：仅 super_admin 或该角色 owner 可编辑';
  END IF;

  IF NOT v_is_super AND NOT public.is_user_active_not_restricted(v_uid) THEN
    RAISE EXCEPTION '当前账号已被封禁或冻结，无法修改角色';
  END IF;

  v_next_name := CASE
    WHEN v_is_super AND p_updates ? 'name' AND NULLIF(TRIM(p_updates ->> 'name'), '') IS NOT NULL
      THEN TRIM(p_updates ->> 'name')
    ELSE v_old.name
  END;

  v_next_display_name := CASE
    WHEN p_updates ? 'display_name' THEN COALESCE(NULLIF(TRIM(p_updates ->> 'display_name'), ''), v_next_name)
    WHEN p_updates ? 'displayName' THEN COALESCE(NULLIF(TRIM(p_updates ->> 'displayName'), ''), v_next_name)
    ELSE COALESCE(NULLIF(v_old.display_name, ''), v_next_name)
  END;

  v_next_description := CASE
    WHEN p_updates ? 'description' THEN COALESCE(p_updates ->> 'description', '')
    ELSE COALESCE(v_old.description, '')
  END;

  v_next_bio := CASE
    WHEN p_updates ? 'bio' THEN COALESCE(p_updates ->> 'bio', '')
    ELSE COALESCE(v_old.bio, '')
  END;

  v_next_signature := CASE
    WHEN p_updates ? 'signature' THEN LEFT(COALESCE(p_updates ->> 'signature', ''), 200)
    ELSE COALESCE(v_old.signature, '')
  END;

  v_next_title := CASE
    WHEN p_updates ? 'title' THEN LEFT(COALESCE(p_updates ->> 'title', ''), 60)
    ELSE COALESCE(v_old.title, '')
  END;

  v_next_avatar_url := CASE
    WHEN p_updates ? 'avatar_url' THEN COALESCE(TRIM(p_updates ->> 'avatar_url'), '')
    WHEN p_updates ? 'avatar' THEN COALESCE(TRIM(p_updates ->> 'avatar'), '')
    ELSE COALESCE(v_old.avatar_url, '')
  END;

  IF v_next_avatar_url <> '' AND NOT (
    v_next_avatar_url ~* '^https?://' OR v_next_avatar_url LIKE '/%'
  ) THEN
    RAISE EXCEPTION '头像地址格式非法';
  END IF;

  -- 仅 super_admin / owner 可调整分类与编号制属性
  v_next_category := v_old.category;
  v_next_ai_origin := v_old.ai_origin;
  v_next_role_mode := v_old.role_mode;
  v_next_status := v_old.status;

  IF v_is_super THEN
    IF p_updates ? 'category' THEN
      v_next_category := p_updates ->> 'category';
      IF v_next_category NOT IN ('public', 'original', 'ai') THEN
        RAISE EXCEPTION '非法的角色分类: %', v_next_category;
      END IF;
    END IF;

    IF v_next_category = 'ai' THEN
      v_next_ai_origin := COALESCE(
        NULLIF(p_updates ->> 'ai_origin', ''),
        NULLIF(p_updates ->> 'aiOrigin', ''),
        v_old.ai_origin,
        'original'
      );
      IF v_next_ai_origin NOT IN ('public', 'original') THEN
        v_next_ai_origin := 'original';
      END IF;
      v_next_role_mode := 'normal';
    ELSIF v_next_category = 'original' THEN
      v_next_ai_origin := NULL;
      v_next_role_mode := 'oc';
    ELSE
      v_next_ai_origin := NULL;
      v_next_role_mode := 'normal';
    END IF;

    IF p_updates ? 'status' AND (p_updates ->> 'status') IN ('pending', 'approved', 'rejected') THEN
      v_next_status := p_updates ->> 'status';
    END IF;
  END IF;

  v_next_base_key := LOWER(REGEXP_REPLACE(TRIM(COALESCE(v_next_name, '')), '\s+', '', 'g'));
  v_is_numbered_old := (v_old.category = 'public' OR (v_old.category = 'ai' AND COALESCE(v_old.ai_origin, 'original') = 'public'));
  v_is_numbered_new := (v_next_category = 'public' OR (v_next_category = 'ai' AND COALESCE(v_next_ai_origin, 'original') = 'public'));

  IF NOT v_is_numbered_new THEN
    v_next_instance_num := NULL;
    v_next_same_name_num := NULL;
  ELSIF NOT v_is_numbered_old OR v_next_base_key IS DISTINCT FROM v_old.base_character_key OR v_old.instance_number IS NULL THEN
    v_next_instance_num := public.allocate_persona_instance_number(v_next_base_key);
    v_next_same_name_num := v_next_instance_num;
  ELSE
    v_next_instance_num := v_old.instance_number;
    v_next_same_name_num := COALESCE(v_old.same_name_number, v_old.instance_number);
  END IF;

  IF p_updates ? 'tags' AND jsonb_typeof(p_updates -> 'tags') = 'array' THEN
    SELECT COALESCE(ARRAY_AGG(LEFT(TRIM(elem), 24)), '{}'::TEXT[])
    INTO v_next_tags
    FROM jsonb_array_elements_text(p_updates -> 'tags') AS elem
    WHERE TRIM(elem) <> '';
  ELSE
    v_next_tags := COALESCE(v_old.tags, '{}'::TEXT[]);
  END IF;

  IF p_updates ? 'speech_style_config' AND jsonb_typeof(p_updates -> 'speech_style_config') = 'object' THEN
    v_next_speech := COALESCE(v_old.speech_style_config, '{}'::jsonb) || (p_updates -> 'speech_style_config');
  ELSIF p_updates ? 'speechStyleConfig' AND jsonb_typeof(p_updates -> 'speechStyleConfig') = 'object' THEN
    v_next_speech := COALESCE(v_old.speech_style_config, '{}'::jsonb) || (p_updates -> 'speechStyleConfig');
  ELSE
    v_next_speech := COALESCE(v_old.speech_style_config, '{}'::jsonb);
  END IF;

  IF p_updates ? 'homepage' AND jsonb_typeof(p_updates -> 'homepage') = 'object' THEN
    v_next_homepage := COALESCE(v_old.homepage, '{}'::jsonb) || (p_updates -> 'homepage');
  ELSE
    v_next_homepage := COALESCE(v_old.homepage, '{}'::jsonb);
  END IF;

  IF p_updates ? 'is_public' THEN
    v_next_is_public := COALESCE((p_updates ->> 'is_public')::BOOLEAN, v_old.is_public);
  ELSIF p_updates ? 'isPublic' THEN
    v_next_is_public := COALESCE((p_updates ->> 'isPublic')::BOOLEAN, v_old.is_public);
  ELSE
    v_next_is_public := COALESCE(v_old.is_public, true);
  END IF;

  PERFORM set_config('omnige.bypass_persona_guard', '1', true);

  UPDATE public.personas
  SET
    name = v_next_name,
    display_name = v_next_display_name,
    description = v_next_description,
    bio = v_next_bio,
    signature = v_next_signature,
    title = v_next_title,
    avatar_url = v_next_avatar_url,
    category = v_next_category,
    ai_origin = v_next_ai_origin,
    role_mode = v_next_role_mode,
    base_character_key = v_next_base_key,
    instance_number = v_next_instance_num,
    same_name_number = v_next_same_name_num,
    tags = v_next_tags,
    speech_style_config = v_next_speech,
    homepage = v_next_homepage,
    is_public = v_next_is_public,
    status = v_next_status,
    updated_at = NOW()
  WHERE id = p_persona_id
  RETURNING * INTO v_updated;

  -- 若绑定 ai_personas，同步更新关联记录
  IF v_updated.linked_ai_persona_id IS NOT NULL THEN
    UPDATE public.ai_personas
    SET
      name = v_updated.display_name,
      avatar_url = v_updated.avatar_url,
      description = v_updated.description,
      personality = COALESCE(v_updated.speech_style_config ->> 'personality', personality),
      occupation = COALESCE(v_updated.speech_style_config ->> 'occupation', occupation),
      speaking_tone = COALESCE(v_updated.speech_style_config ->> 'speakingTone', speaking_tone),
      reply_style = CASE
        WHEN (v_updated.speech_style_config ->> 'replyLength') IN ('short', 'medium', 'detailed')
          THEN v_updated.speech_style_config ->> 'replyLength'
        ELSE reply_style
      END,
      example_dialogue = COALESCE(v_updated.speech_style_config ->> 'sampleLine', example_dialogue),
      ai_origin = COALESCE(v_updated.ai_origin, ai_origin),
      base_character_key = v_updated.base_character_key,
      instance_number = v_updated.instance_number,
      speech_style_config = v_updated.speech_style_config,
      is_public = v_updated.is_public,
      updated_at = NOW()
    WHERE id = v_updated.linked_ai_persona_id;
  END IF;

  RETURN to_jsonb(v_updated);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_update_persona_managed(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_persona_managed(UUID, JSONB) TO authenticated;

-- 7. RPC: 删除角色并执行编号制邮箱通知 + 群聊安全提示与痕迹彻底清理
CREATE OR REPLACE FUNCTION public.rpc_delete_persona_cascade(
  p_persona_id UUID,
  p_reason TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_super BOOLEAN := public.is_super_admin_or_owner(v_uid);
  v_target public.personas%ROWTYPE;
  v_is_owner BOOLEAN;
  v_display_name TEXT;
  v_label TEXT;
  v_is_numbered BOOLEAN;
  v_clean_reason TEXT := LEFT(TRIM(COALESCE(p_reason, '')), 300);
  v_snapshot JSONB;
  v_room RECORD;
  v_deleted_msg_ids UUID[];
  v_room_deleted_msgs INT := 0;
  v_total_deleted_msgs INT := 0;
  v_total_deleted_members INT := 0;
  v_cleaned_rooms INT := 0;
  v_notified_users INT := 0;
  v_notify_uid UUID;
  v_system_sender UUID;
  v_notice_text TEXT;
  v_row_count INT := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再操作';
  END IF;

  IF p_persona_id IS NULL THEN
    RAISE EXCEPTION '缺少目标角色 ID';
  END IF;

  SELECT * INTO v_target
  FROM public.personas
  WHERE id = p_persona_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '当前角色已被删除';
  END IF;

  v_is_owner := (v_target.user_id IS NOT NULL AND v_target.user_id = v_uid);
  IF NOT v_is_super AND NOT v_is_owner THEN
    RAISE EXCEPTION '无权限：仅 super_admin 或该角色 owner 可删除';
  END IF;

  v_display_name := COALESCE(NULLIF(TRIM(v_target.display_name), ''), TRIM(v_target.name), '未命名角色');
  v_is_numbered := (
    v_target.category = 'public'
    OR (v_target.category = 'ai' AND COALESCE(v_target.ai_origin, 'original') = 'public')
    OR v_target.instance_number IS NOT NULL
  );
  v_label := CASE
    WHEN v_is_numbered AND v_target.instance_number IS NOT NULL THEN v_display_name || ' #' || v_target.instance_number::TEXT
    ELSE v_display_name
  END;
  v_snapshot := public.fn_build_persona_snapshot(v_target);

  -- 收集受影响的群聊房间（room_members / messages / room_ai_members）
  FOR v_room IN
    SELECT DISTINCT r.id, r.creator_user_id, r.pinned_messages
    FROM public.rooms r
    WHERE EXISTS (
      SELECT 1 FROM public.room_members rm
      WHERE rm.room_id = r.id AND rm.persona_id = p_persona_id
    )
    OR EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.room_id = r.id
        AND (
          m.persona_id = p_persona_id
          OR (v_target.linked_ai_persona_id IS NOT NULL AND m.ai_persona_id = v_target.linked_ai_persona_id)
        )
    )
    OR (
      v_target.linked_ai_persona_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.room_ai_members ram
        WHERE ram.room_id = r.id AND ram.ai_persona_id = v_target.linked_ai_persona_id
      )
    )
  LOOP
    -- 收集将被清理的消息 ID，以便同步清理 rooms.pinned_messages
    SELECT COALESCE(ARRAY_AGG(m.id), '{}'::UUID[])
    INTO v_deleted_msg_ids
    FROM public.messages m
    WHERE m.room_id = v_room.id
      AND (
        m.persona_id = p_persona_id
        OR (v_target.linked_ai_persona_id IS NOT NULL AND m.ai_persona_id = v_target.linked_ai_persona_id)
      );

    -- 先在群聊内发送安全提示（persona_id 与 ai_persona_id 均为 NULL，不会被随后清理误删）
    v_system_sender := COALESCE(v_room.creator_user_id, v_uid);
    v_notice_text := format(
      '安全提示：角色「%s」已被删除，该角色在本群聊中的全部成员记录与发言痕迹已被彻底清理。%s',
      v_label,
      CASE WHEN v_clean_reason <> '' THEN '原因：' || v_clean_reason ELSE '' END
    );

    INSERT INTO public.messages (
      room_id,
      user_id,
      sender_user_id,
      persona_id,
      ai_persona_id,
      speak_mode,
      content,
      type,
      metadata
    )
    VALUES (
      v_room.id,
      v_system_sender,
      v_system_sender,
      NULL,
      NULL,
      'character',
      v_notice_text,
      'system',
      jsonb_build_object(
        'isSystem', true,
        'systemKind', 'persona_deleted_cleanup',
        'deletedPersonaId', p_persona_id::TEXT,
        'deletedPersonaLabel', v_label
      )
    );

    -- 彻底删除该角色在此群聊中的消息痕迹
    IF ARRAY_LENGTH(v_deleted_msg_ids, 1) > 0 THEN
      DELETE FROM public.messages WHERE id = ANY(v_deleted_msg_ids);
      GET DIAGNOSTICS v_room_deleted_msgs = ROW_COUNT;
      v_total_deleted_msgs := v_total_deleted_msgs + v_room_deleted_msgs;
    END IF;

    -- 清理 rooms.pinned_messages 中指向已删消息的记录
    IF v_room.pinned_messages IS NOT NULL
       AND jsonb_typeof(v_room.pinned_messages) = 'array'
       AND ARRAY_LENGTH(v_deleted_msg_ids, 1) > 0 THEN
      UPDATE public.rooms
      SET pinned_messages = COALESCE(
        (
          SELECT jsonb_agg(elem)
          FROM jsonb_array_elements(v_room.pinned_messages) elem
          WHERE NOT ((elem ->> 'messageId') = ANY(SELECT id::TEXT FROM UNNEST(v_deleted_msg_ids) AS id))
        ),
        '[]'::jsonb
      )
      WHERE id = v_room.id;
    END IF;

    -- 删除该角色在此群聊的成员记录
    DELETE FROM public.room_members
    WHERE room_id = v_room.id AND persona_id = p_persona_id;
    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    v_total_deleted_members := v_total_deleted_members + v_row_count;

    -- 删除该角色关联 AI 在此群聊的共演席位
    IF v_target.linked_ai_persona_id IS NOT NULL THEN
      DELETE FROM public.room_ai_members
      WHERE room_id = v_room.id AND ai_persona_id = v_target.linked_ai_persona_id;
      GET DIAGNOSTICS v_row_count = ROW_COUNT;
      v_total_deleted_members := v_total_deleted_members + v_row_count;
    END IF;

    -- 重新校准该群聊成员数（不影响其他正常群成员）
    UPDATE public.rooms
    SET member_count = GREATEST(
      0,
      (SELECT COUNT(*)::INT FROM public.room_members WHERE room_id = v_room.id AND status IN ('active', 'joined'))
    ),
    updated_at = NOW()
    WHERE id = v_room.id;

    v_cleaned_rooms := v_cleaned_rooms + 1;
  END LOOP;

  -- 若为编号制角色，向受影响用户（角色所属者、曾关联好友/私信/待审申诉用户）发送邮箱系统通知
  IF v_is_numbered THEN
    FOR v_notify_uid IN
      SELECT DISTINCT target_uid FROM (
        SELECT v_target.user_id AS target_uid
        UNION
        SELECT f.user_id AS target_uid
        FROM public.friendships f
        WHERE f.persona_id = p_persona_id OR f.friend_persona_id = p_persona_id
        UNION
        SELECT p_other.user_id AS target_uid
        FROM public.friendships f
        JOIN public.personas p_other
          ON p_other.id = CASE WHEN f.persona_id = p_persona_id THEN f.friend_persona_id ELSE f.persona_id END
        WHERE f.persona_id = p_persona_id OR f.friend_persona_id = p_persona_id
        UNION
        SELECT pa.submitter_user_id AS target_uid
        FROM public.persona_appeals pa
        WHERE pa.persona_id = p_persona_id AND pa.status = 'pending'
      ) affected
      WHERE target_uid IS NOT NULL
    LOOP
      INSERT INTO public.notifications (
        user_id,
        type,
        title,
        message,
        content,
        metadata
      )
      VALUES (
        v_notify_uid,
        'persona_deleted',
        '编号制角色已删除通知',
        format(
          '编号制角色「%s」已被删除%s。相关群聊中的该角色痕迹已一并清理。',
          v_label,
          CASE WHEN v_clean_reason <> '' THEN '（原因：' || v_clean_reason || '）' ELSE '' END
        ),
        format(
          '编号制角色「%s」已被删除%s。相关群聊中的该角色痕迹已一并清理。',
          v_label,
          CASE WHEN v_clean_reason <> '' THEN '（原因：' || v_clean_reason || '）' ELSE '' END
        ),
        jsonb_build_object(
          'deletedPersonaId', p_persona_id::TEXT,
          'deletedPersonaLabel', v_label,
          'instanceNumber', v_target.instance_number,
          'category', v_target.category,
          'reason', v_clean_reason
        )
      );
      v_notified_users := v_notified_users + 1;
    END LOOP;
  END IF;

  -- 更新关联待审申诉单（保留快照并关闭为驳回）
  UPDATE public.persona_appeals
  SET
    persona_snapshot = CASE WHEN persona_snapshot = '{}'::jsonb THEN v_snapshot ELSE persona_snapshot END,
    status = 'rejected',
    reviewer_user_id = v_uid,
    reviewed_at = NOW(),
    review_note = '目标角色已被删除，申诉自动关闭',
    updated_at = NOW()
  WHERE persona_id = p_persona_id AND status = 'pending';

  -- 清除 profiles.active_persona_id 与语音房创建角色引用
  UPDATE public.profiles SET active_persona_id = NULL WHERE active_persona_id = p_persona_id;
  UPDATE public.voice_rooms SET creator_persona_id = NULL WHERE creator_persona_id = p_persona_id;

  -- 删除好友关系与私信关联记录
  DELETE FROM public.friendships WHERE persona_id = p_persona_id OR friend_persona_id = p_persona_id;
  DELETE FROM public.private_messages WHERE sender_persona_id = p_persona_id OR receiver_persona_id = p_persona_id;

  -- 删除关联 ai_personas 与角色本体
  IF v_target.linked_ai_persona_id IS NOT NULL THEN
    DELETE FROM public.ai_personas WHERE id = v_target.linked_ai_persona_id;
  END IF;

  DELETE FROM public.personas WHERE id = p_persona_id;

  RETURN jsonb_build_object(
    'deletedPersonaId', p_persona_id::TEXT,
    'deletedName', v_display_name,
    'deletedLabel', v_label,
    'instanceNumber', v_target.instance_number,
    'isNumbered', v_is_numbered,
    'notifiedUsersCount', v_notified_users,
    'cleanedRoomCount', v_cleaned_rooms,
    'deletedMessagesCount', v_total_deleted_msgs,
    'deletedMembersCount', v_total_deleted_members
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_delete_persona_cascade(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_delete_persona_cascade(UUID, TEXT) TO authenticated;

-- 8. RPC: 用户提交角色申诉（严格剔除 signature 字段，确保个性签名不可被申诉覆盖）
CREATE OR REPLACE FUNCTION public.rpc_submit_persona_appeal(
  p_persona_id UUID,
  p_reason TEXT,
  p_proposed_changes JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_persona public.personas%ROWTYPE;
  v_clean_reason TEXT := LEFT(TRIM(COALESCE(p_reason, '')), 1000);
  v_sanitized JSONB;
  v_inserted public.persona_appeals%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再提交申诉';
  END IF;

  IF NOT public.is_user_active_not_restricted(v_uid) THEN
    RAISE EXCEPTION '当前账号已被封禁或冻结，无法提交角色申诉';
  END IF;

  IF v_clean_reason = '' THEN
    RAISE EXCEPTION '请填写申诉原因或描述错误说明';
  END IF;

  SELECT * INTO v_persona FROM public.personas WHERE id = p_persona_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION '当前角色已被删除，无法提交申诉';
  END IF;

  -- 严格移除 signature 字段（个性签名不受申诉流程修改）
  v_sanitized := COALESCE(p_proposed_changes, '{}'::jsonb) - 'signature' - 'user_id' - 'id' - 'status' - 'instance_number' - 'same_name_number' - 'guardian_value' - 'level' - 'exp';

  INSERT INTO public.persona_appeals (
    persona_id,
    persona_snapshot,
    submitter_user_id,
    reason,
    proposed_changes,
    status
  )
  VALUES (
    p_persona_id,
    public.fn_build_persona_snapshot(v_persona),
    v_uid,
    v_clean_reason,
    v_sanitized,
    'pending'
  )
  RETURNING * INTO v_inserted;

  RETURN to_jsonb(v_inserted);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_submit_persona_appeal(UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_submit_persona_appeal(UUID, TEXT, JSONB) TO authenticated;

-- 9. RPC: 管理员（仅 super_admin / superadmin / owner）审核申诉
--    同意时应用除 signature（个性签名）外的全部可改字段，严格保留原 signature 不变
CREATE OR REPLACE FUNCTION public.rpc_review_persona_appeal(
  p_appeal_id UUID,
  p_decision TEXT,
  p_review_note TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_appeal public.persona_appeals%ROWTYPE;
  v_persona public.personas%ROWTYPE;
  v_updated_persona public.personas%ROWTYPE;
  v_clean_note TEXT := LEFT(TRIM(COALESCE(p_review_note, '')), 500);
  v_changes JSONB;
  v_preserved_signature TEXT;
  v_next_name TEXT;
  v_next_display_name TEXT;
  v_next_description TEXT;
  v_next_bio TEXT;
  v_next_title TEXT;
  v_next_avatar_url TEXT;
  v_next_category TEXT;
  v_next_ai_origin TEXT;
  v_next_role_mode TEXT;
  v_next_base_key TEXT;
  v_next_instance_num INT;
  v_next_same_name_num INT;
  v_next_tags TEXT[];
  v_next_speech JSONB;
  v_next_homepage JSONB;
  v_next_is_public BOOLEAN;
  v_is_numbered_old BOOLEAN;
  v_is_numbered_new BOOLEAN;
  v_updated_appeal public.persona_appeals%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_super_admin_or_owner(v_uid) THEN
    RAISE EXCEPTION '无权限：仅 super_admin 或 owner 可审核角色申诉';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION '非法的审核决定';
  END IF;

  SELECT * INTO v_appeal
  FROM public.persona_appeals
  WHERE id = p_appeal_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '申诉单不存在';
  END IF;

  IF v_appeal.status <> 'pending' THEN
    RAISE EXCEPTION '该申诉单已处理，请勿重复审核';
  END IF;

  IF p_decision = 'approved' THEN
    IF v_appeal.persona_id IS NULL THEN
      RAISE EXCEPTION '目标角色已被删除，无法应用申诉修改';
    END IF;

    SELECT * INTO v_persona
    FROM public.personas
    WHERE id = v_appeal.persona_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION '目标角色已被删除，无法应用申诉修改';
    END IF;

    -- 严格保留原个性签名 signature 不变！
    v_preserved_signature := COALESCE(v_persona.signature, '');
    v_changes := COALESCE(v_appeal.proposed_changes, '{}'::jsonb) - 'signature';

    v_next_name := COALESCE(NULLIF(TRIM(v_changes ->> 'name'), ''), v_persona.name);
    v_next_display_name := CASE
      WHEN v_changes ? 'display_name' THEN COALESCE(NULLIF(TRIM(v_changes ->> 'display_name'), ''), v_next_name)
      WHEN v_changes ? 'displayName' THEN COALESCE(NULLIF(TRIM(v_changes ->> 'displayName'), ''), v_next_name)
      ELSE COALESCE(NULLIF(v_persona.display_name, ''), v_next_name)
    END;
    v_next_description := CASE
      WHEN v_changes ? 'description' THEN COALESCE(v_changes ->> 'description', '')
      ELSE COALESCE(v_persona.description, '')
    END;
    v_next_bio := CASE
      WHEN v_changes ? 'bio' THEN COALESCE(v_changes ->> 'bio', '')
      ELSE COALESCE(v_persona.bio, '')
    END;
    v_next_title := CASE
      WHEN v_changes ? 'title' THEN LEFT(COALESCE(v_changes ->> 'title', ''), 60)
      ELSE COALESCE(v_persona.title, '')
    END;
    v_next_avatar_url := CASE
      WHEN v_changes ? 'avatar_url' THEN COALESCE(TRIM(v_changes ->> 'avatar_url'), '')
      WHEN v_changes ? 'avatar' THEN COALESCE(TRIM(v_changes ->> 'avatar'), '')
      ELSE COALESCE(v_persona.avatar_url, '')
    END;
    IF v_next_avatar_url <> '' AND NOT (
      v_next_avatar_url ~* '^https?://' OR v_next_avatar_url LIKE '/%'
    ) THEN
      v_next_avatar_url := COALESCE(v_persona.avatar_url, '');
    END IF;

    v_next_category := CASE
      WHEN (v_changes ->> 'category') IN ('public', 'original', 'ai') THEN v_changes ->> 'category'
      ELSE v_persona.category
    END;
    IF v_next_category = 'ai' THEN
      v_next_ai_origin := COALESCE(
        NULLIF(v_changes ->> 'ai_origin', ''),
        NULLIF(v_changes ->> 'aiOrigin', ''),
        v_persona.ai_origin,
        'original'
      );
      IF v_next_ai_origin NOT IN ('public', 'original') THEN
        v_next_ai_origin := 'original';
      END IF;
      v_next_role_mode := 'normal';
    ELSIF v_next_category = 'original' THEN
      v_next_ai_origin := NULL;
      v_next_role_mode := 'oc';
    ELSE
      v_next_ai_origin := NULL;
      v_next_role_mode := 'normal';
    END IF;

    v_next_base_key := LOWER(REGEXP_REPLACE(TRIM(COALESCE(v_next_name, '')), '\s+', '', 'g'));
    v_is_numbered_old := (v_persona.category = 'public' OR (v_persona.category = 'ai' AND COALESCE(v_persona.ai_origin, 'original') = 'public'));
    v_is_numbered_new := (v_next_category = 'public' OR (v_next_category = 'ai' AND COALESCE(v_next_ai_origin, 'original') = 'public'));

    IF NOT v_is_numbered_new THEN
      v_next_instance_num := NULL;
      v_next_same_name_num := NULL;
    ELSIF NOT v_is_numbered_old OR v_next_base_key IS DISTINCT FROM v_persona.base_character_key OR v_persona.instance_number IS NULL THEN
      v_next_instance_num := public.allocate_persona_instance_number(v_next_base_key);
      v_next_same_name_num := v_next_instance_num;
    ELSE
      v_next_instance_num := v_persona.instance_number;
      v_next_same_name_num := COALESCE(v_persona.same_name_number, v_persona.instance_number);
    END IF;

    IF v_changes ? 'tags' AND jsonb_typeof(v_changes -> 'tags') = 'array' THEN
      SELECT COALESCE(ARRAY_AGG(LEFT(TRIM(elem), 24)), '{}'::TEXT[])
      INTO v_next_tags
      FROM jsonb_array_elements_text(v_changes -> 'tags') AS elem
      WHERE TRIM(elem) <> '';
    ELSE
      v_next_tags := COALESCE(v_persona.tags, '{}'::TEXT[]);
    END IF;

    IF v_changes ? 'speech_style_config' AND jsonb_typeof(v_changes -> 'speech_style_config') = 'object' THEN
      v_next_speech := COALESCE(v_persona.speech_style_config, '{}'::jsonb) || (v_changes -> 'speech_style_config');
    ELSIF v_changes ? 'speechStyleConfig' AND jsonb_typeof(v_changes -> 'speechStyleConfig') = 'object' THEN
      v_next_speech := COALESCE(v_persona.speech_style_config, '{}'::jsonb) || (v_changes -> 'speechStyleConfig');
    ELSE
      v_next_speech := COALESCE(v_persona.speech_style_config, '{}'::jsonb);
    END IF;

    IF v_changes ? 'homepage' AND jsonb_typeof(v_changes -> 'homepage') = 'object' THEN
      v_next_homepage := COALESCE(v_persona.homepage, '{}'::jsonb) || (v_changes -> 'homepage');
    ELSE
      v_next_homepage := COALESCE(v_persona.homepage, '{}'::jsonb);
    END IF;

    IF v_changes ? 'is_public' THEN
      v_next_is_public := COALESCE((v_changes ->> 'is_public')::BOOLEAN, v_persona.is_public);
    ELSIF v_changes ? 'isPublic' THEN
      v_next_is_public := COALESCE((v_changes ->> 'isPublic')::BOOLEAN, v_persona.is_public);
    ELSE
      v_next_is_public := COALESCE(v_persona.is_public, true);
    END IF;

    PERFORM set_config('omnige.bypass_persona_guard', '1', true);

    UPDATE public.personas
    SET
      name = v_next_name,
      display_name = v_next_display_name,
      description = v_next_description,
      bio = v_next_bio,
      -- 强制锁定并保留原个性签名 signature 不变
      signature = v_preserved_signature,
      title = v_next_title,
      avatar_url = v_next_avatar_url,
      category = v_next_category,
      ai_origin = v_next_ai_origin,
      role_mode = v_next_role_mode,
      base_character_key = v_next_base_key,
      instance_number = v_next_instance_num,
      same_name_number = v_next_same_name_num,
      tags = v_next_tags,
      speech_style_config = v_next_speech,
      homepage = v_next_homepage,
      is_public = v_next_is_public,
      updated_at = NOW()
    WHERE id = v_appeal.persona_id
    RETURNING * INTO v_updated_persona;

    IF v_updated_persona.linked_ai_persona_id IS NOT NULL THEN
      UPDATE public.ai_personas
      SET
        name = v_updated_persona.display_name,
        avatar_url = v_updated_persona.avatar_url,
        description = v_updated_persona.description,
        personality = COALESCE(v_updated_persona.speech_style_config ->> 'personality', personality),
        occupation = COALESCE(v_updated_persona.speech_style_config ->> 'occupation', occupation),
        speaking_tone = COALESCE(v_updated_persona.speech_style_config ->> 'speakingTone', speaking_tone),
        reply_style = CASE
          WHEN (v_updated_persona.speech_style_config ->> 'replyLength') IN ('short', 'medium', 'detailed')
            THEN v_updated_persona.speech_style_config ->> 'replyLength'
          ELSE reply_style
        END,
        example_dialogue = COALESCE(v_updated_persona.speech_style_config ->> 'sampleLine', example_dialogue),
        ai_origin = COALESCE(v_updated_persona.ai_origin, ai_origin),
        base_character_key = v_updated_persona.base_character_key,
        instance_number = v_updated_persona.instance_number,
        speech_style_config = v_updated_persona.speech_style_config,
        is_public = v_updated_persona.is_public,
        updated_at = NOW()
      WHERE id = v_updated_persona.linked_ai_persona_id;
    END IF;
  END IF;

  UPDATE public.persona_appeals
  SET
    status = p_decision,
    reviewer_user_id = v_uid,
    reviewed_at = NOW(),
    review_note = v_clean_note,
    updated_at = NOW()
  WHERE id = p_appeal_id
  RETURNING * INTO v_updated_appeal;

  -- 发送邮箱通知给申诉提交人
  INSERT INTO public.notifications (user_id, type, title, message, content, metadata)
  VALUES (
    v_appeal.submitter_user_id,
    'persona_appeal',
    CASE WHEN p_decision = 'approved' THEN '角色申诉已通过' ELSE '角色申诉已驳回' END,
    CASE
      WHEN p_decision = 'approved' THEN
        format(
          '你对角色「%s」提交的申诉已获同意，除个性签名外相关修改已同步生效。%s',
          COALESCE(v_updated_persona.display_name, v_appeal.persona_snapshot ->> 'display_name', '角色'),
          CASE WHEN v_clean_note <> '' THEN '备注：' || v_clean_note ELSE '' END
        )
      ELSE
        format(
          '你对角色「%s」提交的申诉暂未通过。%s',
          COALESCE(v_appeal.persona_snapshot ->> 'display_name', '角色'),
          CASE WHEN v_clean_note <> '' THEN '原因：' || v_clean_note ELSE '' END
        )
    END,
    CASE
      WHEN p_decision = 'approved' THEN
        format(
          '你对角色「%s」提交的申诉已获同意，除个性签名外相关修改已同步生效。%s',
          COALESCE(v_updated_persona.display_name, v_appeal.persona_snapshot ->> 'display_name', '角色'),
          CASE WHEN v_clean_note <> '' THEN '备注：' || v_clean_note ELSE '' END
        )
      ELSE
        format(
          '你对角色「%s」提交的申诉暂未通过。%s',
          COALESCE(v_appeal.persona_snapshot ->> 'display_name', '角色'),
          CASE WHEN v_clean_note <> '' THEN '原因：' || v_clean_note ELSE '' END
        )
    END,
    jsonb_build_object(
      'appealId', p_appeal_id::TEXT,
      'personaId', COALESCE(v_appeal.persona_id::TEXT, ''),
      'decision', p_decision
    )
  );

  -- 同意时同时告知原角色所有者（若与提交人不同）
  IF p_decision = 'approved' AND v_persona.user_id IS NOT NULL AND v_persona.user_id <> v_appeal.submitter_user_id THEN
    INSERT INTO public.notifications (user_id, type, title, message, content, metadata)
    VALUES (
      v_persona.user_id,
      'persona_appeal',
      '角色资料已按申诉同步更新',
      format(
        '管理员已审核通过针对你角色「%s」的描述修正申诉，除个性签名保持原样外，其余建议修改已同步更新。%s',
        COALESCE(v_updated_persona.display_name, v_persona.display_name, v_persona.name),
        CASE WHEN v_clean_note <> '' THEN '备注：' || v_clean_note ELSE '' END
      ),
      format(
        '管理员已审核通过针对你角色「%s」的描述修正申诉，除个性签名保持原样外，其余建议修改已同步更新。%s',
        COALESCE(v_updated_persona.display_name, v_persona.display_name, v_persona.name),
        CASE WHEN v_clean_note <> '' THEN '备注：' || v_clean_note ELSE '' END
      ),
      jsonb_build_object(
        'appealId', p_appeal_id::TEXT,
        'personaId', v_appeal.persona_id::TEXT,
        'decision', 'approved'
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'appeal', to_jsonb(v_updated_appeal),
    'persona', CASE WHEN p_decision = 'approved' THEN to_jsonb(v_updated_persona) ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_review_persona_appeal(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_review_persona_appeal(UUID, TEXT, TEXT) TO authenticated;
