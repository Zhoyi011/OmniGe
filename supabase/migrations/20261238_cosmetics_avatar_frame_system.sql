-- supabase/migrations/20261238_cosmetics_avatar_frame_system.sql
-- 全新「头像框」装扮系统（预留 ring 等扩展槽位）
-- 原则：幂等创建、角色维度永久解锁、单选互斥、SECURITY DEFINER 中使用 COALESCE(auth.role(), '') = 'service_role'

CREATE OR REPLACE FUNCTION public.is_omnige_admin_or_above()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(auth.role(), '') = 'service_role'
    OR EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE id = auth.uid()
        AND role IN ('admin', 'super_admin', 'owner')
    );
$$;

-- 1. 装扮主表（支持 frame 头像框，预留 ring 戒指 / bubble / effect / badge 等槽位）
CREATE TABLE IF NOT EXISTS public.cosmetics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE,
  slot TEXT NOT NULL DEFAULT 'frame'
    CHECK (slot IN ('frame', 'ring', 'bubble', 'effect', 'badge')),
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 1 AND char_length(name) <= 64),
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'purchasable'
    CHECK (category IN ('purchasable', 'limited', 'event', 'system')),
  rarity TEXT NOT NULL DEFAULT 'rare'
    CHECK (rarity IN ('common', 'rare', 'epic', 'legendary')),
  level_tier SMALLINT NOT NULL DEFAULT 1
    CHECK (level_tier >= 1 AND level_tier <= 10),
  -- 预留可选钻石定价字段（首期仅作数据结构预留，不强制绑定扣款逻辑）
  price_diamonds INTEGER NULL
    CHECK (price_diamonds IS NULL OR price_diamonds >= 0),
  image_url TEXT NOT NULL,
  cloudinary_public_id TEXT,
  asset_version INTEGER NOT NULL DEFAULT 1 CHECK (asset_version >= 1),
  calibration JSONB NOT NULL DEFAULT jsonb_build_object(
    'offsetX', 0,
    'offsetY', 0,
    'scale', 1.18,
    'avatarScale', 0.68
  ),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cosmetics_slot_active
  ON public.cosmetics (slot, is_active, sort_order, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cosmetics_slug
  ON public.cosmetics (slug)
  WHERE slug IS NOT NULL;

-- 2. 角色维度永久解锁表（不跨角色共享）
CREATE TABLE IF NOT EXISTS public.persona_cosmetic_unlocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  persona_id UUID NOT NULL REFERENCES public.personas(id) ON DELETE CASCADE,
  cosmetic_id UUID NOT NULL REFERENCES public.cosmetics(id) ON DELETE CASCADE,
  slot TEXT NOT NULL
    CHECK (slot IN ('frame', 'ring', 'bubble', 'effect', 'badge')),
  unlocked_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'item_consume'
    CHECK (source IN ('item_consume', 'admin_grant', 'legacy_sync', 'event')),
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (persona_id, cosmetic_id)
);

CREATE INDEX IF NOT EXISTS idx_persona_cosmetic_unlocks_persona
  ON public.persona_cosmetic_unlocks (persona_id, slot, unlocked_at DESC);

-- 3. 角色当前佩戴表（同一角色同一槽位单选互斥，不可叠加）
CREATE TABLE IF NOT EXISTS public.persona_equipped_cosmetics (
  persona_id UUID NOT NULL REFERENCES public.personas(id) ON DELETE CASCADE,
  slot TEXT NOT NULL
    CHECK (slot IN ('frame', 'ring', 'bubble', 'effect', 'badge')),
  cosmetic_id UUID NOT NULL REFERENCES public.cosmetics(id) ON DELETE CASCADE,
  equipped_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (persona_id, slot)
);

CREATE INDEX IF NOT EXISTS idx_persona_equipped_cosmetics_cosmetic
  ON public.persona_equipped_cosmetics (cosmetic_id);

-- 4. RLS 策略
ALTER TABLE public.cosmetics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.persona_cosmetic_unlocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.persona_equipped_cosmetics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cosmetics_select_active_or_admin" ON public.cosmetics;
CREATE POLICY "cosmetics_select_active_or_admin"
  ON public.cosmetics
  FOR SELECT
  USING (is_active = true OR public.is_omnige_admin_or_above());

DROP POLICY IF EXISTS "cosmetics_insert_admin" ON public.cosmetics;
CREATE POLICY "cosmetics_insert_admin"
  ON public.cosmetics
  FOR INSERT
  WITH CHECK (public.is_omnige_admin_or_above());

DROP POLICY IF EXISTS "cosmetics_update_admin" ON public.cosmetics;
CREATE POLICY "cosmetics_update_admin"
  ON public.cosmetics
  FOR UPDATE
  USING (public.is_omnige_admin_or_above())
  WITH CHECK (public.is_omnige_admin_or_above());

DROP POLICY IF EXISTS "cosmetics_delete_admin" ON public.cosmetics;
CREATE POLICY "cosmetics_delete_admin"
  ON public.cosmetics
  FOR DELETE
  USING (public.is_omnige_admin_or_above());

DROP POLICY IF EXISTS "persona_unlocks_select_owner_or_admin" ON public.persona_cosmetic_unlocks;
CREATE POLICY "persona_unlocks_select_owner_or_admin"
  ON public.persona_cosmetic_unlocks
  FOR SELECT
  USING (
    public.is_omnige_admin_or_above()
    OR EXISTS (
      SELECT 1
      FROM public.personas p
      WHERE p.id = persona_id
        AND p.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "persona_equipped_select_all" ON public.persona_equipped_cosmetics;
CREATE POLICY "persona_equipped_select_all"
  ON public.persona_equipped_cosmetics
  FOR SELECT
  USING (true);

-- 5. 自动更新 updated_at 触发器
CREATE OR REPLACE FUNCTION public.touch_cosmetics_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cosmetics_updated_at ON public.cosmetics;
CREATE TRIGGER trg_cosmetics_updated_at
  BEFORE UPDATE ON public.cosmetics
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_cosmetics_updated_at();

-- 6. RPC：一次性消耗道具为指定角色永久解锁装扮（不跨角色共享）
CREATE OR REPLACE FUNCTION public.rpc_unlock_cosmetic_for_persona(
  p_persona_id UUID,
  p_cosmetic_id UUID,
  p_source TEXT DEFAULT 'item_consume',
  p_consume_inventory_item_id UUID DEFAULT NULL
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
  v_persona RECORD;
  v_cosmetic RECORD;
  v_inv RECORD;
  v_unlock RECORD;
  v_safe_source TEXT := COALESCE(NULLIF(trim(p_source), ''), 'item_consume');
BEGIN
  IF NOT v_is_service AND v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再操作';
  END IF;

  IF v_safe_source NOT IN ('item_consume', 'admin_grant', 'legacy_sync', 'event') THEN
    RAISE EXCEPTION '无效的解锁来源';
  END IF;

  IF v_safe_source = 'admin_grant' AND NOT v_is_admin THEN
    RAISE EXCEPTION '仅管理员可执行直接发放';
  END IF;

  SELECT id, user_id
  INTO v_persona
  FROM public.personas
  WHERE id = p_persona_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION '目标角色不存在';
  END IF;

  IF NOT v_is_service AND NOT v_is_admin AND v_persona.user_id <> v_uid THEN
    RAISE EXCEPTION '无权为其他用户的角色解锁装扮';
  END IF;

  SELECT id, slot, is_active
  INTO v_cosmetic
  FROM public.cosmetics
  WHERE id = p_cosmetic_id;

  IF NOT FOUND OR (NOT v_cosmetic.is_active AND NOT v_is_admin) THEN
    RAISE EXCEPTION '目标装扮不存在或已下架';
  END IF;

  -- 若已解锁则幂等返回，不重复扣除一次性道具
  SELECT *
  INTO v_unlock
  FROM public.persona_cosmetic_unlocks
  WHERE persona_id = p_persona_id
    AND cosmetic_id = p_cosmetic_id;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'alreadyUnlocked', true,
      'unlock', to_jsonb(v_unlock)
    );
  END IF;

  -- 可选：原子消耗 1 件背包道具
  IF p_consume_inventory_item_id IS NOT NULL THEN
    SELECT id, user_id, quantity
    INTO v_inv
    FROM public.user_inventory
    WHERE id = p_consume_inventory_item_id
      AND user_id = v_persona.user_id
    FOR UPDATE;

    IF NOT FOUND OR COALESCE(v_inv.quantity, 0) < 1 THEN
      RAISE EXCEPTION '背包道具数量不足，无法解锁';
    END IF;

    UPDATE public.user_inventory
    SET quantity = quantity - 1
    WHERE id = v_inv.id;
  END IF;

  INSERT INTO public.persona_cosmetic_unlocks (
    persona_id,
    cosmetic_id,
    slot,
    unlocked_by,
    source
  )
  VALUES (
    p_persona_id,
    p_cosmetic_id,
    v_cosmetic.slot,
    COALESCE(v_uid, v_persona.user_id),
    v_safe_source
  )
  RETURNING *
  INTO v_unlock;

  RETURN jsonb_build_object(
    'alreadyUnlocked', false,
    'unlock', to_jsonb(v_unlock)
  );
END;
$$;

-- 7. RPC：单选互斥切换或卸下角色装扮，并同步 personas.equipped 以兼容全站旧查询
CREATE OR REPLACE FUNCTION public.rpc_equip_persona_cosmetic(
  p_persona_id UUID,
  p_slot TEXT,
  p_cosmetic_id UUID DEFAULT NULL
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
  v_persona RECORD;
  v_cosmetic RECORD;
  v_equipped JSONB;
  v_slot TEXT := COALESCE(NULLIF(trim(p_slot), ''), 'frame');
  v_frame_ref TEXT;
BEGIN
  IF NOT v_is_service AND v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再操作';
  END IF;

  IF v_slot NOT IN ('frame', 'ring', 'bubble', 'effect', 'badge') THEN
    RAISE EXCEPTION '不支持的装扮槽位';
  END IF;

  SELECT id, user_id, equipped
  INTO v_persona
  FROM public.personas
  WHERE id = p_persona_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '目标角色不存在';
  END IF;

  IF NOT v_is_service AND NOT v_is_admin AND v_persona.user_id <> v_uid THEN
    RAISE EXCEPTION '无权修改其他用户的角色装扮';
  END IF;

  v_equipped := COALESCE(v_persona.equipped, '{}'::jsonb);

  -- 卸下：清空当前槽位
  IF p_cosmetic_id IS NULL THEN
    DELETE FROM public.persona_equipped_cosmetics
    WHERE persona_id = p_persona_id
      AND slot = v_slot;

    IF v_slot = 'frame' THEN
      v_equipped := v_equipped - 'avatarFrame' - 'avatarFrameId' - 'avatarFrameUrl' - 'avatarFrameVersion';
    ELSIF v_slot = 'ring' THEN
      v_equipped := v_equipped - 'ring' - 'ringId' - 'ringUrl';
    ELSE
      v_equipped := v_equipped - v_slot;
    END IF;

    UPDATE public.personas
    SET equipped = v_equipped,
        updated_at = now()
    WHERE id = p_persona_id;

    RETURN jsonb_build_object(
      'success', true,
      'slot', v_slot,
      'cosmeticId', NULL,
      'equipped', v_equipped
    );
  END IF;

  -- 佩戴：校验装扮有效性、槽位一致且该角色已永久解锁
  SELECT id, slot, image_url, asset_version, is_active, slug
  INTO v_cosmetic
  FROM public.cosmetics
  WHERE id = p_cosmetic_id;

  IF NOT FOUND OR NOT v_cosmetic.is_active THEN
    RAISE EXCEPTION '该装扮不存在或已停用';
  END IF;

  IF v_cosmetic.slot <> v_slot THEN
    RAISE EXCEPTION '装扮槽位不匹配';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.persona_cosmetic_unlocks
    WHERE persona_id = p_persona_id
      AND cosmetic_id = p_cosmetic_id
  ) THEN
    RAISE EXCEPTION '该角色尚未解锁此装扮';
  END IF;

  INSERT INTO public.persona_equipped_cosmetics (persona_id, slot, cosmetic_id, equipped_at)
  VALUES (p_persona_id, v_slot, p_cosmetic_id, now())
  ON CONFLICT (persona_id, slot)
  DO UPDATE SET
    cosmetic_id = EXCLUDED.cosmetic_id,
    equipped_at = now();

  IF v_slot = 'frame' THEN
    v_frame_ref := v_cosmetic.image_url;
    v_equipped := jsonb_set(v_equipped, '{avatarFrame}', to_jsonb(v_frame_ref), true);
    v_equipped := jsonb_set(v_equipped, '{avatarFrameUrl}', to_jsonb(v_frame_ref), true);
    v_equipped := jsonb_set(v_equipped, '{avatarFrameId}', to_jsonb(v_cosmetic.id::text), true);
    v_equipped := jsonb_set(v_equipped, '{avatarFrameVersion}', to_jsonb(v_cosmetic.asset_version), true);
  ELSIF v_slot = 'ring' THEN
    v_equipped := jsonb_set(v_equipped, '{ring}', to_jsonb(v_cosmetic.image_url), true);
    v_equipped := jsonb_set(v_equipped, '{ringId}', to_jsonb(v_cosmetic.id::text), true);
    v_equipped := jsonb_set(v_equipped, '{ringUrl}', to_jsonb(v_cosmetic.image_url), true);
  ELSE
    v_equipped := jsonb_set(v_equipped, ARRAY[v_slot], to_jsonb(v_cosmetic.id::text), true);
  END IF;

  UPDATE public.personas
  SET equipped = v_equipped,
      updated_at = now()
  WHERE id = p_persona_id;

  RETURN jsonb_build_object(
    'success', true,
    'slot', v_slot,
    'cosmeticId', v_cosmetic.id,
    'equipped', v_equipped
  );
END;
$$;

-- 8. RPC：管理员直接给指定角色发放装扮
CREATE OR REPLACE FUNCTION public.rpc_grant_cosmetic_to_persona(
  p_persona_id UUID,
  p_cosmetic_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_omnige_admin_or_above() THEN
    RAISE EXCEPTION '仅管理员及以上角色可发放装扮';
  END IF;

  RETURN public.rpc_unlock_cosmetic_for_persona(
    p_persona_id,
    p_cosmetic_id,
    'admin_grant',
    NULL
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_omnige_admin_or_above() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.rpc_unlock_cosmetic_for_persona(UUID, UUID, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_equip_persona_cosmetic(UUID, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_grant_cosmetic_to_persona(UUID, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';

