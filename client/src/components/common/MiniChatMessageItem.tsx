// client/src/components/common/MiniChatMessageItem.tsx
// 迷你聊天悬浮窗单条消息渲染器：全量复用主聊天室卡片与拍一拍/动作/系统提示样式，绝不暴露 JSON 原文

import React, { useMemo, useState } from 'react';
import { CornerUpLeft } from 'lucide-react';
import { EmojiMessage } from '../emoji/EmojiMessage';
import { GiftMessage } from '../gift/GiftMessage';
import { RedPacketMessage } from '../redpacket/RedPacketMessage';
import CodeBundleCard from '../chat/CodeBundleCard';
import LinkPreviewContainer from '../chat/LinkPreviewContainer';
import TranslatableMessage from '../chat/TranslatableMessage';
import SafeImage from './SafeImage';
import { parseCodeBundleContent } from '../../utils/codeSandboxHelpers';
import { extractUrls } from '../../utils/linkParser';
import { parseReplyPreview, type ReplyPreviewInput } from '../../utils/replyPreview';
import { applyRoomWordFilter } from '../../utils/bannedWordFilter';
import { isMessageSending } from '../../utils/optimisticMessageHelpers';
import { Loader2 } from 'lucide-react';
import {
  classifyMiniMessageKind,
  formatMiniRelativeTime,
} from '../../utils/miniChatHelpers';
import type { MediaModerationStatus } from '../../services/moderationService';
import type { MentionPersonaCandidate, MentionSegment } from '../../utils/mentionHelper';

export interface MiniThreadMessage {
  id: string;
  content: string;
  type?: string;
  userId?: string;
  senderName: string;
  senderAvatar?: string;
  isSelf: boolean;
  isPat?: boolean;
  patData?: Record<string, unknown> | null;
  isAction?: boolean;
  isRecalled?: boolean;
  isEmoji?: boolean;
  emojiUrl?: string;
  isAudio?: boolean;
  audioUrl?: string;
  audioDuration?: number;
  replyTo?: (ReplyPreviewInput & { _id?: string; senderName?: string }) | null;
  moderationStatus?: MediaModerationStatus;
  moderationMeta?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  mentions?: unknown[];
  aiPersonaId?: string | null;
  createdAt: string;
  // 供「灵感回复」上下文复用（buildSpeakerAwareSuggestContext）与 @提及 解析
  speakMode?: 'character' | 'self';
  personaIdObj?: {
    _id?: string;
    name?: string;
    displayName?: string;
    personality?: string;
    speakingTone?: string;
    category?: string;
    roleMode?: string;
    aiOrigin?: string | null;
    instanceNumber?: number | null;
    sameNameNumber?: number | null;
    isAi?: boolean;
    linkedPersonaId?: string | null;
  } | null;
}

interface MiniChatMessageItemProps {
  msg: MiniThreadMessage;
  isRoom: boolean;
  roomKey: string;
  roomBannedWords?: string[];
  roomAllowSensitiveImages?: boolean;
  mentionCandidates?: MentionPersonaCandidate[];
  onMentionClick?: (segment: Extract<MentionSegment, { type: 'mention' }>) => void;
  onOpenImageLightbox: (url: string, alt?: string) => void;
  onExpandToFullChat: () => void;
}

export const MiniChatMessageItem: React.FC<MiniChatMessageItemProps> = ({
  msg,
  isRoom,
  roomKey,
  roomBannedWords,
  roomAllowSensitiveImages = false,
  mentionCandidates,
  onMentionClick,
  onOpenImageLightbox,
  onExpandToFullChat,
}) => {
  const [renderNow] = useState(() => Date.now());
  const kind = useMemo(
    () =>
      classifyMiniMessageKind({
        content: msg.content,
        type: msg.type,
        userId: msg.userId,
        isRecalled: msg.isRecalled,
        isPat: msg.isPat,
        isAction: msg.isAction,
        isEmoji: msg.isEmoji,
        emojiUrl: msg.emojiUrl,
        isAudio: msg.isAudio,
        audioUrl: msg.audioUrl,
        metadata: msg.metadata,
      }),
    [msg]
  );

  const maskedContent = useMemo(
    () => applyRoomWordFilter(msg.content || '', roomBannedWords),
    [msg.content, roomBannedWords]
  );

  const codeBundle = useMemo(() => {
    if (kind !== 'code_bundle') return null;
    return parseCodeBundleContent(msg.content);
  }, [kind, msg.content]);

  const replyPreview = useMemo(() => {
    if (msg.replyTo) {
      return parseReplyPreview(msg.replyTo);
    }
    const rawMetaReply = msg.metadata?.replyTo;
    if (rawMetaReply && typeof rawMetaReply === 'object') {
      const rec = rawMetaReply as Record<string, unknown>;
      return parseReplyPreview({
        content: typeof rec.content === 'string' ? rec.content : '',
        type: typeof rec.type === 'string' ? rec.type : undefined,
        isRecalled: Boolean(rec.isRecalled),
        isDeleted: Boolean(rec.isDeleted),
        isAudio: Boolean(rec.isAudio),
        isEmoji: Boolean(rec.isEmoji),
        emojiUrl: typeof rec.emojiUrl === 'string' ? rec.emojiUrl : undefined,
        metadata: rec.metadata && typeof rec.metadata === 'object' ? (rec.metadata as Record<string, unknown>) : undefined,
      });
    }
    return null;
  }, [msg.metadata, msg.replyTo]);

  const replySenderName = useMemo(() => {
    if (msg.replyTo?.senderName) return msg.replyTo.senderName;
    const rawMetaReply = msg.metadata?.replyTo;
    if (rawMetaReply && typeof rawMetaReply === 'object') {
      const rec = rawMetaReply as Record<string, unknown>;
      if (typeof rec.senderName === 'string' && rec.senderName.trim()) {
        return rec.senderName.trim();
      }
    }
    return '';
  }, [msg.metadata, msg.replyTo]);

  const urls = useMemo(() => {
    if (kind !== 'text') return [];
    return extractUrls(maskedContent);
  }, [kind, maskedContent]);

  const parsedGift = useMemo(() => {
    if (kind !== 'gift') return null;
    try {
      return JSON.parse(msg.content) as {
        fromPersonaName?: string;
        fromPersonaAvatar?: string;
        itemName?: string;
        itemImage?: string;
        guardValue?: number;
        message?: string;
      };
    } catch {
      return null;
    }
  }, [kind, msg.content]);

  const parsedRedPacket = useMemo(() => {
    if (kind !== 'redpacket') return null;
    try {
      return JSON.parse(msg.content) as {
        redPacketId?: string;
        senderName?: string;
        senderAvatar?: string;
        redPacketType?: string;
        type?: string;
        totalAmount?: number;
        count?: number;
        remainingCount?: number;
        message?: string;
        targetPersonaName?: string;
        expiresAt?: string;
        status?: string;
        hasClaimed?: boolean;
      };
    } catch {
      return null;
    }
  }, [kind, msg.content]);

  // 1. 撤回消息（居中灰字提示）
  if (kind === 'recalled') {
    return (
      <div className="flex justify-center my-1 px-2" data-mini-msg-kind="recalled">
        <span className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-200/70 dark:bg-slate-800 px-3 py-1 rounded-full italic text-center break-words">
          {maskedContent || '撤回了一条消息'}
        </span>
      </div>
    );
  }

  // 2. 系统通知 / 安全提示
  if (kind === 'system') {
    const isSafetyNotice = msg.metadata?.systemKind === 'persona_deleted_cleanup';
    return (
      <div className="flex justify-center my-1.5 px-2" data-mini-msg-kind="system">
        {isSafetyNotice ? (
          <div className="max-w-full text-center text-[11px] leading-relaxed text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/45 border border-amber-200/90 dark:border-amber-800/60 px-3 py-2 rounded-xl break-words">
            <span className="font-semibold mr-1">安全提示：</span>
            <span>{maskedContent}</span>
          </div>
        ) : (
          <span className="max-w-full text-center text-[11px] text-slate-500 dark:text-slate-400 bg-slate-200/70 dark:bg-slate-800 px-3 py-1 rounded-full break-words">
            {maskedContent}
          </span>
        )}
      </div>
    );
  }

  // 3. 拍一拍（独立专属提示样式，对齐主聊天室 MessageList.tsx:576-594，绝不混入普通气泡）
  if (kind === 'pat') {
    const patIcon =
      typeof msg.patData?.icon === 'string' && msg.patData.icon ? msg.patData.icon : '✨';
    return (
      <div className="flex justify-center my-1.5 px-2" data-mini-msg-kind="pat">
        <span className="max-w-full text-center text-[11px] text-purple-700 dark:text-purple-300 bg-purple-50/95 dark:bg-purple-900/35 border border-purple-200/70 dark:border-purple-700/40 px-3 py-1 rounded-full shadow-sm break-words">
          <span className="mr-1" aria-hidden="true">
            {patIcon}
          </span>
          <span>{maskedContent}</span>
        </span>
      </div>
    );
  }

  // 4. 动作对戏消息（居中斜体提示）
  if (kind === 'action') {
    return (
      <div className="flex justify-center my-1 px-2" data-mini-msg-kind="action">
        <span className="max-w-full text-center text-[11px] text-purple-600 dark:text-purple-300 bg-purple-50 dark:bg-purple-900/30 px-3 py-1 rounded-full break-words">
          * {msg.senderName} {maskedContent} *
        </span>
      </div>
    );
  }

  // 5. 礼物卡片
  if (kind === 'gift' && parsedGift) {
    return (
      <div
        className={`flex flex-col ${msg.isSelf ? 'items-end' : 'items-start'}`}
        data-mini-msg-kind="gift"
      >
        <div className="max-w-[270px] overflow-hidden rounded-2xl">
          <GiftMessage
            fromPersonaName={parsedGift.fromPersonaName || msg.senderName}
            fromPersonaAvatar={parsedGift.fromPersonaAvatar || msg.senderAvatar}
            itemName={parsedGift.itemName || '礼物'}
            itemImage={parsedGift.itemImage || ''}
            guardValue={Number(parsedGift.guardValue || 0)}
            message={parsedGift.message}
            timestamp={msg.createdAt}
          />
        </div>
        <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 px-1 tabular-nums">
          {formatMiniRelativeTime(msg.createdAt)}
        </span>
      </div>
    );
  }

  // 6. 红包卡片（点击跳转完整聊天页安全领取）
  if (kind === 'redpacket' && parsedRedPacket?.redPacketId) {
    const packetTypeRaw = parsedRedPacket.redPacketType || parsedRedPacket.type;
    const packetType: 'random' | 'fixed' | 'personal' =
      packetTypeRaw === 'fixed' ? 'fixed' : packetTypeRaw === 'personal' ? 'personal' : 'random';
    const isExpired =
      parsedRedPacket.status === 'expired' ||
      (parsedRedPacket.expiresAt
        ? renderNow > new Date(parsedRedPacket.expiresAt).getTime()
        : false);

    return (
      <div
        className={`flex flex-col ${msg.isSelf ? 'items-end' : 'items-start'}`}
        data-mini-msg-kind="redpacket"
      >
        <div className="max-w-[270px] overflow-hidden rounded-2xl">
          <RedPacketMessage
            redPacketId={parsedRedPacket.redPacketId}
            senderName={parsedRedPacket.senderName || msg.senderName}
            senderAvatar={parsedRedPacket.senderAvatar || msg.senderAvatar}
            type={packetType}
            totalAmount={Number(parsedRedPacket.totalAmount || 0)}
            count={Number(parsedRedPacket.count || 1)}
            remainingCount={Number(parsedRedPacket.remainingCount ?? parsedRedPacket.count ?? 0)}
            message={parsedRedPacket.message || '恭喜发财，大吉大利'}
            targetPersonaName={parsedRedPacket.targetPersonaName}
            isExpired={isExpired}
            isFinished={parsedRedPacket.status === 'finished'}
            hasClaimed={Boolean(parsedRedPacket.hasClaimed)}
            onClick={onExpandToFullChat}
          />
        </div>
        <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 px-1 tabular-nums">
          {formatMiniRelativeTime(msg.createdAt)}
        </span>
      </div>
    );
  }

  // 7. 贴纸/表情包消息
  if (kind === 'emoji' && msg.emojiUrl) {
    return (
      <div
        className={`flex flex-col ${msg.isSelf ? 'items-end' : 'items-start'}`}
        data-mini-msg-kind="emoji"
      >
        {!msg.isSelf && isRoom && (
          <span className="text-[11px] text-slate-500 dark:text-slate-400 mb-1 px-1 truncate max-w-[220px]">
            {msg.senderName}
          </span>
        )}
        <EmojiMessage url={msg.emojiUrl} isGif={msg.emojiUrl.includes('.gif')} size="sm" />
        <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 px-1 tabular-nums">
          {formatMiniRelativeTime(msg.createdAt)}
        </span>
      </div>
    );
  }

  const isRichCard = kind === 'music' || kind === 'code_bundle';
  const allowHighSensitiveForMsg = Boolean(
    isRoom &&
      roomAllowSensitiveImages &&
      (msg.moderationMeta?.highSensitiveAllowed || msg.metadata?.highSensitiveAllowed)
  );
  const imageUrl =
    msg.moderationStatus === 'blocked' && !allowHighSensitiveForMsg
      ? ''
      : String(msg.metadata?.imageUrl || '').trim();

  // 8. 通用气泡（文本 / 音乐卡片 / 代码卡片 / 语音 / 图片 / 引用回复 / 链接预览）
  return (
    <div
      className={`flex flex-col ${msg.isSelf ? 'items-end' : 'items-start'}`}
      data-mini-msg-kind={kind}
    >
      {!msg.isSelf && isRoom && (
        <span className="text-[11px] text-slate-500 dark:text-slate-400 mb-1 px-1 truncate max-w-[220px]">
          {msg.senderName}
        </span>
      )}

      <div
        className={
          isRichCard
            ? 'max-w-[92%] w-fit min-w-0'
            : `max-w-[86%] px-3 py-2 rounded-2xl text-[13px] leading-relaxed break-words whitespace-pre-wrap ${
                msg.isSelf
                  ? 'bg-indigo-600 text-white rounded-br-md'
                  : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200/70 dark:border-slate-700/80 rounded-bl-md'
              }`
        }
      >
        {replyPreview && (
          <div
            className={
              isRichCard
                ? 'mb-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700 text-left'
                : `mb-1.5 pb-1.5 border-b text-left ${
                    msg.isSelf ? 'border-white/25' : 'border-slate-200 dark:border-slate-700'
                  }`
            }
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {replyPreview.thumbUrl && (
                <img
                  src={replyPreview.thumbUrl}
                  alt={replyPreview.badge || '引用'}
                  referrerPolicy="no-referrer"
                  className="w-5 h-5 rounded object-cover shrink-0"
                />
              )}
              <div className="min-w-0 flex-1">
                <div
                  className={`flex items-center gap-1 text-[10px] font-medium truncate ${
                    isRichCard || !msg.isSelf
                      ? 'text-slate-500 dark:text-slate-400'
                      : 'text-indigo-100'
                  }`}
                >
                  <CornerUpLeft className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">
                    {replySenderName ? `回复 ${replySenderName}` : '回复'}
                    {replyPreview.badge ? ` · ${replyPreview.badge}` : ''}
                  </span>
                </div>
                <p
                  className={`text-[11px] truncate ${
                    isRichCard || !msg.isSelf
                      ? 'text-slate-600 dark:text-slate-300'
                      : 'text-indigo-50/95'
                  }`}
                >
                  {applyRoomWordFilter(replyPreview.text, roomBannedWords)}
                </p>
              </div>
            </div>
          </div>
        )}

        {codeBundle ? (
          <div className="max-w-[290px] overflow-hidden rounded-2xl">
            <CodeBundleCard bundle={codeBundle} instanceId={msg.id} roomKey={roomKey} />
          </div>
        ) : kind === 'image' ? (
          <div className="w-[210px] max-w-full">
            <SafeImage
              src={imageUrl}
              alt="聊天图片"
              status={msg.moderationStatus || 'safe'}
              reason={
                typeof msg.moderationMeta?.reason === 'string'
                  ? msg.moderationMeta.reason
                  : typeof msg.metadata?.moderationReason === 'string'
                  ? msg.metadata.moderationReason
                  : undefined
              }
              allowHighSensitive={allowHighSensitiveForMsg}
              roomId={isRoom ? roomKey : undefined}
              targetId={msg.id}
              isPrivateOrPersonal={!isRoom}
              aspectClassName="aspect-[4/3]"
              loading="eager"
              onClick={
                !imageUrl ||
                msg.moderationStatus === 'pending' ||
                (msg.moderationStatus === 'blocked' && !allowHighSensitiveForMsg)
                  ? undefined
                  : () => onOpenImageLightbox(imageUrl, `${msg.senderName} 发送的图片`)
              }
            />
          </div>
        ) : (
          <TranslatableMessage
            content={maskedContent}
            isOwn={msg.isSelf}
            isAudio={msg.isAudio}
            audioUrl={msg.audioUrl}
            audioDuration={msg.audioDuration}
            mentions={
              Array.isArray(msg.mentions)
                ? msg.mentions
                : Array.isArray(msg.metadata?.mentions)
                ? msg.metadata.mentions
                : undefined
            }
            mentionCandidates={mentionCandidates}
            onMentionClick={onMentionClick}
            className={
              isRichCard
                ? 'max-w-[290px]'
                : `break-words whitespace-pre-wrap ${
                    msg.isSelf
                      ? '[&_a]:text-amber-200 [&_a]:underline [&_a]:break-all'
                      : '[&_a]:text-indigo-600 [&_a]:underline dark:[&_a]:text-indigo-400 [&_a]:break-all'
                  }`
            }
          />
        )}

        {!isRichCard && urls.length > 0 && (
          <div className="mt-1.5 max-w-[260px]">
            <LinkPreviewContainer urls={urls} isSelf={msg.isSelf} />
          </div>
        )}
      </div>

      <span className="inline-flex items-center gap-1.5 text-[10px] text-slate-400 dark:text-slate-500 mt-1 px-1 tabular-nums">
        {isMessageSending({ id: msg.id, metadata: msg.metadata }) && (
          <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400">
            <Loader2 className="w-2.5 h-2.5 animate-spin" />
            <span>发送中</span>
          </span>
        )}
        <span>{formatMiniRelativeTime(msg.createdAt)}</span>
      </span>
    </div>
  );
};

export default MiniChatMessageItem;
