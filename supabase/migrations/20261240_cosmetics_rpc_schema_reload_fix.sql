-- supabase/migrations/20261240_cosmetics_rpc_schema_reload_fix.sql
-- 幂等修复脚本：补齐 notifications 兼容列、明确授权装扮表与 RPC、强制刷新 PostgREST Schema Cache
-- 适用于已执行 20261238 / 20261239 但前端仍提示 PGRST202 / 缺列 / 授权问题的环境

-- 1. 兼容补齐 public.notifications 依赖列（避免 RPC 插入站内邮件时因历史库缺列触发 42703）
DO $$
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS title TEXT DEFAULT '';
    ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS message TEXT NOT NULL DEFAULT '';
    ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS content TEXT DEFAULT '';
    ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT false;
    ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;
  END IF;
END $$;

-- 2. 显式补齐装扮表基础权限（写操作仍受 RLS is_omnige_admin_or_above() 与 SECURITY DEFINER RPC 严格保护）
DO $$
BEGIN
  IF to_regclass('public.cosmetics') IS NOT NULL THEN
    GRANT SELECT ON public.cosmetics TO anon, authenticated;
    GRANT INSERT, UPDATE, DELETE ON public.cosmetics TO authenticated;
  END IF;
  IF to_regclass('public.persona_equipped_cosmetics') IS NOT NULL THEN
    GRANT SELECT ON public.persona_equipped_cosmetics TO anon, authenticated;
  END IF;
  IF to_regclass('public.persona_cosmetic_unlocks') IS NOT NULL THEN
    GRANT SELECT ON public.persona_cosmetic_unlocks TO authenticated;
  END IF;
  IF to_regclass('public.user_cosmetic_items') IS NOT NULL THEN
    GRANT SELECT ON public.user_cosmetic_items TO authenticated;
  END IF;
END $$;

-- 3. 显式收紧并重新授予装扮相关 RPC 执行权限
DO $$
BEGIN
  IF to_regprocedure('public.is_omnige_admin_or_above()') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.is_omnige_admin_or_above() TO authenticated, anon, service_role;
  END IF;

  IF to_regprocedure('public.rpc_unlock_cosmetic_for_persona(uuid,uuid,text,uuid)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.rpc_unlock_cosmetic_for_persona(UUID, UUID, TEXT, UUID) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.rpc_unlock_cosmetic_for_persona(UUID, UUID, TEXT, UUID) TO authenticated, service_role;
  END IF;

  IF to_regprocedure('public.rpc_equip_persona_cosmetic(uuid,text,uuid)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.rpc_equip_persona_cosmetic(UUID, TEXT, UUID) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.rpc_equip_persona_cosmetic(UUID, TEXT, UUID) TO authenticated, service_role;
  END IF;

  IF to_regprocedure('public.rpc_grant_cosmetic_to_persona(uuid,uuid)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.rpc_grant_cosmetic_to_persona(UUID, UUID) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.rpc_grant_cosmetic_to_persona(UUID, UUID) TO authenticated, service_role;
  END IF;

  IF to_regprocedure('public.fn_strip_cosmetic_from_personas(uuid,text,text)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.fn_strip_cosmetic_from_personas(UUID, TEXT, TEXT) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.fn_strip_cosmetic_from_personas(UUID, TEXT, TEXT) TO authenticated, service_role;
  END IF;

  IF to_regprocedure('public.rpc_grant_cosmetic_to_account(uuid,uuid,text,boolean)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.rpc_grant_cosmetic_to_account(UUID, UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.rpc_grant_cosmetic_to_account(UUID, UUID, TEXT, BOOLEAN) TO authenticated, service_role;
  END IF;

  IF to_regprocedure('public.rpc_consume_cosmetic_item_for_persona(uuid,uuid,boolean)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.rpc_consume_cosmetic_item_for_persona(UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.rpc_consume_cosmetic_item_for_persona(UUID, UUID, BOOLEAN) TO authenticated, service_role;
  END IF;

  IF to_regprocedure('public.rpc_set_cosmetic_active(uuid,boolean,text)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.rpc_set_cosmetic_active(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.rpc_set_cosmetic_active(UUID, BOOLEAN, TEXT) TO authenticated, service_role;
  END IF;

  IF to_regprocedure('public.rpc_delete_cosmetic_with_notify(uuid,text)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.rpc_delete_cosmetic_with_notify(UUID, TEXT) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.rpc_delete_cosmetic_with_notify(UUID, TEXT) TO authenticated, service_role;
  END IF;
END $$;

-- 4. 强制刷新 PostgREST Schema Cache（关键步骤）
NOTIFY pgrst, 'reload schema';

-- 5. 执行后自检：确认 4 张装扮表与核心 RPC 均已就绪
SELECT
  'table' AS kind,
  t.name,
  to_regclass('public.' || t.name) IS NOT NULL AS exists_in_public
FROM (VALUES
  ('cosmetics'),
  ('persona_cosmetic_unlocks'),
  ('persona_equipped_cosmetics'),
  ('user_cosmetic_items'),
  ('notifications')
) AS t(name)
UNION ALL
SELECT
  'rpc' AS kind,
  f.sig AS name,
  to_regprocedure('public.' || f.sig) IS NOT NULL AS exists_in_public
FROM (VALUES
  ('is_omnige_admin_or_above()'),
  ('rpc_grant_cosmetic_to_account(uuid,uuid,text,boolean)'),
  ('rpc_consume_cosmetic_item_for_persona(uuid,uuid,boolean)'),
  ('rpc_set_cosmetic_active(uuid,boolean,text)'),
  ('rpc_delete_cosmetic_with_notify(uuid,text)'),
  ('rpc_equip_persona_cosmetic(uuid,text,uuid)'),
  ('rpc_unlock_cosmetic_for_persona(uuid,uuid,text,uuid)')
) AS f(sig);
