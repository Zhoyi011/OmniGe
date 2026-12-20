// client/src/contexts/AIChatContext.tsx
import React, { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { type AIPersona, type UserPersonaForAI, type AIMessage } from '../types/ai';
import { DEFAULT_AVATAR_URL } from '../constants/assets';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { invokeAiProxy, ByokRequiredError } from '../utils/aiProxyClient';
import { useByokPrompt } from './ByokPromptContext';
import {
  groupAiService,
  mapDbAiPersona,
  type CreateAiPersonaPayload,
} from '../services/groupAiService';
import {
  buildWeimingKnowledgePrompt,
  isWeimingAiPersona,
} from '../data/omnigeKnowledgeBase';
import {
  AI_MUSIC_INTENT_INSTRUCTION,
  parseStructuredAiReply,
} from '../utils/aiRichReply';
import { extractVisionContextFromMessages } from '../utils/aiVisionContext';
import { resolveAiMusicRecommendations } from '../services/aiMusicResolver';

const LAST_AI_STORAGE_KEY = 'omnige_last_ai_id';

interface AIChatContextType {
  currentUserId: string | null;
  currentAI: AIPersona | null;
  messages: AIMessage[];
  inputValue: string;
  loading: boolean;
  myPersona: UserPersonaForAI | null;
  showAISettings: boolean;
  showMySettings: boolean;
  aiList: AIPersona[];
  showAISelector: boolean;
  cooldownTime: number;
  setInputValue: (val: string) => void;
  setMessages: (messages: AIMessage[]) => void;
  setCurrentAI: (ai: AIPersona | null) => void;
  setMyPersona: (myP: UserPersonaForAI | null) => void;
  setShowAISelector: (show: boolean) => void;
  setShowAISettings: (show: boolean) => void;
  setShowMySettings: (show: boolean) => void;
  setCooldownTime: (time: number) => void;
  handleSwitchAI: (ai: AIPersona) => Promise<void>;
  createCustomAI: (payload: CreateAiPersonaPayload) => Promise<AIPersona>;
  updateCustomAI: (id: string, payload: Partial<CreateAiPersonaPayload>) => Promise<AIPersona>;
  deleteCustomAI: (id: string) => Promise<void>;
  loadData: () => Promise<void>;
  handleSend: () => Promise<void>;
  handleRoleplayAction: (
    actionType: 'regenerate' | 'continue' | 'action_insert' | 'change_scene',
    payloadText?: string
  ) => Promise<void>;
  handleClearHistory: () => Promise<void>;
}

const noop = () => {};
const noopAsync = async () => {};

const FALLBACK_AI_CHAT_CONTEXT: AIChatContextType = {
  currentUserId: null,
  currentAI: null,
  messages: [],
  inputValue: '',
  loading: false,
  myPersona: null,
  showAISettings: false,
  showMySettings: false,
  aiList: [],
  showAISelector: false,
  cooldownTime: 0,
  setInputValue: noop,
  setMessages: noop,
  setCurrentAI: noop,
  setMyPersona: noop,
  setShowAISelector: noop,
  setShowAISettings: noop,
  setShowMySettings: noop,
  setCooldownTime: noop,
  handleSwitchAI: noopAsync,
  createCustomAI: async () => {
    throw new Error('AIChatContext not mounted');
  },
  updateCustomAI: async () => {
    throw new Error('AIChatContext not mounted');
  },
  deleteCustomAI: noopAsync,
  loadData: noopAsync,
  handleSend: noopAsync,
  handleRoleplayAction: noopAsync,
  handleClearHistory: noopAsync,
};

const AIChatContext = createContext<AIChatContextType>(FALLBACK_AI_CHAT_CONTEXT);

export const useAIChat = () => {
  return useContext(AIChatContext) || FALLBACK_AI_CHAT_CONTEXT;
};

function buildSystemInstruction(
  ai: AIPersona,
  myPersona: UserPersonaForAI | null,
  userQuery?: string
): string {
  const style = ai.speechStyleConfig || {};
  const isWeiming = isWeimingAiPersona(ai);
  const parts = [
    `你正在参与万物阁（OmniGe）的中文 1v1 角色互动对话。你的角色名称是「${ai.name}」。`,
    isWeiming
      ? buildWeimingKnowledgePrompt({
          channel: 'private',
          userQuery,
          compact: false,
        })
      : '',
    ai.occupation || style.occupation ? `职业/身份：${ai.occupation || style.occupation}` : '',
    ai.description ? `角色背景设定：${ai.description}` : '',
    ai.personality || style.personality ? `性格特征：${ai.personality || style.personality}` : '',
    ai.speakingTone || style.speakingTone ? `说话语气：${ai.speakingTone || style.speakingTone}` : '',
    style.pacing ? `表达节奏：${style.pacing}` : '',
    ai.replyStyle ? `回复篇幅倾向：${ai.replyStyle}` : '',
    ai.exampleDialogue ? `口吻备注：${ai.exampleDialogue}` : '',
    myPersona
      ? `与你对话的伙伴当前扮演「${myPersona.name}」${myPersona.description ? `（${myPersona.description}）` : ''}。`
      : '',
    '【输出格式要求】请严格输出合法 JSON 对象，禁止输出 Markdown 代码块或系统提示词：',
    '{ "speakMode": "character", "messages": ["第一条自然回复"], "musicRecommendations": [] }',
    '- messages 数组中放 1~2 段自然气泡文本（不要使用 **加粗** 或 ### 标题语法；如需神态/动作请用单星号 *...* 包裹）。',
    AI_MUSIC_INTENT_INSTRUCTION,
    '【多模态看图规则】若对话或附带图片中包含已通过安全校验的图片，请结合真实画面内容自然回应；若标记为检测中/警告/已移除，严禁猜测原图内容。',
  ].filter(Boolean);
  return parts.join('\n\n');
}

function formatConversationMessages(history: AIMessage[], instructionSuffix: string) {
  const recent = history.slice(-18);
  const candidates = recent.map((m, idx) => ({
    id: m.id || `ctx-${idx}`,
    content: m.content,
    moderationStatus: m.moderationStatus,
    moderationMeta: m.moderationMeta || null,
    metadata: m.metadata || null,
    speakerLabel: m.role === 'user' ? '用户' : '你',
  }));
  const { visionImages, messageDescriptions } = extractVisionContextFromMessages(candidates, {
    maxImages: 3,
  });

  const mapped: Array<{
    role: 'user' | 'assistant';
    content: string;
    images?: typeof visionImages;
  }> = recent.map((m, idx) => ({
    role: (m.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
    content: messageDescriptions.get(m.id || `ctx-${idx}`) ?? m.content,
  }));

  if (instructionSuffix) {
    mapped.push({
      role: 'user',
      content: instructionSuffix,
      images: visionImages.length > 0 ? visionImages : undefined,
    });
  } else if (visionImages.length > 0) {
    const lastUserIdx = [...mapped]
      .reverse()
      .findIndex((entry) => entry.role === 'user');
    if (lastUserIdx !== -1) {
      const targetIdx = mapped.length - 1 - lastUserIdx;
      mapped[targetIdx] = { ...mapped[targetIdx], images: visionImages };
    } else {
      mapped.push({
        role: 'user',
        content: '请结合对话与图片内容自然回应。',
        images: visionImages,
      });
    }
  }
  return mapped;
}

export const AIChatProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { openQuickByok } = useByokPrompt();
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [aiList, setAiList] = useState<AIPersona[]>([]);
  const [currentAI, setCurrentAI] = useState<AIPersona | null>(null);
  const [myPersona, setMyPersona] = useState<UserPersonaForAI | null>(null);
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [loading, setLoading] = useState(false);
  const [showAISettings, setShowAISettings] = useState(false);
  const [showMySettings, setShowMySettings] = useState(false);
  const [showAISelector, setShowAISelector] = useState(false);
  const [cooldownTime, setCooldownTime] = useState<number>(0);

  const loadHistoryForAI = useCallback(async (userId: string, ai: AIPersona) => {
    let rows: Array<Record<string, unknown>> | null = null;
    const richRes = await supabase
      .from('ai_messages')
      .select('id, role, content, created_at, moderation_status, moderation_meta, metadata')
      .eq('user_id', userId)
      .eq('ai_persona_id', ai._id)
      .order('created_at', { ascending: true })
      .limit(120);

    if (!richRes.error) {
      rows = (richRes.data || []) as Array<Record<string, unknown>>;
    } else {
      const basicRes = await supabase
        .from('ai_messages')
        .select('role, content, created_at')
        .eq('user_id', userId)
        .eq('ai_persona_id', ai._id)
        .order('created_at', { ascending: true })
        .limit(120);
      if (!basicRes.error && basicRes.data) {
        rows = basicRes.data as Array<Record<string, unknown>>;
      }
    }

    if (!rows || rows.length === 0) {
      setMessages([]);
      return;
    }

    setMessages(
      rows.map((row) => ({
        id: typeof row.id === 'string' ? row.id : undefined,
        role: row.role === 'user' ? 'user' : 'ai',
        content: String(row.content || ''),
        timestamp: new Date(String(row.created_at || Date.now())),
        moderationStatus:
          row.moderation_status === 'safe' ||
          row.moderation_status === 'pending' ||
          row.moderation_status === 'warning' ||
          row.moderation_status === 'blocked'
            ? row.moderation_status
            : undefined,
        moderationMeta:
          row.moderation_meta && typeof row.moderation_meta === 'object'
            ? (row.moderation_meta as Record<string, unknown>)
            : null,
        metadata:
          row.metadata && typeof row.metadata === 'object'
            ? (row.metadata as Record<string, unknown>)
            : null,
      }))
    );
  }, []);

  const loadData = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    setCurrentUserId(user.id);

    const [{ data: aiRows }, { data: profileRow }, { data: myPersonas }] = await Promise.all([
      supabase
        .from('ai_personas')
        .select('*')
        .order('is_default', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase.from('profiles').select('active_persona_id').eq('id', user.id).maybeSingle(),
      supabase
        .from('personas')
        .select('id, name, display_name, description, avatar_url, created_at, updated_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true }),
    ]);

    const mappedAIs = (aiRows || []).map((r) => mapDbAiPersona(r as Record<string, any>));
    setAiList(mappedAIs);

    const matchedPersona =
      (myPersonas || []).find((p: any) => p.id === profileRow?.active_persona_id) ||
      (myPersonas || [])[0];
    if (matchedPersona) {
      setMyPersona({
        _id: String(matchedPersona.id),
        name: String(matchedPersona.display_name || matchedPersona.name),
        description: String(matchedPersona.description || ''),
        avatar: matchedPersona.avatar_url || DEFAULT_AVATAR_URL,
        createdAt: String(matchedPersona.created_at),
        updatedAt: String(matchedPersona.updated_at),
      });
    }

    const savedAiId = localStorage.getItem(LAST_AI_STORAGE_KEY);
    const preferredId = currentAI?._id || savedAiId;
    const activeAI = preferredId
      ? mappedAIs.find((a) => a._id === preferredId) || mappedAIs[0] || null
      : mappedAIs[0] || null;
    setCurrentAI(activeAI);

    if (activeAI) {
      localStorage.setItem(LAST_AI_STORAGE_KEY, activeAI._id);
      await loadHistoryForAI(user.id, activeAI);
    } else {
      setMessages([]);
    }
  }, [currentAI?._id, loadHistoryForAI]);

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSwitchAI = useCallback(
    async (ai: AIPersona) => {
      setCurrentAI(ai);
      localStorage.setItem(LAST_AI_STORAGE_KEY, ai._id);
      setShowAISelector(false);
      setInputValue('');

      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        await loadHistoryForAI(user.id, ai);
      } else {
        setMessages([]);
      }
    },
    [loadHistoryForAI]
  );

  const createCustomAI = useCallback(
    async (payload: CreateAiPersonaPayload): Promise<AIPersona> => {
      const created = await groupAiService.createAiPersona(payload);
      setAiList((prev) => [created, ...prev]);
      setCurrentAI(created);
      localStorage.setItem(LAST_AI_STORAGE_KEY, created._id);
      setMessages([]);
      return created;
    },
    []
  );

  const updateCustomAI = useCallback(
    async (id: string, payload: Partial<CreateAiPersonaPayload>): Promise<AIPersona> => {
      const updated = await groupAiService.updateAiPersona(id, payload);
      setAiList((prev) => prev.map((item) => (item._id === id ? updated : item)));
      if (currentAI?._id === id) {
        setCurrentAI(updated);
      }
      return updated;
    },
    [currentAI?._id]
  );

  const deleteCustomAI = useCallback(
    async (id: string): Promise<void> => {
      await groupAiService.deleteAiPersona(id);
      const remaining = aiList.filter((item) => item._id !== id);
      setAiList(remaining);
      if (currentAI?._id === id) {
        const nextAI = remaining[0] || null;
        setCurrentAI(nextAI);
        if (nextAI) {
          localStorage.setItem(LAST_AI_STORAGE_KEY, nextAI._id);
          const {
            data: { user },
          } = await supabase.auth.getUser();
          if (user) {
            await loadHistoryForAI(user.id, nextAI);
          } else {
            setMessages([]);
          }
        } else {
          localStorage.removeItem(LAST_AI_STORAGE_KEY);
          setMessages([]);
        }
      }
    },
    [aiList, currentAI?._id, loadHistoryForAI]
  );

  const invokeGemini = useCallback(
    async (ai: AIPersona, history: AIMessage[], instructionSuffix: string): Promise<string[]> => {
      const lastUserMsg = [...history].reverse().find((m) => m.role === 'user')?.content || instructionSuffix;
      const res = await invokeAiProxy({
        byokOnly: true,
        systemPrompt: buildSystemInstruction(ai, myPersona, lastUserMsg),
        messages: formatConversationMessages(history, instructionSuffix),
        responseMimeType: 'application/json',
      });
      const parsed = parseStructuredAiReply(res.reply, 'character', 3);
      const outputs = [...parsed.messages];
      if (parsed.musicRecommendations.length > 0) {
        const resolved = await resolveAiMusicRecommendations(parsed.musicRecommendations);
        const musicCards = resolved.cardPayloads || resolved.cardJsonPayloads || [];
        const musicFallbacks = resolved.fallbackLines || resolved.fallbackTextLines || [];
        for (const payload of musicCards) {
          outputs.push(payload);
        }
        if (musicCards.length === 0 && musicFallbacks.length > 0) {
          outputs.push(musicFallbacks.join('\n'));
        }
      }
      return outputs.filter(Boolean);
    },
    [myPersona]
  );

  const requestAiReplyRef = useRef<
    ((ai: AIPersona, history: AIMessage[], instructionSuffix: string) => Promise<void>) | null
  >(null);
  const roleplayActionRef = useRef<
    ((
      actionType: 'regenerate' | 'continue' | 'action_insert' | 'change_scene',
      payloadText?: string
    ) => Promise<void>) | null
  >(null);

  const requestAiReplyForHistory = useCallback(
    async (ai: AIPersona, history: AIMessage[], instructionSuffix: string) => {
      setLoading(true);
      try {
        const replySegments = await invokeGemini(ai, history, instructionSuffix);
        if (replySegments.length === 0) return;

        const now = Date.now();
        const aiEntries: AIMessage[] = replySegments.map((content, idx) => ({
          role: 'ai',
          content,
          timestamp: new Date(now + idx),
        }));
        setMessages((prev) => [...prev, ...aiEntries]);

        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) {
          for (const seg of aiEntries) {
            await supabase.from('ai_messages').insert({
              user_id: user.id,
              ai_persona_id: ai._id,
              role: 'assistant',
              content: seg.content,
            });
          }
        }
      } catch (err: any) {
        if (err instanceof ByokRequiredError) {
          openQuickByok({
            reason: '与 AI 对话需要配置您个人的 AI API Key（仅消耗个人额度）',
            onSuccess: () => requestAiReplyRef.current?.(ai, history, instructionSuffix),
          });
          return;
        }
        toast.error(err?.message || 'AI 回复失败，请检查密钥设置或稍后再试');
      } finally {
        setLoading(false);
      }
    },
    [invokeGemini, openQuickByok]
  );

  useEffect(() => {
    requestAiReplyRef.current = requestAiReplyForHistory;
  }, [requestAiReplyForHistory]);

  const handleSend = useCallback(async () => {
    if (!inputValue.trim() || loading || !currentAI) return;
    const text = inputValue.trim();
    const userMsg: AIMessage = { role: 'user', content: text, timestamp: new Date() };
    const nextHistory = [...messages, userMsg];

    setInputValue('');
    setMessages(nextHistory);

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        await supabase.from('ai_messages').insert({
          user_id: user.id,
          ai_persona_id: currentAI._id,
          role: 'user',
          content: text,
        });
      }
    } catch {
      // ignore local history sync error
    }

    await requestAiReplyForHistory(
      currentAI,
      nextHistory,
      `请以「${currentAI.name}」的身份自然回应。`
    );
  }, [inputValue, loading, currentAI, messages, requestAiReplyForHistory]);

  const handleRoleplayAction = useCallback(
    async (
      actionType: 'regenerate' | 'continue' | 'action_insert' | 'change_scene',
      payloadText?: string
    ) => {
      if (!currentAI || loading) return;
      setLoading(true);

      const baseHistory =
        actionType === 'regenerate' && messages.length > 0 && messages[messages.length - 1].role === 'ai'
          ? messages.slice(0, -1)
          : messages;

      let suffix = '请顺着当前上下文自然推进下一段回应。';
      if (actionType === 'regenerate') {
        suffix = '请换一种更贴合你设定的表达方式重新生成上一句回应。';
      } else if (actionType === 'action_insert') {
        suffix = `对方加入了动作/旁白提示：「${payloadText || ''}」。请自然衔接。`;
      } else if (actionType === 'change_scene') {
        suffix = `场景切换为：「${payloadText || ''}」。请基于新场景自然开启回应。`;
      }

      try {
        const replySegments = await invokeGemini(currentAI, baseHistory, suffix);
        if (replySegments.length === 0) return;

        const now = Date.now();
        const aiEntries: AIMessage[] = replySegments.map((content, idx) => ({
          role: 'ai',
          content,
          timestamp: new Date(now + idx),
        }));

        setMessages([...baseHistory, ...aiEntries]);

        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) {
          for (const seg of aiEntries) {
            await supabase.from('ai_messages').insert({
              user_id: user.id,
              ai_persona_id: currentAI._id,
              role: 'assistant',
              content: seg.content,
            });
          }
        }
      } catch (err: any) {
        if (err instanceof ByokRequiredError) {
          openQuickByok({
            reason: '使用 AI 推演功能需配置您个人的 AI API Key（仅消耗个人额度）',
            onSuccess: () => roleplayActionRef.current?.(actionType, payloadText),
          });
          return;
        }
        toast.error(err?.message || 'AI 推演失败，请稍后重试');
      } finally {
        setLoading(false);
      }
    },
    [currentAI, loading, messages, invokeGemini, openQuickByok]
  );

  useEffect(() => {
    roleplayActionRef.current = handleRoleplayAction;
  }, [handleRoleplayAction]);

  const handleClearHistory = useCallback(async () => {
    if (!currentAI) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      await supabase
        .from('ai_messages')
        .delete()
        .eq('user_id', user.id)
        .eq('ai_persona_id', currentAI._id);
    }
    setMessages([]);
    toast.success('已开启新的对话章节');
  }, [currentAI]);

  return (
    <AIChatContext.Provider
      value={{
        currentUserId,
        currentAI,
        messages,
        inputValue,
        loading,
        myPersona,
        showAISettings,
        showMySettings,
        aiList,
        showAISelector,
        cooldownTime,
        setInputValue,
        setMessages,
        setCurrentAI,
        setMyPersona,
        setShowAISelector,
        setShowAISettings,
        setShowMySettings,
        setCooldownTime,
        handleSwitchAI,
        createCustomAI,
        updateCustomAI,
        deleteCustomAI,
        loadData,
        handleSend,
        handleRoleplayAction,
        handleClearHistory,
      }}
    >
      {children}
    </AIChatContext.Provider>
  );
};
