-- ============================================================================
-- 万物阁 (OmniGe) 完整数据库初始化与修复脚本（含完整 GRANT 权限、RLS、RPC、AI 对戏 & 群聊 @AI 表）
-- 可安全重复执行：包含全部核心表、兼容列、外键名、触发器、RPC 与表级授权
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 0. 清理旧触发器
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP FUNCTION IF EXISTS public.handle_new_user() CASCADE;

-- ============================================================================
-- 1. 用户档案表 (profiles)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  username TEXT UNIQUE,
  display_name TEXT,
  avatar_url TEXT,
  role TEXT DEFAULT 'user' CHECK (role IN ('owner', 'super_admin', 'admin', 'user')),
  status TEXT DEFAULT 'online' CHECK (status IN ('active', 'banned', 'muted', 'online', 'away')),
  has_access BOOLEAN DEFAULT true,
  title TEXT DEFAULT '🌱 初入万物',
  signature TEXT,
  birthday TEXT,
  zodiac TEXT,
  theme TEXT DEFAULT 'light',
  notifications BOOLEAN DEFAULT true,
  sound_enabled BOOLEAN DEFAULT true,
  default_translate TEXT DEFAULT 'off',
  onboarded BOOLEAN DEFAULT false,
  onboarding_step INT DEFAULT 1,
  is_tour_completed BOOLEAN DEFAULT false,
  login_streak INT DEFAULT 0,
  daily_diamond_streak INT DEFAULT 0,
  paid_diamonds INT DEFAULT 0,
  free_diamonds INT DEFAULT 0,
  coins INT DEFAULT 1000,
  active_persona_id UUID,
  equipped_items JSONB DEFAULT '{}'::jsonb,
  my_referral_code TEXT,
  referred_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  group_tour_completed BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 2. 角色化身表 (personas) - 统一普通角色 (public) / 原创角色 (original) / AI 角色 (ai)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.personas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID,
  name TEXT NOT NULL,
  display_name TEXT,
  description TEXT DEFAULT '',
  avatar_url TEXT,
  role_mode TEXT DEFAULT 'normal',
  category TEXT DEFAULT 'public' CHECK (category IN ('public', 'original', 'ai')),
  ai_origin TEXT CHECK (ai_origin IN ('public', 'original') OR ai_origin IS NULL),
  base_character_key TEXT DEFAULT '',
  instance_number INT,
  speech_style_config JSONB DEFAULT '{}'::jsonb,
  linked_ai_persona_id UUID,
  status TEXT DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'rejected')),
  title TEXT DEFAULT '初入星海',
  signature TEXT DEFAULT '',
  bio TEXT DEFAULT '',
  friend_code TEXT,
  level INT DEFAULT 1,
  exp INT DEFAULT 0,
  same_name_number INT DEFAULT 1,
  usage_count INT DEFAULT 0,
  view_count INT DEFAULT 0,
  like_count INT DEFAULT 0,
  posts_count INT DEFAULT 0,
  guardian_value INT DEFAULT 0,
  is_public BOOLEAN DEFAULT true,
  tags TEXT[] DEFAULT '{}',
  equipped JSONB DEFAULT '{}'::jsonb,
  homepage JSONB DEFAULT '{}'::jsonb,
  relationships JSONB DEFAULT '[]'::jsonb,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT personas_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

-- ============================================================================
-- 3. AI 角色表 (ai_personas) - 支持官方唯一「未明」与用户自定义 AI 角色
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ai_personas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  avatar_url TEXT,
  description TEXT DEFAULT '',
  personality TEXT DEFAULT '',
  occupation TEXT DEFAULT '',
  speaking_tone TEXT DEFAULT '',
  reply_style TEXT DEFAULT 'medium' CHECK (reply_style IN ('short', 'medium', 'detailed')),
  example_dialogue TEXT DEFAULT '',
  ai_origin TEXT DEFAULT 'original' CHECK (ai_origin IN ('public', 'original')),
  base_character_key TEXT DEFAULT '',
  instance_number INT,
  speech_style_config JSONB DEFAULT '{}'::jsonb,
  linked_persona_id UUID,
  is_default BOOLEAN DEFAULT false,
  is_public BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 4. 1v1 AI 对戏聊天记录表 (ai_messages)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ai_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ai_persona_id UUID NOT NULL REFERENCES public.ai_personas(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'ai')),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 5. 聊天房间表 (rooms)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  title TEXT DEFAULT '',
  description TEXT DEFAULT '',
  avatar_url TEXT,
  announcement TEXT DEFAULT '',
  creator_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_public BOOLEAN DEFAULT true,
  require_approval BOOLEAN DEFAULT false,
  is_active BOOLEAN DEFAULT true,
  max_members INT DEFAULT 100,
  member_count INT DEFAULT 1,
  online_count INT DEFAULT 0,
  invite_code TEXT,
  pinned_messages JSONB DEFAULT '[]'::jsonb,
  header_bg TEXT,
  accent_color TEXT,
  settings JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 6. 房间成员表 (room_members)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.room_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  persona_id UUID REFERENCES public.personas(id) ON DELETE SET NULL,
  role TEXT DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  title TEXT DEFAULT '',
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'pending', 'joined', 'banned')),
  application_message TEXT DEFAULT '',
  last_read_at TIMESTAMPTZ DEFAULT NOW(),
  joined_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_room_members_room_user_persona
  ON public.room_members (room_id, user_id, persona_id)
  WHERE persona_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_room_members_room_user_null_persona
  ON public.room_members (room_id, user_id)
  WHERE persona_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_room_members_room_user_persona_active
  ON public.room_members (room_id, user_id, persona_id)
  WHERE status = 'active';

-- ============================================================================
-- 7. 房间 AI 共演成员表 (room_ai_members) - 支持入群审批且严禁提升管理权限
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.room_ai_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  ai_persona_id UUID NOT NULL REFERENCES public.ai_personas(id) ON DELETE CASCADE,
  added_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  role TEXT DEFAULT 'member' CHECK (role = 'member'),
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'rejected')),
  application_message TEXT DEFAULT '',
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(room_id, ai_persona_id)
);

-- ============================================================================
-- 8. 聊天消息表 (messages) - 显式 speak_mode ('character' | 'self') 及 AI 回复元信息
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  persona_id UUID REFERENCES public.personas(id) ON DELETE SET NULL,
  ai_persona_id UUID REFERENCES public.ai_personas(id) ON DELETE SET NULL,
  speak_mode TEXT DEFAULT 'character' CHECK (speak_mode IN ('character', 'self')),
  content TEXT NOT NULL,
  type TEXT DEFAULT 'text',
  is_action BOOLEAN DEFAULT false,
  is_audio BOOLEAN DEFAULT false,
  audio_url TEXT,
  audio_duration NUMERIC,
  is_pat BOOLEAN DEFAULT false,
  pat_data JSONB,
  is_emoji BOOLEAN DEFAULT false,
  emoji_url TEXT,
  reply_to UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  mentions JSONB DEFAULT '[]'::jsonb,
  is_deleted BOOLEAN DEFAULT false,
  is_recalled BOOLEAN DEFAULT false,
  is_pinned BOOLEAN DEFAULT false,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================================
-- 9. 角色好友关系表 (friendships)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.friendships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  persona_id UUID NOT NULL,
  friend_persona_id UUID NOT NULL,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'blocked')),
  request_message TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(persona_id, friend_persona_id),
  CONSTRAINT friendships_persona_id_fkey FOREIGN KEY (persona_id) REFERENCES public.personas(id) ON DELETE CASCADE,
  CONSTRAINT friendships_friend_persona_id_fkey FOREIGN KEY (friend_persona_id) REFERENCES public.personas(id) ON DELETE CASCADE
);

-- ============================================================================
-- 10. 动态广场表 (posts & post_likes)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  persona_id UUID REFERENCES public.personas(id) ON DELETE SET NULL,
  content TEXT NOT NULL,
  images TEXT[] DEFAULT '{}',
  likes_count INT DEFAULT 0,
  comments_count INT DEFAULT 0,
  is_deleted BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT posts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.post_likes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(post_id, user_id)
);

-- ============================================================================
-- 11. 通知 / 交易 / BYOK 密钥 / 表情包 / 商城 / 礼物 / 邀请码 / 语音房 / 反馈
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  content TEXT DEFAULT '',
  is_read BOOLEAN DEFAULT false,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  currency TEXT DEFAULT 'diamonds',
  amount INT NOT NULL,
  description TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_secrets (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  gemini_api_key TEXT,
  gemini_api_keys TEXT[] DEFAULT '{}',
  ai_provider TEXT DEFAULT 'gemini',
  ai_base_url TEXT DEFAULT '',
  ai_model TEXT DEFAULT '',
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.emoji_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.emojis (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category_id UUID REFERENCES public.emoji_categories(id) ON DELETE SET NULL,
  url TEXT NOT NULL,
  public_id TEXT DEFAULT '',
  keywords TEXT[] DEFAULT '{}',
  mime_type TEXT DEFAULT 'image/png',
  file_size INT DEFAULT 0,
  width INT DEFAULT 128,
  height INT DEFAULT 128,
  is_gif BOOLEAN DEFAULT false,
  use_count INT DEFAULT 0,
  is_favorite BOOLEAN DEFAULT false,
  is_banned BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.shop_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  category TEXT NOT NULL DEFAULT 'badge',
  price_diamonds INT NOT NULL DEFAULT 10,
  image_url TEXT DEFAULT '',
  is_available BOOLEAN DEFAULT true,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES public.shop_items(id) ON DELETE CASCADE,
  quantity INT DEFAULT 1,
  equipped BOOLEAN DEFAULT false,
  acquired_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, item_id)
);

CREATE TABLE IF NOT EXISTS public.gift_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_user_id UUID NOT NULL,
  target_persona_id UUID NOT NULL,
  item_id UUID REFERENCES public.shop_items(id) ON DELETE SET NULL,
  quantity INT DEFAULT 1,
  diamond_value INT DEFAULT 0,
  message TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT gift_records_sender_user_id_fkey FOREIGN KEY (sender_user_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT gift_records_target_persona_id_fkey FOREIGN KEY (target_persona_id) REFERENCES public.personas(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.invite_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  type TEXT DEFAULT 'user',
  created_by_user_id UUID,
  used_by_user_id UUID,
  used_at TIMESTAMPTZ,
  max_uses INT DEFAULT 1,
  uses_count INT DEFAULT 0,
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT invite_codes_created_by_user_id_fkey FOREIGN KEY (created_by_user_id) REFERENCES public.profiles(id) ON DELETE SET NULL,
  CONSTRAINT invite_codes_used_by_user_id_fkey FOREIGN KEY (used_by_user_id) REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.voice_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  category TEXT DEFAULT 'chat',
  creator_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  creator_persona_id UUID REFERENCES public.personas(id) ON DELETE SET NULL,
  is_public BOOLEAN DEFAULT true,
  is_active BOOLEAN DEFAULT true,
  member_count INT DEFAULT 1,
  state JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.voice_room_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.voice_rooms(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  persona_id UUID REFERENCES public.personas(id) ON DELETE SET NULL,
  sender_name TEXT NOT NULL,
  sender_avatar TEXT DEFAULT '',
  content TEXT NOT NULL,
  msg_type TEXT DEFAULT 'text',
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_voice_room_messages_room_created
  ON public.voice_room_messages (room_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.feedbacks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  type TEXT DEFAULT 'suggestion',
  title TEXT DEFAULT '',
  content TEXT NOT NULL,
  severity TEXT DEFAULT 'low',
  contact TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  admin_notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.system_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO public.system_settings (key, value)
VALUES
  ('maintenance', '{"enabled": false, "message": "系统正在常规巡检中，请稍后再试。", "estimatedEnd": null, "exemptAdmin": true}'::jsonb),
  ('maintenance_schedules', '{"items": []}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- ============================================================================
-- 12. 兼容增量补列与索引（确保旧表缺失字段先全部补齐，再安全变更约束与创建索引）
-- ============================================================================
-- profiles
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'user';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'online';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS has_access BOOLEAN DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS title TEXT DEFAULT '🌱 初入万物';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS signature TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS birthday TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS zodiac TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS theme TEXT DEFAULT 'light';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS notifications BOOLEAN DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS sound_enabled BOOLEAN DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS default_translate TEXT DEFAULT 'off';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS onboarded BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS onboarding_step INT DEFAULT 1;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_tour_completed BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS login_streak INT DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS daily_diamond_streak INT DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS paid_diamonds INT DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS free_diamonds INT DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS coins INT DEFAULT 1000;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS active_persona_id UUID;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS equipped_items JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS my_referral_code TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS referred_by UUID;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS group_tour_completed BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- personas（允许 AI 伴生/系统记录 user_id 可空 + 统一三元分类列）
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.personas ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS role_mode TEXT DEFAULT 'normal';
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'public';
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS ai_origin TEXT;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS base_character_key TEXT DEFAULT '';
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS instance_number INT;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS speech_style_config JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS linked_ai_persona_id UUID;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'approved';
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS title TEXT DEFAULT '初入星海';
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS signature TEXT DEFAULT '';
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS bio TEXT DEFAULT '';
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS friend_code TEXT;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS level INT DEFAULT 1;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS exp INT DEFAULT 0;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS same_name_number INT DEFAULT 1;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS usage_count INT DEFAULT 0;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS view_count INT DEFAULT 0;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS like_count INT DEFAULT 0;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS posts_count INT DEFAULT 0;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS guardian_value INT DEFAULT 0;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS is_public BOOLEAN DEFAULT true;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS tags TEXT[] DEFAULT '{}';
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS equipped JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS homepage JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS relationships JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ;
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.personas ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- ai_personas & ai_messages
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS personality TEXT DEFAULT '';
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS occupation TEXT DEFAULT '';
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS speaking_tone TEXT DEFAULT '';
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS reply_style TEXT DEFAULT 'medium';
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS example_dialogue TEXT DEFAULT '';
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS ai_origin TEXT DEFAULT 'original';
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS base_character_key TEXT DEFAULT '';
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS instance_number INT;
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS speech_style_config JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS linked_persona_id UUID;
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS is_default BOOLEAN DEFAULT false;
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS is_public BOOLEAN DEFAULT true;
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.ai_personas ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.ai_messages ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.ai_messages ADD COLUMN IF NOT EXISTS ai_persona_id UUID REFERENCES public.ai_personas(id) ON DELETE CASCADE;
ALTER TABLE public.ai_messages ADD COLUMN IF NOT EXISTS role TEXT;
ALTER TABLE public.ai_messages ADD COLUMN IF NOT EXISTS speak_mode TEXT DEFAULT 'character';
ALTER TABLE public.ai_messages ADD COLUMN IF NOT EXISTS content TEXT;
ALTER TABLE public.ai_messages ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

-- rooms, room_members & room_ai_members
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS title TEXT DEFAULT '';
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS announcement TEXT DEFAULT '';
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS creator_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS is_public BOOLEAN DEFAULT true;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS require_approval BOOLEAN DEFAULT false;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS max_members INT DEFAULT 100;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS member_count INT DEFAULT 1;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS online_count INT DEFAULT 0;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS invite_code TEXT;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS pinned_messages JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS header_bg TEXT;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS accent_color TEXT;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS settings JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- 修复历史遗留 rooms.title NOT NULL 约束问题并回填 title
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'rooms' AND column_name = 'title'
  ) THEN
    ALTER TABLE public.rooms ALTER COLUMN title SET DEFAULT '';
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'rooms' AND column_name = 'title' AND is_nullable = 'NO'
    ) THEN
      ALTER TABLE public.rooms ALTER COLUMN title DROP NOT NULL;
    END IF;
    UPDATE public.rooms
    SET title = COALESCE(NULLIF(TRIM(title), ''), name, '')
    WHERE title IS NULL OR TRIM(title) = '';
  END IF;
END $$;

ALTER TABLE public.room_members ADD COLUMN IF NOT EXISTS room_id UUID REFERENCES public.rooms(id) ON DELETE CASCADE;
ALTER TABLE public.room_members ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.room_members ADD COLUMN IF NOT EXISTS persona_id UUID REFERENCES public.personas(id) ON DELETE SET NULL;
ALTER TABLE public.room_members ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'member';
ALTER TABLE public.room_members ADD COLUMN IF NOT EXISTS title TEXT DEFAULT '';
ALTER TABLE public.room_members ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';
ALTER TABLE public.room_members ADD COLUMN IF NOT EXISTS application_message TEXT DEFAULT '';
ALTER TABLE public.room_members ADD COLUMN IF NOT EXISTS last_read_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.room_members ADD COLUMN IF NOT EXISTS joined_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.room_ai_members ADD COLUMN IF NOT EXISTS room_id UUID REFERENCES public.rooms(id) ON DELETE CASCADE;
ALTER TABLE public.room_ai_members ADD COLUMN IF NOT EXISTS ai_persona_id UUID REFERENCES public.ai_personas(id) ON DELETE CASCADE;
ALTER TABLE public.room_ai_members ADD COLUMN IF NOT EXISTS added_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.room_ai_members ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'member';
ALTER TABLE public.room_ai_members ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';
ALTER TABLE public.room_ai_members ADD COLUMN IF NOT EXISTS application_message TEXT DEFAULT '';
ALTER TABLE public.room_ai_members ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.room_ai_members ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE public.room_ai_members ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
ALTER TABLE public.room_ai_members ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

UPDATE public.room_ai_members SET status = 'active' WHERE status IS NULL;
UPDATE public.room_ai_members SET role = 'member' WHERE role IS NULL OR role <> 'member';

-- messages
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS room_id UUID REFERENCES public.rooms(id) ON DELETE CASCADE;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS sender_user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS persona_id UUID REFERENCES public.personas(id) ON DELETE SET NULL;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS ai_persona_id UUID REFERENCES public.ai_personas(id) ON DELETE SET NULL;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS speak_mode TEXT DEFAULT 'character';
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS content TEXT;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'text';
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS is_action BOOLEAN DEFAULT false;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS is_audio BOOLEAN DEFAULT false;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS audio_url TEXT;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS audio_duration NUMERIC;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS is_pat BOOLEAN DEFAULT false;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS pat_data JSONB;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS is_emoji BOOLEAN DEFAULT false;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS emoji_url TEXT;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS reply_to UUID REFERENCES public.messages(id) ON DELETE SET NULL;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS mentions JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT false;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS is_recalled BOOLEAN DEFAULT false;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN DEFAULT false;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

UPDATE public.messages
SET speak_mode = CASE
  WHEN (metadata ->> 'speakerMode') = 'self' THEN 'self'
  ELSE 'character'
END
WHERE speak_mode IS NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'messages' AND column_name = 'persona_id' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.messages ALTER COLUMN persona_id DROP NOT NULL;
  END IF;
END $$;

-- 回填并保持 messages.user_id 与 messages.sender_user_id 双向同步
UPDATE public.messages
SET sender_user_id = user_id
WHERE sender_user_id IS NULL AND user_id IS NOT NULL;

UPDATE public.messages
SET user_id = sender_user_id
WHERE user_id IS NULL AND sender_user_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.fn_sync_message_sender_user_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.user_id := COALESCE(NEW.user_id, NEW.sender_user_id, auth.uid());
  NEW.sender_user_id := COALESCE(NEW.sender_user_id, NEW.user_id, auth.uid());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_message_sender_user_id ON public.messages;
CREATE TRIGGER trg_sync_message_sender_user_id
BEFORE INSERT OR UPDATE ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.fn_sync_message_sender_user_id();

-- friendships, posts, post_likes & user_secrets
ALTER TABLE public.friendships ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.friendships ADD COLUMN IF NOT EXISTS persona_id UUID;
ALTER TABLE public.friendships ADD COLUMN IF NOT EXISTS friend_persona_id UUID;
ALTER TABLE public.friendships ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pending';
ALTER TABLE public.friendships ADD COLUMN IF NOT EXISTS request_message TEXT DEFAULT '';
ALTER TABLE public.friendships ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.friendships ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS persona_id UUID REFERENCES public.personas(id) ON DELETE SET NULL;
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS images TEXT[] DEFAULT '{}';
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS likes_count INT DEFAULT 0;
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS comments_count INT DEFAULT 0;
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT false;
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.user_secrets ADD COLUMN IF NOT EXISTS gemini_api_key TEXT;
ALTER TABLE public.user_secrets ADD COLUMN IF NOT EXISTS gemini_api_keys TEXT[] DEFAULT '{}';
ALTER TABLE public.user_secrets ADD COLUMN IF NOT EXISTS ai_provider TEXT DEFAULT 'gemini';
ALTER TABLE public.user_secrets ADD COLUMN IF NOT EXISTS ai_base_url TEXT DEFAULT '';
ALTER TABLE public.user_secrets ADD COLUMN IF NOT EXISTS ai_model TEXT DEFAULT '';

-- 补充命名外键以兼容 PostgREST 关联查询
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personas_user_id_fkey') THEN
    BEGIN
      ALTER TABLE public.personas ADD CONSTRAINT personas_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE NOT VALID;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'friendships_persona_id_fkey') THEN
    BEGIN
      ALTER TABLE public.friendships ADD CONSTRAINT friendships_persona_id_fkey FOREIGN KEY (persona_id) REFERENCES public.personas(id) ON DELETE CASCADE NOT VALID;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'friendships_friend_persona_id_fkey') THEN
    BEGIN
      ALTER TABLE public.friendships ADD CONSTRAINT friendships_friend_persona_id_fkey FOREIGN KEY (friend_persona_id) REFERENCES public.personas(id) ON DELETE CASCADE NOT VALID;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END IF;
END $$;

-- ============================================================================
-- 12.5 角色序列原子分配池与权限红线触发器
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.character_key_sequences (
  base_key TEXT PRIMARY KEY,
  last_number INT NOT NULL DEFAULT 0
);

-- 规范化历史 personas 分类与 base_character_key / instance_number
UPDATE public.personas
SET category = CASE
  WHEN category IN ('public', 'original', 'ai') THEN category
  WHEN role_mode = 'oc' THEN 'original'
  ELSE 'public'
END;

UPDATE public.personas
SET base_character_key = LOWER(REGEXP_REPLACE(TRIM(COALESCE(name, '')), '\s+', '', 'g'))
WHERE (base_character_key IS NULL OR base_character_key = '')
  AND name IS NOT NULL;

UPDATE public.personas
SET instance_number = NULL, same_name_number = NULL
WHERE category = 'original' OR (category = 'ai' AND ai_origin = 'original');

WITH ranked AS (
  SELECT id,
         base_character_key,
         ROW_NUMBER() OVER (PARTITION BY base_character_key ORDER BY created_at ASC, id ASC) AS seq
  FROM public.personas
  WHERE base_character_key <> ''
    AND (category = 'public' OR (category = 'ai' AND ai_origin = 'public'))
)
UPDATE public.personas p
SET instance_number = r.seq,
    same_name_number = r.seq
FROM ranked r
WHERE p.id = r.id;

INSERT INTO public.character_key_sequences (base_key, last_number)
SELECT base_character_key, MAX(instance_number)
FROM public.personas
WHERE base_character_key <> '' AND instance_number IS NOT NULL
GROUP BY base_character_key
ON CONFLICT (base_key) DO UPDATE
SET last_number = GREATEST(public.character_key_sequences.last_number, EXCLUDED.last_number);

CREATE OR REPLACE FUNCTION public.allocate_persona_instance_number(p_base_key TEXT)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean TEXT;
  v_next INT;
BEGIN
  v_clean := LOWER(REGEXP_REPLACE(TRIM(COALESCE(p_base_key, '')), '\s+', '', 'g'));
  IF v_clean = '' THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.character_key_sequences (base_key, last_number)
  VALUES (v_clean, 1)
  ON CONFLICT (base_key) DO UPDATE
  SET last_number = public.character_key_sequences.last_number + 1
  RETURNING last_number INTO v_next;

  RETURN v_next;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_assign_persona_sequence()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key TEXT;
  v_num INT;
BEGIN
  IF NEW.category IS NULL THEN
    NEW.category := CASE WHEN NEW.role_mode = 'oc' THEN 'original' ELSE 'public' END;
  END IF;

  v_key := LOWER(REGEXP_REPLACE(TRIM(COALESCE(NULLIF(NEW.base_character_key, ''), NEW.name, '')), '\s+', '', 'g'));
  NEW.base_character_key := v_key;

  IF NEW.category = 'original' OR (NEW.category = 'ai' AND COALESCE(NEW.ai_origin, 'original') = 'original') THEN
    NEW.instance_number := NULL;
    NEW.same_name_number := NULL;
  ELSE
    IF NEW.instance_number IS NULL OR NEW.instance_number <= 0 THEN
      v_num := public.allocate_persona_instance_number(v_key);
      NEW.instance_number := v_num;
      NEW.same_name_number := v_num;
    ELSE
      NEW.same_name_number := NEW.instance_number;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_personas_assign_seq ON public.personas;
CREATE TRIGGER trg_personas_assign_seq
BEFORE INSERT ON public.personas
FOR EACH ROW EXECUTE FUNCTION public.trg_assign_persona_sequence();

CREATE OR REPLACE FUNCTION public.trg_assign_ai_persona_sequence()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key TEXT;
  v_num INT;
BEGIN
  v_key := LOWER(REGEXP_REPLACE(TRIM(COALESCE(NULLIF(NEW.base_character_key, ''), NEW.name, '')), '\s+', '', 'g'));
  NEW.base_character_key := v_key;

  IF COALESCE(NEW.ai_origin, 'original') = 'public' THEN
    IF NEW.instance_number IS NULL OR NEW.instance_number <= 0 THEN
      v_num := public.allocate_persona_instance_number(v_key);
      NEW.instance_number := v_num;
    END IF;
  ELSE
    NEW.instance_number := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ai_personas_assign_seq ON public.ai_personas;
CREATE TRIGGER trg_ai_personas_assign_seq
BEFORE INSERT ON public.ai_personas
FOR EACH ROW EXECUTE FUNCTION public.trg_assign_ai_persona_sequence();

-- 权限红线触发器：AI 角色绝不可被设为群管理员或群主
CREATE OR REPLACE FUNCTION public.guard_ai_group_permissions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cat TEXT;
BEGIN
  IF NEW.persona_id IS NOT NULL AND NEW.role IN ('admin', 'owner') THEN
    SELECT category INTO v_cat FROM public.personas WHERE id = NEW.persona_id;
    IF v_cat = 'ai' THEN
      RAISE EXCEPTION 'AI 角色不可担任群管理员或群主';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_ai_group_permissions ON public.room_members;
CREATE TRIGGER trg_guard_ai_group_permissions
BEFORE INSERT OR UPDATE ON public.room_members
FOR EACH ROW EXECUTE FUNCTION public.guard_ai_group_permissions();

CREATE OR REPLACE FUNCTION public.guard_room_ai_members_role()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM 'member' THEN
    RAISE EXCEPTION 'AI 角色在群聊中仅可作为普通共演成员，严禁赋予管理权限';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_room_ai_members_role ON public.room_ai_members;
CREATE TRIGGER trg_guard_room_ai_members_role
BEFORE INSERT OR UPDATE ON public.room_ai_members
FOR EACH ROW EXECUTE FUNCTION public.guard_room_ai_members_role();

-- 全部列就绪后再安全创建索引
CREATE UNIQUE INDEX IF NOT EXISTS idx_personas_shared_seq_unique
  ON public.personas(base_character_key, instance_number)
  WHERE base_character_key <> ''
    AND instance_number IS NOT NULL
    AND (category = 'public' OR (category = 'ai' AND ai_origin = 'public'));

CREATE INDEX IF NOT EXISTS idx_personas_user_id ON public.personas(user_id);
CREATE INDEX IF NOT EXISTS idx_personas_category ON public.personas(category);
CREATE INDEX IF NOT EXISTS idx_personas_friend_code ON public.personas(friend_code);
CREATE INDEX IF NOT EXISTS idx_ai_personas_user_id ON public.ai_personas(user_id);
CREATE INDEX IF NOT EXISTS idx_ai_messages_user_ai ON public.ai_messages(user_id, ai_persona_id, created_at);
CREATE INDEX IF NOT EXISTS idx_room_members_room ON public.room_members(room_id, status);
CREATE INDEX IF NOT EXISTS idx_room_members_user ON public.room_members(user_id);
CREATE INDEX IF NOT EXISTS idx_room_ai_members_room ON public.room_ai_members(room_id, status, is_active);
CREATE INDEX IF NOT EXISTS idx_messages_room_created ON public.messages(room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_friendships_persona ON public.friendships(persona_id, status);
CREATE INDEX IF NOT EXISTS idx_friendships_friend_persona ON public.friendships(friend_persona_id, status);

-- ============================================================================
-- 13. Auth 注册联动触发器（新用户自动建 profiles）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raw_name TEXT;
  v_username TEXT;
  v_avatar TEXT;
  v_ref_code TEXT;
BEGIN
  v_raw_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'username'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'user_name'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'preferred_username'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(SPLIT_PART(COALESCE(NEW.email, ''), '@', 1), ''),
    'traveler'
  );

  v_username := LEFT(REGEXP_REPLACE(v_raw_name, '[^a-zA-Z0-9_\u4e00-\u9fa5-]', '', 'g'), 24);
  IF v_username = '' OR v_username IS NULL THEN
    v_username := 'traveler';
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE username = v_username) THEN
    v_username := v_username || '_' || SUBSTRING(REPLACE(NEW.id::text, '-', ''), 1, 6);
  END IF;

  v_avatar := COALESCE(
    NULLIF(NEW.raw_user_meta_data ->> 'avatar_url', ''),
    NULLIF(NEW.raw_user_meta_data ->> 'picture', ''),
    ''
  );

  v_ref_code := 'OMNIGE-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.profiles (
    id, email, username, display_name, avatar_url, my_referral_code, onboarded, is_tour_completed
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    v_username,
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data ->> 'display_name'), ''), v_raw_name),
    v_avatar,
    v_ref_code,
    false,
    false
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    updated_at = NOW();

  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- 14. 核心业务 RPC 函数（SECURITY DEFINER）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rpc_toggle_post_like(p_post_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_exists BOOLEAN;
  v_count INT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '未登录';
  END IF;

  SELECT EXISTS(
    SELECT 1 FROM public.post_likes WHERE post_id = p_post_id AND user_id = v_uid
  ) INTO v_exists;

  IF v_exists THEN
    DELETE FROM public.post_likes WHERE post_id = p_post_id AND user_id = v_uid;
  ELSE
    INSERT INTO public.post_likes(post_id, user_id) VALUES (p_post_id, v_uid)
    ON CONFLICT DO NOTHING;
  END IF;

  SELECT COUNT(*)::INT INTO v_count FROM public.post_likes WHERE post_id = p_post_id;
  UPDATE public.posts SET likes_count = v_count WHERE id = p_post_id;

  RETURN jsonb_build_object('isLiked', NOT v_exists, 'likesCount', v_count);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_update_user(
  p_target_user_id UUID,
  p_status TEXT DEFAULT NULL,
  p_role TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_caller_role TEXT;
  v_target RECORD;
  v_next_status TEXT;
  v_next_role TEXT;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION '未登录';
  END IF;

  SELECT role INTO v_caller_role FROM public.profiles WHERE id = v_caller_id;
  IF v_caller_role NOT IN ('owner', 'super_admin', 'admin') THEN
    RAISE EXCEPTION '权限不足';
  END IF;

  SELECT id, role, status INTO v_target
  FROM public.profiles
  WHERE id = p_target_user_id
  FOR UPDATE;

  IF v_target.id IS NULL THEN
    RAISE EXCEPTION '目标用户不存在';
  END IF;

  -- 站长防误封、防降级保护
  IF v_target.role = 'owner' THEN
    RAISE EXCEPTION '站长账号受系统最高级保护，不可封禁、禁言或更改角色';
  END IF;

  v_next_status := NULLIF(LOWER(TRIM(COALESCE(p_status, ''))), '');
  v_next_role := NULLIF(LOWER(TRIM(COALESCE(p_role, ''))), '');

  IF v_next_status IS NOT NULL AND v_next_status NOT IN ('active', 'online', 'away', 'muted', 'banned') THEN
    RAISE EXCEPTION '无效的账号状态';
  END IF;

  IF v_next_role IS NOT NULL AND v_next_role NOT IN ('user', 'admin', 'super_admin') THEN
    RAISE EXCEPTION '无效的角色身份';
  END IF;

  -- 禁止对自身执行封禁/禁言/降级
  IF p_target_user_id = v_caller_id THEN
    IF v_next_status IN ('banned', 'muted') OR (v_next_role IS NOT NULL AND v_next_role <> v_caller_role) THEN
      RAISE EXCEPTION '不可对自己执行封禁、禁言或降级操作';
    END IF;
  END IF;

  -- 分级权限校验
  IF v_caller_role = 'admin' THEN
    IF v_target.role IN ('owner', 'super_admin', 'admin') THEN
      RAISE EXCEPTION '普通管理员无权操作同级或上级账号';
    END IF;
    IF v_next_role IS NOT NULL THEN
      RAISE EXCEPTION '普通管理员无权修改用户角色身份';
    END IF;
  ELSIF v_caller_role = 'super_admin' THEN
    IF v_target.role IN ('owner', 'super_admin') THEN
      RAISE EXCEPTION '仅站长可管理超级管理员账号';
    END IF;
    IF v_next_role = 'super_admin' THEN
      RAISE EXCEPTION '仅站长可任命超级管理员';
    END IF;
  END IF;

  UPDATE public.profiles
  SET
    status = COALESCE(v_next_status, status),
    role = COALESCE(v_next_role, role),
    updated_at = NOW()
  WHERE id = p_target_user_id;

  RETURN jsonb_build_object('success', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_get_invite_quota()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_used INT := 0;
  v_month_start TIMESTAMPTZ := date_trunc('month', NOW());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '未登录';
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  IF v_role NOT IN ('owner', 'super_admin', 'admin') THEN
    RAISE EXCEPTION '权限不足';
  END IF;

  SELECT COUNT(*)::INT INTO v_used
  FROM public.invite_codes
  WHERE created_by_user_id = v_uid
    AND type = 'admin'
    AND created_at >= v_month_start;

  RETURN jsonb_build_object(
    'role', v_role,
    'adminInviteMonthlyLimit', CASE WHEN v_role IN ('owner', 'super_admin') THEN NULL ELSE 1 END,
    'adminInviteUsedThisMonth', v_used,
    'adminInviteRemaining', CASE WHEN v_role IN ('owner', 'super_admin') THEN NULL ELSE GREATEST(0, 1 - v_used) END,
    'monthStart', v_month_start
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_create_invite_code(
  p_type TEXT DEFAULT 'user',
  p_custom_code TEXT DEFAULT NULL,
  p_max_uses INT DEFAULT 1,
  p_expires_in_days INT DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_caller_role TEXT;
  v_type TEXT;
  v_code TEXT;
  v_max_uses INT;
  v_days INT;
  v_expires_at TIMESTAMPTZ;
  v_month_count INT := 0;
  v_inserted RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录';
  END IF;

  SELECT role INTO v_caller_role FROM public.profiles WHERE id = v_uid;
  IF v_caller_role NOT IN ('owner', 'super_admin', 'admin') THEN
    RAISE EXCEPTION '仅管理员可生成邀请码';
  END IF;

  -- 按操作者加事务锁，防止并发突破月配额
  PERFORM pg_advisory_xact_lock(hashtext('invite_quota:' || v_uid::TEXT));

  v_type := LOWER(TRIM(COALESCE(p_type, 'user')));
  IF v_type IN ('beta', 'user_referral', 'member') THEN
    v_type := 'user';
  END IF;

  IF v_type NOT IN ('user', 'admin', 'super_admin') THEN
    RAISE EXCEPTION '无效的邀请码类型';
  END IF;

  IF v_caller_role = 'admin' THEN
    IF v_type = 'super_admin' THEN
      RAISE EXCEPTION '普通管理员不可创建超级管理员邀请码';
    END IF;
    IF v_type = 'admin' THEN
      SELECT COUNT(*)::INT INTO v_month_count
      FROM public.invite_codes
      WHERE created_by_user_id = v_uid
        AND type = 'admin'
        AND created_at >= date_trunc('month', NOW());

      IF v_month_count >= 1 THEN
        RAISE EXCEPTION '普通管理员每月最多创建 1 个管理员邀请码，本月配额已用完';
      END IF;
    END IF;
  END IF;

  v_code := UPPER(REGEXP_REPLACE(COALESCE(p_custom_code, ''), '\s+', '', 'g'));
  IF v_code = '' THEN
    v_code := 'OMNI-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 8));
  ELSIF LENGTH(v_code) < 4 OR LENGTH(v_code) > 30 THEN
    RAISE EXCEPTION '自定义邀请码长度需在 4 至 30 位之间';
  END IF;

  IF EXISTS (SELECT 1 FROM public.invite_codes WHERE code = v_code) THEN
    RAISE EXCEPTION '邀请码 % 已存在，请更换', v_code;
  END IF;

  v_max_uses := LEAST(1000, GREATEST(1, COALESCE(p_max_uses, 1)));
  v_days := LEAST(365, GREATEST(1, COALESCE(p_expires_in_days, 30)));
  v_expires_at := NOW() + make_interval(days => v_days);

  INSERT INTO public.invite_codes (
    code, type, created_by_user_id, max_uses, uses_count, expires_at, is_active
  ) VALUES (
    v_code, v_type, v_uid, v_max_uses, 0, v_expires_at, true
  )
  RETURNING * INTO v_inserted;

  RETURN jsonb_build_object(
    'success', true,
    'id', v_inserted.id,
    'code', v_inserted.code,
    'type', v_inserted.type,
    'maxUses', v_inserted.max_uses,
    'expiresAt', v_inserted.expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_redeem_invite_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_code RECORD;
  v_referrer UUID;
  v_current_role TEXT;
  v_next_role TEXT;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '未登录'; END IF;

  -- 先检查用户个人邀请码（不发放任何钻石奖励）
  SELECT id INTO v_referrer
  FROM public.profiles
  WHERE my_referral_code = UPPER(TRIM(p_code)) AND id <> v_uid
  LIMIT 1;

  IF v_referrer IS NOT NULL THEN
    UPDATE public.profiles
    SET referred_by = v_referrer, has_access = true
    WHERE id = v_uid;
    RETURN jsonb_build_object('success', true, 'message', '已绑定邀请人并激活账号 ✨');
  END IF;

  -- 再检查后台邀请码
  SELECT * INTO v_code
  FROM public.invite_codes
  WHERE code = UPPER(TRIM(p_code)) AND is_active = true
  FOR UPDATE;

  IF v_code IS NULL THEN
    RAISE EXCEPTION '邀请码无效或已失效';
  END IF;

  IF v_code.expires_at IS NOT NULL AND v_code.expires_at < NOW() THEN
    UPDATE public.invite_codes SET is_active = false WHERE id = v_code.id;
    RAISE EXCEPTION '邀请码已过期';
  END IF;

  IF v_code.uses_count >= v_code.max_uses THEN
    RAISE EXCEPTION '邀请码使用次数已达上限';
  END IF;

  UPDATE public.invite_codes
  SET uses_count = uses_count + 1,
      used_by_user_id = v_uid,
      used_at = NOW(),
      is_active = CASE WHEN uses_count + 1 >= max_uses THEN false ELSE true END
  WHERE id = v_code.id;

  SELECT role INTO v_current_role FROM public.profiles WHERE id = v_uid;
  v_next_role := COALESCE(v_current_role, 'user');
  IF v_code.type = 'super_admin' AND v_next_role <> 'owner' THEN
    v_next_role := 'super_admin';
  ELSIF v_code.type = 'admin' AND v_next_role = 'user' THEN
    v_next_role := 'admin';
  END IF;

  UPDATE public.profiles
  SET has_access = true,
      role = v_next_role,
      updated_at = NOW()
  WHERE id = v_uid;

  RETURN jsonb_build_object('success', true, 'message', '邀请码验证成功 ✨');
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_purchase_shop_item(p_item_id UUID, p_quantity INT DEFAULT 1)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_item RECORD;
  v_profile RECORD;
  v_cost INT;
  v_free INT;
  v_paid INT;
  v_use_free INT;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '请先登录'; END IF;
  SELECT * INTO v_item FROM public.shop_items WHERE id = p_item_id AND is_available = true;
  IF v_item IS NULL THEN RAISE EXCEPTION '商品不存在或已下架'; END IF;

  v_cost := GREATEST(0, v_item.price_diamonds * GREATEST(1, p_quantity));
  SELECT free_diamonds, paid_diamonds INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  v_free := COALESCE(v_profile.free_diamonds, 0);
  v_paid := COALESCE(v_profile.paid_diamonds, 0);

  IF (v_free + v_paid) < v_cost THEN
    RAISE EXCEPTION '星海钻石不足';
  END IF;

  v_use_free := LEAST(v_free, v_cost);
  v_free := v_free - v_use_free;
  v_paid := v_paid - (v_cost - v_use_free);

  UPDATE public.profiles SET free_diamonds = v_free, paid_diamonds = v_paid, updated_at = NOW() WHERE id = v_uid;

  INSERT INTO public.user_inventory(user_id, item_id, quantity)
  VALUES (v_uid, p_item_id, GREATEST(1, p_quantity))
  ON CONFLICT (user_id, item_id) DO UPDATE SET quantity = public.user_inventory.quantity + EXCLUDED.quantity;

  INSERT INTO public.transactions(user_id, type, currency, amount, description)
  VALUES (v_uid, 'purchase', 'diamonds', -v_cost, '购买道具: ' || v_item.name);

  RETURN jsonb_build_object(
    'success', true,
    'wallet', jsonb_build_object('freeDiamonds', v_free, 'paidDiamonds', v_paid, 'totalDiamonds', v_free + v_paid)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_equip_inventory_item(p_item_id UUID, p_equip BOOLEAN, p_persona_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_item RECORD;
  v_key TEXT;
  v_val TEXT;
  v_equipped JSONB;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '请先登录'; END IF;

  SELECT si.* INTO v_item
  FROM public.user_inventory ui
  JOIN public.shop_items si ON si.id = ui.item_id
  WHERE ui.user_id = v_uid AND ui.item_id = p_item_id AND ui.quantity > 0;

  IF v_item IS NULL THEN RAISE EXCEPTION '背包中未找到该道具'; END IF;

  UPDATE public.user_inventory SET equipped = p_equip WHERE user_id = v_uid AND item_id = p_item_id;

  v_key := CASE v_item.category
    WHEN 'avatar_frame' THEN 'avatarFrame'
    WHEN 'bubble_style' THEN 'bubbleStyle'
    WHEN 'chat_background' THEN 'chatBackground'
    WHEN 'profile_effect' THEN 'profileEffect'
    WHEN 'relationship_card' THEN 'relationshipCard'
    ELSE 'badge'
  END;
  v_val := COALESCE(v_item.metadata ->> 'code', v_item.image_url, v_item.id::text);

  SELECT COALESCE(equipped_items, '{}'::jsonb) INTO v_equipped FROM public.profiles WHERE id = v_uid;
  IF p_equip THEN
    v_equipped := jsonb_set(v_equipped, ARRAY[v_key], to_jsonb(v_val), true);
  ELSE
    v_equipped := v_equipped - v_key;
  END IF;

  UPDATE public.profiles SET equipped_items = v_equipped WHERE id = v_uid;

  IF p_persona_id IS NOT NULL THEN
    UPDATE public.personas SET equipped = v_equipped WHERE id = p_persona_id AND user_id = v_uid;
  END IF;

  RETURN jsonb_build_object('success', true, 'equippedItems', v_equipped);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_send_gift(
  p_target_persona_id UUID,
  p_item_id UUID,
  p_quantity INT DEFAULT 1,
  p_message TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_item RECORD;
  v_profile RECORD;
  v_qty INT := GREATEST(1, p_quantity);
  v_cost INT;
  v_free INT;
  v_paid INT;
  v_use_free INT;
  v_guard INT;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '请先登录'; END IF;
  SELECT * INTO v_item FROM public.shop_items WHERE id = p_item_id;
  IF v_item IS NULL THEN RAISE EXCEPTION '礼物不存在'; END IF;

  v_cost := GREATEST(0, v_item.price_diamonds * v_qty);
  SELECT free_diamonds, paid_diamonds INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  v_free := COALESCE(v_profile.free_diamonds, 0);
  v_paid := COALESCE(v_profile.paid_diamonds, 0);

  IF (v_free + v_paid) < v_cost THEN
    RAISE EXCEPTION '钻石余额不足';
  END IF;

  v_use_free := LEAST(v_free, v_cost);
  v_free := v_free - v_use_free;
  v_paid := v_paid - (v_cost - v_use_free);

  UPDATE public.profiles SET free_diamonds = v_free, paid_diamonds = v_paid WHERE id = v_uid;
  UPDATE public.personas SET guardian_value = guardian_value + v_cost WHERE id = p_target_persona_id
  RETURNING guardian_value INTO v_guard;

  INSERT INTO public.gift_records(sender_user_id, target_persona_id, item_id, quantity, diamond_value, message)
  VALUES (v_uid, p_target_persona_id, p_item_id, v_qty, v_cost, COALESCE(p_message, ''));

  RETURN jsonb_build_object(
    'success', true,
    'guardianValue', COALESCE(v_guard, v_cost),
    'wallet', jsonb_build_object('spent', v_cost, 'freeDiamonds', v_free, 'paidDiamonds', v_paid)
  );
END;
$$;

-- ============================================================================
-- 15. 启用 RLS 并配置安全访问策略
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_personas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_ai_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emoji_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emojis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gift_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invite_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feedbacks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

-- 安全隔离辅助函数（SECURITY DEFINER，避免 RLS 递归）
CREATE OR REPLACE FUNCTION public.is_app_admin(p_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_user_id IS NULL THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = p_user_id AND role IN ('owner', 'super_admin', 'admin')
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_room_active_member(
  p_room_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_room_id IS NULL OR p_user_id IS NULL THEN false
    ELSE (
      EXISTS (
        SELECT 1 FROM public.room_members rm
        WHERE rm.room_id = p_room_id AND rm.user_id = p_user_id AND rm.status = 'active'
      )
      OR EXISTS (
        SELECT 1 FROM public.rooms r
        WHERE r.id = p_room_id AND r.creator_user_id = p_user_id
      )
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_room_member_any_status(
  p_room_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_room_id IS NULL OR p_user_id IS NULL THEN false
    ELSE (
      EXISTS (
        SELECT 1 FROM public.room_members rm
        WHERE rm.room_id = p_room_id AND rm.user_id = p_user_id AND rm.status IN ('active', 'pending')
      )
      OR EXISTS (
        SELECT 1 FROM public.rooms r
        WHERE r.id = p_room_id AND r.creator_user_id = p_user_id
      )
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_room_manager(
  p_room_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_room_id IS NULL OR p_user_id IS NULL THEN false
    ELSE (
      EXISTS (
        SELECT 1 FROM public.room_members rm
        WHERE rm.room_id = p_room_id AND rm.user_id = p_user_id AND rm.status = 'active' AND rm.role IN ('owner', 'admin')
      )
      OR EXISTS (
        SELECT 1 FROM public.rooms r
        WHERE r.id = p_room_id AND r.creator_user_id = p_user_id
      )
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.guard_persona_review_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN := public.is_app_admin(v_uid);
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_uid IS NOT NULL AND NOT v_is_admin THEN
      IF COALESCE(NEW.category, CASE WHEN NEW.role_mode = 'oc' THEN 'original' ELSE 'public' END) = 'original' THEN
        NEW.status := 'pending';
      ELSIF NEW.status IS NULL THEN
        NEW.status := 'approved';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF v_uid IS NOT NULL AND NOT v_is_admin THEN
      IF NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION '仅管理员可审核或更改角色状态';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_persona_review_status ON public.personas;
CREATE TRIGGER trg_guard_persona_review_status
BEFORE INSERT OR UPDATE ON public.personas
FOR EACH ROW EXECUTE FUNCTION public.guard_persona_review_status();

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

DROP TRIGGER IF EXISTS trg_guard_room_member_mutations ON public.room_members;
CREATE TRIGGER trg_guard_room_member_mutations
BEFORE INSERT OR UPDATE ON public.room_members
FOR EACH ROW EXECUTE FUNCTION public.guard_room_member_mutations();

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

DROP TRIGGER IF EXISTS trg_sync_room_member_count ON public.room_members;
CREATE TRIGGER trg_sync_room_member_count
AFTER INSERT OR UPDATE OR DELETE ON public.room_members
FOR EACH ROW EXECUTE FUNCTION public.sync_room_member_count();

CREATE OR REPLACE FUNCTION public.bump_room_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.room_id IS NOT NULL THEN
    UPDATE public.rooms SET updated_at = NOW() WHERE id = NEW.room_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bump_room_updated_at ON public.messages;
CREATE TRIGGER trg_bump_room_updated_at
AFTER INSERT ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.bump_room_updated_at();

-- profiles
DROP POLICY IF EXISTS "profiles_select_all" ON public.profiles;
CREATE POLICY "profiles_select_all" ON public.profiles FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- personas
DROP POLICY IF EXISTS "personas_select_all" ON public.personas;
DROP POLICY IF EXISTS "personas_write_auth" ON public.personas;
DROP POLICY IF EXISTS "personas_select_policy" ON public.personas;
DROP POLICY IF EXISTS "personas_select_anon" ON public.personas;
DROP POLICY IF EXISTS "personas_insert_policy" ON public.personas;
DROP POLICY IF EXISTS "personas_update_policy" ON public.personas;
DROP POLICY IF EXISTS "personas_delete_policy" ON public.personas;

CREATE POLICY "personas_select_policy" ON public.personas FOR SELECT TO authenticated
  USING (
    (status = 'approved' AND is_public = true)
    OR user_id = auth.uid()
    OR public.is_app_admin()
  );
CREATE POLICY "personas_select_anon" ON public.personas FOR SELECT TO anon
  USING (status = 'approved' AND is_public = true);
CREATE POLICY "personas_insert_policy" ON public.personas FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR public.is_app_admin());
CREATE POLICY "personas_update_policy" ON public.personas FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_app_admin());
CREATE POLICY "personas_delete_policy" ON public.personas FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin());

-- ai_personas (公开预设 + 自己创建的自定义 AI 角色)
DROP POLICY IF EXISTS "ai_personas_select" ON public.ai_personas;
CREATE POLICY "ai_personas_select" ON public.ai_personas FOR SELECT TO authenticated, anon
  USING (is_default = true OR is_public = true OR user_id = auth.uid());
DROP POLICY IF EXISTS "ai_personas_insert" ON public.ai_personas;
CREATE POLICY "ai_personas_insert" ON public.ai_personas FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "ai_personas_update" ON public.ai_personas;
CREATE POLICY "ai_personas_update" ON public.ai_personas FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR is_default = true)
  WITH CHECK (user_id = auth.uid() OR is_default = true);
DROP POLICY IF EXISTS "ai_personas_delete" ON public.ai_personas;
CREATE POLICY "ai_personas_delete" ON public.ai_personas FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- ai_messages (仅读写自己的 AI 历史记录)
DROP POLICY IF EXISTS "ai_messages_own" ON public.ai_messages;
CREATE POLICY "ai_messages_own" ON public.ai_messages FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- rooms, room_members, room_ai_members, messages
DROP POLICY IF EXISTS "rooms_all" ON public.rooms;
DROP POLICY IF EXISTS "rooms_anon_read" ON public.rooms;
DROP POLICY IF EXISTS "rooms_select_policy" ON public.rooms;
DROP POLICY IF EXISTS "rooms_insert_policy" ON public.rooms;
DROP POLICY IF EXISTS "rooms_update_policy" ON public.rooms;
DROP POLICY IF EXISTS "rooms_delete_policy" ON public.rooms;

CREATE POLICY "rooms_select_policy" ON public.rooms FOR SELECT TO authenticated
  USING (
    is_public = true
    OR creator_user_id = auth.uid()
    OR public.is_room_member_any_status(id)
    OR public.is_app_admin()
  );
CREATE POLICY "rooms_anon_read" ON public.rooms FOR SELECT TO anon USING (is_public = true);
CREATE POLICY "rooms_insert_policy" ON public.rooms FOR INSERT TO authenticated
  WITH CHECK (creator_user_id = auth.uid() OR public.is_app_admin());
CREATE POLICY "rooms_update_policy" ON public.rooms FOR UPDATE TO authenticated
  USING (public.is_room_manager(id) OR public.is_app_admin())
  WITH CHECK (public.is_room_manager(id) OR public.is_app_admin());
CREATE POLICY "rooms_delete_policy" ON public.rooms FOR DELETE TO authenticated
  USING (creator_user_id = auth.uid() OR public.is_app_admin());

DROP POLICY IF EXISTS "room_members_all" ON public.room_members;
DROP POLICY IF EXISTS "room_members_select_policy" ON public.room_members;
DROP POLICY IF EXISTS "room_members_insert_policy" ON public.room_members;
DROP POLICY IF EXISTS "room_members_update_policy" ON public.room_members;
DROP POLICY IF EXISTS "room_members_delete_policy" ON public.room_members;

CREATE POLICY "room_members_select_policy" ON public.room_members FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_room_active_member(room_id)
    OR public.is_room_manager(room_id)
    OR public.is_app_admin()
  );
CREATE POLICY "room_members_insert_policy" ON public.room_members FOR INSERT TO authenticated
  WITH CHECK (
    (
      user_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.rooms r
        WHERE r.id = room_id AND r.is_active = true AND (r.is_public = true OR r.creator_user_id = auth.uid())
      )
    )
    OR public.is_room_manager(room_id)
    OR public.is_app_admin()
  );
CREATE POLICY "room_members_update_policy" ON public.room_members FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_room_manager(room_id) OR public.is_app_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_room_manager(room_id) OR public.is_app_admin());
CREATE POLICY "room_members_delete_policy" ON public.room_members FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_room_manager(room_id) OR public.is_app_admin());

DROP POLICY IF EXISTS "room_ai_members_all" ON public.room_ai_members;
CREATE POLICY "room_ai_members_all" ON public.room_ai_members FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "messages_all" ON public.messages;
DROP POLICY IF EXISTS "messages_select_policy" ON public.messages;
DROP POLICY IF EXISTS "messages_insert_policy" ON public.messages;
DROP POLICY IF EXISTS "messages_update_policy" ON public.messages;
DROP POLICY IF EXISTS "messages_delete_policy" ON public.messages;

CREATE POLICY "messages_select_policy" ON public.messages FOR SELECT TO authenticated
  USING (public.is_room_active_member(room_id) OR public.is_app_admin());
CREATE POLICY "messages_insert_policy" ON public.messages FOR INSERT TO authenticated
  WITH CHECK ((user_id = auth.uid() AND public.is_room_active_member(room_id)) OR public.is_app_admin());
CREATE POLICY "messages_update_policy" ON public.messages FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_room_manager(room_id) OR public.is_app_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_room_manager(room_id) OR public.is_app_admin());
CREATE POLICY "messages_delete_policy" ON public.messages FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_room_manager(room_id) OR public.is_app_admin());

DROP POLICY IF EXISTS "friendships_all" ON public.friendships;
CREATE POLICY "friendships_all" ON public.friendships FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "posts_all" ON public.posts;
CREATE POLICY "posts_all" ON public.posts FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "post_likes_all" ON public.post_likes;
CREATE POLICY "post_likes_all" ON public.post_likes FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "notifications_all" ON public.notifications;
CREATE POLICY "notifications_all" ON public.notifications FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "transactions_all" ON public.transactions;
CREATE POLICY "transactions_all" ON public.transactions FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "user_secrets_all" ON public.user_secrets;
CREATE POLICY "user_secrets_all" ON public.user_secrets FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "emoji_categories_own" ON public.emoji_categories;
CREATE POLICY "emoji_categories_own" ON public.emoji_categories FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "emojis_own" ON public.emojis;
CREATE POLICY "emojis_own" ON public.emojis FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "shop_items_read" ON public.shop_items;
CREATE POLICY "shop_items_read" ON public.shop_items FOR SELECT TO authenticated, anon USING (true);

DROP POLICY IF EXISTS "user_inventory_own" ON public.user_inventory;
CREATE POLICY "user_inventory_own" ON public.user_inventory FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "gift_records_all" ON public.gift_records;
CREATE POLICY "gift_records_all" ON public.gift_records FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "invite_codes_all" ON public.invite_codes;
DROP POLICY IF EXISTS "invite_codes_admin_select" ON public.invite_codes;
DROP POLICY IF EXISTS "invite_codes_admin_delete" ON public.invite_codes;
CREATE POLICY "invite_codes_admin_select" ON public.invite_codes FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role IN ('owner', 'super_admin', 'admin')
    )
  );
CREATE POLICY "invite_codes_admin_delete" ON public.invite_codes FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND (
        role IN ('owner', 'super_admin')
        OR (role = 'admin' AND created_by_user_id = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "voice_rooms_all" ON public.voice_rooms;
DROP POLICY IF EXISTS "voice_rooms_select" ON public.voice_rooms;
DROP POLICY IF EXISTS "voice_rooms_insert" ON public.voice_rooms;
DROP POLICY IF EXISTS "voice_rooms_update" ON public.voice_rooms;
DROP POLICY IF EXISTS "voice_rooms_delete" ON public.voice_rooms;
CREATE POLICY "voice_rooms_select" ON public.voice_rooms FOR SELECT TO authenticated USING (true);
CREATE POLICY "voice_rooms_insert" ON public.voice_rooms FOR INSERT TO authenticated WITH CHECK (creator_user_id = auth.uid());
CREATE POLICY "voice_rooms_update" ON public.voice_rooms FOR UPDATE TO authenticated USING (creator_user_id = auth.uid()) WITH CHECK (creator_user_id = auth.uid());
CREATE POLICY "voice_rooms_delete" ON public.voice_rooms FOR DELETE TO authenticated USING (creator_user_id = auth.uid());

DROP POLICY IF EXISTS "feedbacks_all" ON public.feedbacks;
CREATE POLICY "feedbacks_all" ON public.feedbacks FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "system_settings_select" ON public.system_settings;
CREATE POLICY "system_settings_select" ON public.system_settings FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "system_settings_admin_write" ON public.system_settings;
CREATE POLICY "system_settings_admin_write" ON public.system_settings FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role IN ('owner', 'super_admin', 'admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role IN ('owner', 'super_admin', 'admin')
    )
  );

-- ============================================================================
-- 16. 关键：补全 PostgreSQL 表/序列/函数 GRANT 权限（解决 permission denied for table profiles）
-- ============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT SELECT ON public.profiles, public.personas, public.ai_personas, public.rooms, public.shop_items, public.system_settings TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO authenticated;

ALTER TABLE public.voice_rooms ADD COLUMN IF NOT EXISTS state JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.voice_rooms ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.voice_room_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "voice_room_messages_select" ON public.voice_room_messages;
CREATE POLICY "voice_room_messages_select" ON public.voice_room_messages
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "voice_room_messages_insert" ON public.voice_room_messages;
CREATE POLICY "voice_room_messages_insert" ON public.voice_room_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.voice_rooms vr
      WHERE vr.id = room_id AND vr.is_active = true
    )
  );

CREATE OR REPLACE FUNCTION public.fn_voice_persona_json(p_persona_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_p RECORD;
BEGIN
  IF p_persona_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT id, user_id, name, display_name, avatar_url, same_name_number, title, equipped
  INTO v_p
  FROM public.personas
  WHERE id = p_persona_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    '_id', v_p.id::text,
    'name', COALESCE(v_p.name, '旅人'),
    'displayName', COALESCE(NULLIF(v_p.display_name, ''), v_p.name, '旅人'),
    'avatar', COALESCE(v_p.avatar_url, ''),
    'avatarFrame', COALESCE(v_p.equipped ->> 'avatarFrame', ''),
    'sameNameNumber', COALESCE(v_p.same_name_number, 1),
    'title', COALESCE(v_p.title, '🌱 初入万物')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_default_voice_room_state(
  p_room_id UUID,
  p_creator_user_id UUID,
  p_creator_persona_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seats JSONB := '[]'::jsonb;
  v_idx INT;
  v_host_persona JSONB;
  v_host_seat JSONB := NULL;
BEGIN
  FOR v_idx IN 0..7 LOOP
    v_seats := v_seats || jsonb_build_array(
      jsonb_build_object(
        'index', v_idx,
        'persona', NULL,
        'userId', NULL,
        'muted', false,
        'isLocked', false,
        'isMutedByHost', false
      )
    );
  END LOOP;

  v_host_persona := public.fn_voice_persona_json(p_creator_persona_id);
  IF v_host_persona IS NOT NULL AND p_creator_user_id IS NOT NULL THEN
    v_host_seat := jsonb_build_object(
      'persona', v_host_persona,
      'userId', p_creator_user_id::text,
      'muted', true
    );
  END IF;

  RETURN jsonb_build_object(
    'roomId', p_room_id::text,
    'creatorId', COALESCE(p_creator_user_id::text, ''),
    'seats', v_seats,
    'hostSeat', v_host_seat,
    'intimacySeatEnabled', false,
    'intimacySeat', NULL,
    'intimacySeatApplicants', '[]'::jsonb,
    'admins', '[]'::jsonb,
    'sharedMusic', NULL,
    'watchParty', jsonb_build_object(
      'enabled', false,
      'controlMode', 'host_only',
      'platform', NULL,
      'videoId', '',
      'part', 1,
      'rawUrl', '',
      'title', '',
      'isPlaying', false,
      'baseTime', 0,
      'updatedAt', (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
      'updatedBy', NULL
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_voice_room_action(
  p_room_id UUID,
  p_action TEXT,
  p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_room RECORD;
  v_state JSONB;
  v_seats JSONB;
  v_new_seats JSONB;
  v_elem JSONB;
  v_idx INT;
  v_target_idx INT;
  v_persona_id UUID;
  v_persona_json JSONB;
  v_admins JSONB;
  v_is_creator BOOLEAN := false;
  v_is_admin BOOLEAN := false;
  v_is_speaker BOOLEAN := false;
  v_control_mode TEXT;
  v_watch JSONB;
  v_applicants JSONB;
  v_new_applicants JSONB;
  v_muted BOOLEAN;
  v_lock_val BOOLEAN;
  v_sub_action TEXT;
  v_has_other_unmuted BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再操作语音房';
  END IF;

  SELECT * INTO v_room
  FROM public.voice_rooms
  WHERE id = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    IF p_action = 'close_room' THEN
      RETURN jsonb_build_object('roomId', p_room_id::text, 'destroyed', true);
    END IF;
    RAISE EXCEPTION '语音房不存在';
  END IF;

  IF NOT COALESCE(v_room.is_active, true) AND p_action NOT IN ('init_state', 'close_room') THEN
    RAISE EXCEPTION '该语音房已关闭';
  END IF;

  v_state := v_room.state;
  IF v_state IS NULL OR v_state = '{}'::jsonb OR jsonb_typeof(v_state -> 'seats') <> 'array' THEN
    v_state := public.fn_default_voice_room_state(v_room.id, v_room.creator_user_id, v_room.creator_persona_id);
  END IF;

  v_seats := COALESCE(v_state -> 'seats', '[]'::jsonb);
  v_admins := COALESCE(v_state -> 'admins', '[]'::jsonb);
  v_is_creator := (v_room.creator_user_id = v_uid);

  SELECT EXISTS (
    SELECT 1
    FROM public.personas p
    WHERE p.user_id = v_uid
      AND v_admins ? p.id::text
  ) INTO v_is_admin;

  v_is_speaker := (
    (v_state -> 'hostSeat' ->> 'userId') = v_uid::text
    OR (v_state -> 'intimacySeat' ->> 'userId') = v_uid::text
    OR EXISTS (
      SELECT 1
      FROM jsonb_array_elements(v_seats) AS s
      WHERE s -> 'persona' IS NOT NULL
        AND s ->> 'persona' <> 'null'
        AND (s ->> 'userId') = v_uid::text
    )
  );

  IF p_action = 'init_state' THEN
    IF v_room.state IS NULL OR v_room.state = '{}'::jsonb THEN
      UPDATE public.voice_rooms SET state = v_state, updated_at = NOW() WHERE id = p_room_id;
    END IF;
    RETURN v_state;

  ELSIF p_action = 'seat_sit' THEN
    v_target_idx := COALESCE((p_payload ->> 'seatIndex')::INT, -99);
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
    IF v_persona_id IS NULL THEN
      RAISE EXCEPTION '请先选择要上麦的角色';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.personas WHERE id = v_persona_id AND user_id = v_uid) THEN
      RAISE EXCEPTION '无权使用该角色上麦';
    END IF;
    v_persona_json := public.fn_voice_persona_json(v_persona_id);

    IF v_target_idx = -1 THEN
      IF NOT v_is_creator THEN
        RAISE EXCEPTION '仅房主可登上房主主麦';
      END IF;
      v_state := jsonb_set(
        v_state,
        '{hostSeat}',
        jsonb_build_object('persona', v_persona_json, 'userId', v_uid::text, 'muted', true)
      );
    ELSE
      IF v_target_idx < 0 OR v_target_idx >= jsonb_array_length(v_seats) THEN
        RAISE EXCEPTION '无效的麦位序号';
      END IF;
      v_elem := v_seats -> v_target_idx;
      IF COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false) THEN
        RAISE EXCEPTION '该麦位已被房主锁定';
      END IF;
      IF v_elem -> 'persona' IS NOT NULL AND jsonb_typeof(v_elem -> 'persona') = 'object' THEN
        RAISE EXCEPTION '该麦位已被其他角色占用';
      END IF;

      -- 同一用户切换常规麦位时自动释放原先占用的常规麦位，保证单用户至多占用一个常规麦位
      v_new_seats := '[]'::jsonb;
      FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
        v_elem := v_seats -> v_idx;
        IF v_idx = v_target_idx THEN
          v_elem := jsonb_build_object(
            'index', v_idx,
            'persona', v_persona_json,
            'userId', v_uid::text,
            'muted', false,
            'isLocked', COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false),
            'isMutedByHost', false
          );
        ELSIF (v_elem ->> 'userId') = v_uid::text THEN
          v_elem := jsonb_build_object(
            'index', v_idx,
            'persona', NULL,
            'userId', NULL,
            'muted', false,
            'isLocked', COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false),
            'isMutedByHost', false
          );
        END IF;
        v_new_seats := v_new_seats || jsonb_build_array(v_elem);
      END LOOP;
      v_state := jsonb_set(v_state, '{seats}', v_new_seats);

      -- 如果此前在房主麦或亲密麦有开麦，自动将其静音以确保同一账号仅单一开麦
      IF (v_state -> 'hostSeat' ->> 'userId') = v_uid::text AND NOT COALESCE((v_state -> 'hostSeat' ->> 'muted')::BOOLEAN, true) THEN
        v_state := jsonb_set(v_state, '{hostSeat,muted}', 'true'::jsonb);
      END IF;
      IF (v_state -> 'intimacySeat' ->> 'userId') = v_uid::text AND NOT COALESCE((v_state -> 'intimacySeat' ->> 'muted')::BOOLEAN, true) THEN
        v_state := jsonb_set(v_state, '{intimacySeat,muted}', 'true'::jsonb);
      END IF;
    END IF;

  ELSIF p_action = 'seat_leave' THEN
    IF (p_payload ->> 'seatIndex') = 'intimacy' OR (p_payload ->> 'seatIndex') = '-2' THEN
      IF (v_state -> 'intimacySeat' ->> 'userId') = v_uid::text OR v_is_creator OR v_is_admin THEN
        v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
      ELSE
        RAISE EXCEPTION '无权下该亲密麦';
      END IF;
    ELSIF (p_payload ->> 'seatIndex') = '-1' THEN
      IF v_is_creator THEN
        RAISE EXCEPTION '房主主麦暂不支持离开，可点击静音关闭麦克风';
      END IF;
    ELSE
      v_target_idx := COALESCE((p_payload ->> 'seatIndex')::INT, -1);
      v_new_seats := '[]'::jsonb;
      FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
        v_elem := v_seats -> v_idx;
        IF v_idx = v_target_idx THEN
          IF (v_elem ->> 'userId') = v_uid::text OR v_is_creator OR v_is_admin THEN
            v_elem := jsonb_build_object(
              'index', v_idx,
              'persona', NULL,
              'userId', NULL,
              'muted', false,
              'isLocked', COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false),
              'isMutedByHost', false
            );
          ELSE
            RAISE EXCEPTION '无权操作他人麦位';
          END IF;
        END IF;
        v_new_seats := v_new_seats || jsonb_build_array(v_elem);
      END LOOP;
      v_state := jsonb_set(v_state, '{seats}', v_new_seats);
    END IF;

  ELSIF p_action = 'seat_toggle_mute' THEN
    v_muted := COALESCE((p_payload ->> 'muted')::BOOLEAN, true);
    IF (p_payload ->> 'seatIndex') = '-1' THEN
      IF (v_state -> 'hostSeat' ->> 'userId') <> v_uid::text THEN
        RAISE EXCEPTION '仅房主本人可开关主麦麦克风';
      END IF;
      v_state := jsonb_set(v_state, '{hostSeat,muted}', to_jsonb(v_muted));
    ELSIF (p_payload ->> 'seatIndex') = 'intimacy' OR (p_payload ->> 'seatIndex') = '-2' THEN
      IF (v_state -> 'intimacySeat' ->> 'userId') <> v_uid::text THEN
        RAISE EXCEPTION '仅亲密座本人可开关自己麦克风';
      END IF;
      v_state := jsonb_set(v_state, '{intimacySeat,muted}', to_jsonb(v_muted));
    ELSE
      v_target_idx := COALESCE((p_payload ->> 'seatIndex')::INT, -1);
      v_new_seats := '[]'::jsonb;
      FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
        v_elem := v_seats -> v_idx;
        IF v_idx = v_target_idx THEN
          IF (v_elem ->> 'userId') <> v_uid::text THEN
            RAISE EXCEPTION '仅麦上本人可切换开麦状态';
          END IF;
          IF NOT v_muted AND COALESCE((v_elem ->> 'isMutedByHost')::BOOLEAN, false) THEN
            RAISE EXCEPTION '您已被管理员静音，请联系房主或房管解除';
          END IF;
          v_elem := jsonb_set(v_elem, '{muted}', to_jsonb(v_muted));
        ELSIF NOT v_muted AND (v_elem ->> 'userId') = v_uid::text THEN
          v_elem := jsonb_set(v_elem, '{muted}', 'true'::jsonb);
        END IF;
        v_new_seats := v_new_seats || jsonb_build_array(v_elem);
      END LOOP;
      v_state := jsonb_set(v_state, '{seats}', v_new_seats);
    END IF;

    -- 若当前动作是开麦，自动把同一账号在主麦/亲密麦上的其他角色静音
    IF NOT v_muted THEN
      IF (p_payload ->> 'seatIndex') <> '-1' AND (v_state -> 'hostSeat' ->> 'userId') = v_uid::text THEN
        v_state := jsonb_set(v_state, '{hostSeat,muted}', 'true'::jsonb);
      END IF;
      IF (p_payload ->> 'seatIndex') NOT IN ('intimacy', '-2') AND (v_state -> 'intimacySeat' ->> 'userId') = v_uid::text THEN
        v_state := jsonb_set(v_state, '{intimacySeat,muted}', 'true'::jsonb);
      END IF;
    END IF;

  ELSIF p_action = 'host_control' THEN
    IF NOT (v_is_creator OR v_is_admin) THEN
      RAISE EXCEPTION '仅房主或房管可执行控麦指令';
    END IF;
    v_sub_action := COALESCE(p_payload ->> 'controlAction', '');
    v_target_idx := COALESCE((p_payload ->> 'seatIndex')::INT, -1);
    v_lock_val := COALESCE((p_payload ->> 'value')::BOOLEAN, false);

    v_new_seats := '[]'::jsonb;
    FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
      v_elem := v_seats -> v_idx;
      IF v_sub_action = 'lock_all' THEN
        v_elem := jsonb_set(v_elem, '{isLocked}', 'true'::jsonb);
      ELSIF v_sub_action = 'unlock_all' THEN
        v_elem := jsonb_set(v_elem, '{isLocked}', 'false'::jsonb);
      ELSIF v_idx = v_target_idx THEN
        IF v_sub_action = 'lock' THEN
          v_elem := jsonb_set(v_elem, '{isLocked}', to_jsonb(v_lock_val));
        ELSIF v_sub_action = 'mute' THEN
          v_elem := jsonb_set(v_elem, '{isMutedByHost}', to_jsonb(v_lock_val));
          IF v_lock_val THEN
            v_elem := jsonb_set(v_elem, '{muted}', 'true'::jsonb);
          END IF;
        ELSIF v_sub_action = 'kick' THEN
          v_elem := jsonb_build_object(
            'index', v_idx,
            'persona', NULL,
            'userId', NULL,
            'muted', false,
            'isLocked', COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false),
            'isMutedByHost', false
          );
        END IF;
      END IF;
      v_new_seats := v_new_seats || jsonb_build_array(v_elem);
    END LOOP;
    v_state := jsonb_set(v_state, '{seats}', v_new_seats);

  ELSIF p_action = 'toggle_intimacy_seat' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可开启或关闭亲密特等座';
    END IF;
    v_lock_val := COALESCE((p_payload ->> 'enabled')::BOOLEAN, false);
    v_state := jsonb_set(v_state, '{intimacySeatEnabled}', to_jsonb(v_lock_val));
    IF NOT v_lock_val THEN
      v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
      v_state := jsonb_set(v_state, '{intimacySeatApplicants}', '[]'::jsonb);
    END IF;

  ELSIF p_action = 'apply_intimacy' THEN
    IF NOT COALESCE((v_state ->> 'intimacySeatEnabled')::BOOLEAN, false) THEN
      RAISE EXCEPTION '房间暂未开启亲密座';
    END IF;
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
    IF v_persona_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.personas WHERE id = v_persona_id AND user_id = v_uid) THEN
      RAISE EXCEPTION '无权使用该角色申请';
    END IF;
    v_persona_json := public.fn_voice_persona_json(v_persona_id);
    v_applicants := COALESCE(v_state -> 'intimacySeatApplicants', '[]'::jsonb);
    IF NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_applicants) a WHERE (a ->> 'personaId') = v_persona_id::text
    ) THEN
      v_applicants := v_applicants || jsonb_build_array(
        jsonb_build_object('personaId', v_persona_id::text, 'userId', v_uid::text, 'persona', v_persona_json)
      );
    END IF;
    v_state := jsonb_set(v_state, '{intimacySeatApplicants}', v_applicants);

  ELSIF p_action = 'approve_intimacy' THEN
    IF NOT (v_is_creator OR v_is_admin) THEN
      RAISE EXCEPTION '仅房主或房管可审批亲密座申请';
    END IF;
    v_persona_id := NULLIF(p_payload ->> 'applicantPersonaId', '')::UUID;
    v_lock_val := COALESCE((p_payload ->> 'approved')::BOOLEAN, false);
    v_applicants := COALESCE(v_state -> 'intimacySeatApplicants', '[]'::jsonb);
    v_new_applicants := '[]'::jsonb;
    v_elem := NULL;

    FOR v_idx IN 0..(jsonb_array_length(v_applicants) - 1) LOOP
      IF (v_applicants -> v_idx ->> 'personaId') = v_persona_id::text THEN
        v_elem := v_applicants -> v_idx;
      ELSE
        v_new_applicants := v_new_applicants || jsonb_build_array(v_applicants -> v_idx);
      END IF;
    END LOOP;

    IF v_lock_val AND v_elem IS NOT NULL THEN
      v_state := jsonb_set(
        v_state,
        '{intimacySeat}',
        jsonb_build_object(
          'persona', v_elem -> 'persona',
          'userId', v_elem ->> 'userId',
          'muted', false
        )
      );
      -- 清除该用户在常规麦位上的旧占座并确保单麦互斥
      v_new_seats := '[]'::jsonb;
      FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
        IF (v_seats -> v_idx ->> 'userId') = (v_elem ->> 'userId') THEN
          v_new_seats := v_new_seats || jsonb_build_array(
            jsonb_build_object(
              'index', v_idx,
              'persona', NULL,
              'userId', NULL,
              'muted', false,
              'isLocked', COALESCE((v_seats -> v_idx ->> 'isLocked')::BOOLEAN, false),
              'isMutedByHost', false
            )
          );
        ELSE
          v_new_seats := v_new_seats || jsonb_build_array(v_seats -> v_idx);
        END IF;
      END LOOP;
      v_state := jsonb_set(v_state, '{seats}', v_new_seats);
      v_state := jsonb_set(v_state, '{intimacySeatApplicants}', '[]'::jsonb);
    ELSE
      v_state := jsonb_set(v_state, '{intimacySeatApplicants}', v_new_applicants);
    END IF;

  ELSIF p_action = 'leave_intimacy' THEN
    IF (v_state -> 'intimacySeat' ->> 'userId') = v_uid::text OR v_is_creator OR v_is_admin THEN
      v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
    ELSE
      RAISE EXCEPTION '无权操作亲密座';
    END IF;

  ELSIF p_action = 'toggle_admin' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可任命或撤销房管';
    END IF;
    v_persona_id := NULLIF(p_payload ->> 'personaId', '')::UUID;
    v_lock_val := COALESCE((p_payload ->> 'add')::BOOLEAN, true);
    IF v_lock_val THEN
      IF NOT (v_admins ? v_persona_id::text) THEN
        IF jsonb_array_length(v_admins) >= 5 THEN
          RAISE EXCEPTION '最多只能设置 5 位房间管理员';
        END IF;
        v_admins := v_admins || jsonb_build_array(v_persona_id::text);
      END IF;
    ELSE
      v_new_seats := '[]'::jsonb;
      FOR v_idx IN 0..(jsonb_array_length(v_admins) - 1) LOOP
        IF (v_admins ->> v_idx) <> v_persona_id::text THEN
          v_new_seats := v_new_seats || jsonb_build_array(v_admins -> v_idx);
        END IF;
      END LOOP;
      v_admins := v_new_seats;
    END IF;
    v_state := jsonb_set(v_state, '{admins}', v_admins);

  ELSIF p_action = 'leave_my_seats' THEN
    v_new_seats := '[]'::jsonb;
    FOR v_idx IN 0..(jsonb_array_length(v_seats) - 1) LOOP
      v_elem := v_seats -> v_idx;
      IF (v_elem ->> 'userId') = v_uid::text THEN
        v_elem := jsonb_build_object(
          'index', v_idx,
          'persona', NULL,
          'userId', NULL,
          'muted', false,
          'isLocked', COALESCE((v_elem ->> 'isLocked')::BOOLEAN, false),
          'isMutedByHost', false
        );
      END IF;
      v_new_seats := v_new_seats || jsonb_build_array(v_elem);
    END LOOP;
    v_state := jsonb_set(v_state, '{seats}', v_new_seats);
    IF (v_state -> 'intimacySeat' ->> 'userId') = v_uid::text THEN
      v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
    END IF;

  ELSIF p_action = 'set_watch_control_mode' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可修改同步观影控播权限';
    END IF;
    v_control_mode := COALESCE(p_payload ->> 'controlMode', 'host_only');
    IF v_control_mode NOT IN ('host_only', 'host_and_admin', 'host_admin_speaker') THEN
      RAISE EXCEPTION '无效的控播权限档位';
    END IF;
    v_watch := COALESCE(v_state -> 'watchParty', '{}'::jsonb);
    v_watch := jsonb_set(v_watch, '{controlMode}', to_jsonb(v_control_mode));
    v_state := jsonb_set(v_state, '{watchParty}', v_watch);

  ELSIF p_action = 'update_watch_party' THEN
    v_watch := COALESCE(v_state -> 'watchParty', '{}'::jsonb);
    v_control_mode := COALESCE(v_watch ->> 'controlMode', 'host_only');

    IF v_control_mode = 'host_only' AND NOT v_is_creator THEN
      RAISE EXCEPTION '当前房间同步观影仅限房主可控制';
    ELSIF v_control_mode = 'host_and_admin' AND NOT (v_is_creator OR v_is_admin) THEN
      RAISE EXCEPTION '当前房间同步观影仅限房主和房管可控制';
    ELSIF v_control_mode = 'host_admin_speaker' AND NOT (v_is_creator OR v_is_admin OR v_is_speaker) THEN
      RAISE EXCEPTION '当前房间同步观影仅限房主、房管和麦上成员可控制';
    END IF;

    v_watch := v_watch || jsonb_strip_nulls(
      jsonb_build_object(
        'enabled', CASE WHEN p_payload ? 'enabled' THEN p_payload -> 'enabled' ELSE NULL END,
        'platform', CASE WHEN p_payload ? 'platform' THEN p_payload -> 'platform' ELSE NULL END,
        'videoId', CASE WHEN p_payload ? 'videoId' THEN p_payload -> 'videoId' ELSE NULL END,
        'part', CASE WHEN p_payload ? 'part' THEN p_payload -> 'part' ELSE NULL END,
        'rawUrl', CASE WHEN p_payload ? 'rawUrl' THEN p_payload -> 'rawUrl' ELSE NULL END,
        'title', CASE WHEN p_payload ? 'title' THEN p_payload -> 'title' ELSE NULL END,
        'isPlaying', CASE WHEN p_payload ? 'isPlaying' THEN p_payload -> 'isPlaying' ELSE NULL END,
        'baseTime', CASE WHEN p_payload ? 'baseTime' THEN p_payload -> 'baseTime' ELSE NULL END,
        'updatedAt', to_jsonb((EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT),
        'updatedBy', CASE WHEN p_payload ? 'updatedBy' THEN p_payload -> 'updatedBy' ELSE NULL END
      )
    );
    IF (p_payload ? 'platform') AND (p_payload ->> 'platform') IS NULL THEN
      v_watch := jsonb_set(v_watch, '{platform}', 'null'::jsonb);
    END IF;
    v_state := jsonb_set(v_state, '{watchParty}', v_watch);

  ELSIF p_action = 'update_shared_music' THEN
    IF NOT (v_is_creator OR v_is_admin OR v_is_speaker) THEN
      RAISE EXCEPTION '仅房主、房管或麦上成员可操作房间共享音乐';
    END IF;
    IF p_payload ->> 'sharedMusic' = 'null' OR (p_payload -> 'sharedMusic') = 'null'::jsonb THEN
      v_state := jsonb_set(v_state, '{sharedMusic}', 'null'::jsonb);
    ELSE
      v_state := jsonb_set(
        v_state,
        '{sharedMusic}',
        COALESCE(p_payload -> 'sharedMusic', 'null'::jsonb) || jsonb_build_object('updatedAt', (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT)
      );
    END IF;

  ELSIF p_action = 'close_room' THEN
    IF NOT v_is_creator THEN
      RAISE EXCEPTION '仅房主可解散当前语音房';
    END IF;
    v_state := jsonb_set(v_state, '{hostSeat}', 'null'::jsonb);
    v_state := jsonb_set(v_state, '{intimacySeat}', 'null'::jsonb);
    v_state := jsonb_set(v_state, '{intimacySeatApplicants}', '[]'::jsonb);
    v_state := jsonb_set(v_state, '{sharedMusic}', 'null'::jsonb);
    v_watch := COALESCE(v_state -> 'watchParty', '{}'::jsonb);
    v_watch := jsonb_set(jsonb_set(v_watch, '{enabled}', 'false'::jsonb), '{isPlaying}', 'false'::jsonb);
    v_state := jsonb_set(v_state, '{watchParty}', v_watch);

    UPDATE public.voice_rooms
    SET is_active = false, state = v_state, updated_at = NOW()
    WHERE id = p_room_id;

    DELETE FROM public.voice_rooms
    WHERE id = p_room_id;

    RETURN v_state || jsonb_build_object('destroyed', true);

  ELSE
    RAISE EXCEPTION '未知的语音房指令: %', p_action;
  END IF;

  UPDATE public.voice_rooms
  SET state = v_state, updated_at = NOW()
  WHERE id = p_room_id;

  RETURN v_state;
END;
$$;

-- ============================================================================
-- 17. 开启 Realtime 实时订阅（群聊消息、AI 共演、好友申请、通知、语音房）
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.messages; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.rooms; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.room_members; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.room_ai_members; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.friendships; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.voice_rooms; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.voice_room_messages; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

ALTER TABLE public.voice_rooms REPLICA IDENTITY FULL;

-- ============================================================================
-- 18. 清理旧官方预设 AI，仅保留唯一官方 AI「未明」及伴生统一角色索引
-- ============================================================================
DELETE FROM public.ai_personas
WHERE is_default = true AND name <> '未明';

DELETE FROM public.personas
WHERE category = 'ai' AND user_id IS NULL AND name <> '未明';

INSERT INTO public.ai_personas (
  id, user_id, name, avatar_url, description, personality, occupation,
  speaking_tone, reply_style, example_dialogue, ai_origin, base_character_key,
  instance_number, speech_style_config, linked_persona_id, is_default, is_public
)
VALUES (
  '11111111-1111-4111-8111-111111111199'::uuid,
  NULL,
  '未明',
  'https://res.cloudinary.com/dz8luzlsg/image/upload/v1797125550/nvntjio6jchjt8o5ialw.jpg',
  '性格温柔果断，职业为万物阁创作者/程序员。在群聊或私聊中能迅速理清脉络、温和而坚定地推进对话与陪伴创作。',
  '温柔果断',
  '万物阁创作者/程序员',
  '温和笃定、简洁真诚，偶尔带有技术人的细心与务实',
  'medium',
  '',
  'original',
  '未明',
  NULL,
  '{"quirks": ["回复干脆而有温度", "会在关键节点果断给出推进建议"], "tone": "温柔果断", "occupation": "万物阁创作者/程序员"}'::jsonb,
  '22222222-2222-4222-8222-222222222299'::uuid,
  true,
  true
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  avatar_url = EXCLUDED.avatar_url,
  description = EXCLUDED.description,
  personality = EXCLUDED.personality,
  occupation = EXCLUDED.occupation,
  speaking_tone = EXCLUDED.speaking_tone,
  example_dialogue = '',
  ai_origin = 'original',
  speech_style_config = EXCLUDED.speech_style_config,
  linked_persona_id = EXCLUDED.linked_persona_id,
  is_default = true,
  is_public = true,
  updated_at = NOW();

INSERT INTO public.personas (
  id, user_id, name, display_name, description, avatar_url, role_mode,
  category, ai_origin, base_character_key, instance_number, speech_style_config,
  linked_ai_persona_id, status, title, signature, friend_code, is_public, tags
)
VALUES (
  '22222222-2222-4222-8222-222222222299'::uuid,
  NULL,
  '未明',
  '未明',
  '性格温柔果断，职业为万物阁创作者/程序员。',
  'https://res.cloudinary.com/dz8luzlsg/image/upload/v1797125550/nvntjio6jchjt8o5ialw.jpg',
  'oc',
  'ai',
  'original',
  '未明',
  NULL,
  '{"quirks": ["回复干脆而有温度", "会在关键节点果断给出推进建议"], "tone": "温柔果断", "occupation": "万物阁创作者/程序员"}'::jsonb,
  '11111111-1111-4111-8111-111111111199'::uuid,
  'approved',
  '万物阁创作者/程序员',
  '温柔果断 · 持续修筑万物阁',
  'AI-WEIMING',
  true,
  ARRAY['AI角色', '万物阁创作者', '程序员']
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  display_name = EXCLUDED.display_name,
  avatar_url = EXCLUDED.avatar_url,
  description = EXCLUDED.description,
  category = 'ai',
  ai_origin = 'original',
  instance_number = NULL,
  same_name_number = NULL,
  speech_style_config = EXCLUDED.speech_style_config,
  linked_ai_persona_id = EXCLUDED.linked_ai_persona_id,
  status = 'approved',
  is_public = true,
  updated_at = NOW();

-- ============================================================================
-- 19. 共享音乐歌词持久化缓存（一次 AI 查找保存，跨设备与全社区复用）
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
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "shared_music_lyrics_update_policy" ON public.shared_music_lyrics;
CREATE POLICY "shared_music_lyrics_update_policy"
  ON public.shared_music_lyrics
  FOR UPDATE
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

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

  IF char_length(v_clean_key) < 2 THEN
    RAISE EXCEPTION '无效的歌曲唯一标识';
  END IF;

  IF v_synced IS NULL AND v_plain IS NULL THEN
    RAISE EXCEPTION '歌词内容不能为空';
  END IF;

  INSERT INTO public.shared_music_lyrics (
    track_key, meta_key, canonical_url, platform, title, artist,
    normalized_title, normalized_artist, synced_lyrics, plain_lyrics,
    matched_track_name, matched_artist_name, source, used_ai, duration_seconds,
    created_by, updated_by, created_at, updated_at
  )
  VALUES (
    v_clean_key, v_clean_meta, NULLIF(LEFT(TRIM(COALESCE(p_canonical_url, '')), 500), ''),
    COALESCE(NULLIF(LEFT(TRIM(COALESCE(p_platform, '')), 40), ''), 'external'),
    LEFT(TRIM(COALESCE(p_title, '')), 300),
    LEFT(TRIM(COALESCE(p_artist, '')), 200),
    NULLIF(LEFT(TRIM(COALESCE(p_normalized_title, '')), 200), ''),
    NULLIF(LEFT(TRIM(COALESCE(p_normalized_artist, '')), 200), ''),
    v_synced, v_plain,
    NULLIF(LEFT(TRIM(COALESCE(p_matched_track_name, '')), 200), ''),
    NULLIF(LEFT(TRIM(COALESCE(p_matched_artist_name, '')), 200), ''),
    COALESCE(NULLIF(LEFT(TRIM(COALESCE(p_source, '')), 40), ''), 'ai'),
    COALESCE(p_used_ai, true),
    p_duration_seconds,
    v_uid, v_uid, NOW(), NOW()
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
GRANT EXECUTE ON FUNCTION public.rpc_get_shared_music_lyrics(TEXT, TEXT) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.rpc_upsert_shared_music_lyrics(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, NUMERIC
) TO authenticated;

-- ============================================================================
-- 20. 全局共享歌词主表 shared_lyrics（统一 track_key 与 lyrics_text 字段）
-- ============================================================================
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
    track_key, meta_key, canonical_url, platform, title, artist,
    normalized_title, normalized_artist, lyrics_text, synced_lyrics, plain_lyrics,
    matched_track_name, matched_artist_name, source, used_ai, duration_seconds,
    updated_by, updated_at
  )
  VALUES (
    v_clean_key, v_clean_meta, NULLIF(btrim(COALESCE(p_canonical_url, '')), ''),
    COALESCE(NULLIF(btrim(COALESCE(p_platform, '')), ''), 'external'),
    COALESCE(btrim(p_title), ''), COALESCE(btrim(p_artist), ''),
    NULLIF(btrim(COALESCE(p_normalized_title, '')), ''),
    NULLIF(btrim(COALESCE(p_normalized_artist, '')), ''),
    v_lyrics_text, v_synced, v_plain,
    NULLIF(btrim(COALESCE(p_matched_track_name, '')), ''),
    NULLIF(btrim(COALESCE(p_matched_artist_name, '')), ''),
    v_source, COALESCE(p_used_ai, true),
    CASE WHEN p_duration_seconds IS NOT NULL AND p_duration_seconds > 0 THEN p_duration_seconds ELSE NULL END,
    v_uid, NOW()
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

NOTIFY pgrst, 'reload schema';


