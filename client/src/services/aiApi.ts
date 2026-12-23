// client/src/services/aiApi.ts
// AI 对话与对戏灵感 API（Supabase Edge Function: ai-proxy，零 any）

import { getFastAuthUser, isSupabaseConfigured } from '../lib/supabase';
import { userApi } from './userApi';
import type { SpeakerStyleProfile } from '../utils/replySuggestHelpers';

export interface AISuggestRequest {
  roomId?: string;
  messages?: Array<{ role: 'user' | 'ai' | 'other'; content: string; personaName?: string }>;
  context?: Record<string, unknown>;
}

export interface AISuggestResponse {
  success: boolean;
  suggestion: string;
  messageCount: number;
  model?: string;
  usedBYOK?: boolean;
}

export interface AIStatusResponse {
  provider: string;
  models: { primary: string; fallbacks: string[] };
  limits: Record<string, { rpm: number; tpm: number }>;
  status: 'ready' | 'missing_api_key';
  message: string;
}

async function requireAuthUser() {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase 服务未配置，请检查环境变量');
  }
  const user = await getFastAuthUser();
  if (!user) {
    throw new Error('请先登录后再继续操作');
  }
  return user;
}

export const aiApi = {
  getSuggest: async (
    _roomId?: string,
    recentMessages?: Array<{ role: 'user' | 'ai' | 'other'; content: string; personaName?: string }>,
    styleProfile?: SpeakerStyleProfile
  ): Promise<AISuggestResponse> => {
    await requireAuthUser();
    const {
      buildInspirationReplyPrompts,
      sanitizeSuggestedReply,
    } = await import('../utils/replySuggestHelpers');

    let systemPrompt =
      '你是万物阁（OmniGe）的群聊「灵感回复」助手，请根据上下文给出简短、自然、像真人聊天的中文回复建议。';
    let prompt = '';
    const speakerMode = styleProfile?.speakerMode || 'character';

    if (styleProfile) {
      const built = buildInspirationReplyPrompts(styleProfile);
      systemPrompt = built.systemPrompt;
      prompt = built.userPrompt;
    } else {
      const transcript = (recentMessages || [])
        .slice(-12)
        .map((m) => `${m.personaName || m.role}: ${m.content}`)
        .join('\n');
      prompt = transcript
        ? `以下是当前群聊的最近对话：\n${transcript}\n\n请紧接上下文给出一条简短、自然、像真人聊天的中文回复建议（25字以内，不要硬塞动作描写），只输出正文。`
        : '请生成一条简短、自然、像真人刚进群打招呼或接话的中文开场回复（20字以内），只输出正文。';
    }

    const { invokeAiProxy } = await import('../utils/aiProxyClient');
    const res = await invokeAiProxy({
      byokOnly: true,
      temperature: 0.7,
      systemPrompt,
      messages: [{ role: 'user', content: prompt }],
    });

    const cleanReply = sanitizeSuggestedReply(
      res.reply,
      speakerMode,
      styleProfile?.speakerName
    );

    return {
      success: true,
      suggestion: cleanReply,
      messageCount: styleProfile?.transcript.length || recentMessages?.length || 0,
      model: res.model,
      usedBYOK: res.usedByok,
    };
  },

  getAIStatus: async (): Promise<AIStatusResponse> => {
    const keyStatus = await userApi
      .getGeminiKeyStatus()
      .catch(() => ({ hasKey: false, maskedKey: '' }));
    return {
      provider: 'Gemini Edge High-Availability Proxy',
      models: {
        primary: 'gemini-4-hydrogen',
        fallbacks: [
          'gemini-3.8-flash',
          'gemini-3.5-flash-lite',
          'gemini-3.6-flash',
          'gemini-3.1-flash-lite',
          'gemini-3.1-pro',
          'gemini-3-flash',
        ],
      },
      limits: {},
      status: 'ready',
      message: keyStatus.hasKey
        ? `优先使用个人 BYOK Gemini 密钥 (${keyStatus.maskedKey}) + 多模型高可用容灾`
        : '已启用云端系统池 + 7 级模型容灾降级（可在设置中绑定个人 BYOK 密钥）',
    };
  },
};
