-- 20261236_mailbox_event_notifications.sql
-- 将人类角色入群申请、AI 入群邀请及审批结果自动持久化写入 public.notifications（供站内信封邮件箱全量聚合）
-- 幂等执行，使用 SECURITY DEFINER 确保跨用户通知派发不受 notifications RLS 限制。

CREATE OR REPLACE FUNCTION public.tg_notify_room_member_events()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_room_name TEXT;
  v_persona_name TEXT;
  v_manager_uid UUID;
  v_msg TEXT;
BEGIN
  SELECT COALESCE(NULLIF(TRIM(r.name), ''), '万物阁群聊')
    INTO v_room_name
  FROM public.rooms r
  WHERE r.id = COALESCE(NEW.room_id, OLD.room_id);

  IF TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
    SELECT COALESCE(NULLIF(TRIM(p.display_name), ''), p.name, '旅人')
      INTO v_persona_name
    FROM public.personas p
    WHERE p.id = NEW.persona_id;

    v_msg := format(
      '【%s】申请加入群聊「%s」%s',
      COALESCE(v_persona_name, '旅人'),
      COALESCE(v_room_name, '万物阁群聊'),
      CASE WHEN COALESCE(TRIM(NEW.application_message), '') <> ''
        THEN '，附言：「' || LEFT(TRIM(NEW.application_message), 120) || '」'
        ELSE '。'
      END
    );

    FOR v_manager_uid IN
      SELECT DISTINCT uid FROM (
        SELECT r.creator_user_id AS uid
        FROM public.rooms r
        WHERE r.id = NEW.room_id AND r.creator_user_id IS NOT NULL
        UNION
        SELECT rm.user_id AS uid
        FROM public.room_members rm
        WHERE rm.room_id = NEW.room_id
          AND rm.status = 'active'
          AND rm.role IN ('owner', 'admin')
          AND rm.user_id IS NOT NULL
      ) mgr
      WHERE uid <> NEW.user_id
    LOOP
      INSERT INTO public.notifications (user_id, type, title, message, content, metadata)
      VALUES (
        v_manager_uid,
        'room_join_request',
        format('入群申请 · %s', COALESCE(v_room_name, '万物阁群聊')),
        v_msg,
        v_msg,
        jsonb_build_object(
          'roomId', NEW.room_id::TEXT,
          'roomName', COALESCE(v_room_name, '万物阁群聊'),
          'memberId', NEW.id::TEXT,
          'applicantUserId', NEW.user_id::TEXT,
          'applicantName', COALESCE(v_persona_name, '旅人'),
          'isAi', false
        )
      );
    END LOOP;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'pending' AND NEW.status = 'active' AND NEW.user_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(TRIM(p.display_name), ''), p.name, '你的角色')
      INTO v_persona_name
    FROM public.personas p
    WHERE p.id = NEW.persona_id;

    v_msg := format('你为角色「%s」提交的群聊「%s」入群申请已获批准，现在可以进入聊天啦。', COALESCE(v_persona_name, '角色'), COALESCE(v_room_name, '万物阁群聊'));
    INSERT INTO public.notifications (user_id, type, title, message, content, metadata)
    VALUES (
      NEW.user_id,
      'room_join_approved',
      format('入群申请已通过 · %s', COALESCE(v_room_name, '万物阁群聊')),
      v_msg,
      v_msg,
      jsonb_build_object(
        'roomId', NEW.room_id::TEXT,
        'roomName', COALESCE(v_room_name, '万物阁群聊'),
        'isAi', false
      )
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' AND OLD.status = 'pending' AND OLD.user_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(TRIM(p.display_name), ''), p.name, '你的角色')
      INTO v_persona_name
    FROM public.personas p
    WHERE p.id = OLD.persona_id;

    v_msg := format('你为角色「%s」提交的群聊「%s」入群申请暂未通过。', COALESCE(v_persona_name, '角色'), COALESCE(v_room_name, '万物阁群聊'));
    INSERT INTO public.notifications (user_id, type, title, message, content, metadata)
    VALUES (
      OLD.user_id,
      'room_join_rejected',
      format('入群申请未通过 · %s', COALESCE(v_room_name, '万物阁群聊')),
      v_msg,
      v_msg,
      jsonb_build_object(
        'roomId', OLD.room_id::TEXT,
        'roomName', COALESCE(v_room_name, '万物阁群聊'),
        'isAi', false
      )
    );
    RETURN OLD;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_room_member_events ON public.room_members;
CREATE TRIGGER trg_notify_room_member_events
AFTER INSERT OR UPDATE OF status OR DELETE ON public.room_members
FOR EACH ROW
EXECUTE FUNCTION public.tg_notify_room_member_events();

CREATE OR REPLACE FUNCTION public.tg_notify_room_ai_member_events()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_room_name TEXT;
  v_ai_name TEXT;
  v_manager_uid UUID;
  v_msg TEXT;
BEGIN
  SELECT COALESCE(NULLIF(TRIM(r.name), ''), '万物阁群聊')
    INTO v_room_name
  FROM public.rooms r
  WHERE r.id = NEW.room_id;

  SELECT COALESCE(NULLIF(TRIM(a.name), ''), 'AI 共演角色')
    INTO v_ai_name
  FROM public.ai_personas a
  WHERE a.id = NEW.ai_persona_id;

  IF (TG_OP = 'INSERT' AND NEW.status = 'pending')
     OR (TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'pending') THEN
    v_msg := format(
      '成员申请邀请 AI 角色【%s】加入群聊「%s」参与共演%s',
      COALESCE(v_ai_name, 'AI 角色'),
      COALESCE(v_room_name, '万物阁群聊'),
      CASE WHEN COALESCE(TRIM(NEW.application_message), '') <> ''
        THEN '，说明：「' || LEFT(TRIM(NEW.application_message), 120) || '」'
        ELSE '。'
      END
    );

    FOR v_manager_uid IN
      SELECT DISTINCT uid FROM (
        SELECT r.creator_user_id AS uid
        FROM public.rooms r
        WHERE r.id = NEW.room_id AND r.creator_user_id IS NOT NULL
        UNION
        SELECT rm.user_id AS uid
        FROM public.room_members rm
        WHERE rm.room_id = NEW.room_id
          AND rm.status = 'active'
          AND rm.role IN ('owner', 'admin')
          AND rm.user_id IS NOT NULL
      ) mgr
      WHERE NEW.added_by_user_id IS NULL OR uid <> NEW.added_by_user_id
    LOOP
      INSERT INTO public.notifications (user_id, type, title, message, content, metadata)
      VALUES (
        v_manager_uid,
        'room_ai_join_request',
        format('AI 入群邀请 · %s', COALESCE(v_room_name, '万物阁群聊')),
        v_msg,
        v_msg,
        jsonb_build_object(
          'roomId', NEW.room_id::TEXT,
          'roomName', COALESCE(v_room_name, '万物阁群聊'),
          'aiPersonaId', NEW.ai_persona_id::TEXT,
          'applicantUserId', COALESCE(NEW.added_by_user_id::TEXT, ''),
          'applicantName', COALESCE(v_ai_name, 'AI 角色'),
          'isAi', true
        )
      );
    END LOOP;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'pending' AND NEW.status IN ('active', 'rejected') AND NEW.added_by_user_id IS NOT NULL THEN
    IF NEW.status = 'active' THEN
      v_msg := format('你邀请的 AI 角色「%s」已获批准加入群聊「%s」参与共演。', COALESCE(v_ai_name, 'AI 角色'), COALESCE(v_room_name, '万物阁群聊'));
    ELSE
      v_msg := format('你邀请的 AI 角色「%s」加入群聊「%s」的申请暂未通过。', COALESCE(v_ai_name, 'AI 角色'), COALESCE(v_room_name, '万物阁群聊'));
    END IF;

    INSERT INTO public.notifications (user_id, type, title, message, content, metadata)
    VALUES (
      NEW.added_by_user_id,
      CASE WHEN NEW.status = 'active' THEN 'room_join_approved' ELSE 'room_join_rejected' END,
      CASE WHEN NEW.status = 'active'
        THEN format('AI 入群已通过 · %s', COALESCE(v_room_name, '万物阁群聊'))
        ELSE format('AI 入群未通过 · %s', COALESCE(v_room_name, '万物阁群聊'))
      END,
      v_msg,
      v_msg,
      jsonb_build_object(
        'roomId', NEW.room_id::TEXT,
        'roomName', COALESCE(v_room_name, '万物阁群聊'),
        'aiPersonaId', NEW.ai_persona_id::TEXT,
        'isAi', true
      )
    );
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_room_ai_member_events ON public.room_ai_members;
CREATE TRIGGER trg_notify_room_ai_member_events
AFTER INSERT OR UPDATE OF status ON public.room_ai_members
FOR EACH ROW
EXECUTE FUNCTION public.tg_notify_room_ai_member_events();
