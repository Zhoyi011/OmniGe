-- ============================================================================
-- OmniGe Migration: 20261223_allow_same_account_persona_friends.sql
-- 解除“同一账号（user_id）下不同角色不能互加好友”的限制，
-- 好友关系与申请校验严格收口至角色维度（persona_id）。
-- 仅拦截同一个角色添加自己（p_from_persona_id = p_to_persona_id）。
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_send_friend_request(
  p_from_persona_id UUID,
  p_to_persona_id UUID,
  p_message TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_from RECORD;
  v_to RECORD;
  v_existing RECORD;
  v_is_ai_auto BOOLEAN := false;
  v_inserted RECORD;
  v_clean_msg TEXT := LEFT(TRIM(COALESCE(p_message, '')), 200);
  v_from_name TEXT;
  v_to_name TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录';
  END IF;
  IF NOT public.is_user_active_not_restricted(v_uid) THEN
    RAISE EXCEPTION '当前账号已被封禁或冻结，无法发送好友申请';
  END IF;
  IF p_from_persona_id IS NULL OR p_to_persona_id IS NULL THEN
    RAISE EXCEPTION '请选择发起角色与目标角色';
  END IF;
  -- 严格按角色维度判定：仅拦截同一个角色加自己，允许同账号下不同角色互加好友
  IF p_from_persona_id = p_to_persona_id THEN
    RAISE EXCEPTION '不能添加同一个角色自己为好友';
  END IF;

  SELECT id, user_id, name, display_name, status, category
  INTO v_from
  FROM public.personas
  WHERE id = p_from_persona_id;

  IF NOT FOUND OR v_from.user_id <> v_uid THEN
    RAISE EXCEPTION '所选发起角色不存在或不属于当前账号';
  END IF;

  SELECT id, user_id, name, display_name, status, category, is_public
  INTO v_to
  FROM public.personas
  WHERE id = p_to_persona_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION '目标角色不存在或已被移除';
  END IF;

  v_is_ai_auto := (
    v_to.category = 'ai'
    AND v_to.status = 'approved'
    AND (v_to.is_public = true OR v_to.user_id IS NULL OR v_to.user_id = v_uid)
  );

  IF NOT v_is_ai_auto THEN
    IF v_from.status <> 'approved' THEN
      RAISE EXCEPTION '当前发起角色尚未通过审核，请等待审核通过或切换已过审/公开领用角色后再添加好友';
    END IF;
    IF v_to.status <> 'approved' THEN
      RAISE EXCEPTION '对方角色尚未通过审核，暂不可添加好友';
    END IF;
  END IF;

  v_from_name := COALESCE(NULLIF(TRIM(v_from.display_name), ''), v_from.name, '旅人');
  v_to_name := COALESCE(NULLIF(TRIM(v_to.display_name), ''), v_to.name, '旅人');

  SELECT *
  INTO v_existing
  FROM public.friendships
  WHERE LEAST(persona_id, friend_persona_id) = LEAST(p_from_persona_id, p_to_persona_id)
    AND GREATEST(persona_id, friend_persona_id) = GREATEST(p_from_persona_id, p_to_persona_id)
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.status = 'accepted' THEN
      RETURN jsonb_build_object(
        'success', true,
        'status', 'accepted',
        'autoAccepted', true,
        'alreadyFriends', true,
        'friendshipId', v_existing.id,
        'message', '你们已经是好友了 ✨'
      );
    ELSIF v_existing.status = 'blocked' THEN
      RAISE EXCEPTION '当前无法向该角色发送好友申请';
    ELSIF v_existing.status = 'pending' THEN
      -- 对方之前已经向我发送申请 -> 自动双向通过
      IF v_existing.persona_id = p_to_persona_id AND v_existing.friend_persona_id = p_from_persona_id THEN
        UPDATE public.friendships
        SET status = 'accepted', updated_at = NOW()
        WHERE id = v_existing.id;

        IF v_to.user_id IS NOT NULL AND v_to.user_id <> v_uid THEN
          INSERT INTO public.notifications (user_id, type, title, message, content, metadata)
          VALUES (
            v_to.user_id,
            'friend_accepted',
            '好友申请已通过',
            format('【%s】已同意你的好友申请，现在可以开启私聊啦', v_from_name),
            format('【%s】已通过【%s】的好友请求 ✨', v_from_name, v_to_name),
            jsonb_build_object(
              'friendshipId', v_existing.id,
              'fromPersonaId', p_from_persona_id,
              'toPersonaId', p_to_persona_id
            )
          );
        END IF;

        RETURN jsonb_build_object(
          'success', true,
          'status', 'accepted',
          'autoAccepted', true,
          'friendshipId', v_existing.id,
          'message', '对方此前已向你发出申请，已自动互加为好友 ✨'
        );
      ELSE
        RETURN jsonb_build_object(
          'success', true,
          'status', 'pending',
          'autoAccepted', false,
          'alreadyPending', true,
          'friendshipId', v_existing.id,
          'message', '好友申请已发送，请等待对方确认'
        );
      END IF;
    END IF;
  END IF;

  INSERT INTO public.friendships (
    user_id, persona_id, friend_persona_id, status, request_message
  ) VALUES (
    v_uid,
    p_from_persona_id,
    p_to_persona_id,
    CASE WHEN v_is_ai_auto THEN 'accepted' ELSE 'pending' END,
    v_clean_msg
  )
  RETURNING * INTO v_inserted;

  IF NOT v_is_ai_auto AND v_to.user_id IS NOT NULL AND v_to.user_id <> v_uid THEN
    INSERT INTO public.notifications (user_id, type, title, message, content, metadata)
    VALUES (
      v_to.user_id,
      'friend_request',
      '收到新的好友申请',
      format('【%s】请求与你的角色【%s】成为好友%s',
        v_from_name,
        v_to_name,
        CASE WHEN v_clean_msg <> '' THEN '：' || v_clean_msg ELSE '' END
      ),
      v_clean_msg,
      jsonb_build_object(
        'friendshipId', v_inserted.id,
        'fromPersonaId', p_from_persona_id,
        'toPersonaId', p_to_persona_id
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'status', v_inserted.status,
    'autoAccepted', v_is_ai_auto,
    'friendshipId', v_inserted.id,
    'message', CASE WHEN v_is_ai_auto THEN '已添加 AI 角色为好友，可立即发起私聊 ✨' ELSE '好友申请已发送 ✨' END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_send_friend_request(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_send_friend_request(UUID, UUID, TEXT) TO authenticated;
