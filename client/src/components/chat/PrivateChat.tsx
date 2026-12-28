// client/src/components/chat/PrivateChat.tsx
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { type Message, type Persona } from '../../services/api';
import { socketService } from '../../services/socket';
import { shouldThrottleResync } from '../../services/socketResilience';
import { APP_RESUME_EVENT } from '../../services/authLifecycleService';
import { batchReconcileIncomingMessages } from '../../utils/messageVirtualizer';
import { supabase } from '../../lib/supabase';
import { useFriend } from '../../contexts/friendContextShared';
import { useAppData } from '../../contexts/appDataContextShared';
import { useByokPrompt } from '../../contexts/byokPromptContextShared';
import { useCropDraft } from '../../contexts/cropDraftContextShared';
import {
  friendApi,
  OFFICIAL_WEIMING_PERSONA_ID,
  type RelationshipDetails,
} from '../../services/friendApi';
import { mapDbAiPersona } from '../../services/groupAiService';
import { invokeAiProxy, ByokRequiredError } from '../../utils/aiProxyClient';
import { type AIPersona } from '../../types/ai';
import { resolvePersonaAvatar } from '../../constants/assets';
import { formatDmRoomId } from '../../utils/chatHelpers';
import { formatPersonaNameWithNumber } from '../../utils/personaNumber';
import { resolveSelfSpeakerHintName } from '../../utils/personaIdentityHelpers';
import { getEffectiveIdentityFallback } from '../../services/identitySnapshot';
import { isGroupChatMessageSelf } from '../../services/notificationHelpers';
import { useChatScrollAnchor } from '../../hooks/useChatScrollAnchor';
import { shouldAutoScrollOnNewMessage } from '../../utils/scrollHelpers';
import {
  createClientMsgId,
  createTempMessageId,
  getMessageClientMsgId,
  getStableMessageRenderKey,
  isMessageSending,
  reconcileIncomingMessage,
  removeOptimisticMessage,
} from '../../utils/optimisticMessageHelpers';
import {
  buildWeimingKnowledgePrompt,
  isWeimingAiPersona,
} from '../../data/omnigeKnowledgeBase';
import {
  AI_MUSIC_INTENT_INSTRUCTION,
  parseStructuredAiReply,
} from '../../utils/aiRichReply';
import {
  extractVisionContextFromMessages,
  parseStructuredImageForDisplay,
  type VisionContextImageCandidate,
} from '../../utils/aiVisionContext';
import { resolveAiMusicRecommendations } from '../../services/aiMusicResolver';
import { parseReplyPreview, type ParsedReplyPreview } from '../../utils/replyPreview';
import {
  prepareAndModerateImage,
  type MediaModerationStatus,
} from '../../services/moderationService';
import { mediaCacheService } from '../../services/mediaCacheService';
import AvatarFrame from '../common/AvatarFrame';
import SafeImage from '../common/SafeImage';
import ImageLightbox from '../common/ImageLightbox';
import { RoleIdentityBadges, SpeakModeTag } from '../common/RoleBadge';
import LinkPreviewContainer from './LinkPreviewContainer';
import { useMessageTranslation } from '../../hooks/useMessageTranslation';
import TranslatableMessage, { BubbleOuterActions } from './TranslatableMessage';
import {
  isValidPersonaUuid,
  type MentionPersonaCandidate,
  type MentionSegment,
} from '../../utils/mentionHelper';
import MusicSearchModal, { type MusicResult } from './MusicSearchModal';
import CodeUploadModal from './CodeUploadModal';
import CodeBundleCard from './CodeBundleCard';
import {
  parseCodeBundleContent,
  serializeCodeBundle,
  type CodeBundleFile,
  type SecurityScanResult,
} from '../../utils/codeSandboxHelpers';
import { LyricsSearchModal } from '../lyrics/LyricsSearchModal';
import AISettings, { AI_SETTINGS_DRAFT_KEY, AI_SETTINGS_CROP_SCOPE } from './AISettings';
import { useI18n } from '../../i18n/i18nContextShared';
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
  Code2,
  Trash2,
  SlidersHorizontal,
  ArrowLeft,
  MoreVertical,
  Check,
  Undo2,
  UserMinus,
  RefreshCw,
  ExternalLink,
  Image as ImageIcon,
  CornerUpLeft,
  AlertCircle,
  ChevronDown,
  Maximize2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { notificationService } from '../../services/Notification';
import { nativeChatReplyBridge } from '../../services/nativeChatReplyBridge';

export interface Props {
  isOpen: boolean;
  targetPersonaId: string;
  targetPersonaName: string;
  targetPersonaAvatar?: string;
  targetPersonaNumber?: number;
  embedded?: boolean;
  miniMode?: boolean;
  onClose: () => void;
}

interface ResolvedTargetMeta {
  id: string;
  name: string;
  avatar: string;
  avatarFrame?: string | null;
  category: 'public' | 'original' | 'ai';
  roleMode: 'normal' | 'oc';
  aiOrigin: 'public' | 'original' | null;
  instanceNumber: number | null;
  sameNameNumber?: number | null;
  isPublic: boolean;
  status?: string;
  userId?: string;
  linkedAiPersonaId?: string | null;
  description?: string;
}

const getFrameNameFromUrl = (url: unknown): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    const obj = url as { image?: string; name?: string };
    urlStr = obj.image || obj.name || '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

interface PrivateReplyTarget {
  id: string;
  senderName: string;
  preview: ParsedReplyPreview;
  rawCandidate: VisionContextImageCandidate;
}

interface AiChatEntry {
  id: string;
  role: 'user' | 'ai';
  content: string;
  speakMode?: 'character' | 'self';
  moderationStatus?: MediaModerationStatus;
  moderationReason?: string;
  metadata?: Record<string, unknown> | null;
  replyTo?: {
    id?: string;
    senderName: string;
    preview: ParsedReplyPreview;
  };
  createdAt: string;
}

const PrivateReplyInlineBlock: React.FC<{
  senderName: string;
  preview: ParsedReplyPreview;
  isSelf: boolean;
  isRichCard: boolean;
}> = ({ senderName, preview, isSelf, isRichCard }) => (
  <div
    className={
      isRichCard
        ? 'w-full text-left mb-1.5 px-3 py-2 rounded-xl bg-white/95 dark:bg-slate-800/95 border border-slate-200/80 dark:border-slate-700/80 shadow-sm'
        : `w-full text-left mb-2 pb-2 border-b ${
            isSelf ? 'border-white/25' : 'border-slate-200 dark:border-slate-700'
          }`
    }
  >
    <div className="flex items-center gap-2 min-w-0">
      {preview.thumbUrl && (
        <img
          src={preview.thumbUrl}
          alt={preview.badge || '引用'}
          referrerPolicy="no-referrer"
          className="w-6 h-6 rounded object-cover shrink-0"
        />
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1 mb-0.5">
          <CornerUpLeft
            className={`w-3 h-3 shrink-0 ${
              isRichCard || !isSelf ? 'text-slate-400' : 'text-sky-100/85'
            }`}
          />
          <span
            className={`text-[10px] font-medium truncate ${
              isRichCard || !isSelf ? 'text-slate-500 dark:text-slate-400' : 'text-sky-100'
            }`}
          >
            回复 {senderName}
            {preview.badge ? ` · ${preview.badge}` : ''}
          </span>
        </div>
        <p
          className={`text-xs truncate ${
            isRichCard || !isSelf
              ? 'text-slate-600 dark:text-slate-300'
              : 'text-sky-50/95'
          }`}
        >
          {preview.text}
        </p>
      </div>
    </div>
  </div>
);

const PrivateAiBubble: React.FC<{
  msg: AiChatEntry;
  roomKey: string;
  displayTargetName: string;
  mentionCandidates?: MentionPersonaCandidate[];
  onMentionClick?: (segment: Extract<MentionSegment, { type: 'mention' }>) => void;
  onReply: (entry: AiChatEntry) => void;
  onOpenLightbox: (url: string, alt: string) => void;
}> = React.memo(
  ({
    msg,
    roomKey,
    displayTargetName,
    mentionCandidates,
    onMentionClick,
    onReply,
    onOpenLightbox,
  }) => {
  const isSelf = msg.role === 'user';
  const parsedImage = useMemo(
    () =>
      parseStructuredImageForDisplay({
        content: msg.content,
        moderationStatus: msg.moderationStatus,
        moderationMeta: msg.moderationReason ? { reason: msg.moderationReason } : undefined,
        metadata: msg.metadata,
      }),
    [msg.content, msg.moderationStatus, msg.moderationReason, msg.metadata]
  );
  const codeBundle = useMemo(() => {
    if (!msg.content || !msg.content.includes('"code_bundle"')) return null;
    return parseCodeBundleContent(msg.content);
  }, [msg.content]);
  const isMusicMsg = useMemo(() => {
    if (codeBundle) return false;
    try {
      return JSON.parse(msg.content)?.type === 'music';
    } catch {
      return false;
    }
  }, [codeBundle, msg.content]);
  const isRichCard = isMusicMsg || parsedImage.isImage || Boolean(codeBundle);
  const urls = useMemo(
    () => (!isRichCard ? extractUrls(msg.content || '') : []),
    [isRichCard, msg.content]
  );
  const { containerRef: translationContainerRef, controller: translation } =
    useMessageTranslation({
      content: msg.content || '',
      disabled: parsedImage.isImage || Boolean(codeBundle),
      isOwn: isSelf,
    });

  return (
    <div className={`flex min-w-0 ${isSelf ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[88%] sm:max-w-[78%] min-w-0 flex flex-col ${
          isSelf ? 'items-end' : 'items-start'
        }`}
      >
        <div className="flex items-center gap-1.5 mb-1 px-1">
          {isSelf && msg.speakMode === 'self' && <SpeakModeTag mode="self" />}
          {!isSelf && <SpeakModeTag isAi />}
        </div>
        <div
          ref={translationContainerRef}
          className={`relative group/bubble flex items-center gap-1.5 max-w-full min-w-0 ${
            isSelf ? 'flex-row-reverse' : 'flex-row'
          }`}
        >
          <div
            className={
              isRichCard
                ? 'max-w-full min-w-0'
                : `max-w-full min-w-0 px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words ${
                    isSelf
                      ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white rounded-br-sm shadow-sm'
                      : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-sm border border-slate-200/70 dark:border-slate-700 shadow-sm'
                  }`
            }
          >
            {msg.replyTo && (
              <PrivateReplyInlineBlock
                senderName={msg.replyTo.senderName}
                preview={msg.replyTo.preview}
                isSelf={isSelf}
                isRichCard={isRichCard}
              />
            )}

            {codeBundle ? (
              <CodeBundleCard bundle={codeBundle} instanceId={msg.id} roomKey={roomKey} />
            ) : parsedImage.isImage ? (
              <div className="w-[210px] sm:w-[260px]">
                <SafeImage
                  src={parsedImage.url}
                  alt="聊天图片"
                  status={parsedImage.status}
                  reason={parsedImage.reason}
                  targetId={msg.id}
                  isPrivateOrPersonal
                  aspectClassName="aspect-[4/3]"
                  onClick={
                    parsedImage.status === 'blocked' ||
                    parsedImage.status === 'pending' ||
                    !parsedImage.url
                      ? undefined
                      : () =>
                          onOpenLightbox(
                            parsedImage.url,
                            isSelf ? '我发送的图片' : `${displayTargetName} 的图片`
                          )
                  }
                />
              </div>
            ) : (
              <TranslatableMessage
                content={msg.content}
                isOwn={isSelf}
                controller={translation}
                mentions={
                  Array.isArray(msg.metadata?.mentions) ? msg.metadata.mentions : undefined
                }
                mentionCandidates={mentionCandidates}
                onMentionClick={onMentionClick}
                className="break-words whitespace-pre-wrap max-w-full"
              />
            )}

            {urls.length > 0 && (
              <div className="mt-1">
                <LinkPreviewContainer urls={urls} isSelf={isSelf} />
              </div>
            )}
            <div
              className={`text-[10px] mt-1 ${
                isRichCard ? 'text-slate-400 px-1' : isSelf ? 'text-sky-100' : 'text-slate-400'
              }`}
            >
              {new Date(msg.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </div>
          </div>

          <BubbleOuterActions
            isOwn={isSelf}
            translation={translation}
            onReply={() => onReply(msg)}
          />
        </div>
      </div>
    </div>
  );
});

PrivateAiBubble.displayName = 'PrivateAiBubble';

const PrivateHumanBubble: React.FC<{
  msg: Message;
  isSelf: boolean;
  displayTargetName: string;
  canRecall: boolean;
  mentionCandidates?: MentionPersonaCandidate[];
  onMentionClick?: (segment: Extract<MentionSegment, { type: 'mention' }>) => void;
  onReply: (msg: Message) => void;
  onOpenLightbox: (url: string, alt: string) => void;
  onRecall: (msg: Message) => void;
  onDelete: (msg: Message) => void;
}> = React.memo(
  ({
    msg,
    isSelf,
    displayTargetName,
    canRecall,
    mentionCandidates,
    onMentionClick,
    onReply,
    onOpenLightbox,
    onRecall,
    onDelete,
  }) => {
    const parsedImage = useMemo(
      () =>
        parseStructuredImageForDisplay({
          content: msg.content,
          type: msg.type,
          isRecalled: msg.isRecalled,
          moderationStatus: msg.moderationStatus,
          moderationMeta: msg.moderationMeta,
          metadata: msg.metadata,
        }),
      [
        msg.content,
        msg.type,
        msg.isRecalled,
        msg.moderationStatus,
        msg.moderationMeta,
        msg.metadata,
      ]
    );
    const codeBundle = useMemo(() => {
      if (msg.isRecalled || !msg.content || !msg.content.includes('"code_bundle"')) {
        return null;
      }
      return parseCodeBundleContent(msg.content);
    }, [msg.content, msg.isRecalled]);
    const isMusicMsg = useMemo(() => {
      if (codeBundle) return false;
      try {
        return JSON.parse(msg.content)?.type === 'music';
      } catch {
        return false;
      }
    }, [codeBundle, msg.content]);
    const isRichCard = !msg.isRecalled && (isMusicMsg || parsedImage.isImage || Boolean(codeBundle));
    const urls = useMemo(
      () =>
        !isRichCard && msg.content && typeof msg.content === 'string' && !msg.isRecalled
          ? extractUrls(msg.content)
          : [],
      [isRichCard, msg.content, msg.isRecalled]
    );
    const replyMeta = useMemo(() => {
      if (msg.replyTo) {
        return {
          senderName: msg.replyTo.senderName || '消息',
          preview: parseReplyPreview(msg.replyTo),
        };
      }
      const metaReply =
        msg.metadata?.replyTo && typeof msg.metadata.replyTo === 'object'
          ? (msg.metadata.replyTo as Record<string, unknown>)
          : null;
      if (metaReply && typeof metaReply.senderName === 'string') {
        return {
          senderName: metaReply.senderName,
          preview: parseReplyPreview({
            content:
              typeof metaReply.previewText === 'string' ? metaReply.previewText : '',
          }),
        };
      }
      return null;
    }, [msg.metadata, msg.replyTo]);
    const msgIsSelfMode = msg.speakMode === 'self' || msg.metadata?.speakerMode === 'self';
    const { containerRef: translationContainerRef, controller: translation } =
      useMessageTranslation({
        content: msg.content || '',
        disabled: Boolean(msg.isRecalled) || parsedImage.isImage || Boolean(codeBundle),
        isOwn: isSelf,
      });

    const extraActions = (
      <>
        {canRecall && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRecall(msg);
            }}
            className="w-7 h-7 rounded-full flex items-center justify-center bg-white/95 dark:bg-slate-800/95 text-slate-500 hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700 shadow-sm transition cursor-pointer"
            title="撤回消息"
            aria-label="撤回消息"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(msg);
          }}
          className="w-7 h-7 rounded-full flex items-center justify-center bg-white/95 dark:bg-slate-800/95 text-slate-500 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700 shadow-sm transition cursor-pointer"
          title="从我的视图删除"
          aria-label="删除消息"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </>
    );

    return (
      <div className={`flex min-w-0 ${isSelf ? 'justify-end' : 'justify-start'}`}>
        <div
          className={`max-w-[88%] sm:max-w-[78%] min-w-0 flex flex-col ${
            isSelf ? 'items-end' : 'items-start'
          }`}
        >
          {msgIsSelfMode && !msg.isRecalled && (
            <div className="mb-1 px-1">
              <SpeakModeTag mode="self" />
            </div>
          )}
          <div
            ref={translationContainerRef}
            className={`relative group/bubble flex items-center gap-1.5 max-w-full min-w-0 ${
              isSelf ? 'flex-row-reverse' : 'flex-row'
            }`}
          >
            {msg.isRecalled ? (
              <div className="px-3.5 py-2 rounded-2xl bg-slate-100/90 dark:bg-slate-800/70 text-slate-400 dark:text-slate-500 text-xs italic border border-slate-200/60 dark:border-slate-700/60">
                {isSelf ? '你撤回了一条消息' : `${displayTargetName} 撤回了一条消息`}
              </div>
            ) : (
              <div
                className={
                  isRichCard
                    ? 'max-w-full min-w-0'
                    : `max-w-full min-w-0 px-3.5 py-2.5 rounded-2xl ${
                        isSelf
                          ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white rounded-br-sm shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-bl-sm border border-slate-200/70 dark:border-slate-700 shadow-sm'
                      }`
                }
              >
                {replyMeta && (
                  <PrivateReplyInlineBlock
                    senderName={replyMeta.senderName}
                    preview={replyMeta.preview}
                    isSelf={isSelf}
                    isRichCard={isRichCard}
                  />
                )}

                {codeBundle ? (
                  <CodeBundleCard
                    bundle={codeBundle}
                    instanceId={msg._id}
                    roomKey={
                      typeof msg.roomId === 'string'
                        ? msg.roomId
                        : msg.roomId?._id || ''
                    }
                  />
                ) : parsedImage.isImage ? (
                  <div className="w-[210px] sm:w-[260px]">
                    <SafeImage
                      src={parsedImage.url}
                      alt="聊天图片"
                      status={parsedImage.status}
                      reason={parsedImage.reason}
                      targetId={msg._id}
                      isPrivateOrPersonal
                      aspectClassName="aspect-[4/3]"
                      onClick={
                        parsedImage.status === 'blocked' ||
                        parsedImage.status === 'pending' ||
                        !parsedImage.url
                          ? undefined
                          : () =>
                              onOpenLightbox(
                                parsedImage.url,
                                isSelf ? '我发送的图片' : `${displayTargetName} 发送的图片`
                              )
                      }
                    />
                  </div>
                ) : (
                  <TranslatableMessage
                    content={msg.content}
                    isOwn={isSelf}
                    controller={translation}
                    mentions={
                      Array.isArray(msg.mentions)
                        ? msg.mentions
                        : Array.isArray(msg.metadata?.mentions)
                        ? msg.metadata.mentions
                        : undefined
                    }
                    mentionCandidates={mentionCandidates}
                    onMentionClick={onMentionClick}
                    className="text-sm whitespace-pre-wrap break-words max-w-full"
                  />
                )}

                {urls.length > 0 && (
                  <div className="mt-1">
                    <LinkPreviewContainer urls={urls} isSelf={isSelf} />
                  </div>
                )}
                <div
                  className={`flex items-center gap-1.5 text-[10px] mt-1 ${
                    isRichCard ? 'text-slate-400 px-1' : isSelf ? 'text-sky-100' : 'text-slate-400'
                  }`}
                >
                  {isMessageSending(msg) && (
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-full border border-current border-t-transparent animate-spin" />
                      <span>发送中</span>
                    </span>
                  )}
                  <span>
                    {new Date(msg.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              </div>
            )}

            <BubbleOuterActions
              isOwn={isSelf}
              translation={msg.isRecalled ? undefined : translation}
              onReply={msg.isRecalled ? undefined : () => onReply(msg)}
              extraActions={extraActions}
            />
          </div>
        </div>
      </div>
    );
  }
);

PrivateHumanBubble.displayName = 'PrivateHumanBubble';

function buildPrivateAiSystemPrompt(
  ai: AIPersona,
  callerName: string,
  callerSpeakerMode: 'character' | 'self',
  activePersonaName?: string,
  activePersonaDesc?: string,
  userQuery?: string
): string {
  const style = ai.speechStyleConfig || {};
  const replyLength = style.replyLength || ai.replyStyle || 'medium';
  const isWeiming = isWeimingAiPersona(ai);
  const lengthRule =
    replyLength === 'short'
      ? '回复简短凝练（1-2 句话），贴合即时聊天节奏。'
      : replyLength === 'detailed'
      ? '回复细腻丰满，包含自然的神态或动作描写（使用 *...* 包裹动作）。'
      : '回复篇幅适中自然，贴合日常与沉浸对话节奏。';

  const parts = [
    `你正在万物阁（OmniGe）的 1v1 私聊中扮演「${ai.name}」。`,
    isWeiming
      ? buildWeimingKnowledgePrompt({
          channel: 'private',
          userQuery,
          compact: false,
        })
      : '',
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
    '【输出格式要求】请严格输出合法 JSON 对象，禁止使用 Markdown 代码块或系统提示词：',
    `{ "speakMode": "${callerSpeakerMode}", "messages": ["第一条自然回复"], "musicRecommendations": [] }`,
    '- messages 数组放置 1~2 条自然气泡正文（也可在需要时拆成 2 条更真实的短气泡）；不要使用 **加粗** 或 ### 标题符号，动作神态可用单星号 *...* 或（...）表达。',
    AI_MUSIC_INTENT_INSTRUCTION,
    '【多模态看图规则】若上下文或引用消息中包含通过安全校验的图片，请结合真实画面细节具体回答；若消息标记为检测中/警告/已被系统移除，严禁编造或推测原图。',
  ];
  return parts.filter(Boolean).join('\n\n');
}

const PrivateChat: React.FC<Props> = ({
  isOpen,
  targetPersonaId,
  targetPersonaName,
  targetPersonaAvatar,
  targetPersonaNumber,
  embedded = false,
  miniMode = false,
  onClose,
}) => {
  const { t } = useI18n();
  const navigate = useNavigate();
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
  const [relationship, setRelationship] = useState<RelationshipDetails>({ status: 'none' });
  const [relVersion, setRelVersion] = useState(0);
  const [relActionLoading, setRelActionLoading] = useState(false);
  const [selectedFromPersonaId, setSelectedFromPersonaId] = useState('');
  const [customRequestMsg, setCustomRequestMsg] = useState('');
  const [showUnfriendConfirm, setShowUnfriendConfirm] = useState(false);
  const [nowTs, setNowTs] = useState(() => Date.now());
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
  const [showCodeUpload, setShowCodeUpload] = useState(false);
  const [showAiSettings, setShowAiSettings] = useState(false);
  const [showMobileActions, setShowMobileActions] = useState(false);
  const [actionModal, setActionModal] = useState<{
    open: boolean;
    type: 'action_insert' | 'change_scene' | null;
  }>({ open: false, type: null });
  const [actionPromptText, setActionPromptText] = useState('');
  const [replyTarget, setReplyTarget] = useState<PrivateReplyTarget | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [lightboxState, setLightboxState] = useState<{
    isOpen: boolean;
    url: string;
    alt: string;
  }>({ isOpen: false, url: '', alt: '' });
  const [aiError, setAiError] = useState<{
    message: string;
    retrySnapshot: AiChatEntry[];
    mode: 'character' | 'self';
    suffix?: string;
    replySnapshot?: PrivateReplyTarget | null;
  } | null>(null);

  const {
    currentPersona: appPersona,
    userInfo,
    personas: myPersonas,
    switchPersona,
  } = useAppData();
  const [currentPersona, setCurrentPersona] = useState<(Persona & { id?: string }) | null>(
    appPersona || null
  );
  const { openQuickByok } = useByokPrompt();
  const { getDraft, hasCropResult, clearDraft } = useCropDraft();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const privateScrollContainerRef = useRef<HTMLDivElement>(null);
  const [privateScrollContainerEl, setPrivateScrollContainerEl] = useState<HTMLDivElement | null>(null);
  const [privateScrollContentEl, setPrivateScrollContentEl] = useState<HTMLDivElement | null>(null);
  const handlePrivateScrollContainerRef = useCallback((el: HTMLDivElement | null) => {
    privateScrollContainerRef.current = el;
    setPrivateScrollContainerEl(el);
  }, []);
  const handlePrivateScrollContentRef = useCallback((el: HTMLDivElement | null) => {
    setPrivateScrollContentEl(el);
  }, []);
  const prevPrivateMsgTailRef = useRef<string>('');
  const prevPrivateConvKeyRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const mobileActionsRef = useRef<HTMLDivElement>(null);
  const userId = userInfo?._id || '';
  const {
    friends,
    sendRequest,
    acceptRequest,
    cancelRequest,
    removeFriend,
    fetchFriends,
    markDmConversationRead,
    getRelationshipWithPersona,
  } = useFriend();

  const approvedMyPersonas = useMemo(
    () => (myPersonas || []).filter((p) => !p.status || p.status === 'approved'),
    [myPersonas]
  );
  const myPersonaIdSet = useMemo(() => {
    const fallback = getEffectiveIdentityFallback({
      currentUserId: userId || null,
      activePersonaId: currentPersona?._id || currentPersona?.id || null,
      myPersonaIds: (myPersonas || [])
        .map((p) => String(p?._id || (p as { id?: string })?.id || ''))
        .filter(Boolean),
    });
    return fallback.myPersonaIds;
  }, [userId, currentPersona, myPersonas]);

  const resolvedFromPersonaId = (() => {
    if (
      selectedFromPersonaId &&
      approvedMyPersonas.some((p) => p._id === selectedFromPersonaId)
    ) {
      return selectedFromPersonaId;
    }
    const curId = currentPersona?._id || currentPersona?.id;
    if (curId && approvedMyPersonas.some((p) => p._id === curId)) {
      return String(curId);
    }
    if (approvedMyPersonas[0]?._id) {
      return String(approvedMyPersonas[0]._id);
    }
    if (curId) {
      return String(curId);
    }
    return selectedFromPersonaId;
  })();
  if (resolvedFromPersonaId && resolvedFromPersonaId !== selectedFromPersonaId) {
    setSelectedFromPersonaId(resolvedFromPersonaId);
  }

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

  const aiSettingsDraft = getDraft<{ isOpen?: boolean; aiPersonaId?: string | null }>(
    AI_SETTINGS_DRAFT_KEY
  );
  const shouldAutoOpenAiSettings = Boolean(
    aiPersona &&
      ((aiSettingsDraft?.isOpen && aiSettingsDraft?.aiPersonaId === aiPersona._id) ||
        hasCropResult(AI_SETTINGS_CROP_SCOPE))
  );
  const [prevAutoOpenAiSettings, setPrevAutoOpenAiSettings] = useState(false);
  if (shouldAutoOpenAiSettings !== prevAutoOpenAiSettings) {
    setPrevAutoOpenAiSettings(shouldAutoOpenAiSettings);
    if (shouldAutoOpenAiSettings) {
      setShowAiSettings(true);
    }
  }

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

  const [prevAppPersona, setPrevAppPersona] = useState<(Persona & { id?: string }) | null>(
    appPersona
  );
  if (appPersona !== prevAppPersona) {
    setPrevAppPersona(appPersona);
    if (appPersona) {
      setCurrentPersona(appPersona);
    }
  }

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
          socketService.cachePersonaSummary(personaRow as Record<string, unknown>);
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
            avatarFrame: getFrameNameFromUrl(personaRow.equipped?.avatarFrame || cachedFriend?.avatarFrame),
            category: cat,
            roleMode: cat === 'original' || personaRow.role_mode === 'oc' ? 'oc' : 'normal',
            aiOrigin: origin,
            instanceNumber:
              cat === 'original' || (cat === 'ai' && origin === 'original')
                ? null
                : personaRow.instance_number ?? personaRow.same_name_number ?? null,
            sameNameNumber: personaRow.same_name_number ?? null,
            isPublic: personaRow.is_public !== false,
            status: personaRow.status ? String(personaRow.status) : 'approved',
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
            avatarFrame: getFrameNameFromUrl(cachedFriend.avatarFrame || cachedFriend.equipped?.avatarFrame),
            category: cachedFriend.category || 'public',
            roleMode: cachedFriend.roleMode || 'normal',
            aiOrigin: cachedFriend.aiOrigin || null,
            instanceNumber: cachedFriend.instanceNumber ?? cachedFriend.sameNameNumber ?? null,
            sameNameNumber: cachedFriend.sameNameNumber ?? null,
            isPublic: cachedFriend.isPublic !== false,
            status: cachedFriend.status || 'approved',
            userId: cachedFriend.userId,
            linkedAiPersonaId: cachedFriend.linkedAiPersonaId || null,
            description: cachedFriend.signature,
          };
        }

        // 2. 若目标是 AI 角色，或直接传入了 ai_personas.id
        let resolvedAiRow: Record<string, unknown> | null = null;
        if (!resolvedMeta || resolvedMeta.category === 'ai') {
          if (resolvedMeta?.linkedAiPersonaId) {
            const { data } = await supabase
              .from('ai_personas')
              .select('*')
              .eq('id', resolvedMeta.linkedAiPersonaId)
              .maybeSingle();
            if (data) resolvedAiRow = data as Record<string, unknown>;
          }

          if (!resolvedAiRow) {
            const { data } = await supabase
              .from('ai_personas')
              .select('*')
              .or(`id.eq.${targetPersonaId},linked_persona_id.eq.${targetPersonaId}`)
              .limit(1)
              .maybeSingle();
            if (data) resolvedAiRow = data as Record<string, unknown>;
          }

          if (!resolvedAiRow && targetPersonaId === OFFICIAL_WEIMING_PERSONA_ID) {
            const { data } = await supabase
              .from('ai_personas')
              .select('*')
              .eq('is_default', true)
              .limit(1)
              .maybeSingle();
            if (data) resolvedAiRow = data as Record<string, unknown>;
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
            type AiMsgDbRow = {
              id?: unknown;
              role?: unknown;
              content?: unknown;
              created_at?: unknown;
              moderation_status?: unknown;
              moderation_meta?: unknown;
              metadata?: unknown;
            };
            let rows: AiMsgDbRow[] | null = null;
            const richRes = await supabase
              .from('ai_messages')
              .select('id, role, content, created_at, moderation_status, moderation_meta, metadata')
              .eq('user_id', userId)
              .eq('ai_persona_id', mappedAi._id)
              .order('created_at', { ascending: true })
              .limit(120);

            if (!richRes.error) {
              rows = richRes.data as AiMsgDbRow[] | null;
            } else {
              const basicRes = await supabase
                .from('ai_messages')
                .select('id, role, content, created_at')
                .eq('user_id', userId)
                .eq('ai_persona_id', mappedAi._id)
                .order('created_at', { ascending: true })
                .limit(120);
              rows = basicRes.data as AiMsgDbRow[] | null;
            }

            if (!cancelled) {
              setAiMessages(
                (rows || []).map((r) => {
                  const rawMeta =
                    r.metadata && typeof r.metadata === 'object'
                      ? (r.metadata as Record<string, unknown>)
                      : null;
                  const modMeta =
                    r.moderation_meta && typeof r.moderation_meta === 'object'
                      ? (r.moderation_meta as Record<string, unknown>)
                      : null;
                  const rawReply =
                    rawMeta?.replyTo && typeof rawMeta.replyTo === 'object'
                      ? (rawMeta.replyTo as Record<string, unknown>)
                      : null;
                  return {
                    id: String(r.id),
                    role: r.role === 'user' ? 'user' : 'ai',
                    content: String(r.content || ''),
                    moderationStatus:
                      typeof r.moderation_status === 'string'
                        ? (r.moderation_status as MediaModerationStatus)
                        : undefined,
                    moderationReason:
                      typeof modMeta?.reason === 'string' ? modMeta.reason : undefined,
                    metadata: rawMeta,
                    replyTo:
                      rawReply && typeof rawReply.senderName === 'string'
                        ? {
                            id: typeof rawReply.id === 'string' ? rawReply.id : undefined,
                            senderName: rawReply.senderName,
                            preview: parseReplyPreview({
                              content:
                                typeof rawReply.previewText === 'string'
                                  ? rawReply.previewText
                                  : '',
                            }),
                          }
                        : undefined,
                    createdAt: String(r.created_at),
                  };
                })
              );
            }
          } else {
            setAiMessages([]);
          }
          setLoading(false);
          return;
        }

        // 3. 人类角色私聊分支：全量检查双向好友关系与私聊历史（public.private_messages）
        setTargetMeta(resolvedMeta);
        const rel = await getRelationshipWithPersona(targetPersonaId);
        if (cancelled) return;

        setRelationship(rel);
        const myId = currentPersona?._id || currentPersona?.id;
        const matchedMyId = rel.matchedMyPersonaId ? String(rel.matchedMyPersonaId) : undefined;
        const isMatchedCurrent =
          rel.status === 'friend' &&
          (!matchedMyId || !myId || String(matchedMyId) === String(myId));

        setIsFriend(isMatchedCurrent);
        setIsChecking(false);

        const effectiveMyId = myId ? String(myId) : matchedMyId;
        if (isMatchedCurrent && effectiveMyId) {
          const dmRoomId = formatDmRoomId(effectiveMyId, String(targetPersonaId));
          const history = await friendApi.getPrivateMessages(dmRoomId, 60);
          if (!cancelled) {
            setMessages(history);
            void markDmConversationRead(dmRoomId, targetPersonaId);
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
  }, [
    isOpen,
    targetPersonaId,
    friends,
    currentPersona,
    userId,
    targetPersonaName,
    targetPersonaAvatar,
    relVersion,
    getRelationshipWithPersona,
    markDmConversationRead,
  ]);

  // 人类好友私聊 Realtime 订阅（独立 dm-* 通道）
  useEffect(() => {
    if (!isOpen || isAiChat || !isFriend || !privateRoomId || !currentPersona || !userId) return;

    notificationService.clearRoomUnread(privateRoomId);
    const myPid = String(currentPersona._id || currentPersona.id);
    socketService.joinDmRoom(privateRoomId, userId, myPid);

    const handleNewDm = (message: Message & { dmKey?: string; senderPersonaId?: string }) => {
      const msgKey = message.dmKey || (typeof message.roomId === 'string' ? message.roomId : '');
      if (msgKey && msgKey !== privateRoomId) return;
      setMessages((prev) =>
        reconcileIncomingMessage(prev, message, {
          getId: (m) => m._id,
          getClientId: (m) => getMessageClientMsgId(m),
          merge: (existing, incoming) => ({
            ...incoming,
            replyTo: incoming.replyTo || existing.replyTo || null,
          }),
        })
      );
      notificationService.clearRoomUnread(privateRoomId);
      if (String(message.senderPersonaId || '') !== myPid) {
        void markDmConversationRead(privateRoomId, targetPersonaId);
      }
    };

    const handleDmRecalled = (data: { messageId: string; dmKey?: string }) => {
      if (data.dmKey && data.dmKey !== privateRoomId) return;
      void mediaCacheService.invalidateByTarget(String(data.messageId));
      setMessages((prev) =>
        prev.map((m) =>
          m._id === data.messageId ? { ...m, isRecalled: true, content: '消息已撤回' } : m
        )
      );
    };

    const handleDmUpdated = (updated: Record<string, unknown>) => {
      if (updated.dm_key && updated.dm_key !== privateRoomId) return;
      const msgId = String(updated.id || '');
      const hiddenForMe =
        (String(updated.sender_user_id) === userId && updated.is_deleted_by_sender) ||
        (String(updated.receiver_user_id) === userId && updated.is_deleted_by_receiver);
      if (updated.is_recalled || hiddenForMe || updated.moderation_status === 'blocked') {
        void mediaCacheService.invalidateByTarget(msgId);
      }
      if (hiddenForMe) {
        setMessages((prev) => prev.filter((m) => m._id !== msgId));
        return;
      }
      setMessages((prev) =>
        prev.map((m) => {
          if (m._id !== String(updated.id)) return m;
          const nextModStatus =
            typeof updated.moderation_status === 'string'
              ? (updated.moderation_status as MediaModerationStatus)
              : m.moderationStatus;
          return {
            ...m,
            isRecalled: updated.is_recalled ? true : m.isRecalled,
            content: updated.is_recalled
              ? String(updated.content || '消息已撤回')
              : m.content,
            moderationStatus: nextModStatus,
            moderationMeta:
              updated.moderation_meta && typeof updated.moderation_meta === 'object'
                ? (updated.moderation_meta as Record<string, unknown>)
                : m.moderationMeta,
          };
        })
      );
    };

    const handleTyping = (data: { roomId?: string; personaId?: string; isTyping?: boolean }) => {
      if (data.roomId === privateRoomId && data.personaId === targetPersonaId) {
        setIsTargetTyping(Boolean(data.isTyping));
      }
    };

    let lastDmResyncAtMs = 0;
    let dmResyncActive = true;
    const resyncHumanDm = async () => {
      if (!dmResyncActive || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
      const now = Date.now();
      if (shouldThrottleResync(lastDmResyncAtMs, now)) return;
      lastDmResyncAtMs = now;

      socketService.joinDmRoom(privateRoomId, userId, myPid);
      try {
        const history = await friendApi.getPrivateMessages(privateRoomId, 60);
        if (!dmResyncActive || !Array.isArray(history) || history.length === 0) return;
        setMessages((prev) =>
          batchReconcileIncomingMessages(prev, history, {
            getId: (m) => m._id,
            getClientId: (m) => getMessageClientMsgId(m),
            merge: (existing, incoming) => ({
              ...incoming,
              replyTo: incoming.replyTo || existing.replyTo || null,
            }),
          })
        );
        notificationService.clearRoomUnread(privateRoomId);
        void markDmConversationRead(privateRoomId, targetPersonaId);
      } catch (err) {
        console.warn('[PrivateChat] 重连补齐私聊消息失败:', err);
      }
    };

    const handleDmResync = (payload?: { dmKey?: string }) => {
      if (payload?.dmKey && payload.dmKey !== privateRoomId) return;
      void resyncHumanDm();
    };

    const handleWakeOrOnlineDm = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void resyncHumanDm();
    };

    socketService.on('dm-message', handleNewDm);
    socketService.on('dm-recalled', handleDmRecalled);
    socketService.on('dm-updated', handleDmUpdated);
    socketService.on('dm-typing', handleTyping);
    socketService.on('dm-channel-resync', handleDmResync);
    window.addEventListener('online', handleWakeOrOnlineDm);
    window.addEventListener(APP_RESUME_EVENT, handleWakeOrOnlineDm);

    return () => {
      dmResyncActive = false;
      socketService.leaveDmRoom(privateRoomId);
      socketService.off('dm-message', handleNewDm);
      socketService.off('dm-recalled', handleDmRecalled);
      socketService.off('dm-updated', handleDmUpdated);
      socketService.off('dm-typing', handleTyping);
      socketService.off('dm-channel-resync', handleDmResync);
      window.removeEventListener('online', handleWakeOrOnlineDm);
      window.removeEventListener(APP_RESUME_EVENT, handleWakeOrOnlineDm);
    };
  }, [
    isOpen,
    isAiChat,
    isFriend,
    privateRoomId,
    targetPersonaId,
    userId,
    currentPersona,
    markDmConversationRead,
  ]);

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

  const privateConvKey = isOpen && (privateRoomId || targetPersonaId)
    ? `${isAiChat ? 'ai' : 'dm'}:${privateRoomId || targetPersonaId}`
    : null;
  const activeMsgCount = isAiChat ? aiMessages.length : messages.length;
  const activeLastMsgId = isAiChat
    ? aiMessages.length > 0
      ? aiMessages[aiMessages.length - 1].id
      : ''
    : messages.length > 0
    ? messages[messages.length - 1]._id
    : '';

  const {
    showScrollBottomBtn: showPrivateScrollBottomBtn,
    isAtBottomRef: privateIsAtBottomRef,
    getAnchor: getPrivateSavedAnchor,
    recomputeScrollState: recomputePrivateScrollState,
    scrollToBottom: scrollPrivateToBottom,
    markPinnedBottom: markPrivatePinnedBottom,
  } = useChatScrollAnchor({
    conversationKey: privateConvKey,
    containerEl: privateScrollContainerEl,
    contentEl: privateScrollContentEl,
    contentVersion: `${activeMsgCount}:${activeLastMsgId}:${isSending ? 1 : 0}`,
    hasContent: activeMsgCount > 0,
  });

  // 智能滚动到底部：仅首次无锚点打开、自己发送或原本贴底时自动滚动，绝不打断历史阅读或滚动外层容器
  useEffect(() => {
    if (!privateConvKey || activeMsgCount === 0) return;

    const isConvChanged = prevPrivateConvKeyRef.current !== privateConvKey;
    const isNewTail = activeLastMsgId !== prevPrivateMsgTailRef.current;
    prevPrivateConvKeyRef.current = privateConvKey;
    prevPrivateMsgTailRef.current = activeLastMsgId;

    const container = privateScrollContainerRef.current;
    if (!container) return;

    if (isConvChanged) {
      if (!getPrivateSavedAnchor(privateConvKey)) {
        const rafId = window.requestAnimationFrame(() => {
          if (container.isConnected) {
            container.scrollTop = container.scrollHeight;
            markPrivatePinnedBottom(privateConvKey);
          }
        });
        return () => window.cancelAnimationFrame(rafId);
      }
      recomputePrivateScrollState(container, 'sync');
      return;
    }

    if (isNewTail || isSending) {
      const lastHuman = !isAiChat && messages.length > 0 ? messages[messages.length - 1] : null;
      const lastAi = isAiChat && aiMessages.length > 0 ? aiMessages[aiMessages.length - 1] : null;
      const myPersonaId = currentPersona?._id || currentPersona?.id;
      const isSelfNew = lastAi
        ? lastAi.role === 'user'
        : lastHuman
        ? isGroupChatMessageSelf({
            rawMsg: lastHuman as unknown as Record<string, unknown>,
            currentUserId: userId || null,
            selectedPersonaId: myPersonaId ? String(myPersonaId) : null,
            myPersonaIds: myPersonaIdSet,
          })
        : false;

      if (shouldAutoScrollOnNewMessage({ isSelf: isSelfNew, isAtBottom: privateIsAtBottomRef.current })) {
        const rafId = window.requestAnimationFrame(() => {
          if (container.isConnected) {
            container.scrollTop = container.scrollHeight;
            markPrivatePinnedBottom(privateConvKey);
          }
        });
        return () => window.cancelAnimationFrame(rafId);
      }
      recomputePrivateScrollState(container, 'sync');
    }
  }, [
    privateConvKey,
    activeMsgCount,
    activeLastMsgId,
    isSending,
    isAiChat,
    messages,
    aiMessages,
    currentPersona,
    userId,
    myPersonaIdSet,
    getPrivateSavedAnchor,
    privateIsAtBottomRef,
    markPrivatePinnedBottom,
    recomputePrivateScrollState,
  ]);

  const persistAiMessage = useCallback(
    async (payload: {
      role: 'user' | 'assistant';
      content: string;
      type?: string;
      moderationStatus?: MediaModerationStatus;
      metadata?: Record<string, unknown> | null;
    }): Promise<{ id: string; createdAt: string } | null> => {
      if (!userId || !aiPersona) return null;
      const baseRow = {
        user_id: userId,
        ai_persona_id: aiPersona._id,
        role: payload.role,
        content: payload.content,
      };
      const extendedRow = {
        ...baseRow,
        ...(payload.type ? { type: payload.type } : {}),
        ...(payload.moderationStatus ? { moderation_status: payload.moderationStatus } : {}),
        ...(payload.metadata ? { metadata: payload.metadata } : {}),
      };
      const res = await supabase
        .from('ai_messages')
        .insert(extendedRow)
        .select('id, created_at')
        .maybeSingle();

      if (!res.error && res.data?.id) {
        return {
          id: String(res.data.id),
          createdAt: String(res.data.created_at),
        };
      }

      // 若数据库尚未执行 20261221 迁移，则回退只写基础字段（图片内容已编码在 content JSON）
      const fallbackRes = await supabase
        .from('ai_messages')
        .insert(baseRow)
        .select('id, created_at')
        .maybeSingle();

      if (fallbackRes.data?.id) {
        return {
          id: String(fallbackRes.data.id),
          createdAt: String(fallbackRes.data.created_at),
        };
      }
      return null;
    },
    [aiPersona, userId]
  );

  const requestAiReplyRef = useRef<
    ((
      historySnapshot: AiChatEntry[],
      modeForTurn: 'character' | 'self',
      instructionSuffix?: string,
      quotedTarget?: PrivateReplyTarget | null
    ) => Promise<void>) | null
  >(null);

  const requestAiReply = useCallback(
    async (
      historySnapshot: AiChatEntry[],
      modeForTurn: 'character' | 'self',
      instructionSuffix?: string,
      quotedTarget?: PrivateReplyTarget | null
    ) => {
      if (!aiPersona) return;
      setIsSending(true);
      setAiError(null);
      try {
        const callerName =
          currentPersona?.displayName ||
          currentPersona?.name ||
          (modeForTurn === 'self' ? '匿名旅人' : '旅人');

        const recentHistory = historySnapshot.slice(-18);
        const lastUserText =
          [...recentHistory].reverse().find((m) => m.role === 'user')?.content ||
          instructionSuffix ||
          '';

        const systemPrompt = buildPrivateAiSystemPrompt(
          aiPersona,
          callerName,
          modeForTurn,
          currentPersona?.displayName || currentPersona?.name,
          currentPersona?.description,
          lastUserText
        );

        const activeQuote = quotedTarget ?? replyTarget;
        const candidates: VisionContextImageCandidate[] = recentHistory.map((m) => ({
          id: m.id,
          content: m.content,
          moderationStatus: m.moderationStatus,
          moderationMeta: m.moderationReason ? { reason: m.moderationReason } : undefined,
          metadata: m.metadata,
          speakerLabel: m.role === 'user' ? callerName : aiPersona.name,
          isReplyTarget: Boolean(activeQuote && activeQuote.id === m.id),
        }));

        if (activeQuote && !candidates.some((c) => c.id === activeQuote.id)) {
          candidates.unshift({
            ...activeQuote.rawCandidate,
            id: activeQuote.id,
            speakerLabel: activeQuote.senderName,
            isReplyTarget: true,
          });
        }

        const { visionImages, messageDescriptions } = extractVisionContextFromMessages(
          candidates,
          { maxImages: 3 }
        );

        const proxyMessages: Array<{
          role: 'user' | 'assistant';
          content: string;
          images?: typeof visionImages;
        }> = recentHistory.map((m) => ({
          role: (m.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
          content: messageDescriptions.get(m.id) ?? m.content,
        }));

        if (activeQuote) {
          const quoteDesc =
            messageDescriptions.get(activeQuote.id) || activeQuote.preview.text || '[引用消息]';
          const quoteNote = `[对方正在引用回复 ${activeQuote.senderName} 的消息：${quoteDesc}]`;
          const lastUserIdx = [...proxyMessages].reverse().findIndex((m) => m.role === 'user');
          if (lastUserIdx !== -1) {
            const idx = proxyMessages.length - 1 - lastUserIdx;
            proxyMessages[idx] = {
              ...proxyMessages[idx],
              content: `${quoteNote}\n${proxyMessages[idx].content}`,
            };
          }
        }

        if (instructionSuffix) {
          proxyMessages.push({
            role: 'user',
            content: instructionSuffix,
            images: visionImages.length > 0 ? visionImages : undefined,
          });
        } else if (visionImages.length > 0) {
          const lastUserIdx = [...proxyMessages].reverse().findIndex((m) => m.role === 'user');
          if (lastUserIdx !== -1) {
            const idx = proxyMessages.length - 1 - lastUserIdx;
            proxyMessages[idx] = {
              ...proxyMessages[idx],
              images: visionImages,
            };
          } else {
            proxyMessages.push({
              role: 'user',
              content: '请结合对话与图片内容回应。',
              images: visionImages,
            });
          }
        }

        const res = await invokeAiProxy({
          byokOnly: true,
          systemPrompt,
          messages: proxyMessages,
          responseMimeType: 'application/json',
        });

        const parsed = parseStructuredAiReply(res.reply, modeForTurn, 3);
        const replySegments: string[] = [...parsed.messages];

        if (parsed.musicRecommendations.length > 0) {
          const resolvedMusic = await resolveAiMusicRecommendations(
            parsed.musicRecommendations
          );
          const musicCards = resolvedMusic.cardPayloads || resolvedMusic.cardJsonPayloads || [];
          const musicFallbacks = resolvedMusic.fallbackLines || resolvedMusic.fallbackTextLines || [];
          for (const cardJson of musicCards) {
            replySegments.push(cardJson);
          }
          if (musicCards.length === 0 && musicFallbacks.length > 0) {
            replySegments.push(musicFallbacks.join('\n'));
          }
        }

        const cleanSegments = replySegments.filter(Boolean);
        if (cleanSegments.length === 0) {
          throw new Error('AI 返回内容为空，请点击重试');
        }

        const baseTs = Date.now();
        const appendedEntries: AiChatEntry[] = cleanSegments.map((segContent, idx) => ({
          id: `ai-${baseTs}-${idx}`,
          role: 'ai',
          content: segContent,
          createdAt: new Date(baseTs + idx * 5).toISOString(),
        }));

        setAiMessages([...historySnapshot, ...appendedEntries]);

        for (const entry of appendedEntries) {
          const saved = await persistAiMessage({
            role: 'assistant',
            content: entry.content,
          });
          if (saved) {
            setAiMessages((prev) =>
              prev.map((m) =>
                m.id === entry.id
                  ? { ...m, id: saved.id, createdAt: saved.createdAt }
                  : m
              )
            );
          }
        }
      } catch (err: unknown) {
        if (err instanceof ByokRequiredError) {
          openQuickByok({
            reason: `与「${aiPersona.name}」对话前，请先配置您个人的 AI API Key（仅消耗个人额度）`,
            onSuccess: () =>
              requestAiReplyRef.current?.(
                historySnapshot,
                modeForTurn,
                instructionSuffix,
                quotedTarget
              ),
          });
          return;
        }
        const errMsg = err instanceof Error ? err.message : 'AI 回复失败，请稍后重试';
        setAiError({
          message: errMsg,
          retrySnapshot: historySnapshot,
          mode: modeForTurn,
          suffix: instructionSuffix,
          replySnapshot: quotedTarget ?? replyTarget,
        });
        toast.error(errMsg);
      } finally {
        setIsSending(false);
      }
    },
    [aiPersona, currentPersona, openQuickByok, persistAiMessage, replyTarget]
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
                artist:
                  fallbackPlatform === 'youtube'
                    ? 'YouTube'
                    : fallbackPlatform === 'bilibili'
                    ? 'Bilibili'
                    : '音乐链接',
                coverUrl: '',
                videoUrl: standaloneMusicUrl,
                platform: fallbackPlatform,
              }
        );
      }

      const activeQuote = replyTarget;

      if (isAiChat && aiPersona) {
        const tempAiEntryId = `user-${Date.now()}`;
        const userEntry: AiChatEntry = {
          id: tempAiEntryId,
          role: 'user',
          content,
          speakMode,
          replyTo: activeQuote
            ? {
                id: activeQuote.id,
                senderName: activeQuote.senderName,
                preview: activeQuote.preview,
              }
            : undefined,
          metadata: activeQuote
            ? {
                replyTo: {
                  id: activeQuote.id,
                  senderName: activeQuote.senderName,
                  previewText: activeQuote.preview.text,
                },
              }
            : undefined,
          createdAt: new Date().toISOString(),
        };
        const nextHistory = [...aiMessages, userEntry];
        setAiMessages(nextHistory);
        if (!overrideText) setInputValue('');
        setReplyTarget(null);

        const saved = await persistAiMessage({
          role: 'user',
          content,
          metadata: userEntry.metadata || null,
        });
        if (saved) {
          setAiMessages((prev) =>
            prev.map((item) =>
              item.id === tempAiEntryId
                ? { ...item, id: saved.id, createdAt: saved.createdAt }
                : item
            )
          );
        }

        if (content.includes('"code_bundle"') && parseCodeBundleContent(content)) {
          return;
        }

        await requestAiReply(nextHistory, speakMode, undefined, activeQuote);
        return;
      }

      if (!currentPersona || !privateRoomId) return;
      const senderPid = String(currentPersona._id || currentPersona.id);
      const clientMsgId = createClientMsgId();
      const tempMsgId = createTempMessageId(clientMsgId);
      const optimisticDm: Message = {
        _id: tempMsgId,
        content,
        isAction: false,
        speakMode,
        createdAt: new Date().toISOString(),
        roomId: privateRoomId,
        userId: { _id: String(userId || '') },
        personaId: {
          _id: senderPid,
          name: currentPersona.name,
          displayName: currentPersona.displayName || currentPersona.name,
          avatar: currentPersona.avatar,
          category: currentPersona.category,
          roleMode: currentPersona.roleMode,
          aiOrigin: currentPersona.aiOrigin ?? null,
          instanceNumber: currentPersona.instanceNumber ?? currentPersona.sameNameNumber ?? null,
          sameNameNumber: currentPersona.sameNameNumber,
          avatarFrame: currentPersona.avatarFrame || currentPersona.equipped?.avatarFrame || null,
          equipped: currentPersona.equipped,
        },
        replyTo: activeQuote
          ? {
              _id: activeQuote.id,
              content: activeQuote.preview.text,
              isRecalled: false,
              isDeleted: false,
              senderName: activeQuote.senderName,
            }
          : null,
        metadata: {
          speakerMode: speakMode,
          clientMsgId,
          sendStatus: 'sending',
          ...(activeQuote
            ? {
                replyTo: {
                  id: activeQuote.id,
                  senderName: activeQuote.senderName,
                  previewText: activeQuote.preview.text,
                },
              }
            : {}),
        },
      };

      // 乐观更新：私聊点击发送立即上屏并清空输入框
      setMessages((prev) => [...prev, optimisticDm]);
      if (!overrideText) setInputValue('');
      setReplyTarget(null);
      setIsSending(true);
      try {
        const message = await friendApi.sendPrivateMessage({
          senderPersonaId: senderPid,
          receiverPersonaId: targetPersonaId,
          content,
          speakMode,
          replyToId: activeQuote?.id,
          metadata: {
            speakerMode: speakMode,
            clientMsgId,
            ...(activeQuote
              ? {
                  replyTo: {
                    id: activeQuote.id,
                    senderName: activeQuote.senderName,
                    previewText: activeQuote.preview.text,
                  },
                }
              : {}),
          },
        });
        setMessages((prev) =>
          reconcileIncomingMessage(prev, message, {
            getId: (m) => m._id,
            getClientId: (m) => getMessageClientMsgId(m),
            merge: (existing, incoming) => ({
              ...incoming,
              replyTo: incoming.replyTo || existing.replyTo || null,
            }),
          })
        );
        socketService.sendTyping(privateRoomId, {
          personaId: senderPid,
          personaName: currentPersona.displayName || currentPersona.name,
          isTyping: false,
        });
        void markDmConversationRead(privateRoomId, targetPersonaId);
      } catch (error: unknown) {
        setMessages((prev) =>
          removeOptimisticMessage(prev, tempMsgId, clientMsgId, {
            getId: (m) => m._id,
            getClientId: (m) => getMessageClientMsgId(m),
          })
        );
        if (!overrideText) setInputValue((prev) => prev || rawContent);
        toast.error(error instanceof Error ? error.message : '发送私聊消息失败');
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
      markDmConversationRead,
      persistAiMessage,
      privateRoomId,
      replyTarget,
      requestAiReply,
      speakMode,
      targetPersonaId,
      userId,
    ]
  );

  const handleSendImage = useCallback(
    async (file: File) => {
      if (!isFriend || isSending || isUploadingImage) return;
      if (!file.type.startsWith('image/')) {
        toast.error('请选择图片文件');
        return;
      }
      if (file.type === 'image/svg+xml') {
        toast.error('为保障安全，不支持发送 SVG 矢量图');
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        toast.error('单张图片不能超过 15MB');
        return;
      }

      setIsUploadingImage(true);
      const loadingToast = toast.loading('正在安全检测并处理图片...');
      try {
        const prep = await prepareAndModerateImage(file, {
          targetType: isAiChat ? 'ai_message' : 'private_message',
          folder: 'general',
          tags: ['private-chat-image'],
        });

        if (prep.storageMode === 'rejected' || !prep.displayUrl) {
          toast.error('该图片涉嫌严重违规，已被系统拦截并移除', { id: loadingToast });
          return;
        }

        const activeQuote = replyTarget;

        if (isAiChat && aiPersona) {
          const finalStatus = prep.status;
          const finalReason = prep.reason;
          const finalJson = JSON.stringify({
            type: 'image',
            imageUrl: prep.displayUrl,
            imagePublicId: prep.publicId || '',
            moderationStatus: finalStatus,
            storageMode: prep.storageMode,
            reason: finalReason,
            width: prep.width,
            height: prep.height,
          });
          const tempId = `user-img-${Date.now()}`;
          const userEntry: AiChatEntry = {
            id: tempId,
            role: 'user',
            content: finalJson,
            speakMode,
            moderationStatus: finalStatus,
            moderationReason: finalReason,
            metadata: {
              imageUrl: prep.displayUrl,
              imagePublicId: prep.publicId,
              storageMode: prep.storageMode,
              moderationStatus: finalStatus,
              reason: finalReason,
            },
            replyTo: activeQuote
              ? {
                  id: activeQuote.id,
                  senderName: activeQuote.senderName,
                  preview: activeQuote.preview,
                }
              : undefined,
            createdAt: new Date().toISOString(),
          };
          setAiMessages((prev) => [...prev, userEntry]);
          setReplyTarget(null);

          const saved = await persistAiMessage({
            role: 'user',
            content: finalJson,
            type: 'image',
            moderationStatus: finalStatus,
            metadata: userEntry.metadata || null,
          });
          const resolvedId = saved?.id || tempId;
          const finalizedEntry: AiChatEntry = saved
            ? { ...userEntry, id: saved.id, createdAt: saved.createdAt }
            : userEntry;
          if (saved) {
            setAiMessages((prev) =>
              prev.map((m) => (m.id === tempId || m.id === resolvedId ? finalizedEntry : m))
            );
          }

          if (finalStatus === 'warning') {
            toast.success('敏感图片已启用本地遮罩保护（未上传图床，AI 不可见）', {
              id: loadingToast,
            });
          } else {
            toast.success('图片已发送', { id: loadingToast });
          }

          const snapshotForAi = [...aiMessages, finalizedEntry];
          await requestAiReply(snapshotForAi, speakMode, undefined, activeQuote);
          return;
        }

        if (!currentPersona || !privateRoomId) return;
        const senderPid = String(currentPersona._id || currentPersona.id);
        const sent = await friendApi.sendPrivateMessage({
          senderPersonaId: senderPid,
          receiverPersonaId: targetPersonaId,
          content: '[图片]',
          speakMode,
          replyToId: activeQuote?.id,
          metadata: {
            speakerMode: speakMode,
            imageUrl: prep.displayUrl,
            imagePublicId: prep.publicId,
            imageWidth: prep.width,
            imageHeight: prep.height,
            moderationStatus: prep.status,
            storageMode: prep.storageMode,
            imageReason: prep.reason,
          },
        });
        const finalMsg: Message = {
          ...sent,
          type: 'image',
          moderationStatus: prep.status,
          moderationMeta: {
            ...(sent.moderationMeta || {}),
            reason: prep.reason,
            storageMode: prep.storageMode,
          },
        };
        setMessages((prev) =>
          prev.some((m) => m._id === finalMsg._id) ? prev : [...prev, finalMsg]
        );
        setReplyTarget(null);
        void markDmConversationRead(privateRoomId, targetPersonaId);

        if (prep.status === 'warning') {
          toast.success('敏感图片已启用本地加密遮罩（未上传图床）', { id: loadingToast });
        } else {
          toast.success('图片已发送', { id: loadingToast });
        }
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : '图片处理失败，请重试', { id: loadingToast });
      } finally {
        setIsUploadingImage(false);
      }
    },
    [
      aiMessages,
      aiPersona,
      currentPersona,
      isAiChat,
      isFriend,
      isSending,
      isUploadingImage,
      markDmConversationRead,
      persistAiMessage,
      privateRoomId,
      replyTarget,
      requestAiReply,
      speakMode,
      targetPersonaId,
    ]
  );

  useEffect(() => {
    if (!isOpen || isAiChat) return;
    const timer = setInterval(() => {
      setNowTs(Date.now());
    }, 30000);
    return () => clearInterval(timer);
  }, [isOpen, isAiChat]);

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
    setReplyTarget(null);
    setAiError(null);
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

  const handleSendCodeBundle = async (files: CodeBundleFile[], scan: SecurityScanResult) => {
    if (!scan.safe) {
      toast.error('检测到高危代码模式，已阻止发送');
      throw new Error('代码安全扫描未通过');
    }
    await sendMessage(serializeCodeBundle(files, scan));
    toast.success(`已发送 ${files.length} 个代码文件`);
  };

  const handleSendRequest = async () => {
    if (relActionLoading) return;
    setRelActionLoading(true);
    try {
      const fromPersona =
        approvedMyPersonas.find((p) => p._id === selectedFromPersonaId) || currentPersona;
      const name = fromPersona?.displayName || fromPersona?.name || '旅人';
      const defaultMsg = `你好，我是 ${name}，想和你成为好友`;
      const ok = await sendRequest(
        targetPersonaId,
        customRequestMsg.trim() || defaultMsg,
        selectedFromPersonaId || undefined
      );
      if (ok) {
        setCustomRequestMsg('');
        setRelVersion((v) => v + 1);
      }
    } finally {
      setRelActionLoading(false);
    }
  };

  const handleAcceptIncoming = async () => {
    if (!relationship.incomingRequestId || relActionLoading) return;
    setRelActionLoading(true);
    try {
      const ok = await acceptRequest(relationship.incomingRequestId);
      if (ok) {
        const matchedPersona = (myPersonas || []).find(
          (p) => p._id === relationship.matchedMyPersonaId
        );
        if (matchedPersona && (!currentPersona || currentPersona._id !== matchedPersona._id)) {
          await switchPersona(matchedPersona);
        }
        setRelVersion((v) => v + 1);
      }
    } finally {
      setRelActionLoading(false);
    }
  };

  const handleCancelOutgoing = async () => {
    if (!relationship.outgoingRequestId || relActionLoading) return;
    setRelActionLoading(true);
    try {
      const ok = await cancelRequest(relationship.outgoingRequestId);
      if (ok) setRelVersion((v) => v + 1);
    } finally {
      setRelActionLoading(false);
    }
  };

  const handleSwitchMatchedPersona = async () => {
    if (!relationship.matchedMyPersonaId || relActionLoading) return;
    const matched = (myPersonas || []).find(
      (p) => String(p._id) === String(relationship.matchedMyPersonaId)
    );
    if (!matched) {
      toast.error('未找到对应角色卡，请刷新后重试');
      return;
    }
    setRelActionLoading(true);
    try {
      const ok = await switchPersona(matched);
      if (ok) {
        toast.success(`已切换至 ${matched.displayName || matched.name}`);
        setRelVersion((v) => v + 1);
      }
    } finally {
      setRelActionLoading(false);
    }
  };

  const handleUnfriend = async () => {
    if (relActionLoading) return;
    setRelActionLoading(true);
    try {
      const myPid = currentPersona?._id || currentPersona?.id;
      const ok = await removeFriend(targetPersonaId, myPid);
      if (ok) {
        setShowUnfriendConfirm(false);
        setMessages([]);
        setIsFriend(false);
        setRelVersion((v) => v + 1);
      }
    } finally {
      setRelActionLoading(false);
    }
  };

  const handleRecallHumanMessage = async (msg: Message) => {
    try {
      await friendApi.recallPrivateMessage(msg._id);
      setMessages((prev) =>
        prev.map((m) => (m._id === msg._id ? { ...m, isRecalled: true, content: '消息已撤回' } : m))
      );
      toast.success('消息已撤回');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '撤回失败');
    }
  };

  const handleDeleteHumanMessage = async (msg: Message) => {
    try {
      await friendApi.deletePrivateMessage(msg._id);
      setMessages((prev) => prev.filter((m) => m._id !== msg._id));
      toast.success('消息已删除');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleOpenTargetProfile = () => {
    if (!targetPersonaId) return;
    if (!embedded) onClose();
    navigate(`/persona/${targetPersonaId}`);
  };

  const mentionCandidates = useMemo<MentionPersonaCandidate[]>(() => {
    const list: MentionPersonaCandidate[] = [];
    const seen = new Set<string>();
    const pushCandidate = (candidate: MentionPersonaCandidate) => {
      const key = `${candidate.personaId || ''}|${candidate.linkedPersonaId || ''}|${
        candidate.displayName || candidate.name || ''
      }`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push(candidate);
    };

    if (currentPersona?._id) {
      const isAi = currentPersona.category === 'ai';
      pushCandidate({
        personaId: currentPersona._id,
        linkedPersonaId: isAi && isValidPersonaUuid(currentPersona._id) ? currentPersona._id : null,
        userId: currentPersona.userId,
        name: formatPersonaNameWithNumber(currentPersona),
        displayName: currentPersona.displayName || currentPersona.name,
        isAi,
        category: currentPersona.category,
        roleMode: currentPersona.roleMode,
        aiOrigin: currentPersona.aiOrigin ?? null,
        instanceNumber: currentPersona.instanceNumber ?? currentPersona.sameNameNumber ?? null,
      });
    }

    for (const p of myPersonas || []) {
      if (!p?._id) continue;
      const isAi = p.category === 'ai';
      pushCandidate({
        personaId: p._id,
        linkedPersonaId: isAi && isValidPersonaUuid(p._id) ? p._id : null,
        userId: p.userId,
        name: formatPersonaNameWithNumber(p),
        displayName: p.displayName || p.name,
        isAi,
        category: p.category,
        roleMode: p.roleMode,
        aiOrigin: p.aiOrigin ?? null,
        instanceNumber: p.instanceNumber ?? p.sameNameNumber ?? null,
      });
    }

    if (targetMeta) {
      const isTargetAi = targetMeta.category === 'ai';
      const resolvedAiProfileId =
        aiPersona?.linkedPersonaId && isValidPersonaUuid(aiPersona.linkedPersonaId)
          ? aiPersona.linkedPersonaId
          : targetMeta.id !== targetMeta.linkedAiPersonaId && isValidPersonaUuid(targetMeta.id)
          ? targetMeta.id
          : null;
      pushCandidate({
        personaId: targetMeta.id,
        linkedPersonaId: isTargetAi ? resolvedAiProfileId : null,
        userId: targetMeta.userId,
        name: formatPersonaNameWithNumber({
          name: targetMeta.name,
          category: targetMeta.category,
          roleMode: targetMeta.roleMode,
          aiOrigin: targetMeta.aiOrigin,
          isAi: isTargetAi,
          instanceNumber: targetMeta.instanceNumber,
          sameNameNumber: targetMeta.sameNameNumber,
        }),
        displayName: targetMeta.name,
        isAi: isTargetAi,
        category: targetMeta.category,
        roleMode: targetMeta.roleMode,
        aiOrigin: targetMeta.aiOrigin ?? null,
        instanceNumber: targetMeta.instanceNumber ?? targetMeta.sameNameNumber ?? null,
      });
    } else if (aiPersona) {
      pushCandidate({
        personaId: aiPersona._id,
        linkedPersonaId: aiPersona.linkedPersonaId || null,
        name: formatPersonaNameWithNumber({
          name: aiPersona.name,
          category: 'ai',
          aiOrigin: aiPersona.aiOrigin,
          isAi: true,
          instanceNumber: aiPersona.instanceNumber,
        }),
        displayName: aiPersona.name,
        isAi: true,
        category: 'ai',
        aiOrigin: aiPersona.aiOrigin ?? null,
        instanceNumber: aiPersona.instanceNumber ?? null,
      });
    }

    for (const m of messages) {
      const p = typeof m.personaId === 'object' && m.personaId ? m.personaId : null;
      if (!p?._id) continue;
      const isAi = Boolean(p.isAi || p.category === 'ai' || m.aiPersonaId || m.metadata?.isAiReply);
      pushCandidate({
        personaId: p._id,
        linkedPersonaId: isAi
          ? typeof m.metadata?.linkedPersonaId === 'string' && isValidPersonaUuid(m.metadata.linkedPersonaId)
            ? m.metadata.linkedPersonaId
            : m.aiPersonaId && p._id !== m.aiPersonaId && isValidPersonaUuid(p._id)
            ? p._id
            : null
          : null,
        name: formatPersonaNameWithNumber({
          name: p.name,
          displayName: p.displayName,
          category: isAi ? 'ai' : p.category,
          roleMode: p.roleMode,
          aiOrigin: p.aiOrigin,
          isAi,
          instanceNumber: p.instanceNumber,
          sameNameNumber: p.sameNameNumber,
        }),
        displayName: p.displayName || p.name,
        isAi,
        category: isAi ? 'ai' : p.category,
        roleMode: p.roleMode,
        aiOrigin: p.aiOrigin ?? null,
        instanceNumber: p.instanceNumber ?? p.sameNameNumber ?? null,
      });
    }

    return list;
  }, [currentPersona, myPersonas, targetMeta, aiPersona, messages]);

  const handleMentionClick = useCallback(
    (seg: Extract<MentionSegment, { type: 'mention' }>) => {
      if (!seg.targetPersonaId) return;
      if (!embedded) onClose();
      navigate(`/persona/${encodeURIComponent(seg.targetPersonaId)}`);
    },
    [embedded, navigate, onClose]
  );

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
    const matchedPersonaObj = relationship.matchedMyPersonaId
      ? (myPersonas || []).find(
          (p) => String(p._id) === String(relationship.matchedMyPersonaId)
        )
      : null;
    const matchedPersonaName =
      matchedPersonaObj?.displayName || matchedPersonaObj?.name || '已绑定的角色卡';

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
          <AvatarFrame
            avatarUrl={displayTargetAvatar}
            frameName={targetMeta?.avatarFrame || null}
            size="sm"
            className="sm:hidden shrink-0"
          />
          <AvatarFrame
            avatarUrl={displayTargetAvatar}
            frameName={targetMeta?.avatarFrame || null}
            size="md"
            className="hidden sm:block shrink-0"
          />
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
            <p className="text-xs text-slate-400 truncate">
              {relationship.status === 'self'
                ? '这是你自己的角色卡'
                : relationship.status === 'friend'
                ? `已与你的角色「${matchedPersonaName}」成为好友`
                : relationship.status === 'received'
                ? '对方已向你发送好友申请'
                : relationship.status === 'sent'
                ? '好友申请已发送 · 等待确认'
                : '尚未成为好友'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenTargetProfile}
            className="min-w-[38px] min-h-[38px] px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 text-slate-600 dark:text-slate-300 text-xs font-medium inline-flex items-center gap-1 shrink-0"
            title="查看角色主页"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">主页</span>
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-6 sm:p-8 text-center flex flex-col items-center justify-center">
          <div className="w-16 h-16 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200/70 dark:border-sky-800/40 flex items-center justify-center mb-4">
            <Lock className="w-8 h-8 text-sky-500" />
          </div>

          {relationship.status === 'self' ? (
            <div className="max-w-sm space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                「{displayTargetName}」属于你当前账号下的真人角色卡，不能与自己账号下的真人角色建立好友私聊。
              </p>
              <button
                type="button"
                onClick={handleOpenTargetProfile}
                className="min-h-[44px] px-6 py-2.5 bg-gradient-to-r from-sky-500 to-cyan-500 text-white font-semibold text-sm rounded-xl hover:shadow-lg transition-all inline-flex items-center justify-center gap-2"
              >
                前往角色主页
              </button>
            </div>
          ) : relationship.status === 'friend' && relationship.matchedMyPersonaId ? (
            <div className="max-w-sm space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                你账号下的角色 <span className="font-semibold text-sky-600 dark:text-sky-400">「{matchedPersonaName}」</span> 已与 {displayTargetName} 互为好友，一键切换即可开始私聊。
              </p>
              <button
                type="button"
                disabled={relActionLoading}
                onClick={() => void handleSwitchMatchedPersona()}
                className="min-h-[44px] px-6 py-2.5 bg-gradient-to-r from-sky-500 to-cyan-500 text-white font-semibold text-sm rounded-xl hover:shadow-lg transition-all inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${relActionLoading ? 'animate-spin' : ''}`} />
                <span>切换至「{matchedPersonaName}」并进入私聊</span>
              </button>
            </div>
          ) : relationship.status === 'received' ? (
            <div className="max-w-sm space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {displayTargetName} 已向你的角色 <span className="font-semibold text-sky-600 dark:text-sky-400">「{matchedPersonaName}」</span> 发送了好友申请。
              </p>
              <button
                type="button"
                disabled={relActionLoading}
                onClick={() => void handleAcceptIncoming()}
                className="min-h-[44px] px-6 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-semibold text-sm rounded-xl hover:shadow-lg transition-all inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Check className="w-4 h-4" />
                <span>同意申请并立即私聊</span>
              </button>
            </div>
          ) : relationship.status === 'sent' ? (
            <div className="max-w-sm space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                已使用角色 <span className="font-semibold text-sky-600 dark:text-sky-400">「{matchedPersonaName}」</span> 向 {displayTargetName} 发送好友申请，正在等待对方确认。
              </p>
              <button
                type="button"
                disabled={relActionLoading}
                onClick={() => void handleCancelOutgoing()}
                className="min-h-[42px] px-5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-slate-600 dark:text-slate-300 hover:text-rose-600 font-semibold text-sm rounded-xl border border-slate-200 dark:border-slate-700 transition-all inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Undo2 className="w-4 h-4" />
                <span>撤回好友申请</span>
              </button>
            </div>
          ) : approvedMyPersonas.length === 0 ? (
            <div className="max-w-sm space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                你目前还没有已通过审核的可用角色卡。真人好友私聊需使用已过审角色发起申请。
              </p>
              <button
                type="button"
                onClick={() => {
                  if (!embedded) onClose();
                  navigate('/persona');
                }}
                className="min-h-[44px] px-6 py-2.5 bg-gradient-to-r from-sky-500 to-cyan-500 text-white font-semibold text-sm rounded-xl hover:shadow-lg transition-all inline-flex items-center justify-center gap-2"
              >
                前往角色阁创建或领用角色
              </button>
            </div>
          ) : (
            <div className="w-full max-w-sm space-y-3 text-left">
              <p className="text-sm text-slate-500 dark:text-slate-400 text-center mb-2">
                需要先添加 <span className="font-semibold text-slate-700 dark:text-slate-200">{displayTargetName}</span> 为好友才能开始私聊
              </p>
              {approvedMyPersonas.length > 1 && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    选择发起申请的角色卡
                  </label>
                  <select
                    value={selectedFromPersonaId}
                    onChange={(e) => setSelectedFromPersonaId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    {approvedMyPersonas.map((p) => (
                      <option key={p._id} value={p._id}>
                        {formatPersonaNameWithNumber(p)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  申请附言（可选）
                </label>
                <input
                  type="text"
                  value={customRequestMsg}
                  onChange={(e) => setCustomRequestMsg(e.target.value)}
                  maxLength={80}
                  placeholder="打个招呼吧..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
              <button
                type="button"
                disabled={relActionLoading}
                onClick={() => void handleSendRequest()}
                className="w-full min-h-[44px] px-6 py-2.5 bg-gradient-to-r from-sky-500 to-cyan-500 text-white font-semibold text-sm rounded-xl hover:shadow-lg transition-all inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <UserPlus className="w-4 h-4" />
                <span>{relActionLoading ? '发送中...' : '发送好友申请'}</span>
              </button>
            </div>
          )}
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
        {!miniMode && (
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
        )}

        <button
          type="button"
          onClick={handleOpenTargetProfile}
          className="flex items-center gap-2 sm:gap-2.5 flex-1 min-w-0 text-left hover:opacity-90 transition"
          title="查看角色主页"
        >
          <AvatarFrame
            avatarUrl={displayTargetAvatar}
            frameName={targetMeta?.avatarFrame || null}
            size="sm"
            className="sm:hidden shrink-0"
          />
          <AvatarFrame
            avatarUrl={displayTargetAvatar}
            frameName={targetMeta?.avatarFrame || null}
            size="md"
            className="hidden sm:block shrink-0"
          />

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
                : '角色好友 · 专属私聊频道'}
            </p>
          </div>
        </button>

        {/* 右侧操作按钮组：桌面全展开，窄屏仅保留独立点歌按钮与紧凑“更多”菜单，严禁挤压或遮挡角色徽章 */}
        <div className="flex items-center gap-1.5 shrink-0 ml-1">
          {miniMode && (
            <button
              type="button"
              onClick={async () => {
                const fullRoute = `/private-chat/${targetPersonaId}`;
                const opened = await nativeChatReplyBridge.openFullChatFromBubble(fullRoute);
                if (!opened) {
                  navigate(fullRoute, { replace: true });
                }
              }}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-sky-600 dark:text-sky-400 bg-sky-50/70 dark:bg-sky-950/30 hover:bg-sky-100 dark:hover:bg-slate-800 transition shrink-0"
              title="展开到完整私聊"
              aria-label="展开到完整私聊"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          )}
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
            {!isAiChat && !relationship.isAiAuto && (
              <button
                type="button"
                onClick={() => setShowUnfriendConfirm(true)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
                title="解除好友关系"
              >
                <UserMinus className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* 手机端紧凑入口：收纳更多操作到独立菜单 */}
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
                    handleOpenTargetProfile();
                  }}
                  className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <ExternalLink className="w-4 h-4 text-sky-500 shrink-0" />
                  <span>查看角色主页</span>
                </button>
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
                {isAiChat ? (
                  <>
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
                  </>
                ) : (
                  !relationship.isAiAuto && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowMobileActions(false);
                        setShowUnfriendConfirm(true);
                      }}
                      className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2.5"
                    >
                      <UserMinus className="w-4 h-4 shrink-0" />
                      <span>解除好友关系</span>
                    </button>
                  )
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {showUnfriendConfirm && (
        <div className="px-3.5 py-2.5 bg-rose-50/90 dark:bg-rose-950/40 border-b border-rose-200/80 dark:border-rose-800/50 flex items-center justify-between gap-2 text-xs shrink-0">
          <span className="text-rose-700 dark:text-rose-300 font-medium">
            确认解除与「{displayTargetName}」的好友关系？
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowUnfriendConfirm(false)}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
            >
              取消
            </button>
            <button
              type="button"
              disabled={relActionLoading}
              onClick={() => void handleUnfriend()}
              className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-600 text-white font-semibold disabled:opacity-60"
            >
              确认解除
            </button>
          </div>
        </div>
      )}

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
      <div className="flex-1 min-h-0 relative flex flex-col overflow-hidden">
        <div
          ref={handlePrivateScrollContainerRef}
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain touch-pan-y px-3 sm:px-4 py-3.5 bg-gradient-to-b from-slate-50/80 to-white dark:from-slate-950 dark:to-slate-900"
        >
          <div ref={handlePrivateScrollContentRef} className="space-y-3">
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
              {filteredAiMessages.map((msg) => (
                <div key={msg.id} data-message-id={msg.id}>
                <PrivateAiBubble
                  msg={msg}
                  roomKey={privateRoomId || targetPersonaId}
                  displayTargetName={displayTargetName}
                  mentionCandidates={mentionCandidates}
                  onMentionClick={handleMentionClick}
                  onOpenLightbox={(url, alt) =>
                    setLightboxState({ isOpen: true, url, alt })
                  }
                  onReply={(entry) => {
                    const senderName =
                      entry.role === 'user'
                        ? currentPersona?.displayName || currentPersona?.name || '我'
                        : displayTargetName;
                    setReplyTarget({
                      id: entry.id,
                      senderName,
                      preview: parseReplyPreview({
                        content: entry.content,
                        moderationStatus: entry.moderationStatus,
                        metadata: entry.metadata,
                      }),
                      rawCandidate: {
                        id: entry.id,
                        content: entry.content,
                        moderationStatus: entry.moderationStatus,
                        moderationMeta: entry.moderationReason
                          ? { reason: entry.moderationReason }
                          : undefined,
                        metadata: entry.metadata,
                      },
                    });
                    inputRef.current?.focus();
                  }}
                />
                </div>
              ))}
              {isSending && (
                <div className="flex justify-start">
                  <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl rounded-bl-sm px-4 py-2.5 text-xs text-sky-600 dark:text-sky-400 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-sky-500 animate-pulse shrink-0" />
                    <span>{displayTargetName} 正在思考回应...</span>
                  </div>
                </div>
              )}
              {aiError && !isSending && (
                <div className="flex justify-start">
                  <div className="max-w-[88%] sm:max-w-[78%] rounded-2xl rounded-bl-sm px-3.5 py-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2.5 flex-wrap">
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    <span className="flex-1 min-w-0 break-words">{aiError.message}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const errCtx = aiError;
                        void requestAiReply(
                          errCtx.retrySnapshot,
                          errCtx.mode,
                          errCtx.suffix,
                          errCtx.replySnapshot
                        );
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-600 text-white font-semibold shrink-0 transition"
                    >
                      重试
                    </button>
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
              const myPersonaId = currentPersona?._id || currentPersona?.id;
              const isSelf = isGroupChatMessageSelf({
                rawMsg: msg as unknown as Record<string, unknown>,
                currentUserId: userId || null,
                selectedPersonaId: myPersonaId ? String(myPersonaId) : null,
                myPersonaIds: myPersonaIdSet,
              });
              const canRecall =
                isSelf &&
                !msg.isRecalled &&
                nowTs - new Date(msg.createdAt).getTime() <= 5 * 60 * 1000;

              return (
                <div key={getStableMessageRenderKey(msg)} data-message-id={msg._id}>
                <PrivateHumanBubble
                  msg={msg}
                  isSelf={isSelf}
                  displayTargetName={displayTargetName}
                  canRecall={canRecall}
                  mentionCandidates={mentionCandidates}
                  onMentionClick={handleMentionClick}
                  onOpenLightbox={(url, alt) =>
                    setLightboxState({ isOpen: true, url, alt })
                  }
                  onReply={(targetMsg) => {
                    const senderName = isSelf
                      ? currentPersona?.displayName || currentPersona?.name || '我'
                      : displayTargetName;
                    setReplyTarget({
                      id: targetMsg._id,
                      senderName,
                      preview: parseReplyPreview({
                        content: targetMsg.content,
                        type: targetMsg.type,
                        moderationStatus: targetMsg.moderationStatus,
                        metadata: targetMsg.metadata,
                        isRecalled: targetMsg.isRecalled,
                        isAudio: targetMsg.isAudio,
                        isEmoji: targetMsg.isEmoji,
                        emojiUrl: targetMsg.emojiUrl,
                      }),
                      rawCandidate: {
                        id: targetMsg._id,
                        content: targetMsg.content,
                        type: targetMsg.type,
                        isRecalled: targetMsg.isRecalled,
                        moderationStatus: targetMsg.moderationStatus,
                        moderationMeta: targetMsg.moderationMeta,
                        metadata: targetMsg.metadata,
                      },
                    });
                    inputRef.current?.focus();
                  }}
                  onRecall={(m) => void handleRecallHumanMessage(m)}
                  onDelete={(m) => void handleDeleteHumanMessage(m)}
                />
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </>
        )}
          </div>
        </div>

        {showPrivateScrollBottomBtn && (
          <button
            type="button"
            data-testid="private-scroll-to-bottom-btn"
            onClick={() => scrollPrivateToBottom('smooth')}
            className="absolute bottom-3 right-3 z-20 p-2.5 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-full shadow-lg border border-slate-200/80 dark:border-slate-700 transition-all transform hover:scale-110 active:scale-90 flex items-center justify-center select-none"
            title="回到最底部"
            aria-label="回到最底部"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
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

      {/* 引用回复预览条 */}
      {replyTarget && (
        <div className="px-3 sm:px-4 py-2 bg-sky-50/90 dark:bg-sky-950/35 border-t border-sky-200/70 dark:border-sky-800/60 flex items-center gap-2.5 shrink-0 min-w-0">
          <CornerUpLeft className="w-4 h-4 text-sky-500 shrink-0" />
          {replyTarget.preview.thumbUrl && (
            <img
              src={replyTarget.preview.thumbUrl}
              alt={replyTarget.preview.badge || '引用'}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover shrink-0 border border-sky-200 dark:border-sky-800"
            />
          )}
          <div className="flex-1 min-w-0">
            <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 truncate">
              回复 {replyTarget.senderName}
              {replyTarget.preview.badge ? ` · ${replyTarget.preview.badge}` : ''}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
              {replyTarget.preview.text}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReplyTarget(null)}
            aria-label="取消引用回复"
            className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-white/70 dark:hover:bg-slate-800/70 transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 底部输入栏（含「角色说 / 本人说」切换、图片上传、音乐分享） */}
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
              ? t('chat.speakAsSelfStatus', { name: resolveSelfSpeakerHintName(currentPersona) })
              : t('chat.speakAsPersonaStatus', { name: currentPersona?.displayName || currentPersona?.name || t('nav.persona') })}
          </span>
        </div>

        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void handleSendImage(file);
          }}
        />

        <div className="flex items-end gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            disabled={isSending || isUploadingImage}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-emerald-600 dark:text-emerald-400 border border-slate-200/70 dark:border-slate-700 transition shrink-0 disabled:opacity-50"
            title="发送图片（支持 AI 看图分析与安全检测）"
            aria-label="发送图片"
          >
            {isUploadingImage ? (
              <div className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            ) : (
              <ImageIcon className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowShareModal(true)}
            disabled={isSending || isUploadingImage}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-sky-600 dark:text-sky-400 border border-slate-200/70 dark:border-slate-700 transition shrink-0 disabled:opacity-50"
            title="分享音乐或链接"
            aria-label="分享音乐或链接"
          >
            <Music2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowCodeUpload(true)}
            disabled={isSending || isUploadingImage}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 text-indigo-600 dark:text-indigo-400 border border-slate-200/70 dark:border-slate-700 transition shrink-0 disabled:opacity-50"
            title="上传代码文件（HTML/CSS/JS 沙箱预览）"
            aria-label="上传代码文件"
          >
            <Code2 className="w-4 h-4" />
          </button>
          <textarea
            ref={inputRef}
            rows={1}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              speakMode === 'self'
                ? t('chat.placeholderSelf', { name: displayTargetName })
                : t('chat.placeholderPersona', { name: displayTargetName })
            }
            className="flex-1 min-w-0 min-h-[44px] max-h-28 px-4 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none text-base sm:text-sm resize-none leading-snug"
            maxLength={2000}
            enterKeyHint="send"
          />
          <button
            type="button"
            onClick={() => void sendMessage()}
            disabled={!inputValue.trim() || isSending || isUploadingImage}
            className={`min-w-[44px] min-h-[44px] p-2.5 rounded-full transition-all flex items-center justify-center shrink-0 ${
              inputValue.trim() && !isSending && !isUploadingImage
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

      <CodeUploadModal
        isOpen={showCodeUpload}
        onClose={() => setShowCodeUpload(false)}
        onSend={handleSendCodeBundle}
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

      <ImageLightbox
        isOpen={lightboxState.isOpen}
        images={
          lightboxState.url
            ? [{ url: lightboxState.url, alt: lightboxState.alt }]
            : []
        }
        initialIndex={0}
        onClose={() => setLightboxState({ isOpen: false, url: '', alt: '' })}
      />
    </ChatOriginProvider>
  );
};

export default PrivateChat;