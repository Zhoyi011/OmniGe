-- supabase/migrations/20261239_cosmetics_account_inventory_and_mailbox.sql
-- 头像框发放链路升级（账号级背包一次性道具 -> 自选角色永久解锁）与站内邮件箱联动通知
-- 原则：幂等执行、不破坏旧表/旧数据、SECURITY DEFINER 中使用 COALESCE(auth.role(), '') = 'service_role'

-- 1. 账号级装扮道具背包表（独立于商城 shop_items 外键，支持 frame 首期与 ring 等扩展槽位）
CREATE TABLE IF NOT EXISTS public.user_cosmetic_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cosmetic_id UUID NOT NULL REFERENCES public.cosmetics(id) ON DELETE CASCADE,
  slot TEXT NOT NULL
    CHECK (slot IN ('frame', 'ring', 'bubble', 'effect', 'badge')),
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  source TEXT NOT NULL DEFAULT 'admin_grant'
    CHECK (source IN ('admin_grant', 'shop_purchase', 'gift', 'event', 'system')),
  granted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  note TEXT NOT NULL DEFAULT '',
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  consumed_at TIMESTAMPTZ,
  UNIQUE (user_id, cosmetic_id)
);

CREATE INDEX IF NOT EXISTS idx_user_cosmetic_items_user_qty
  ON public.user_cosmetic_items (user_id, quantity, acquired_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_cosmetic_items_cosmetic
  ON public.user_cosmetic_items (cosmetic_id)
  WHERE quantity > 0;

-- 2. RLS：仅本人或 admin+ 可读，所有写操作统一走 SECURITY DEFINER RPC
ALTER TABLE public.user_cosmetic_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_cosmetic_items_select_owner_or_admin" ON public.user_cosmetic_items;
CREATE POLICY "user_cosmetic_items_select_owner_or_admin"
  ON public.user_cosmetic_items
  FOR SELECT
  USING (auth.uid() = user_id OR public.is_omnige_admin_or_above());

-- 自动更新 updated_at
DROP TRIGGER IF EXISTS trg_user_cosmetic_items_updated_at ON public.user_cosmetic_items;
CREATE TRIGGER trg_user_cosmetic_items_updated_at
  BEFORE UPDATE ON public.user_cosmetic_items
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_cosmetics_updated_at();

-- 3. 内部辅助函数：清理受影响角色 personas.equipped 中停用/删除的装扮引用，确保前后端一致回退无框
CREATE OR REPLACE FUNCTION public.fn_strip_cosmetic_from_personas(
  p_cosmetic_id UUID,
  p_slot TEXT,
  p_image_url TEXT DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated_count INTEGER := 0;
  v_id_text TEXT := p_cosmetic_id::TEXT;
BEGIN
  IF p_slot = 'frame' THEN
    UPDATE public.personas p
    SET equipped = COALESCE(p.equipped, '{}'::jsonb)
          - 'avatarFrame'
          - 'avatarFrameId'
          - 'avatarFrameUrl'
          - 'avatarFrameVersion',
        updated_at = now()
    WHERE p.id IN (
      SELECT pec.persona_id
      FROM public.persona_equipped_cosmetics pec
      WHERE pec.cosmetic_id = p_cosmetic_id
        AND pec.slot = 'frame'
    )
    OR (p.equipped->>'avatarFrameId') = v_id_text
    OR (
      COALESCE(TRIM(p_image_url), '') <> ''
      AND (
        (p.equipped->>'avatarFrame') = p_image_url
        OR (p.equipped->>'avatarFrameUrl') = p_image_url
      )
    );
    GET DIAGNOSTICS v_updated_count = ROW_COUNT;
  ELSIF p_slot = 'ring' THEN
    UPDATE public.personas p
    SET equipped = COALESCE(p.equipped, '{}'::jsonb)
          - 'ring'
          - 'ringId'
          - 'ringUrl',
        updated_at = now()
    WHERE p.id IN (
      SELECT pec.persona_id
      FROM public.persona_equipped_cosmetics pec
      WHERE pec.cosmetic_id = p_cosmetic_id
        AND pec.slot = 'ring'
    )
    OR (p.equipped->>'ringId') = v_id_text;
    GET DIAGNOSTICS v_updated_count = ROW_COUNT;
  ELSE
    UPDATE public.personas p
    SET equipped = COALESCE(p.equipped, '{}'::jsonb) - p_slot,
        updated_at = now()
    WHERE p.id IN (
      SELECT pec.persona_id
      FROM public.persona_equipped_cosmetics pec
      WHERE pec.cosmetic_id = p_cosmetic_id
        AND pec.slot = p_slot
    )
    OR (p.equipped->>p_slot) = v_id_text;
    GET DIAGNOSTICS v_updated_count = ROW_COUNT;
  END IF;

  RETURN v_updated_count;
END;
$$;

-- 4. RPC：管理员将装扮作为一次性道具发放到「指定账号背包」，并自动发送站内邮件通知
CREATE OR REPLACE FUNCTION public.rpc_grant_cosmetic_to_account(
  p_target_user_id UUID,
  p_cosmetic_id UUID,
  p_note TEXT DEFAULT '',
  p_allow_duplicate BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_service BOOLEAN := COALESCE(auth.role(), '') = 'service_role';
  v_is_admin BOOLEAN := public.is_omnige_admin_or_above();
  v_cosmetic RECORD;
  v_existing RECORD;
  v_item RECORD;
  v_clean_note TEXT := LEFT(TRIM(COALESCE(p_note, '')), 200);
  v_slot_label TEXT;
  v_title TEXT;
  v_msg TEXT;
BEGIN
  IF NOT v_is_service AND NOT v_is_admin THEN
    RAISE EXCEPTION '仅管理员及以上角色可向账号发放装扮';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_target_user_id) THEN
    RAISE EXCEPTION '目标账号不存在';
  END IF;

  SELECT id, slot, name, description, rarity, image_url, is_active, asset_version
  INTO v_cosmetic
  FROM public.cosmetics
  WHERE id = p_cosmetic_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION '目标装扮不存在';
  END IF;

  IF NOT v_cosmetic.is_active THEN
    RAISE EXCEPTION '已停用的装扮不能发放，请先重新启用';
  END IF;

  SELECT *
  INTO v_existing
  FROM public.user_cosmetic_items
  WHERE user_id = p_target_user_id
    AND cosmetic_id = p_cosmetic_id
  FOR UPDATE;

  IF FOUND AND COALESCE(v_existing.quantity, 0) > 0 AND NOT COALESCE(p_allow_duplicate, false) THEN
    RETURN jsonb_build_object(
      'success', false,
      'alreadyOwned', true,
      'duplicateBlocked', true,
      'quantity', v_existing.quantity,
      'message', format('该账号背包中已持有「%s」（剩余 %s 份），已自动拦截重复发放。如需允许解锁多个角色，请勾选「允许同账号追加发放」。', v_cosmetic.name, v_existing.quantity)
    );
  END IF;

  IF FOUND THEN
    UPDATE public.user_cosmetic_items
    SET quantity = COALESCE(quantity, 0) + 1,
        source = 'admin_grant',
        granted_by = COALESCE(v_uid, granted_by),
        note = CASE WHEN v_clean_note <> '' THEN v_clean_note ELSE note END,
        acquired_at = now(),
        consumed_at = NULL
    WHERE id = v_existing.id
    RETURNING *
    INTO v_item;
  ELSE
    INSERT INTO public.user_cosmetic_items (
      user_id,
      cosmetic_id,
      slot,
      quantity,
      source,
      granted_by,
      note
    )
    VALUES (
      p_target_user_id,
      p_cosmetic_id,
      v_cosmetic.slot,
      1,
      'admin_grant',
      v_uid,
      v_clean_note
    )
    RETURNING *
    INTO v_item;
  END IF;

  v_slot_label := CASE v_cosmetic.slot
    WHEN 'frame' THEN '头像框'
    WHEN 'ring' THEN '戒指'
    WHEN 'bubble' THEN '气泡'
    WHEN 'effect' THEN '特效'
    WHEN 'badge' THEN '徽章'
    ELSE '装扮'
  END;

  v_title := format('收到新%s · %s', v_slot_label, v_cosmetic.name);
  v_msg := format(
    '管理员已向你的账号背包发放一次性%s道具「%s」×1。%s%s来源：官方赠礼 / 后台发放。请前往「我的背包」选择目标角色使用，消耗后将永久解锁到所选角色（不跨角色共享）。',
    v_slot_label,
    v_cosmetic.name,
    CASE WHEN COALESCE(TRIM(v_cosmetic.description), '') <> ''
      THEN format('装扮简介：%s。', LEFT(TRIM(v_cosmetic.description), 160))
      ELSE ''
    END,
    CASE WHEN v_clean_note <> ''
      THEN format('附言：「%s」。', v_clean_note)
      ELSE ''
    END
  );

  INSERT INTO public.notifications (user_id, type, title, message, content, metadata)
  VALUES (
    p_target_user_id,
    'cosmetic_granted',
    v_title,
    v_msg,
    v_msg,
    jsonb_build_object(
      'cosmeticId', v_cosmetic.id::TEXT,
      'cosmeticName', v_cosmetic.name,
      'slot', v_cosmetic.slot,
      'rarity', v_cosmetic.rarity,
      'imageUrl', v_cosmetic.image_url,
      'assetVersion', v_cosmetic.asset_version,
      'source', 'admin_grant',
      'note', v_clean_note,
      'quantity', v_item.quantity,
      'targetRoute', '/inventory'
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'alreadyOwned', false,
    'duplicateBlocked', false,
    'quantity', v_item.quantity,
    'item', to_jsonb(v_item),
    'message', format('已将「%s」发放到目标账号背包并发送站内邮件通知', v_cosmetic.name)
  );
END;
$$;

-- 5. RPC：用户在背包消耗一次性装扮道具，永久解锁到所选角色（幂等防误扣）
CREATE OR REPLACE FUNCTION public.rpc_consume_cosmetic_item_for_persona(
  p_user_cosmetic_item_id UUID,
  p_persona_id UUID,
  p_auto_equip BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_service BOOLEAN := COALESCE(auth.role(), '') = 'service_role';
  v_item RECORD;
  v_persona RECORD;
  v_cosmetic RECORD;
  v_unlock RECORD;
  v_equip_result JSONB := NULL;
BEGIN
  IF NOT v_is_service AND v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再操作';
  END IF;

  SELECT *
  INTO v_item
  FROM public.user_cosmetic_items
  WHERE id = p_user_cosmetic_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '背包中未找到该装扮道具';
  END IF;

  IF NOT v_is_service AND v_item.user_id <> v_uid THEN
    RAISE EXCEPTION '无权使用其他账号的背包道具';
  END IF;

  IF COALESCE(v_item.quantity, 0) < 1 THEN
    RAISE EXCEPTION '该道具已使用完毕，数量不足';
  END IF;

  SELECT id, user_id, name, display_name
  INTO v_persona
  FROM public.personas
  WHERE id = p_persona_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION '目标角色不存在';
  END IF;

  IF NOT v_is_service AND v_persona.user_id <> v_uid THEN
    RAISE EXCEPTION '只能为自己账号下的角色解锁装扮';
  END IF;

  IF v_persona.user_id <> v_item.user_id THEN
    RAISE EXCEPTION '只能为道具所属账号下的角色解锁';
  END IF;

  SELECT id, slot, name, is_active
  INTO v_cosmetic
  FROM public.cosmetics
  WHERE id = v_item.cosmetic_id;

  IF NOT FOUND OR NOT v_cosmetic.is_active THEN
    RAISE EXCEPTION '该装扮已停用或下架，暂无法使用';
  END IF;

  -- 若该角色已永久解锁，幂等返回，不消耗道具
  SELECT *
  INTO v_unlock
  FROM public.persona_cosmetic_unlocks
  WHERE persona_id = p_persona_id
    AND cosmetic_id = v_item.cosmetic_id;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'alreadyUnlocked', true,
      'remainingQuantity', v_item.quantity,
      'message', format('角色「%s」已永久解锁过「%s」，本次未消耗背包道具。', COALESCE(NULLIF(TRIM(v_persona.display_name), ''), v_persona.name), v_cosmetic.name)
    );
  END IF;

  UPDATE public.user_cosmetic_items
  SET quantity = quantity - 1,
      consumed_at = CASE WHEN quantity - 1 <= 0 THEN now() ELSE consumed_at END
  WHERE id = v_item.id
  RETURNING *
  INTO v_item;

  INSERT INTO public.persona_cosmetic_unlocks (
    persona_id,
    cosmetic_id,
    slot,
    unlocked_by,
    source
  )
  VALUES (
    p_persona_id,
    v_cosmetic.id,
    v_cosmetic.slot,
    COALESCE(v_uid, v_item.user_id),
    'item_consume'
  )
  RETURNING *
  INTO v_unlock;

  IF COALESCE(p_auto_equip, false) THEN
    v_equip_result := public.rpc_equip_persona_cosmetic(
      p_persona_id,
      v_cosmetic.slot,
      v_cosmetic.id
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'alreadyUnlocked', false,
    'remainingQuantity', v_item.quantity,
    'unlock', to_jsonb(v_unlock),
    'equipped', v_equip_result,
    'message', format(
      '已消耗道具，为角色「%s」永久解锁「%s」%s',
      COALESCE(NULLIF(TRIM(v_persona.display_name), ''), v_persona.name),
      v_cosmetic.name,
      CASE WHEN COALESCE(p_auto_equip, false) THEN '并已佩戴。' ELSE '。' END
    )
  );
END;
$$;

-- 6. RPC：管理员启停装扮（停用时清理佩戴态并向受影响账号发送站内邮件）
CREATE OR REPLACE FUNCTION public.rpc_set_cosmetic_active(
  p_cosmetic_id UUID,
  p_is_active BOOLEAN,
  p_reason TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_service BOOLEAN := COALESCE(auth.role(), '') = 'service_role';
  v_is_admin BOOLEAN := public.is_omnige_admin_or_above();
  v_cosmetic RECORD;
  v_updated RECORD;
  v_affected_uid UUID;
  v_notified_count INTEGER := 0;
  v_clean_reason TEXT := LEFT(TRIM(COALESCE(p_reason, '')), 200);
  v_slot_label TEXT;
  v_title TEXT;
  v_msg TEXT;
BEGIN
  IF NOT v_is_service AND NOT v_is_admin THEN
    RAISE EXCEPTION '仅管理员及以上角色可启停装扮';
  END IF;

  SELECT *
  INTO v_cosmetic
  FROM public.cosmetics
  WHERE id = p_cosmetic_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '目标装扮不存在';
  END IF;

  UPDATE public.cosmetics
  SET is_active = p_is_active
  WHERE id = p_cosmetic_id
  RETURNING *
  INTO v_updated;

  -- 从启用切换为停用时，清理当前佩戴并通知全部受影响账号
  IF v_cosmetic.is_active = true AND p_is_active = false THEN
    v_slot_label := CASE v_cosmetic.slot
      WHEN 'frame' THEN '头像框'
      WHEN 'ring' THEN '戒指'
      WHEN 'bubble' THEN '气泡'
      WHEN 'effect' THEN '特效'
      WHEN 'badge' THEN '徽章'
      ELSE '装扮'
    END;

    v_title := format('%s已暂时停用 · %s', v_slot_label, v_cosmetic.name);
    v_msg := format(
      '你持有或正在佩戴的%s「%s」已被管理员暂时停用。当前已佩戴该%s的角色已自动安全回退为默认无框，不会影响你的角色与历史记录。%s',
      v_slot_label,
      v_cosmetic.name,
      v_slot_label,
      CASE WHEN v_clean_reason <> ''
        THEN format('停用说明：%s。', v_clean_reason)
        ELSE ''
      END
    );

    FOR v_affected_uid IN
      SELECT DISTINCT uid FROM (
        SELECT p.user_id AS uid
        FROM public.persona_equipped_cosmetics pec
        JOIN public.personas p ON p.id = pec.persona_id
        WHERE pec.cosmetic_id = p_cosmetic_id
          AND p.user_id IS NOT NULL
        UNION
        SELECT p.user_id AS uid
        FROM public.persona_cosmetic_unlocks pcu
        JOIN public.personas p ON p.id = pcu.persona_id
        WHERE pcu.cosmetic_id = p_cosmetic_id
          AND p.user_id IS NOT NULL
        UNION
        SELECT uci.user_id AS uid
        FROM public.user_cosmetic_items uci
        WHERE uci.cosmetic_id = p_cosmetic_id
          AND uci.quantity > 0
          AND uci.user_id IS NOT NULL
      ) affected
    LOOP
      INSERT INTO public.notifications (user_id, type, title, message, content, metadata)
      VALUES (
        v_affected_uid,
        'cosmetic_deactivated',
        v_title,
        v_msg,
        v_msg,
        jsonb_build_object(
          'cosmeticId', v_cosmetic.id::TEXT,
          'cosmeticName', v_cosmetic.name,
          'slot', v_cosmetic.slot,
          'imageUrl', v_cosmetic.image_url,
          'reason', v_clean_reason,
          'targetRoute', '/persona'
        )
      );
      v_notified_count := v_notified_count + 1;
    END LOOP;

    PERFORM public.fn_strip_cosmetic_from_personas(
      p_cosmetic_id,
      v_cosmetic.slot,
      v_cosmetic.image_url
    );

    DELETE FROM public.persona_equipped_cosmetics
    WHERE cosmetic_id = p_cosmetic_id;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'cosmetic', to_jsonb(v_updated),
    'notifiedCount', v_notified_count
  );
END;
$$;

-- 7. RPC：管理员删除装扮（删除前快照受影响账号、清理佩戴态并派发站内邮件）
CREATE OR REPLACE FUNCTION public.rpc_delete_cosmetic_with_notify(
  p_cosmetic_id UUID,
  p_reason TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_service BOOLEAN := COALESCE(auth.role(), '') = 'service_role';
  v_is_admin BOOLEAN := public.is_omnige_admin_or_above();
  v_cosmetic RECORD;
  v_affected_uids UUID[];
  v_affected_uid UUID;
  v_notified_count INTEGER := 0;
  v_clean_reason TEXT := LEFT(TRIM(COALESCE(p_reason, '')), 200);
  v_slot_label TEXT;
  v_title TEXT;
  v_msg TEXT;
BEGIN
  IF NOT v_is_service AND NOT v_is_admin THEN
    RAISE EXCEPTION '仅管理员及以上角色可删除装扮';
  END IF;

  SELECT *
  INTO v_cosmetic
  FROM public.cosmetics
  WHERE id = p_cosmetic_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '目标装扮不存在';
  END IF;

  -- 在 DELETE CASCADE 前快照所有受影响账号
  SELECT COALESCE(array_agg(DISTINCT uid), ARRAY[]::UUID[])
  INTO v_affected_uids
  FROM (
    SELECT p.user_id AS uid
    FROM public.persona_equipped_cosmetics pec
    JOIN public.personas p ON p.id = pec.persona_id
    WHERE pec.cosmetic_id = p_cosmetic_id
      AND p.user_id IS NOT NULL
    UNION
    SELECT p.user_id AS uid
    FROM public.persona_cosmetic_unlocks pcu
    JOIN public.personas p ON p.id = pcu.persona_id
    WHERE pcu.cosmetic_id = p_cosmetic_id
      AND p.user_id IS NOT NULL
    UNION
    SELECT uci.user_id AS uid
    FROM public.user_cosmetic_items uci
    WHERE uci.cosmetic_id = p_cosmetic_id
      AND uci.quantity > 0
      AND uci.user_id IS NOT NULL
  ) affected;

  -- 清理角色旧 equipped 引用，防止客户端残留旧链接
  PERFORM public.fn_strip_cosmetic_from_personas(
    p_cosmetic_id,
    v_cosmetic.slot,
    v_cosmetic.image_url
  );

  DELETE FROM public.cosmetics
  WHERE id = p_cosmetic_id;

  v_slot_label := CASE v_cosmetic.slot
    WHEN 'frame' THEN '头像框'
    WHEN 'ring' THEN '戒指'
    WHEN 'bubble' THEN '气泡'
    WHEN 'effect' THEN '特效'
    WHEN 'badge' THEN '徽章'
    ELSE '装扮'
  END;

  v_title := format('%s已移除下架 · %s', v_slot_label, v_cosmetic.name);
  v_msg := format(
    '你持有或曾解锁的%s「%s」已被管理员移除下架。客户端已自动安全回退为默认无框，不会出现破图或报错。%s',
    v_slot_label,
    v_cosmetic.name,
    CASE WHEN v_clean_reason <> ''
      THEN format('说明：%s。', v_clean_reason)
      ELSE ''
    END
  );

  FOREACH v_affected_uid IN ARRAY v_affected_uids
  LOOP
    INSERT INTO public.notifications (user_id, type, title, message, content, metadata)
    VALUES (
      v_affected_uid,
      'cosmetic_deleted',
      v_title,
      v_msg,
      v_msg,
      jsonb_build_object(
        'cosmeticId', v_cosmetic.id::TEXT,
        'cosmeticName', v_cosmetic.name,
        'slot', v_cosmetic.slot,
        'imageUrl', v_cosmetic.image_url,
        'reason', v_clean_reason,
        'targetRoute', '/inventory'
      )
    );
    v_notified_count := v_notified_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'notifiedCount', v_notified_count
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.fn_strip_cosmetic_from_personas(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_grant_cosmetic_to_account(UUID, UUID, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_consume_cosmetic_item_for_persona(UUID, UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_set_cosmetic_active(UUID, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_delete_cosmetic_with_notify(UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';

