// client/src/services/groupAiService.ts
// 自定义 AI 角色 CRUD、入群审批管理与群聊 @AI 严格个人 BYOK 共演服务

import { resolvePersonaAvatar } from '../constants/assets';
import { supabase } from '../lib/supabase';
import { type AIPersona, type SpeechStyleConfig } from '../types/ai';
import { invokeAiProxy } from '../utils/aiProxyClient';
import { roomApi, type Message } from './api';

export interface CreateAiPersonaPayload {
  name: string;
  avatar?: string;
  description: string;
  personality: string;
  occupation?: string;
  speakingTone?: string;
  pacing?: string;
  replyStyle: 'short' | 'medium' | 'detailed';
  exampleDialogue?: string;
  aiOrigin?: 'public' | 'original';
  baseCharacterKey?: string;
  speechStyleConfig?: SpeechStyleConfig;
  isPublic?: boolean;
}

export interface RoomAiMember {
  _id: string;
  roomId: string;
  aiPersonaId: string;
  aiPersona: AIPersona;
  role: 'member';
  status: 'pending' | 'active' | 'rejected';
  applicationMessage?: string;
  addedByUserId?: string | null;
  createdAt: string;
}

export function mapDbAiPersona(row: Record<string, any>): AIPersona {
  const rawConfig =
    row.speech_style_config && typeof row.speech_style_config === 'object'
      ? (row.speech_style_config as SpeechStyleConfig)
      : {};
  const style = rawConfig.replyLength || row.reply_style;
  const replyStyle: AIPersona['replyStyle'] =
    style === 'short' || style === 'detailed' || style === 'medium' ? style : 'medium';
  const aiOrigin: 'public' | 'original' = row.ai_origin === 'public' ? 'public' : 'original';

  return {
    _id: String(row.id),
    userId: row.user_id ? String(row.user_id) : null,
    name: String(row.name || 'AI 伙伴'),
    avatar: resolvePersonaAvatar({
      id: row.id ? String(row.id) : null,
      linkedId: row.linked_persona_id ? String(row.linked_persona_id) : null,
      name: row.name ? String(row.name) : null,
      category: 'ai',
      isAi: true,
      isDefault: Boolean(row.is_default),
      avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    }),
    description: String(row.description || ''),
    personality: String(rawConfig.personality || row.personality || ''),
    occupation: String(rawConfig.occupation || row.occupation || ''),
    speakingTone: String(rawConfig.speakingTone || row.speaking_tone || ''),
    replyStyle,
    exampleDialogue: String(rawConfig.sampleLine || row.example_dialogue || ''),
    aiOrigin,
    baseCharacterKey: row.base_character_key ? String(row.base_character_key) : undefined,
    instanceNumber:
      aiOrigin === 'public' && row.instance_number != null ? Number(row.instance_number) : null,
    speechStyleConfig: {
      personality: String(rawConfig.personality || row.personality || ''),
      occupation: String(rawConfig.occupation || row.occupation || ''),
      speakingTone: String(rawConfig.speakingTone || row.speaking_tone || ''),
      pacing: String(rawConfig.pacing || ''),
      replyLength: replyStyle,
      sampleLine: String(rawConfig.sampleLine || row.example_dialogue || ''),
    },
    linkedPersonaId: row.linked_persona_id ? String(row.linked_persona_id) : null,
    isDefault: Boolean(row.is_default),
    isPublic: row.is_public !== false,
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

async function requireUser() {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    throw new Error('请先登录后再管理 AI 角色');
  }
  return user;
}

function normalizeCharacterKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '');
}

export function parseStructuredAiReply(
  rawText: string,
  fallbackSpeakMode: 'character' | 'self'
): { speakMode: 'character' | 'self'; messages: string[] } {
  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  try {
    const parsed = JSON.parse(cleaned) as { speakMode?: unknown; messages?: unknown };
    const speakMode: 'character' | 'self' =
      parsed.speakMode === 'self' || parsed.speakMode === 'character'
        ? parsed.speakMode
        : fallbackSpeakMode;
    if (Array.isArray(parsed.messages)) {
      const segments = parsed.messages
        .map((m) => (typeof m === 'string' ? m.trim() : ''))
        .filter(Boolean)
        .slice(0, 3);
      if (segments.length > 0) {
        return { speakMode, messages: segments };
      }
    }
  } catch {
    // 非 JSON 回退拆分
  }

  const lines = cleaned
    .split(/\n{2,}/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 3);
  return {
    speakMode: fallbackSpeakMode,
    messages: lines.length > 0 ? lines : [cleaned].filter(Boolean),
  };
}

export const groupAiService = {
  async listAiPersonas(): Promise<AIPersona[]> {
    const { data, error } = await supabase
      .from('ai_personas')
      .select('*')
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((row) => mapDbAiPersona(row as Record<string, any>));
  },

  async createAiPersona(payload: CreateAiPersonaPayload): Promise<AIPersona> {
    const user = await requireUser();
    const cleanName = payload.name.trim();
    const aiOrigin: 'public' | 'original' = payload.aiOrigin === 'public' ? 'public' : 'original';
    const baseCharacterKey = normalizeCharacterKey(payload.baseCharacterKey || cleanName);
    const speechStyleConfig: SpeechStyleConfig = {
      ...(payload.speechStyleConfig || {}),
      personality: (payload.speechStyleConfig?.personality ?? payload.personality ?? '').trim(),
      occupation: (payload.speechStyleConfig?.occupation ?? payload.occupation ?? '').trim(),
      speakingTone: (payload.speechStyleConfig?.speakingTone ?? payload.speakingTone ?? '').trim(),
      pacing: (payload.speechStyleConfig?.pacing ?? payload.pacing ?? '').trim(),
      replyLength: payload.speechStyleConfig?.replyLength || payload.replyStyle || 'medium',
      sampleLine: (payload.speechStyleConfig?.sampleLine ?? payload.exampleDialogue ?? '').trim(),
    };

    // 1. 先插入 ai_personas，触发器自动处理公开衍生编号
    const { data, error } = await supabase
      .from('ai_personas')
      .insert({
        user_id: user.id,
        name: cleanName,
        avatar_url: payload.avatar || DEFAULT_AVATAR_URL,
        description: payload.description.trim(),
        personality: speechStyleConfig.personality || '',
        occupation: speechStyleConfig.occupation || '',
        speaking_tone: speechStyleConfig.speakingTone || '',
        reply_style: speechStyleConfig.replyLength || 'medium',
        example_dialogue: speechStyleConfig.sampleLine || '',
        ai_origin: aiOrigin,
        base_character_key: baseCharacterKey,
        speech_style_config: speechStyleConfig,
        is_default: false,
        is_public: payload.isPublic !== false,
      })
      .select('*')
      .single();

    if (error) throw error;
    const aiRow = data as Record<string, any>;

    // 2. 创建伴生 personas 行（便于社交搜索、好友与群成员统一展示）
    const friendCode = `AI-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const { data: personaRow, error: personaErr } = await supabase
      .from('personas')
      .insert({
        user_id: user.id,
        name: cleanName,
        display_name: cleanName,
        description: payload.description.trim(),
        avatar_url: payload.avatar || DEFAULT_AVATAR_URL,
        role_mode: aiOrigin === 'original' ? 'oc' : 'normal',
        category: 'ai',
        ai_origin: aiOrigin,
        base_character_key: baseCharacterKey,
        instance_number: aiRow.instance_number ?? null,
        speech_style_config: speechStyleConfig,
        linked_ai_persona_id: aiRow.id,
        status: 'approved',
        is_public: payload.isPublic !== false,
        tags: ['AI角色'],
        friend_code: friendCode,
      })
      .select('id')
      .single();

    if (!personaErr && personaRow?.id) {
      await supabase
        .from('ai_personas')
        .update({ linked_persona_id: personaRow.id })
        .eq('id', aiRow.id);
      aiRow.linked_persona_id = personaRow.id;
    }

    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'personas' } }));
    return mapDbAiPersona(aiRow);
  },

  async updateAiPersona(id: string, payload: Partial<CreateAiPersonaPayload>): Promise<AIPersona> {
    const user = await requireUser();
    const { data: existing } = await supabase
      .from('ai_personas')
      .select('speech_style_config, linked_persona_id')
      .eq('id', id)
      .maybeSingle();

    const prevConfig =
      existing?.speech_style_config && typeof existing.speech_style_config === 'object'
        ? (existing.speech_style_config as SpeechStyleConfig)
        : {};

    const nextConfig: SpeechStyleConfig = {
      ...prevConfig,
      ...(payload.speechStyleConfig || {}),
      ...(payload.personality !== undefined ? { personality: payload.personality.trim() } : {}),
      ...(payload.occupation !== undefined ? { occupation: payload.occupation.trim() } : {}),
      ...(payload.speakingTone !== undefined ? { speakingTone: payload.speakingTone.trim() } : {}),
      ...(payload.pacing !== undefined ? { pacing: payload.pacing.trim() } : {}),
      ...(payload.replyStyle !== undefined ? { replyLength: payload.replyStyle } : {}),
      ...(payload.exampleDialogue !== undefined ? { sampleLine: payload.exampleDialogue.trim() } : {}),
    };

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
      speech_style_config: nextConfig,
    };
    if (payload.name !== undefined) updates.name = payload.name.trim();
    if (payload.avatar !== undefined) updates.avatar_url = payload.avatar;
    if (payload.description !== undefined) updates.description = payload.description.trim();
    if (nextConfig.personality !== undefined) updates.personality = nextConfig.personality;
    if (nextConfig.occupation !== undefined) updates.occupation = nextConfig.occupation;
    if (nextConfig.speakingTone !== undefined) updates.speaking_tone = nextConfig.speakingTone;
    if (nextConfig.replyLength !== undefined) updates.reply_style = nextConfig.replyLength;
    if (nextConfig.sampleLine !== undefined) updates.example_dialogue = nextConfig.sampleLine;
    if (payload.isPublic !== undefined) updates.is_public = payload.isPublic;

    const { data, error } = await supabase
      .from('ai_personas')
      .update(updates)
      .eq('id', id)
      .eq('user_id', user.id)
      .select('*')
      .single();

    if (error) throw error;

    const linkedPersonaId = (data as Record<string, any>)?.linked_persona_id;
    if (linkedPersonaId) {
      const pUpdates: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
        speech_style_config: nextConfig,
      };
      if (payload.name !== undefined) {
        pUpdates.name = payload.name.trim();
        pUpdates.display_name = payload.name.trim();
      }
      if (payload.avatar !== undefined) pUpdates.avatar_url = payload.avatar;
      if (payload.description !== undefined) pUpdates.description = payload.description.trim();
      if (payload.isPublic !== undefined) pUpdates.is_public = payload.isPublic;
      await supabase.from('personas').update(pUpdates).eq('id', linkedPersonaId);
    }

    return mapDbAiPersona(data as Record<string, any>);
  },

  async deleteAiPersona(id: string): Promise<void> {
    const user = await requireUser();
    const { data: existing } = await supabase
      .from('ai_personas')
      .select('linked_persona_id')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();

    const { error } = await supabase
      .from('ai_personas')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);
    if (error) throw error;

    if (existing?.linked_persona_id) {
      await supabase.from('personas').delete().eq('id', existing.linked_persona_id);
    }
  },

  async getRoomAiMembers(roomId: string): Promise<RoomAiMember[]> {
    if (!/^[0-9a-f-]{36}$/i.test(roomId)) return [];
    const { data, error } = await supabase
      .from('room_ai_members')
      .select('id, room_id, ai_persona_id, role, status, application_message, added_by_user_id, is_active, created_at, ai_personas:ai_persona_id(*)')
      .eq('room_id', roomId)
      .eq('is_active', true)
      .eq('status', 'active')
      .order('created_at', { ascending: true });

    if (error) return [];
    return (data || [])
      .filter((row: any) => row.ai_personas)
      .map((row: any) => ({
        _id: String(row.id),
        roomId: String(row.room_id),
        aiPersonaId: String(row.ai_persona_id),
        aiPersona: mapDbAiPersona(row.ai_personas as Record<string, any>),
        role: 'member' as const,
        status: 'active' as const,
        applicationMessage: row.application_message ? String(row.application_message) : '',
        addedByUserId: row.added_by_user_id ? String(row.added_by_user_id) : null,
        createdAt: String(row.created_at),
      }));
  },

  async getPendingAiMembers(roomId: string): Promise<RoomAiMember[]> {
    if (!/^[0-9a-f-]{36}$/i.test(roomId)) return [];
    const { data, error } = await supabase
      .from('room_ai_members')
      .select('id, room_id, ai_persona_id, role, status, application_message, added_by_user_id, is_active, created_at, ai_personas:ai_persona_id(*)')
      .eq('room_id', roomId)
      .eq('status', 'pending')
      .order('created_at', { ascending: true });

    if (error) return [];
    return (data || [])
      .filter((row: any) => row.ai_personas)
      .map((row: any) => ({
        _id: String(row.id),
        roomId: String(row.room_id),
        aiPersonaId: String(row.ai_persona_id),
        aiPersona: mapDbAiPersona(row.ai_personas as Record<string, any>),
        role: 'member' as const,
        status: 'pending' as const,
        applicationMessage: row.application_message ? String(row.application_message) : '',
        addedByUserId: row.added_by_user_id ? String(row.added_by_user_id) : null,
        createdAt: String(row.created_at),
      }));
  },

  async addAiToRoom(
    roomId: string,
    aiPersonaId: string,
    options?: { autoApprove?: boolean; applicationMessage?: string }
  ): Promise<RoomAiMember> {
    const user = await requireUser();
    const status: 'pending' | 'active' = options?.autoApprove ? 'active' : 'pending';
    const { data, error } = await supabase
      .from('room_ai_members')
      .upsert(
        {
          room_id: roomId,
          ai_persona_id: aiPersonaId,
          added_by_user_id: user.id,
          role: 'member',
          status,
          application_message: options?.applicationMessage || '申请邀请 AI 角色加入本群参与共演',
          is_active: true,
        },
        { onConflict: 'room_id,ai_persona_id' }
      )
      .select('id, room_id, ai_persona_id, role, status, application_message, added_by_user_id, created_at, ai_personas:ai_persona_id(*)')
      .single();

    if (error) throw error;
    return {
      _id: String(data.id),
      roomId: String(data.room_id),
      aiPersonaId: String(data.ai_persona_id),
      aiPersona: mapDbAiPersona((data as any).ai_personas as Record<string, any>),
      role: 'member',
      status,
      applicationMessage: data.application_message ? String(data.application_message) : '',
      addedByUserId: data.added_by_user_id ? String(data.added_by_user_id) : null,
      createdAt: String(data.created_at),
    };
  },

  async approveAiMember(roomId: string, aiPersonaId: string, approve: boolean): Promise<void> {
    const user = await requireUser();
    if (approve) {
      const { error } = await supabase
        .from('room_ai_members')
        .update({
          status: 'active',
          role: 'member',
          is_active: true,
          reviewed_by: user.id,
          reviewed_at: new Date().toISOString(),
        })
        .eq('room_id', roomId)
        .eq('ai_persona_id', aiPersonaId);
      if (error) throw error;
    } else {
      const { error } = await supabase
        .from('room_ai_members')
        .update({
          status: 'rejected',
          is_active: false,
          reviewed_by: user.id,
          reviewed_at: new Date().toISOString(),
        })
        .eq('room_id', roomId)
        .eq('ai_persona_id', aiPersonaId);
      if (error) throw error;
    }
  },

  async removeAiFromRoom(roomId: string, aiPersonaId: string): Promise<void> {
    const { error } = await supabase
      .from('room_ai_members')
      .delete()
      .eq('room_id', roomId)
      .eq('ai_persona_id', aiPersonaId);
    if (error) throw error;
  },

  async generateGroupAiReplySegments(params: {
    roomId: string;
    roomName: string;
    aiPersona: AIPersona;
    callerName: string;
    callerSpeakerMode: 'character' | 'self';
    userMessageText: string;
    activePersonaName?: string;
  }): Promise<{ speakMode: 'character' | 'self'; segments: string[] }> {
    const {
      roomId,
      roomName,
      aiPersona,
      callerName,
      callerSpeakerMode,
      userMessageText,
      activePersonaName,
    } = params;

    const { data: rawHistory } = await supabase
      .from('messages')
      .select('id, content, is_action, speak_mode, metadata, personas:persona_id(name, display_name), created_at')
      .eq('room_id', roomId)
      .eq('is_deleted', false)
      .eq('is_recalled', false)
      .order('created_at', { ascending: false })
      .limit(20);

    const chronological = (rawHistory || []).slice().reverse();
    const historyLines = chronological.map((row: any) => {
      const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
      const personaObj = row.personas && typeof row.personas === 'object' ? row.personas : null;
      const speakerName = meta.isAiReply
        ? String(meta.aiPersonaName || 'AI成员')
        : String(personaObj?.display_name || personaObj?.name || '群成员');

      if (meta.isAiReply) {
        return `[AI角色·${speakerName}]: ${row.content}`;
      }
      if (row.speak_mode === 'self' || meta.speakerMode === 'self') {
        return `[本人说·${speakerName}]: ${row.content}`;
      }
      const actionTag = row.is_action ? '·动作' : '';
      return `[角色说·${speakerName}${actionTag}]: ${row.content}`;
    });

    const callerLabel =
      callerSpeakerMode === 'self'
        ? `本人 ${callerName}`
        : `角色「${activePersonaName || callerName}」`;

    const style = aiPersona.speechStyleConfig || {};
    const replyLength = style.replyLength || aiPersona.replyStyle || 'medium';
    const styleGuide =
      replyLength === 'short'
        ? '整体篇幅短促凝练（每次拆为1-2条简短气泡）。'
        : replyLength === 'detailed'
        ? '整体描写细腻丰满（每次拆为2-3条气泡，循序渐进表达）。'
        : '整体自然均衡（每次拆为1-3条贴合即时聊天节奏的气泡）。';

    const systemPrompt = [
      `你是群聊「${roomName}」中的 AI 角色「${aiPersona.name}」。`,
      aiPersona.occupation || style.occupation
        ? `【职业/身份】${aiPersona.occupation || style.occupation}`
        : '',
      aiPersona.description ? `【背景设定】${aiPersona.description}` : '',
      aiPersona.personality || style.personality
        ? `【性格特征】${aiPersona.personality || style.personality}`
        : '',
      aiPersona.speakingTone || style.speakingTone
        ? `【说话语气】${aiPersona.speakingTone || style.speakingTone}`
        : '',
      style.pacing ? `【表达节奏】${style.pacing}` : '',
      style.sampleLine ? `【口吻参考备注】${style.sampleLine}` : '',
      `【回复规则】${styleGuide}`,
      '【对话模式区分】',
      '- 历史消息中标记 [角色说] 表示成员在角色扮演；标记 [本人说] 表示用户本人直接交流。',
      callerSpeakerMode === 'self'
        ? `- 本次唤醒你的成员选择了 [本人说]（${callerLabel}），请保持你自身的性格底色，自然回应其本人发言，不要强行硬套剧本误判。`
        : `- 本次唤醒你的成员选择了 [角色说]（${callerLabel}），请完全沉浸在角色状态中接戏互动。`,
      '【输出格式（严格 JSON）】',
      '请仅返回如下 JSON 对象，不要包含额外说明：',
      '{ "speakMode": "character", "messages": ["第一句回复", "可选第二句跟进"] }',
      '要求：messages 数组包含 1 至 3 条适合逐条发送的连贯消息文本，禁止带发言人前缀标签。',
    ]
      .filter(Boolean)
      .join('\n');

    const prompt = [
      '=== 近期聊天记录 ===',
      historyLines.length > 0 ? historyLines.join('\n') : '（聊天刚刚开始）',
      '',
      '=== 本次 @ 互动 ===',
      `${callerSpeakerMode === 'self' ? '[本人说]' : '[角色说]'} ${callerLabel}: ${userMessageText}`,
    ].join('\n');

    const res = await invokeAiProxy({
      byokOnly: true,
      systemPrompt,
      messages: [{ role: 'user', content: prompt }],
      responseMimeType: 'application/json',
    });

    const parsed = parseStructuredAiReply(res.reply, 'character');
    return {
      speakMode: parsed.speakMode,
      segments: parsed.messages,
    };
  },

  async triggerGroupAiReply(params: {
    roomId: string;
    roomName: string;
    aiPersona: AIPersona;
    callerName: string;
    callerSpeakerMode: 'character' | 'self';
    userMessageText: string;
    activePersonaName?: string;
    onSegmentSent?: (msg: Message, index: number, total: number) => void;
  }): Promise<Message[]> {
    const { roomId, aiPersona, callerSpeakerMode, onSegmentSent } = params;
    const { speakMode, segments } = await groupAiService.generateGroupAiReplySegments(params);
    const sentMessages: Message[] = [];

    for (let i = 0; i < segments.length; i++) {
      if (i > 0) {
        await new Promise((resolve) => setTimeout(resolve, 650));
      }
      const { message } = await roomApi.sendMessageWithReply(
        roomId,
        segments[i],
        aiPersona.linkedPersonaId || null,
        {
          isAction: false,
          speakMode,
          aiPersonaId: aiPersona._id,
          metadata: {
            isAiReply: true,
            aiPersonaId: aiPersona._id,
            aiPersonaName: aiPersona.name,
            aiPersonaAvatar: resolvePersonaAvatar({
              id: aiPersona._id,
              linkedId: aiPersona.linkedPersonaId,
              name: aiPersona.name,
              category: 'ai',
              isAi: true,
              isDefault: aiPersona.isDefault,
              avatarUrl: aiPersona.avatar,
            }),
            speakerMode: speakMode,
            replyToCallerMode: callerSpeakerMode,
          },
        }
      );
      sentMessages.push(message);
      onSegmentSent?.(message, i, segments.length);
    }

    return sentMessages;
  },
};
