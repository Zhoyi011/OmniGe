-- ============================================================================
-- 万物阁 OmniGe 2026-12-15 群聊角色实时水合 + 好友系统加固 + 独立私聊表迁移
-- 目标：
--   1. 修复群聊实时消息因 personas RLS / Replica Identity 缺失导致显示“旅人”问题
--   2. 为私聊提供独立 UUID 主键 / dm_key 索引的表 public.private_messages（彻底解决 messages.room_id 为 UUID 导致的 22P02 失败）
--   3. 加固 friendships / notifications RLS，新增双向唯一索引防重复冲突
--   4. 提供 SECURITY DEFINER RPC：好友申请/审批/解除 + 私聊发送/已读/撤回/软删除，并自动派发通知
-- 可安全重复执行（幂等），兼容 20261214_role_review_reports.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. 辅助函数：角色归属校验（避免 RLS 递归）
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_persona_owner(
  p_persona_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_persona_id IS NULL OR p_user_id IS NULL THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.personas p
      WHERE p.id = p_persona_id
        AND p.user_id = p_user_id
    )
  END;
$$;

-- ----------------------------------------------------------------------------
-- 2. 独立私聊消息表 public.private_messages（不再借用群聊 UUID rooms/messages）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.private_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dm_key TEXT NOT NULL,
  sender_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_persona_id UUID NOT NULL REFERENCES public.personas(id) ON DELETE CASCADE,
  receiver_user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  receiver_persona_id UUID NOT NULL REFERENCES public.personas(id) ON DELETE CASCADE,
  speak_mode TEXT NOT NULL DEFAULT 'character' CHECK (speak_mode IN ('character', 'self')),
  content TEXT NOT NULL,
  is_action BOOLEAN NOT NULL DEFAULT false,
  is_emoji BOOLEAN NOT NULL DEFAULT false,
  emoji_url TEXT,
  is_audio BOOLEAN NOT NULL DEFAULT false,
  audio_url TEXT,
  audio_duration NUMERIC,
  reply_to UUID REFERENCES public.private_messages(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT false,
  read_at TIMESTAMPTZ,
  is_recalled BOOLEAN NOT NULL DEFAULT false,
  is_deleted_by_sender BOOLEAN NOT NULL DEFAULT false,
  is_deleted_by_receiver BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_private_messages_dm_created
  ON public.private_messages (dm_key, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_private_messages_receiver_unread
  ON public.private_messages (receiver_user_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_private_messages_pair
  ON public.private_messages (sender_persona_id, receiver_persona_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. 角色跨房间/好友/私聊可见性助手 + 更新 personas_select_policy
--    解决同群聊成员或好友即便将角色设为非公开/正在重审，消息连接仍被隐藏成“旅人”的问题
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_persona_visible_to_user(
  p_persona_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_persona_id IS NULL OR p_user_id IS NULL THEN false
    ELSE (
      -- 同群活跃成员可见
      EXISTS (
        SELECT 1
        FROM public.room_members rm_target
        JOIN public.room_members rm_me
          ON rm_target.room_id = rm_me.room_id
        WHERE rm_target.persona_id = p_persona_id
          AND rm_target.status = 'active'
          AND rm_me.user_id = p_user_id
          AND rm_me.status = 'active'
      )
      -- 房主对本房活跃成员可见
      OR EXISTS (
        SELECT 1
        FROM public.room_members rm_target
        JOIN public.rooms r
          ON r.id = rm_target.room_id
        WHERE rm_target.persona_id = p_persona_id
          AND rm_target.status = 'active'
          AND r.creator_user_id = p_user_id
      )
      -- 好友或待确认好友申请双方互相可见
      OR EXISTS (
        SELECT 1
        FROM public.friendships f
        JOIN public.personas my_p
          ON my_p.user_id = p_user_id
        WHERE f.status IN ('pending', 'accepted')
          AND (
            (f.persona_id = p_persona_id AND f.friend_persona_id = my_p.id)
            OR
            (f.friend_persona_id = p_persona_id AND f.persona_id = my_p.id)
          )
      )
      -- 私聊历史消息参与者互相可见
      OR EXISTS (
        SELECT 1
        FROM public.private_messages pm
        WHERE (pm.sender_persona_id = p_persona_id OR pm.receiver_persona_id = p_persona_id)
          AND (pm.sender_user_id = p_user_id OR pm.receiver_user_id = p_user_id)
      )
    )
  END;
$$;

DROP POLICY IF EXISTS "personas_select_policy" ON public.personas;
CREATE POLICY "personas_select_policy" ON public.personas FOR SELECT TO authenticated
  USING (
    (status = 'approved' AND is_public = true)
    OR user_id = auth.uid()
    OR public.is_app_admin()
    OR public.is_persona_visible_to_user(id, auth.uid())
  );

-- ----------------------------------------------------------------------------
-- 4. 开启 Realtime 与 REPLICA IDENTITY FULL（确保实时事件携带完整行上下文）
-- ----------------------------------------------------------------------------
ALTER TABLE public.messages REPLICA IDENTITY FULL;
ALTER TABLE public.friendships REPLICA IDENTITY FULL;
ALTER TABLE public.notifications REPLICA IDENTITY FULL;
ALTER TABLE public.private_messages REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.messages; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.friendships; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.private_messages; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 5. 清理历史重复/反向重复好友记录并建立双向唯一约束
-- ----------------------------------------------------------------------------
DELETE FROM public.friendships f1
USING public.friendships f2
WHERE LEAST(f1.persona_id, f1.friend_persona_id) = LEAST(f2.persona_id, f2.friend_persona_id)
  AND GREATEST(f1.persona_id, f1.friend_persona_id) = GREATEST(f2.persona_id, f2.friend_persona_id)
  AND f1.id <> f2.id
  AND (
    (CASE f1.status WHEN 'accepted' THEN 3 WHEN 'blocked' THEN 2 ELSE 1 END)
    < (CASE f2.status WHEN 'accepted' THEN 3 WHEN 'blocked' THEN 2 ELSE 1 END)
    OR (
      (CASE f1.status WHEN 'accepted' THEN 3 WHEN 'blocked' THEN 2 ELSE 1 END)
      = (CASE f2.status WHEN 'accepted' THEN 3 WHEN 'blocked' THEN 2 ELSE 1 END)
      AND (f1.created_at < f2.created_at OR (f1.created_at = f2.created_at AND f1.id < f2.id))
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_friendships_pair_unique
  ON public.friendships (LEAST(persona_id, friend_persona_id), GREATEST(persona_id, friend_persona_id));

-- ----------------------------------------------------------------------------
-- 6. 收紧 friendships / notifications / private_messages RLS 与触发器保护
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_friendship_mutations()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN := public.is_app_admin(v_uid);
  v_target_ai BOOLEAN := false;
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF v_uid IS NULL THEN
      RAISE EXCEPTION '请先登录';
    END IF;
    IF NOT public.is_user_active_not_restricted(v_uid) THEN
      RAISE EXCEPTION '当前账号已被封禁或冻结，无法进行好友操作';
    END IF;

    IF TG_OP = 'INSERT' THEN
      IF NOT v_is_admin AND NOT public.is_persona_owner(NEW.persona_id, v_uid) THEN
        RAISE EXCEPTION '只能使用自己的角色发起好友申请';
      END IF;
      NEW.user_id := COALESCE(NEW.user_id, v_uid);
      IF NOT v_is_admin THEN
        NEW.user_id := v_uid;
        SELECT (p.category = 'ai' AND p.status = 'approved' AND (p.is_public = true OR p.user_id = v_uid))
        INTO v_target_ai
        FROM public.personas p
        WHERE p.id = NEW.friend_persona_id;

        IF NOT COALESCE(v_target_ai, false) THEN
          NEW.status := 'pending';
        ELSIF NEW.status IS NULL THEN
          NEW.status := 'accepted';
        END IF;
      END IF;
      RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
      IF NEW.persona_id IS DISTINCT FROM OLD.persona_id
         OR NEW.friend_persona_id IS DISTINCT FROM OLD.friend_persona_id THEN
        RAISE EXCEPTION '不可变更好友关系双方角色';
      END IF;
      IF NOT v_is_admin AND NEW.status IS DISTINCT FROM OLD.status THEN
        IF OLD.status = 'pending' AND NEW.status = 'accepted' THEN
          IF NOT public.is_persona_owner(OLD.friend_persona_id, v_uid) THEN
            RAISE EXCEPTION '仅接收方角色拥有者可同意好友申请';
          END IF;
        ELSIF NEW.status <> 'blocked' OR (NOT public.is_persona_owner(OLD.persona_id, v_uid) AND NOT public.is_persona_owner(OLD.friend_persona_id, v_uid)) THEN
          RAISE EXCEPTION '无权修改好友关系状态';
        END IF;
      END IF;
      NEW.updated_at := NOW();
      RETURN NEW;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_friendship_mutations ON public.friendships;
CREATE TRIGGER trg_guard_friendship_mutations
BEFORE INSERT OR UPDATE ON public.friendships
FOR EACH ROW EXECUTE FUNCTION public.guard_friendship_mutations();

ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "friendships_all" ON public.friendships;
DROP POLICY IF EXISTS "friendships_select_policy" ON public.friendships;
DROP POLICY IF EXISTS "friendships_insert_policy" ON public.friendships;
DROP POLICY IF EXISTS "friendships_update_policy" ON public.friendships;
DROP POLICY IF EXISTS "friendships_delete_policy" ON public.friendships;

CREATE POLICY "friendships_select_policy" ON public.friendships FOR SELECT TO authenticated
  USING (
    public.is_persona_owner(persona_id)
    OR public.is_persona_owner(friend_persona_id)
    OR user_id = auth.uid()
    OR public.is_app_admin()
  );

CREATE POLICY "friendships_insert_policy" ON public.friendships FOR INSERT TO authenticated
  WITH CHECK (
    (
      public.is_user_active_not_restricted()
      AND public.is_persona_owner(persona_id)
    )
    OR public.is_app_admin()
  );

CREATE POLICY "friendships_update_policy" ON public.friendships FOR UPDATE TO authenticated
  USING (
    (
      public.is_user_active_not_restricted()
      AND (public.is_persona_owner(persona_id) OR public.is_persona_owner(friend_persona_id))
    )
    OR public.is_app_admin()
  )
  WITH CHECK (
    (
      public.is_user_active_not_restricted()
      AND (public.is_persona_owner(persona_id) OR public.is_persona_owner(friend_persona_id))
    )
    OR public.is_app_admin()
  );

CREATE POLICY "friendships_delete_policy" ON public.friendships FOR DELETE TO authenticated
  USING (
    (
      public.is_user_active_not_restricted()
      AND (public.is_persona_owner(persona_id) OR public.is_persona_owner(friend_persona_id))
    )
    OR public.is_app_admin()
  );

-- notifications 收紧：普通用户仅可读写自己的通知，跨用户派发通过 SECURITY DEFINER RPC 完成；管理员仍可代发公告/审核通知
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "notifications_all" ON public.notifications;
DROP POLICY IF EXISTS "notifications_select_policy" ON public.notifications;
DROP POLICY IF EXISTS "notifications_insert_policy" ON public.notifications;
DROP POLICY IF EXISTS "notifications_update_policy" ON public.notifications;
DROP POLICY IF EXISTS "notifications_delete_policy" ON public.notifications;

CREATE POLICY "notifications_select_policy" ON public.notifications FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin());

CREATE POLICY "notifications_insert_policy" ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR public.is_app_admin());

CREATE POLICY "notifications_update_policy" ON public.notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_app_admin());

CREATE POLICY "notifications_delete_policy" ON public.notifications FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin());

-- private_messages 严格 RLS：仅发送/接收双方可读可更新，写入建议走 rpc_send_private_message
ALTER TABLE public.private_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "private_messages_select_policy" ON public.private_messages;
DROP POLICY IF EXISTS "private_messages_insert_policy" ON public.private_messages;
DROP POLICY IF EXISTS "private_messages_update_policy" ON public.private_messages;
DROP POLICY IF EXISTS "private_messages_delete_policy" ON public.private_messages;

CREATE POLICY "private_messages_select_policy" ON public.private_messages FOR SELECT TO authenticated
  USING (
    sender_user_id = auth.uid()
    OR receiver_user_id = auth.uid()
    OR public.is_persona_owner(sender_persona_id)
    OR public.is_persona_owner(receiver_persona_id)
    OR public.is_app_admin()
  );

CREATE POLICY "private_messages_insert_policy" ON public.private_messages FOR INSERT TO authenticated
  WITH CHECK (
    (
      public.is_user_active_not_restricted()
      AND sender_user_id = auth.uid()
      AND public.is_persona_owner(sender_persona_id)
    )
    OR public.is_app_admin()
  );

CREATE POLICY "private_messages_update_policy" ON public.private_messages FOR UPDATE TO authenticated
  USING (
    sender_user_id = auth.uid()
    OR receiver_user_id = auth.uid()
    OR public.is_app_admin()
  )
  WITH CHECK (
    sender_user_id = auth.uid()
    OR receiver_user_id = auth.uid()
    OR public.is_app_admin()
  );

CREATE POLICY "private_messages_delete_policy" ON public.private_messages FOR DELETE TO authenticated
  USING (
    sender_user_id = auth.uid()
    OR public.is_app_admin()
  );

-- ----------------------------------------------------------------------------
-- 7. 好友系统安全 RPC：发送申请（含反向自动同意与通知派发）/ 审批 / 解除
-- ----------------------------------------------------------------------------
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
    IF v_to.user_id = v_uid THEN
      RAISE EXCEPTION '不能添加自己账号下的其他真人角色为好友';
    END IF;
    IF v_from.status <> 'approved' THEN
      RAISE EXCEPTION '当前发起角色尚未通过审核，请等待审核通过或切换已过审/公开领用角色后再添加好友';
    END IF;
    IF v_to.status <> 'approved' THEN
      RAISE EXCEPTION '对方角色尚未通过审核，暂不可添加好友';
    END IF;
    IF v_to.is_public = false THEN
      -- 非公开角色仍允许在同群聊或持有好友码场景通过 id 添加；若已被封禁则拦截
      NULL;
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
        'friendshipId', v_existing.id,
        'message', '你们已经是好友了 ✨'
      );
    ELSIF v_existing.status = 'blocked' THEN
      RAISE EXCEPTION '当前无法向该角色发送好友申请';
    ELSIF v_existing.status = 'pending' THEN
      -- 对方之前已经向我发送申请 -> 自动双向通过！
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

CREATE OR REPLACE FUNCTION public.rpc_respond_friend_request(
  p_request_id UUID,
  p_action TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_act TEXT := LOWER(TRIM(COALESCE(p_action, '')));
  v_req RECORD;
  v_from RECORD;
  v_to RECORD;
  v_to_name TEXT;
  v_from_name TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录';
  END IF;
  IF NOT public.is_user_active_not_restricted(v_uid) THEN
    RAISE EXCEPTION '当前账号已被封禁或冻结，无法处理好友申请';
  END IF;
  IF v_act NOT IN ('accept', 'reject', 'cancel') THEN
    RAISE EXCEPTION '不支持的操作类型';
  END IF;

  SELECT * INTO v_req
  FROM public.friendships
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '该好友申请不存在或已被处理';
  END IF;

  SELECT id, user_id, name, display_name INTO v_from FROM public.personas WHERE id = v_req.persona_id;
  SELECT id, user_id, name, display_name INTO v_to FROM public.personas WHERE id = v_req.friend_persona_id;

  IF v_act IN ('accept', 'reject') THEN
    IF v_to.user_id IS DISTINCT FROM v_uid AND NOT public.is_app_admin(v_uid) THEN
      RAISE EXCEPTION '仅接收方角色拥有者可处理该好友申请';
    END IF;
  ELSIF v_act = 'cancel' THEN
    IF v_from.user_id IS DISTINCT FROM v_uid AND NOT public.is_app_admin(v_uid) THEN
      RAISE EXCEPTION '仅申请发起方可撤回申请';
    END IF;
  END IF;

  IF v_act = 'accept' THEN
    IF v_req.status = 'accepted' THEN
      RETURN jsonb_build_object('success', true, 'message', '你们已经是好友了 ✨');
    END IF;
    UPDATE public.friendships
    SET status = 'accepted', updated_at = NOW()
    WHERE id = p_request_id;

    v_to_name := COALESCE(NULLIF(TRIM(v_to.display_name), ''), v_to.name, '旅人');
    v_from_name := COALESCE(NULLIF(TRIM(v_from.display_name), ''), v_from.name, '旅人');

    IF v_from.user_id IS NOT NULL AND v_from.user_id <> v_uid THEN
      INSERT INTO public.notifications (user_id, type, title, message, content, metadata)
      VALUES (
        v_from.user_id,
        'friend_accepted',
        '好友申请已通过',
        format('【%s】已同意【%s】的好友申请，快去私聊打个招呼吧 ✨', v_to_name, v_from_name),
        format('【%s】已同意你的好友申请', v_to_name),
        jsonb_build_object(
          'friendshipId', v_req.id,
          'fromPersonaId', v_req.persona_id,
          'toPersonaId', v_req.friend_persona_id
        )
      );
    END IF;

    RETURN jsonb_build_object('success', true, 'message', '已同意好友申请 ✨');
  ELSE
    DELETE FROM public.friendships WHERE id = p_request_id;
    RETURN jsonb_build_object(
      'success', true,
      'message', CASE WHEN v_act = 'cancel' THEN '已撤回好友申请' ELSE '已忽略好友申请' END
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_remove_friend(
  p_friend_persona_id UUID,
  p_my_persona_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_deleted INT := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录';
  END IF;
  IF NOT public.is_user_active_not_restricted(v_uid) THEN
    RAISE EXCEPTION '当前账号已被封禁或冻结，无法解除好友';
  END IF;

  WITH target_rows AS (
    SELECT f.id
    FROM public.friendships f
    JOIN public.personas mp
      ON mp.user_id = v_uid
     AND (p_my_persona_id IS NULL OR mp.id = p_my_persona_id)
    WHERE (f.persona_id = mp.id AND f.friend_persona_id = p_friend_persona_id)
       OR (f.friend_persona_id = mp.id AND f.persona_id = p_friend_persona_id)
  )
  DELETE FROM public.friendships f
  USING target_rows tr
  WHERE f.id = tr.id;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  RETURN jsonb_build_object('success', true, 'deleted', v_deleted, 'message', '已解除好友关系');
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. 独立私聊安全 RPC：发送私聊 / 标记已读 / 撤回 / 软删除
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_send_private_message(
  p_sender_persona_id UUID,
  p_receiver_persona_id UUID,
  p_content TEXT,
  p_speak_mode TEXT DEFAULT 'character',
  p_is_action BOOLEAN DEFAULT false,
  p_is_emoji BOOLEAN DEFAULT false,
  p_emoji_url TEXT DEFAULT NULL,
  p_is_audio BOOLEAN DEFAULT false,
  p_audio_url TEXT DEFAULT NULL,
  p_audio_duration NUMERIC DEFAULT NULL,
  p_reply_to UUID DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_sender RECORD;
  v_receiver RECORD;
  v_dm_key TEXT;
  v_is_allowed BOOLEAN := false;
  v_speak TEXT;
  v_inserted RECORD;
  v_merged_meta JSONB;
  v_sender_num INT;
  v_is_orig BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录';
  END IF;
  IF NOT public.is_user_active_not_restricted(v_uid) THEN
    RAISE EXCEPTION '当前账号已被封禁或冻结，无法发送私聊消息';
  END IF;
  IF p_sender_persona_id IS NULL OR p_receiver_persona_id IS NULL THEN
    RAISE EXCEPTION '缺少发送或接收角色参数';
  END IF;
  IF p_sender_persona_id = p_receiver_persona_id THEN
    RAISE EXCEPTION '不能向当前同一张角色卡发送私聊';
  END IF;
  IF TRIM(COALESCE(p_content, '')) = '' AND NOT COALESCE(p_is_emoji, false) AND NOT COALESCE(p_is_audio, false) THEN
    RAISE EXCEPTION '消息内容不能为空';
  END IF;

  SELECT id, user_id, name, display_name, avatar_url, category, role_mode, ai_origin, instance_number, same_name_number, equipped, level, title
  INTO v_sender
  FROM public.personas
  WHERE id = p_sender_persona_id;

  IF NOT FOUND OR v_sender.user_id <> v_uid THEN
    RAISE EXCEPTION '发送角色不存在或不属于当前账号';
  END IF;

  SELECT id, user_id, name, display_name, category, is_public, status
  INTO v_receiver
  FROM public.personas
  WHERE id = p_receiver_persona_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION '私聊对象角色不存在';
  END IF;

  IF v_receiver.category = 'ai' AND v_receiver.status = 'approved'
     AND (v_receiver.is_public = true OR v_receiver.user_id IS NULL OR v_receiver.user_id = v_uid) THEN
    v_is_allowed := true;
  ELSE
    SELECT EXISTS (
      SELECT 1
      FROM public.friendships f
      WHERE f.status = 'accepted'
        AND LEAST(f.persona_id, f.friend_persona_id) = LEAST(p_sender_persona_id, p_receiver_persona_id)
        AND GREATEST(f.persona_id, f.friend_persona_id) = GREATEST(p_sender_persona_id, p_receiver_persona_id)
    ) INTO v_is_allowed;
  END IF;

  IF NOT v_is_allowed THEN
    RAISE EXCEPTION '尚未与对方成为好友，请先通过好友申请后再发起私聊';
  END IF;

  v_dm_key := 'dm:' || LEAST(p_sender_persona_id::TEXT, p_receiver_persona_id::TEXT)
              || ':' || GREATEST(p_sender_persona_id::TEXT, p_receiver_persona_id::TEXT);

  v_speak := CASE WHEN LOWER(TRIM(COALESCE(p_speak_mode, 'character'))) = 'self' THEN 'self' ELSE 'character' END;

  v_is_orig := (v_sender.category = 'original')
               OR (v_sender.category = 'ai' AND COALESCE(v_sender.ai_origin, 'original') = 'original');
  v_sender_num := CASE
    WHEN v_is_orig THEN NULL
    ELSE COALESCE(v_sender.instance_number, v_sender.same_name_number)
  END;

  v_merged_meta := COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object(
    'speakerMode', v_speak,
    'personaName', v_sender.name,
    'personaDisplayName', COALESCE(NULLIF(TRIM(v_sender.display_name), ''), v_sender.name),
    'personaAvatar', v_sender.avatar_url,
    'personaCategory', COALESCE(v_sender.category, CASE WHEN v_sender.role_mode = 'oc' THEN 'original' ELSE 'public' END),
    'personaRoleMode', COALESCE(v_sender.role_mode, 'normal'),
    'personaAiOrigin', v_sender.ai_origin,
    'personaInstanceNumber', v_sender_num
  );

  INSERT INTO public.private_messages (
    dm_key,
    sender_user_id,
    sender_persona_id,
    receiver_user_id,
    receiver_persona_id,
    speak_mode,
    content,
    is_action,
    is_emoji,
    emoji_url,
    is_audio,
    audio_url,
    audio_duration,
    reply_to,
    metadata
  ) VALUES (
    v_dm_key,
    v_uid,
    p_sender_persona_id,
    v_receiver.user_id,
    p_receiver_persona_id,
    v_speak,
    LEFT(COALESCE(p_content, ''), 4000),
    COALESCE(p_is_action, false),
    COALESCE(p_is_emoji, false),
    p_emoji_url,
    COALESCE(p_is_audio, false),
    p_audio_url,
    p_audio_duration,
    p_reply_to,
    v_merged_meta
  )
  RETURNING * INTO v_inserted;

  RETURN to_jsonb(v_inserted) || jsonb_build_object(
    'sender_persona', jsonb_build_object(
      'id', v_sender.id,
      'name', v_sender.name,
      'display_name', v_sender.display_name,
      'avatar_url', v_sender.avatar_url,
      'category', v_sender.category,
      'role_mode', v_sender.role_mode,
      'ai_origin', v_sender.ai_origin,
      'instance_number', v_sender.instance_number,
      'same_name_number', v_sender.same_name_number,
      'equipped', v_sender.equipped,
      'level', v_sender.level,
      'title', v_sender.title
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_mark_dm_read(p_dm_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_updated INT := 0;
BEGIN
  IF v_uid IS NULL OR NULLIF(TRIM(COALESCE(p_dm_key, '')), '') IS NULL THEN
    RETURN jsonb_build_object('success', false, 'updated', 0);
  END IF;

  UPDATE public.private_messages
  SET is_read = true,
      read_at = NOW()
  WHERE dm_key = p_dm_key
    AND receiver_user_id = v_uid
    AND is_read = false;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN jsonb_build_object('success', true, 'updated', v_updated);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_recall_private_message(p_message_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_msg RECORD;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '请先登录'; END IF;

  SELECT * INTO v_msg FROM public.private_messages WHERE id = p_message_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '消息不存在'; END IF;
  IF v_msg.sender_user_id <> v_uid AND NOT public.is_app_admin(v_uid) THEN
    RAISE EXCEPTION '只能撤回自己发送的消息';
  END IF;

  UPDATE public.private_messages
  SET is_recalled = true,
      content = '消息已撤回'
  WHERE id = p_message_id;

  RETURN jsonb_build_object('success', true, 'id', p_message_id, 'dmKey', v_msg.dm_key);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_delete_private_message(p_message_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_msg RECORD;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '请先登录'; END IF;

  SELECT * INTO v_msg FROM public.private_messages WHERE id = p_message_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '消息不存在'; END IF;
  IF v_msg.sender_user_id <> v_uid AND v_msg.receiver_user_id <> v_uid AND NOT public.is_app_admin(v_uid) THEN
    RAISE EXCEPTION '无权删除该私聊消息';
  END IF;

  UPDATE public.private_messages
  SET
    is_deleted_by_sender = CASE WHEN sender_user_id = v_uid THEN true ELSE is_deleted_by_sender END,
    is_deleted_by_receiver = CASE WHEN receiver_user_id = v_uid THEN true ELSE is_deleted_by_receiver END
  WHERE id = p_message_id;

  RETURN jsonb_build_object('success', true, 'id', p_message_id);
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. 最小权限授权与 Schema 缓存刷新
-- ----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON public.private_messages TO authenticated;

REVOKE ALL ON FUNCTION public.guard_friendship_mutations() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_send_friend_request(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_respond_friend_request(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_remove_friend(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_send_private_message(UUID, UUID, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT, BOOLEAN, TEXT, NUMERIC, UUID, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_mark_dm_read(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_recall_private_message(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_delete_private_message(UUID) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_persona_owner(UUID, UUID) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.is_persona_visible_to_user(UUID, UUID) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.rpc_send_friend_request(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_respond_friend_request(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_remove_friend(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_send_private_message(UUID, UUID, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT, BOOLEAN, TEXT, NUMERIC, UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_mark_dm_read(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_recall_private_message(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_delete_private_message(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
