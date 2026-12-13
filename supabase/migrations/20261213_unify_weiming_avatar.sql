-- ============================================================================
-- 统一 AI 角色「未明」头像（2026-12-13）
-- 幂等执行：更新 ai_personas、personas 及历史群聊 AI 消息元数据中的头像地址
-- ============================================================================

UPDATE public.ai_personas
SET
  avatar_url = 'https://res.cloudinary.com/dz8luzlsg/image/upload/v1797125550/nvntjio6jchjt8o5ialw.jpg',
  updated_at = NOW()
WHERE id = '11111111-1111-4111-8111-111111111199'::uuid
   OR is_default = true
   OR name = '未明'
   OR base_character_key = '未明';

UPDATE public.personas
SET
  avatar_url = 'https://res.cloudinary.com/dz8luzlsg/image/upload/v1797125550/nvntjio6jchjt8o5ialw.jpg',
  updated_at = NOW()
WHERE id = '22222222-2222-4222-8222-222222222299'::uuid
   OR (
     category = 'ai'
     AND (
       name = '未明'
       OR base_character_key = '未明'
       OR linked_ai_persona_id = '11111111-1111-4111-8111-111111111199'::uuid
     )
   );

UPDATE public.messages
SET metadata = jsonb_set(
  COALESCE(metadata, '{}'::jsonb),
  '{aiPersonaAvatar}',
  '"https://res.cloudinary.com/dz8luzlsg/image/upload/v1797125550/nvntjio6jchjt8o5ialw.jpg"'::jsonb,
  true
)
WHERE ai_persona_id = '11111111-1111-4111-8111-111111111199'::uuid
   OR persona_id = '22222222-2222-4222-8222-222222222299'::uuid
   OR (
     COALESCE(metadata->>'isAiReply', 'false') = 'true'
     AND (
       metadata->>'aiPersonaId' = '11111111-1111-4111-8111-111111111199'
       OR metadata->>'aiPersonaName' = '未明'
     )
   );

NOTIFY pgrst, 'reload schema';
