// client/src/components/chat/PrivateChat.tsx
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { roomApi, type Message } from '../../services/api';
import { socketService } from '../../services/socket';
import { supabase } from '../../lib/supabase';
import { useFriend } from '../../contexts/FriendContext';
import { useAppData } from '../../contexts/AppDataContext';
import { useByokPrompt } from '../../contexts/ByokPromptContext';
import { useCropDraft } from '../../contexts/CropDraftContext';
import { OFFICIAL_WEIMING_PERSONA_ID } from '../../services/friendApi';
import { mapDbAiPersona } from '../../services/groupAiService';
import { invokeAiProxy, ByokRequiredError } from '../../utils/aiProxyClient';
import { type AIPersona } from '../../types/ai';
import { resolvePersonaAvatar } from '../../constants/assets';
import { formatDmRoomId } from '../../utils/chatHelpers';
import AvatarFrame from '../common/AvatarFrame';
import { RoleIdentityBadges, SpeakModeTag } from '../common/RoleBadge';
import LinkPreviewContainer from './LinkPreviewContainer';
import TranslatableMessage from './TranslatableMessage';
import MusicSearchModal, { type MusicResult } from './MusicSearchModal';
import { LyricsSearchModal } from '../lyrics/LyricsSearchModal';
import AISettings, { AI_SETTINGS_DRAFT_KEY, AI_SETTINGS_CROP_SCOPE } from './AISettings';
import { useI18n } from '../../i18n/I18nContext';
import { extractUrls, extractStandaloneMusicUrl } from '../../utils/linkParser';
import { ChatOriginProvider } from '../../contexts/ChatOriginContext';
import { musicApi } from '../../services/musicApi';
import {
  Send,
  X,
  UserPlus,
  Lock,
  Search,
  Bot,
  Drama,
  User,
  RotateCw,
  Play,
  Clapperboard,
  Music,
  Music2,
  Trash2,
  SlidersHorizontal,
  ArrowLeft,
  MoreVertical,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { notificationService } from '../../services/Notification';

interface Props {
  isOpen: boolean;
  targetPersonaId: string;
  targetPersonaName: string;
  targetPersonaAvatar?: string;
  targetPersonaNumber?: number;
  embedded?: boolean;
  onClose: () => void;
}

interface ResolvedTargetMeta {
  id: string;
  name: string;
  avatar: string;
  category: 'public' | 'original' | 'ai';
  roleMode: 'normal' | 'oc';
  aiOrigin: 'public' | 'original' | null;
  instanceNumber: number | null;
  sameNameNumber?: number | null;
  isPublic: boolean;
  userId?: string;
  linkedAiPersonaId?: string | null;
  description?: string;
}

interface AiChatEntry {
  id: string;
  role: 'user' | 'ai';
  content: string;
  speakMode?: 'character' | 'self';
  createdAt: string;
}

function buildPrivateAiSystemPrompt(
  ai: AIPersona,
  callerName: string,
  callerSpeakerMode: 'character' | 'self',
  activePersonaName?: string,
  activePersonaDesc?: string
): string {
  const style = ai.speechStyleConfig || {};
  const replyLength = style.replyLength || ai.replyStyle || 'medium';
  const lengthRule =
    replyLength === 'short'
      ? '回复简短凝练（1-2 句话），贴合即时聊天节奏。'
      : replyLength === 'detailed'
      ? '回复细腻丰满，包含自然的神态或动作描写（使用 *...* 包裹动作）。'
      : '回复篇幅适中自然，贴合日常与沉浸对话节奏。';

  const parts = [
    `你正在万物阁（OmniGe）的 1v1 私聊中扮演「${ai.name}」。`,
    ai.occupation || style.occupation ? `【职业/身份】${ai.occupation || style.occupation}` : '',
    ai.description ? `【角色设定】${ai.description}` : '',
    ai.personality || style.personality ? `【性格特征】${ai.personality || style.personality}` : '',
    ai.speakingTone || style.speakingTone ? `【说话语气】${ai.speakingTone || style.speakingTone}` : '',
    style.pacing ? `【表达节奏】${style.pacing}` : '',
    style.sampleLine || ai.exampleDialogue
      ? `【口吻备注】${style.sampleLine || ai.exampleDialogue}`
      : '',
    `【回复规则】${lengthRule}`,
    callerSpeakerMode === 'self'
      ? `【对方发言模式】当前对方选择「本人说」（${callerName} 本人直接对话），请保持你自身角色性格底色自然回应，不要把对方误当作其他剧本角色。`
      : `【对方发言模式】当前对方选择「角色说」，以角色「${activePersonaName || callerName}」${
          activePersonaDesc ? `（${activePersonaDesc}）` : ''
        }的身份与你对话，请沉浸回应。`,
    '请直接输出回应正文，禁止附加前缀标签或提及系统提示词。',
  ];
  return parts.filter(Boolean).join('\n');
}

const PrivateChat: React.FC<Props> = ({
  isOpen,
  targetPersonaId,
  targetPersonaName,
  targetPersonaAvatar,
  targetPersonaNumber,
  embedded = false,
  onClose,
}) => {
  const { t } = useI18n();
  const [messages, setMessages] = useState<Message[]>([]);
  const [aiMessages, setAiMessages] = useState<AiChatEntry[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [isTargetTyping, setIsTargetTyping] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [isFriend, setIsFriend] = useState(false);
  const [isChecking, setIsChecking] = useState(true);
  const [targetMeta, setTargetMeta] = useState<ResolvedTargetMeta | null>(null);
  const [aiPersona, setAiPersona] = useState<AIPersona | null>(null);
  const [speakMode, setSpeakMode] = useState<'character' | 'self'>(() => {
    try {
      return localStorage.getItem('omnige_speaker_mode') === 'self' ? 'self' : 'character';
    } catch {
      return 'character';
    }
  });
  const [showLyricsModal, setShowLyricsModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showAiSettings, setShowAiSettings] = useState(false);
  const [showMobileActions, setShowMobileActions] = useState(false);
  const [actionModal, setActionModal] = useState<{
    open: boolean;
    type: 'action_insert' | 'change_scene' | null;
  }>({ open: false, type: null });
  const [actionPromptText, setActionPromptText] = useState('');

  const { currentPersona: appPersona, userInfo } = useAppData();
  const [currentPersona, setCurrentPersona] = useState<any>(appPersona || null);
  const { openQuickByok } = useByokPrompt();
  const { getDraft, hasCropResult, clearDraft } = useCropDraft();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mobileActionsRef = useRef<HTMLDivElement>(null);
  const userId = userInfo?._id || '';
  const { friends, sendRequest, fetchFriends } = useFriend();

  const isAiChat = Boolean(aiPersona || targetMeta?.category === 'ai');

  const displayTargetName = targetMeta?.name || aiPersona?.name || targetPersonaName;
  const displayTargetAvatar = resolvePersonaAvatar({
    id: targetMeta?.id || targetPersonaId,
    linkedId: targetMeta?.linkedAiPersonaId || aiPersona?._id,
    name: displayTargetName,
    category: targetMeta?.category || (aiPersona ? 'ai' : undefined),
    isAi: isAiChat,
    isDefault: aiPersona?.isDefault || targetPersonaId === OFFICIAL_WEIMING_PERSONA_ID,
    avatarUrl: targetMeta?.avatar || aiPersona?.avatar || targetPersonaAvatar,
  });

  const handleSpeakerModeChange = (mode: 'character' | 'self') => {
    setSpeakMode(mode);
    try {
      localStorage.setItem('omnige_speaker_mode', mode);
    } catch {
      // ignore storage failure
    }
  };

  useEffect(() => {
    const draft = getDraft<{ isOpen?: boolean; aiPersonaId?: string | null }>(AI_SETTINGS_DRAFT_KEY);
    if (
      aiPersona &&
      ((draft?.isOpen && draft?.aiPersonaId === aiPersona._id) || hasCropResult(AI_SETTINGS_CROP_SCOPE))
    ) {
      setShowAiSettings(true);
    }
  }, [aiPersona, getDraft, hasCropResult]);

  const privateRoomId = useMemo(() => {
    if (isAiChat) return '';
    const myId = currentPersona?._id || currentPersona?.id;
    if (!myId || !targetPersonaId || String(myId) === String(targetPersonaId)) return '';
    try {
      return formatDmRoomId(String(myId), String(targetPersonaId));
    } catch {
      return '';
    }
  }, [isAiChat, currentPersona, targetPersonaId]);

  useEffect(() => {
    if (appPersona) {
      setCurrentPersona(appPersona);
    }
  }, [appPersona]);

  useEffect(() => {
    if (!showMobileActions) return;
    const handleOutside = (e: MouseEvent) => {
      if (mobileActionsRef.current && !mobileActionsRef.current.contains(e.target as Node)) {
        setShowMobileActions(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showMobileActions]);

  // 解析目标角色（人类好友 或 AI 伙伴）并加载对话记录
  useEffect(() => {
    if (!isOpen || !targetPersonaId) return;
    let cancelled = false;

    const verifyAndLoad = async () => {
      setIsChecking(true);
      setLoading(true);
      setAiPersona(null);
      setTargetMeta(null);

      try {
        // 1. 先检查好友缓存，并读取数据库完整角色元数据
        const cachedFriend = (friends || []).find(
          (f) => f.friend && String(f.friend.id || f.friend._id) === String(targetPersonaId)
        )?.friend;

        const { data: personaRow } = await supabase
          .from('personas')
          .select('*')
          .eq('id', targetPersonaId)
          .maybeSingle();

        if (cancelled) return;

        let resolvedMeta: ResolvedTargetMeta | null = null;
        if (personaRow) {
          const cat: 'public' | 'original' | 'ai' =
            personaRow.category === 'ai' || personaRow.category === 'original' || personaRow.category === 'public'
              ? personaRow.category
              : personaRow.role_mode === 'oc'
              ? 'original'
              : 'public';
          const origin: 'public' | 'original' | null =
            cat === 'ai' ? (personaRow.ai_origin === 'public' ? 'public' : 'original') : null;
          resolvedMeta = {
            id: String(personaRow.id),
            name: String(personaRow.display_name || personaRow.name || targetPersonaName),
            avatar: resolvePersonaAvatar({
              id: String(personaRow.id),
              linkedId: personaRow.linked_ai_persona_id ? String(personaRow.linked_ai_persona_id) : null,
              name: personaRow.name ? String(personaRow.name) : targetPersonaName,
              category: cat,
              isAi: cat === 'ai',
              avatarUrl: personaRow.avatar_url || targetPersonaAvatar,
            }),
            category: cat,
            roleMode: cat === 'original' || personaRow.role_mode === 'oc' ? 'oc' : 'normal',
            aiOrigin: origin,
            instanceNumber:
              cat === 'original' || (cat === 'ai' && origin === 'original')
                ? null
                : personaRow.instance_number ?? personaRow.same_name_number ?? null,
            sameNameNumber: personaRow.same_name_number ?? null,
            isPublic: personaRow.is_public !== false,
            userId: personaRow.user_id ? String(personaRow.user_id) : undefined,
            linkedAiPersonaId: personaRow.linked_ai_persona_id
              ? String(personaRow.linked_ai_persona_id)
              : null,
            description: String(personaRow.description || ''),
          };
        } else if (cachedFriend) {
          resolvedMeta = {
            id: String(cachedFriend.id),
            name: String(cachedFriend.displayName || cachedFriend.name || targetPersonaName),
            avatar: resolvePersonaAvatar({
              id: String(cachedFriend.id),
              linkedId: cachedFriend.linkedAiPersonaId || null,
              name: cachedFriend.name || targetPersonaName,
              category: cachedFriend.category || 'public',
              isAi: cachedFriend.category === 'ai',
              isDefault: Boolean(cachedFriend.isDefaultPinnedAi),
              avatarUrl: cachedFriend.avatar || targetPersonaAvatar,
            }),
            category: cachedFriend.category || 'public',
            roleMode: cachedFriend.roleMode || 'normal',
            aiOrigin: cachedFriend.aiOrigin || null,
            instanceNumber: cachedFriend.instanceNumber ?? cachedFriend.sameNameNumber ?? null,
            sameNameNumber: cachedFriend.sameNameNumber ?? null,
            isPublic: cachedFriend.isPublic !== false,
            userId: cachedFriend.userId,
            linkedAiPersonaId: cachedFriend.linkedAiPersonaId || null,
            description: cachedFriend.signature,
          };
        }

        // 2. 若目标是 AI 角色，或直接传入了 ai_personas.id
        let resolvedAiRow: Record<string, any> | null = null;
        if (!resolvedMeta || resolvedMeta.category === 'ai') {
          if (resolvedMeta?.linkedAiPersonaId) {
            const { data } = await supabase
              .from('ai_personas')
              .select('*')
              .eq('id', resolvedMeta.linkedAiPersonaId)
              .maybeSingle();
            if (data) resolvedAiRow = data as Record<string, any>;
          }

          if (!resolvedAiRow) {
            const { data } = await supabase
              .from('ai_personas')
              .select('*')
              .or(`id.eq.${targetPersonaId},linked_persona_id.eq.${targetPersonaId}`)
              .limit(1)
              .maybeSingle();
            if (data) resolvedAiRow = data as Record<string, any>;
          }

          if (!resolvedAiRow && targetPersonaId === OFFICIAL_WEIMING_PERSONA_ID) {
            const { data } = await supabase
              .from('ai_personas')
              .select('*')
              .eq('is_default', true)
              .limit(1)
              .maybeSingle();
            if (data) resolvedAiRow = data as Record<string, any>;
          }
        }

        if (cancelled) return;

        if (resolvedAiRow || resolvedMeta?.category === 'ai') {
          const mappedAi: AIPersona = resolvedAiRow
            ? mapDbAiPersona(resolvedAiRow)
            : {
                _id: targetPersonaId,
                userId: resolvedMeta?.userId || null,
                name: resolvedMeta?.name || targetPersonaName,
                avatar: resolvePersonaAvatar({
                  id: targetPersonaId,
                  linkedId: resolvedMeta?.linkedAiPersonaId,
                  name: resolvedMeta?.name || targetPersonaName,
                  category: 'ai',
                  isAi: true,
                  isDefault: targetPersonaId === OFFICIAL_WEIMING_PERSONA_ID,
                  avatarUrl: resolvedMeta?.avatar,
                }),
                description: resolvedMeta?.description || '',
                personality: '',
                speakingTone: '',
                replyStyle: 'medium',
                aiOrigin: resolvedMeta?.aiOrigin || 'original',
                instanceNumber: resolvedMeta?.instanceNumber ?? null,
                isDefault: targetPersonaId === OFFICIAL_WEIMING_PERSONA_ID,
                isPublic: resolvedMeta?.isPublic !== false,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              };

          if (!resolvedMeta) {
            resolvedMeta = {
              id: targetPersonaId,
              name: mappedAi.name,
              avatar: resolvePersonaAvatar({
                id: targetPersonaId,
                linkedId: mappedAi._id,
                name: mappedAi.name,
                category: 'ai',
                isAi: true,
                isDefault: mappedAi.isDefault,
                avatarUrl: mappedAi.avatar,
              }),
              category: 'ai',
              roleMode: mappedAi.aiOrigin === 'public' ? 'normal' : 'oc',
              aiOrigin: mappedAi.aiOrigin || 'original',
              instanceNumber: mappedAi.instanceNumber ?? null,
              isPublic: mappedAi.isPublic !== false,
              userId: mappedAi.userId || undefined,
              linkedAiPersonaId: mappedAi._id,
            };
          }

          const canAccessAi =
            targetPersonaId === OFFICIAL_WEIMING_PERSONA_ID ||
            mappedAi.isDefault ||
            (userId && mappedAi.userId === userId) ||
            mappedAi.isPublic !== false;

          setTargetMeta(resolvedMeta);
          setAiPersona(mappedAi);
          setIsFriend(canAccessAi);
          setIsChecking(false);

          if (canAccessAi && userId) {
            const { data: rows } = await supabase
              .from('ai_messages')
              .select('id, role, content, created_at')
              .eq('user_id', userId)
              .eq('ai_persona_id', mappedAi._id)
              .order('created_at', { ascending: true })
              .limit(120);

            if (!cancelled) {
              setAiMessages(
                (rows || []).map((r: any) => ({
                  id: String(r.id),
                  role: r.role === 'user' ? 'user' : 'ai',
                  content: String(r.content || ''),
                  createdAt: String(r.created_at),
                }))
              );
            }
          } else {
            setAiMessages([]);
          }
          setLoading(false);
          return;
        }

        // 3. 人类角色私聊分支：验证好友关系
        setTargetMeta(resolvedMeta);
        const myId = currentPersona?._id || currentPersona?.id;
        let friendMatched = Boolean(cachedFriend);

        if (!friendMatched && myId) {
          const { data } = await supabase
            .from('friendships')
            .select('id')
            .eq('status', 'accepted')
            .or(
              `and(persona_id.eq.${myId},friend_persona_id.eq.${targetPersonaId}),and(persona_id.eq.${targetPersonaId},friend_persona_id.eq.${myId})`
            )
            .limit(1);
          friendMatched = Boolean(data && data.length > 0);
        }

        if (cancelled) return;
        setIsFriend(friendMatched);
        setIsChecking(false);

        if (friendMatched && myId) {
          const dmRoomId = formatDmRoomId(String(myId), String(targetPersonaId));
          const { messages: history } = await roomApi.getMessagesWithLimit(dmRoomId, 50);
          if (!cancelled) {
            setMessages(history);
          }
        } else {
          setMessages([]);
        }
      } catch (err) {
        console.error('加载私聊消息失败:', err);
      } finally {
        if (!cancelled) {
          setIsChecking(false);
          setLoading(false);
        }
      }
    };

    void verifyAndLoad();
    return () => {
      cancelled = true;
    };
  }, [isOpen, targetPersonaId, friends, currentPersona, userId, targetPersonaName, targetPersonaAvatar]);

  // 人类好友私聊 Realtime 订阅
  useEffect(() => {
    if (!isOpen || isAiChat || !isFriend || !privateRoomId || !currentPersona || !userId) return;

    notificationService.clearRoomUnread(privateRoomId);
    socketService.joinRoom(privateRoomId, userId, currentPersona._id);

    const handleNewMessage = (message: Message) => {
      const msgRoomId = typeof message.roomId === 'string' ? message.roomId : (message.roomId as any)?._id;
      if (msgRoomId && msgRoomId !== privateRoomId) return;
      setMessages((prev) => (prev.some((m) => m._id === message._id) ? prev : [...prev, message]));
      notificationService.clearRoomUnread(privateRoomId);
    };

    const handleTyping = (data: any) => {
      if (data.roomId === privateRoomId && data.personaId === targetPersonaId) {
        setIsTargetTyping(Boolean(data.isTyping));
      }
    };

    socketService.onNewMessage(handleNewMessage);
    socketService.on('user-typing', handleTyping);

    return () => {
      socketService.leaveRoom(privateRoomId);
      socketService.offNewMessage(handleNewMessage);
      socketService.off('user-typing', handleTyping);
    };
  }, [isOpen, isAiChat, isFriend, privateRoomId, targetPersonaId, userId, currentPersona]);

  // 输入中广播（仅人类好友私聊）
  useEffect(() => {
    if (isAiChat || !currentPersona || !privateRoomId || !isFriend) return;

    if (inputValue.trim().length > 0) {
      socketService.sendTyping(privateRoomId, {
        personaId: currentPersona._id,
        personaName: currentPersona.displayName || currentPersona.name,
        isTyping: true,
      });

      const timer = setTimeout(() => {
        socketService.sendTyping(privateRoomId, {
          personaId: currentPersona._id,
          personaName: currentPersona.displayName || currentPersona.name,
          isTyping: false,
        });
      }, 2000);

      return () => clearTimeout(timer);
    }

    socketService.sendTyping(privateRoomId, {
      personaId: currentPersona._id,
      personaName: currentPersona.displayName || currentPersona.name,
      isTyping: false,
    });
  }, [inputValue, isAiChat, currentPersona, privateRoomId, isFriend]);

  // 自动滚动到底部
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, aiMessages, isSending]);

  const requestAiReplyRef = useRef<
    ((
      historySnapshot: AiChatEntry[],
      modeForTurn: 'character' | 'self',
      instructionSuffix?: string
    ) => Promise<void>) | null
  >(null);

  const requestAiReply = useCallback(
    async (
      historySnapshot: AiChatEntry[],
      modeForTurn: 'character' | 'self',
      instructionSuffix?: string
    ) => {
      if (!aiPersona) return;
      setIsSending(true);
      try {
        const callerName =
          userInfo?.displayName ||
          userInfo?.username ||
          currentPersona?.displayName ||
          currentPersona?.name ||
          '旅人';
        const systemPrompt = buildPrivateAiSystemPrompt(
          aiPersona,
          callerName,
          modeForTurn,
          currentPersona?.displayName || currentPersona?.name,
          currentPersona?.description
        );

        const proxyMessages = historySnapshot.slice(-18).map((m) => ({
          role: (m.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
          content: m.content,
        }));
        if (instructionSuffix) {
          proxyMessages.push({ role: 'user', content: instructionSuffix });
        }

        const res = await invokeAiProxy({
          byokOnly: true,
          systemPrompt,
          messages: proxyMessages,
        });

        const replyText = res.reply.trim();
        const aiEntry: AiChatEntry = {
          id: `ai-${Date.now()}`,
          role: 'ai',
          content: replyText,
          createdAt: new Date().toISOString(),
        };
        setAiMessages([...historySnapshot, aiEntry]);

        if (userId) {
          const { data: savedRow } = await supabase
            .from('ai_messages')
            .insert({
              user_id: userId,
              ai_persona_id: aiPersona._id,
              role: 'assistant',
              content: replyText,
            })
            .select('id, created_at')
            .maybeSingle();

          if (savedRow?.id) {
            setAiMessages((prev) =>
              prev.map((m) =>
                m.id === aiEntry.id
                  ? { ...m, id: String(savedRow.id), createdAt: String(savedRow.created_at) }
                  : m
              )
            );
          }
        }
      } catch (err: any) {
        if (err instanceof ByokRequiredError) {
          openQuickByok({
            reason: `与「${aiPersona.name}」对话前，请先配置您个人的 AI API Key（仅消耗个人额度）`,
            onSuccess: () => requestAiReplyRef.current?.(historySnapshot, modeForTurn, instructionSuffix),
          });
          return;
        }
        toast.error(err?.message || 'AI 回复失败，请稍后重试');
      } finally {
        setIsSending(false);
      }
    },
    [aiPersona, currentPersona, openQuickByok, userId, userInfo?.displayName, userInfo?.username]
  );

  useEffect(() => {
    requestAiReplyRef.current = requestAiReply;
  }, [requestAiReply]);

  const sendMessage = useCallback(
    async (overrideText?: string, forcePlainLink = false) => {
      const rawContent = (overrideText ?? inputValue).trim();
      if (!rawContent || !isFriend || isSending) return;

      let content = rawContent;
      const standaloneMusicUrl = !forcePlainLink ? extractStandaloneMusicUrl(rawContent) : null;
      if (standaloneMusicUrl) {
        const resolved = await musicApi.resolveMediaUrl(standaloneMusicUrl).catch(() => null);
        const fallbackPlatform =
          standaloneMusicUrl.includes('b23.tv') || standaloneMusicUrl.includes('bilibili.com')
            ? 'bilibili'
            : standaloneMusicUrl.includes('youtu')
            ? 'youtube'
            : 'audio';
        content = JSON.stringify(
          resolved
            ? {
                type: 'music',
                id: resolved.id,
                title: resolved.title,
                artist: resolved.artist,
                channelName: resolved.channelName || resolved.artist,
                publishDate: resolved.publishDate || null,
                coverUrl: resolved.coverUrl,
                videoUrl: resolved.videoUrl,
                platform: resolved.platform,
                duration: resolved.duration,
                durationSeconds: resolved.durationSeconds,
                cleanTitle: resolved.cleanTitle,
              }
            : {
                type: 'music',
                id: standaloneMusicUrl,
                title: standaloneMusicUrl,
                artist: fallbackPlatform === 'youtube' ? 'YouTube' : fallbackPlatform === 'bilibili' ? 'Bilibili' : '音乐链接',
                coverUrl: '',
                videoUrl: standaloneMusicUrl,
                platform: fallbackPlatform,
              }
        );
      }

      if (isAiChat && aiPersona) {
        const userEntry: AiChatEntry = {
          id: `user-${Date.now()}`,
          role: 'user',
          content,
          speakMode,
          createdAt: new Date().toISOString(),
        };
        const nextHistory = [...aiMessages, userEntry];
        setAiMessages(nextHistory);
        if (!overrideText) setInputValue('');

        if (userId) {
          try {
            await supabase.from('ai_messages').insert({
              user_id: userId,
              ai_persona_id: aiPersona._id,
              role: 'user',
              content,
            });
          } catch {
            // ignore offline history write error
          }
        }

        await requestAiReply(nextHistory, speakMode);
        return;
      }

      if (!currentPersona || !privateRoomId) return;
      setIsSending(true);
      try {
        const { message } = await roomApi.sendMessageWithReply(
          privateRoomId,
          content,
          currentPersona._id,
          { metadata: { speakerMode: speakMode } }
        );
        setMessages((prev) => (prev.some((m) => m._id === message._id) ? prev : [...prev, message]));
        if (!overrideText) setInputValue('');
        socketService.sendTyping(privateRoomId, {
          personaId: currentPersona._id,
          personaName: currentPersona.displayName || currentPersona.name,
          isTyping: false,
        });
      } catch (error: any) {
        toast.error(error?.message || '发送私聊消息失败');
      } finally {
        setIsSending(false);
      }
    },
    [
      aiMessages,
      aiPersona,
      currentPersona,
      inputValue,
      isAiChat,
      isFriend,
      isSending,
      privateRoomId,
      requestAiReply,
      speakMode,
      userId,
    ]
  );

  const handleAiRoleplayAction = async (
    actionType: 'regenerate' | 'continue' | 'action_insert' | 'change_scene',
    payloadText?: string
  ) => {
    if (!aiPersona || isSending) return;
    const baseHistory =
      actionType === 'regenerate' && aiMessages.length > 0 && aiMessages[aiMessages.length - 1].role === 'ai'
        ? aiMessages.slice(0, -1)
        : aiMessages;

    let suffix = '请顺着当前上下文自然推进下一段回应。';
    if (actionType === 'regenerate') {
      suffix = '请换一种更贴合你设定的表达方式重新生成上一句回应。';
    } else if (actionType === 'action_insert') {
      suffix = `对方加入了动作或内心提示：「${payloadText || ''}」。请自然接续互动。`;
    } else if (actionType === 'change_scene') {
      suffix = `剧情场景切换至：「${payloadText || ''}」。请结合新场景氛围自然延续对话。`;
    }

    await requestAiReply(baseHistory, speakMode, suffix);
  };

  const handleClearAiHistory = async () => {
    if (!aiPersona || !userId) return;
    await supabase
      .from('ai_messages')
      .delete()
      .eq('user_id', userId)
      .eq('ai_persona_id', aiPersona._id);
    setAiMessages([]);
    toast.success('已开启新的对话篇章');
  };

  const handleShareMusic = async (music: MusicResult) => {
    const musicData = {
      type: 'music',
      id: music.id,
      title: music.title,
      artist: music.artist,
      channelName: music.channelName || music.artist,
      publishDate: music.publishDate || null,
      coverUrl: music.coverUrl,
      videoUrl: music.videoUrl,
      platform: music.platform || 'youtube',
      duration: music.duration,
      durationSeconds: music.durationSeconds,
      cleanTitle: music.cleanTitle,
    };
    await sendMessage(JSON.stringify(musicData));
    toast.success(`🎵 已分享：${music.title}`);
  };

  const handleSendRequest = async () => {
    const name = currentPersona?.displayName || currentPersona?.name || '旅人';
    await sendRequest(targetPersonaId, `你好，我是 ${name}，想和你成为好友`);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  const filteredHumanMessages = useMemo(() => {
    if (!searchQuery.trim()) return messages;
    const query = searchQuery.toLowerCase();
    return messages.filter(
      (msg) => msg.content && typeof msg.content === 'string' && msg.content.toLowerCase().includes(query)
    );
  }, [messages, searchQuery]);

  const filteredAiMessages = useMemo(() => {
    if (!searchQuery.trim()) return aiMessages;
    const query = searchQuery.toLowerCase();
    return aiMessages.filter((m) => m.content.toLowerCase().includes(query));
  }, [aiMessages, searchQuery]);

  if (!isOpen) return null;

  const containerShellClass = embedded
    ? 'h-full w-full min-h-0 flex flex-col bg-white/90 dark:bg-slate-900/95 backdrop-blur-xl overflow-hidden'
    : 'w-full max-w-md sm:max-w-lg h-[88dvh] sm:h-[min(620px,86dvh)] bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]';

  const wrapWithShell = (inner: React.ReactNode) => {
    if (embedded) return <div className={containerShellClass}>{inner}</div>;
    return (
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      >
        <div onClick={(e) => e.stopPropagation()} className={containerShellClass}>
          {inner}
        </div>
      </div>
    );
  };

  if (isChecking) {
    return wrapWithShell(
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="animate-spin rounded-full h-8 w-8 border-2 border-sky-500 border-t-transparent" />
      </div>
    );
  }

  if (!isFriend) {
    return wrapWithShell(
      <>
        <div className="flex items-center gap-2 sm:gap-3 px-2.5 sm:px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0 overflow-hidden">
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
            aria-label="关闭"
          >
            {embedded ? <ArrowLeft className="w-5 h-5 text-slate-500" /> : <X className="w-5 h-5 text-slate-500" />}
          </button>
          <AvatarFrame avatarUrl={displayTargetAvatar} frameName={null} size="sm" className="sm:hidden shrink-0" />
          <AvatarFrame avatarUrl={displayTargetAvatar} frameName={null} size="md" className="hidden sm:block shrink-0" />
          <div className="min-w-0 flex-1 overflow-hidden">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="font-semibold text-sm sm:text-base text-slate-900 dark:text-white truncate max-w-full">
                {displayTargetName}
              </h2>
              {targetMeta ? (
                <RoleIdentityBadges
                  category={targetMeta.category}
                  roleMode={targetMeta.roleMode}
                  aiOrigin={targetMeta.aiOrigin}
                  instanceNumber={targetMeta.instanceNumber}
                  sameNameNumber={targetMeta.sameNameNumber}
                />
              ) : (
                targetPersonaNumber && (
                  <span className="text-xs text-slate-400 shrink-0">#{targetPersonaNumber}</span>
                )
              )}
            </div>
            <p className="text-xs text-slate-400 truncate">尚未成为好友</p>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-8 text-center flex flex-col items-center justify-center">
          <Lock className="w-14 h-14 text-slate-400 mx-auto mb-4" />
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
            需要先添加 {displayTargetName} 为好友才能开始私聊
          </p>
          <button
            type="button"
            onClick={() => void handleSendRequest()}
            className="min-h-[44px] px-6 py-2.5 bg-gradient-to-r from-sky-500 to-cyan-500 text-white font-semibold text-sm rounded-xl hover:shadow-lg transition-all inline-flex items-center justify-center gap-2"
          >
            <UserPlus className="w-4 h-4" />
            发送好友申请
          </button>
        </div>
      </>
    );
  }

  return wrapWithShell(
    <ChatOriginProvider
      value={
        targetPersonaId
          ? {
              route: `/private-chat/${targetPersonaId}`,
              label: displayTargetName,
              type: isAiChat ? 'ai' : 'private',
              targetPersonaId,
            }
          : null
      }
    >
      {/* 头部 */}
      <div className="flex items-center gap-2 sm:gap-2.5 px-2.5 sm:px-3.5 py-2 sm:py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl flex-shrink-0 relative z-20">
        <button
          type="button"
          onClick={onClose}
          className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
          aria-label="返回"
        >
          {embedded ? (
            <ArrowLeft className="w-5 h-5 text-slate-600 dark:text-slate-300" />
          ) : (
            <X className="w-5 h-5 text-slate-500 dark:text-slate-400" />
          )}
        </button>

        <AvatarFrame avatarUrl={displayTargetAvatar} frameName={null} size="sm" className="sm:hidden shrink-0" />
        <AvatarFrame avatarUrl={displayTargetAvatar} frameName={null} size="md" className="hidden sm:block shrink-0" />

        <div className="flex-1 min-w-0 overflow-hidden pr-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <h2 className="font-semibold text-sm sm:text-base text-slate-900 dark:text-white truncate max-w-full">
              {displayTargetName}
            </h2>
            {targetMeta ? (
              <RoleIdentityBadges
                category={targetMeta.category}
                roleMode={targetMeta.roleMode}
                aiOrigin={targetMeta.aiOrigin}
                instanceNumber={targetMeta.instanceNumber}
                sameNameNumber={targetMeta.sameNameNumber}
              />
            ) : (
              targetPersonaNumber && (
                <span className="text-xs text-slate-400 shrink-0">#{targetPersonaNumber}</span>
              )
            )}
          </div>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
            {isAiChat
              ? aiPersona?.occupation || aiPersona?.personality || 'AI 专属伙伴 · 云端持久对话'
              : '角色好友 · 私密对话'}
          </p>
        </div>

        {/* 右侧操作按钮组：桌面全展开，窄屏仅保留独立点歌按钮与紧凑“更多”菜单，严禁挤压或遮挡角色徽章 */}
        <div className="flex items-center gap-1.5 shrink-0 ml-1">
          {isAiChat && (
            <button
              type="button"
              onClick={() => setShowLyricsModal(true)}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-sky-600 dark:text-sky-400 bg-sky-50/70 dark:bg-sky-950/30 hover:bg-sky-100 dark:hover:bg-slate-800 transition shrink-0"
              title="搜索歌词引用"
              aria-label="搜索歌词引用"
            >
              <Music className="w-4 h-4" />
            </button>
          )}

          {/* 平板/桌面端完整内联操作 */}
          <div className="hidden sm:flex items-center gap-1">
            {isAiChat && (
              <>
                <button
                  type="button"
                  onClick={() => void handleClearAiHistory()}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  title="开启新篇章"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowAiSettings(true)}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  title="查看或编辑 AI 设定"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setShowSearchBar(!showSearchBar);
                if (showSearchBar) setSearchQuery('');
              }}
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition ${
                showSearchBar
                  ? 'bg-sky-100 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400'
              }`}
              title="搜索历史消息"
            >
              <Search className="w-4 h-4" />
            </button>
          </div>

          {/* 手机端紧凑入口：非 AI 聊天直接展示搜索，AI 聊天收纳进独立下拉菜单 */}
          {!isAiChat ? (
            <button
              type="button"
              onClick={() => {
                setShowSearchBar(!showSearchBar);
                if (showSearchBar) setSearchQuery('');
              }}
              className={`sm:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition ${
                showSearchBar
                  ? 'bg-sky-100 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
              title="搜索历史消息"
              aria-label="搜索历史消息"
            >
              <Search className="w-4 h-4" />
            </button>
          ) : (
            <div className="relative sm:hidden" ref={mobileActionsRef}>
              <button
                type="button"
                onClick={() => setShowMobileActions((prev) => !prev)}
                className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition ${
                  showMobileActions
                    ? 'bg-sky-100 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}
                title="更多会话操作"
                aria-label="更多会话操作"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {showMobileActions && (
                <div className="absolute right-0 top-full mt-1.5 w-44 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 z-50">
                  <button
                    type="button"
                    onClick={() => {
                      setShowMobileActions(false);
                      setShowSearchBar((prev) => !prev);
                      if (showSearchBar) setSearchQuery('');
                    }}
                    className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <Search className="w-4 h-4 text-sky-500 shrink-0" />
                    <span>{showSearchBar ? '收起消息搜索' : '搜索历史消息'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMobileActions(false);
                      setShowAiSettings(true);
                    }}
                    className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <SlidersHorizontal className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>AI 角色设定</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMobileActions(false);
                      void handleClearAiHistory();
                    }}
                    className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2.5"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>开启新篇章</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 局部搜索栏 */}
      {showSearchBar && (
        <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200/70 dark:border-slate-700 flex items-center gap-2 flex-shrink-0">
          <Search className="w-4 h-4 text-slate-400 flex-shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="在私聊记录中搜索..."
            className="flex-1 min-w-0 bg-transparent border-none outline-none text-base sm:text-xs text-slate-700 dark:text-slate-200"
            autoFocus
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* 消息列表 */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-3 sm:px-4 py-3.5 space-y-3 bg-gradient-to-b from-slate-50/80 to-white dark:from-slate-950 dark:to-slate-900">
        {loading ? (
          <div className="flex justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-2 border-sky-500 border-t-transparent" />
          </div>
        ) : isAiChat ? (
          filteredAiMessages.length === 0 ? (
            <div className="text-center py-12 text-slate-400 dark:text-slate-500 px-4">
              <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200/70 dark:border-sky-800/50 flex items-center justify-center text-sky-500">
                <Bot className="w-7 h-7" />
              </div>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                {searchQuery ? '没有找到匹配的历史消息' : `开始和 ${displayTargetName} 对话`}
              </p>
              {!searchQuery && (
                <p className="text-xs text-slate-400 mt-1">
                  支持底部随时切换「角色说 / 本人说」，AI 将自动适配您的交流身份
                </p>
              )}
            </div>
          ) : (
            <>
              {filteredAiMessages.map((msg) => {
                const isSelf = msg.role === 'user';
                const isMusicMsg = (() => {
                  try {
                    return JSON.parse(msg.content)?.type === 'music';
                  } catch {
                    return false;
                  }
                })();
                const urls = !isMusicMsg ? extractUrls(msg.content || '') : [];
                return (
                  <div key={msg.id} className={`flex min-w-0 ${isSelf ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] sm:max-w-[78%] min-w-0 flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}>
                      <div className="flex items-center gap-1.5 mb-1 px-1">
                        {isSelf && msg.speakMode === 'self' && <SpeakModeTag mode="self" />}
                        {!isSelf && <SpeakModeTag isAi />}
                      </div>
                      <div
                        className={
                          isMusicMsg
                            ? 'max-w-full'
                            : `max-w-full px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words ${
                                isSelf
                                  ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white rounded-br-sm shadow-sm'
                                  : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-sm border border-slate-200/70 dark:border-slate-700 shadow-sm'
                              }`
                        }
                      >
                        <TranslatableMessage content={msg.content} isOwn={isSelf} className="break-words whitespace-pre-wrap max-w-full" />
                        {urls.length > 0 && (
                          <div className="mt-1">
                            <LinkPreviewContainer urls={urls} isSelf={isSelf} />
                          </div>
                        )}
                        <div
                          className={`text-[10px] mt-1 ${
                            isMusicMsg ? 'text-slate-400 px-1' : isSelf ? 'text-sky-100' : 'text-slate-400'
                          }`}
                        >
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
              {isSending && (
                <div className="flex justify-start">
                  <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl rounded-bl-sm px-4 py-2.5 text-xs text-sky-600 dark:text-sky-400">
                    {displayTargetName} 正在思考回应...
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </>
          )
        ) : filteredHumanMessages.length === 0 ? (
          <div className="text-center py-12 text-slate-400 dark:text-slate-500">
            <p className="text-sm">
              {searchQuery ? '没有找到匹配的历史消息' : `开始和 ${displayTargetName} 私聊吧`}
            </p>
          </div>
        ) : (
          <>
            {filteredHumanMessages.map((msg) => {
              const senderPersonaId =
                typeof msg.personaId === 'object' && msg.personaId !== null
                  ? msg.personaId._id
                  : msg.personaId;
              const myPersonaId = currentPersona?._id || currentPersona?.id;
              const isSelf = !!(
                senderPersonaId &&
                myPersonaId &&
                String(senderPersonaId) === String(myPersonaId)
              );
              const isMusicMsg = (() => {
                try {
                  return JSON.parse(msg.content)?.type === 'music';
                } catch {
                  return false;
                }
              })();
              const urls =
                !isMusicMsg && msg.content && typeof msg.content === 'string'
                  ? extractUrls(msg.content)
                  : [];
              const msgIsSelfMode =
                msg.speakMode === 'self' || msg.metadata?.speakerMode === 'self';

              return (
                <div key={msg._id} className={`flex min-w-0 ${isSelf ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] sm:max-w-[78%] min-w-0 flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}>
                    {msgIsSelfMode && (
                      <div className="mb-1 px-1">
                        <SpeakModeTag mode="self" />
                      </div>
                    )}
                    <div
                      className={
                        isMusicMsg
                          ? 'max-w-full'
                          : `max-w-full px-3.5 py-2.5 rounded-2xl ${
                              isSelf
                                ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white rounded-br-sm shadow-sm'
                                : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-bl-sm border border-slate-200/70 dark:border-slate-700 shadow-sm'
                            }`
                      }
                    >
                      <TranslatableMessage
                        content={msg.content}
                        isOwn={isSelf}
                        className="text-sm whitespace-pre-wrap break-words max-w-full"
                      />
                      {urls.length > 0 && (
                        <div className="mt-1">
                          <LinkPreviewContainer urls={urls} isSelf={isSelf} />
                        </div>
                      )}
                      <div
                        className={`text-[10px] mt-1 ${
                          isMusicMsg ? 'text-slate-400 px-1' : isSelf ? 'text-sky-100' : 'text-slate-400'
                        }`}
                      >
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* 正在输入状态（人类私聊） */}
      {!isAiChat && isTargetTyping && (
        <div className="px-4 py-1.5 text-[11px] text-sky-600 dark:text-sky-400 flex items-center gap-1.5 bg-sky-50/70 dark:bg-sky-950/30 border-t border-sky-200/50 dark:border-sky-800/50 flex-shrink-0">
          <span>{displayTargetName} 正在输入...</span>
        </div>
      )}

      {/* AI 对戏快捷工具条 */}
      {isAiChat && (
        <div className="w-full max-w-full px-2.5 sm:px-3 py-1.5 bg-white/90 dark:bg-slate-900/90 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center gap-1.5 text-xs shrink-0">
          <button
            type="button"
            onClick={() => void handleAiRoleplayAction('regenerate')}
            disabled={isSending || aiMessages.length === 0}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap transition disabled:opacity-50"
          >
            <RotateCw className="w-3.5 h-3.5 text-sky-500 shrink-0" />
            <span>重生成</span>
          </button>
          <button
            type="button"
            onClick={() => void handleAiRoleplayAction('continue')}
            disabled={isSending}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap transition disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
            <span>继续描写</span>
          </button>
          <button
            type="button"
            onClick={() => setActionModal({ open: true, type: 'action_insert' })}
            disabled={isSending}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap transition disabled:opacity-50"
          >
            <Drama className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span>插入动作/心理</span>
          </button>
          <button
            type="button"
            onClick={() => setActionModal({ open: true, type: 'change_scene' })}
            disabled={isSending}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap transition disabled:opacity-50"
          >
            <Clapperboard className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>切换场景</span>
          </button>
        </div>
      )}

      {/* 底部输入栏（含「角色说 / 本人说」切换） */}
      <div className="px-2.5 sm:px-3 pt-2 pb-[max(0.625rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex-shrink-0 space-y-2">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 shrink-0">
            <button
              type="button"
              onClick={() => handleSpeakerModeChange('character')}
              className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition whitespace-nowrap ${
                speakMode === 'character'
                  ? 'bg-sky-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
              title={t('chat.speakAsPersonaTitle')}
            >
              <Drama className="w-3 h-3 shrink-0" />
              <span>{t('chat.speakAsPersona')}</span>
            </button>
            <button
              type="button"
              onClick={() => handleSpeakerModeChange('self')}
              className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition whitespace-nowrap ${
                speakMode === 'self'
                  ? 'bg-amber-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
              title={t('chat.speakAsUserTitle')}
            >
              <User className="w-3 h-3 shrink-0" />
              <span>{t('chat.speakAsUser')}</span>
            </button>
          </div>
          <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate min-w-0">
            {speakMode === 'self'
              ? t('chat.speakAsSelfStatus', { name: userInfo?.displayName || userInfo?.username || t('common.userFallback') })
              : t('chat.speakAsPersonaStatus', { name: currentPersona?.displayName || currentPersona?.name || t('nav.persona') })}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowShareModal(true)}
            disabled={isSending}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-sky-600 dark:text-sky-400 border border-slate-200/70 dark:border-slate-700 transition shrink-0 disabled:opacity-50"
            title="分享音乐或链接"
            aria-label="分享音乐或链接"
          >
            <Music2 className="w-4 h-4" />
          </button>
          <input
            ref={inputRef}
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              speakMode === 'self'
                ? t('chat.placeholderSelf', { name: displayTargetName })
                : t('chat.placeholderPersona', { name: displayTargetName })
            }
            className="flex-1 min-w-0 min-h-[44px] px-4 py-2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none text-base sm:text-sm"
            maxLength={2000}
            enterKeyHint="send"
          />
          <button
            type="button"
            onClick={() => void sendMessage()}
            disabled={!inputValue.trim() || isSending}
            className={`min-w-[44px] min-h-[44px] p-2.5 rounded-full transition-all flex items-center justify-center shrink-0 ${
              inputValue.trim() && !isSending
                ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white hover:opacity-95 active:scale-95 shadow-sm'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
            }`}
            aria-label={t('common.submit')}
          >
            {isSending ? (
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Send className="w-5 h-5" />
            )}
          </button>
        </div>
      </div>

      {/* 插入动作或切换场景弹窗 */}
      {actionModal.open && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md"
          onClick={() => setActionModal({ open: false, type: null })}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4 text-slate-800 dark:text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">
              {actionModal.type === 'action_insert' ? '插入动作或心理描写' : '切换对话场景'}
            </h3>
            <textarea
              value={actionPromptText}
              onChange={(e) => setActionPromptText(e.target.value)}
              placeholder={
                actionModal.type === 'action_insert'
                  ? '输入当前角色的动作、神情或心理活动...'
                  : '描述新的场景时间、地点与环境氛围...'
              }
              className="w-full h-24 p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 resize-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActionModal({ open: false, type: null })}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold"
              >
                取消
              </button>
              <button
                type="button"
                disabled={!actionPromptText.trim()}
                onClick={() => {
                  const type = actionModal.type;
                  const txt = actionPromptText.trim();
                  setActionPromptText('');
                  setActionModal({ open: false, type: null });
                  if (type && txt) {
                    void handleAiRoleplayAction(type, txt);
                  }
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold disabled:opacity-50"
              >
                确定提交
              </button>
            </div>
          </div>
        </div>
      )}

      <LyricsSearchModal
        isOpen={showLyricsModal}
        onClose={() => setShowLyricsModal(false)}
        onSelectLyric={(lyricText, mode) => {
          if (mode === 'quote') {
            setInputValue((prev) => (prev ? `${prev}\n${lyricText}` : lyricText));
          } else {
            void sendMessage(lyricText);
          }
        }}
      />

      <MusicSearchModal
        isOpen={showShareModal}
        onClose={() => setShowShareModal(false)}
        onSelect={(music) => void handleShareMusic(music)}
        onSendLink={(url, opts) => sendMessage(url, opts?.forcePlainLink)}
      />

      {showAiSettings && aiPersona && (
        <AISettings
          aiPersona={aiPersona}
          mode="edit"
          onClose={() => {
            clearDraft(AI_SETTINGS_DRAFT_KEY);
            setShowAiSettings(false);
          }}
          onSaved={(saved) => {
            clearDraft(AI_SETTINGS_DRAFT_KEY);
            setShowAiSettings(false);
            setAiPersona(saved);
            setTargetMeta((prev) =>
              prev ? { ...prev, name: saved.name, avatar: saved.avatar || prev.avatar } : prev
            );
            void fetchFriends();
          }}
        />
      )}
    </ChatOriginProvider>
  );
};

export default PrivateChat;