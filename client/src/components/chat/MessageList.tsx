// client/src/components/chat/MessageList.tsx
// 聊天消息长列表组件（真实窗口化虚拟滚动 + 单例 ResizeObserver 高度缓存 + React.memo 行级隔离 + 跨窗口跳转定位）

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import { useI18n } from '../../i18n/i18nContextShared';
import type { Message, Persona } from '../../services/api';
import { isGroupChatMessageSelf } from '../../services/notificationHelpers';
import { getEffectiveIdentityFallback } from '../../services/identitySnapshot';
import { smartConvert } from '../../services/translateApi';
import { copyTextWithPermission } from '../../utils/clipboard';
import { applyRoomWordFilter } from '../../utils/bannedWordFilter';
import { getStableMessageRenderKey } from '../../utils/optimisticMessageHelpers';
import { formatPersonaNameWithNumber } from '../../utils/personaNumber';
import type { MentionPersonaCandidate, MentionSegment } from '../../utils/mentionHelper';
import type { RoomAiMember } from '../../services/groupAiService';
import {
  DEFAULT_OVERSCAN_PX,
  MAX_MEASURED_HEIGHT_ENTRIES,
  VIRTUALIZATION_THRESHOLD,
  buildMessageHeightMetrics,
  computeCenteredScrollTop,
  computeVirtualWindow,
  setCachedHeight,
} from '../../utils/messageVirtualizer';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import AvatarFrame from '../common/AvatarFrame';
import { ContextMenu, type MenuItem } from '../common/ContextMenu';
import { RoleIdentityBadges, SpeakModeTag } from '../common/RoleBadge';
import { EmojiMessage } from '../emoji/EmojiMessage';
import { GiftMessage } from '../gift/GiftMessage';
import { RedPacketMessage } from '../redpacket/RedPacketMessage';
import { MessageBubble } from './MessageBubble';
import {
  formatBubbleTime,
  formatDividerTime,
  getFrameNameFromUrl,
  getMessageTimestampMs,
  isGiftMessage,
  isRedPacketMessage,
  messageVariants,
  patMessageVariants,
  shouldShowTimeDivider,
} from './chatHomeHelpers';

import {
  captureFirstVisibleRowAnchor,
  computeChatScrollMetrics,
  measureAnchorOffsetTop,
  resolveBottomScrollPlan,
  resolveScrollBehavior,
  scrollElementToCenterInContainer,
  shouldAutoScrollOnNewMessage,
  type ChatScrollAnchor,
  type VisibleRowAnchor,
} from '../../utils/scrollHelpers';

export interface MessageListHandle {
  scrollToMessage: (
    messageId: string,
    options?: {
      behavior?: ScrollBehavior;
      highlightClasses?: string[];
      highlightDurationMs?: number;
    }
  ) => boolean;
  scrollToBottom: (behavior?: ScrollBehavior) => void;
  syncViewport: () => void;
}

interface MessageListUserRef {
  uid?: string | null;
  _id?: string | null;
}

interface PinnedMessageRef {
  messageId?: string | { toString(): string } | null;
}

type PatTarget = {
  id: string;
  name: string;
  userId?: string;
  isAi?: boolean;
  category?: string;
  roleMode?: string;
  aiOrigin?: string | null;
  instanceNumber?: number | null;
  sameNameNumber?: number | null;
};

export interface MessageListProps {
  messages: Message[];
  user: MessageListUserRef | null | undefined;
  currentUserId?: string | null;
  myPersonaIds?: ReadonlySet<string> | null;
  selectedPersona: Persona | null;
  isMobile: boolean;
  navigate: (path: string) => void;
  onMessagesChange?: (newMessages: Message[]) => void;
  onReply: (message: Message) => void;
  onRecall: (message: Message) => void;
  onDeleteSelf: (message: Message) => void;
  onOpenRedPacket?: (redPacketId: string) => void;
  lastSeenAt?: string | null;
  roomId?: string;
  initialUnreadCount?: number;
  messagesContainerRef: React.RefObject<HTMLDivElement | null>;
  pinnedMessages?: PinnedMessageRef[];
  onPinMessage?: (messageId: string) => void;
  onUnpinMessage?: (messageId: string) => void;
  isRoomAdmin?: boolean;
  isRoomOwner?: boolean;
  initialLoadEpoch?: number;
  onInitialScrollSettled?: () => void;
  getSavedScrollAnchor?: () => ChatScrollAnchor | null;
  onScrollMetricsChange?: () => void;
  roomBannedWords?: readonly string[];
  roomAllowSensitiveImages?: boolean;
  onOpenImageLightbox?: (url: string, alt?: string) => void;
  onOpenPat?: (target: PatTarget) => void;
  onJumpToMessage?: (messageId: string) => void;
  isPrependingRef?: React.RefObject<boolean>;
  roomMemberPersonas?: MentionPersonaCandidate[];
  roomAiMembers?: RoomAiMember[];
}

interface MessageListRowProps {
  msg: Message;
  rowKey: string;
  index: number;
  showDivider: boolean;
  showLastReadDivider: boolean;
  isSelf: boolean;
  isMobile: boolean;
  shouldAnimate: boolean;
  preferLazyImage: boolean;
  nowMs: number;
  selectedPersona: Persona | null;
  navigate: (path: string) => void;
  onTranslate: (content: string, msgId: string) => void;
  translatingMsgId: string | null;
  onLongPress: (message: Message, position: { x: number; y: number }) => void;
  onReply: (message: Message) => void;
  onRegisterTranslate: (
    msgId: string,
    ctrl: { toggleTranslate: () => void; isTranslated: boolean; isTranslatable: boolean } | null
  ) => void;
  onOpenRedPacket?: (redPacketId: string) => void;
  roomBannedWords?: readonly string[];
  roomAllowSensitiveImages: boolean;
  onOpenImageLightbox?: (url: string, alt?: string) => void;
  onOpenPat?: (target: PatTarget) => void;
  onJumpToMessage?: (messageId: string) => void;
  observeRowElement: (el: HTMLDivElement | null, rowKey: string, index: number) => void;
  mentionCandidates?: MentionPersonaCandidate[];
  onMentionClick?: (segment: Extract<MentionSegment, { type: 'mention' }>) => void;
}

const MessageListRowBase: React.FC<MessageListRowProps> = ({
  msg,
  rowKey,
  index,
  showDivider,
  showLastReadDivider,
  isSelf,
  isMobile,
  shouldAnimate,
  preferLazyImage,
  nowMs,
  selectedPersona,
  navigate,
  onTranslate,
  translatingMsgId,
  onLongPress,
  onReply,
  onRegisterTranslate,
  onOpenRedPacket,
  roomBannedWords,
  roomAllowSensitiveImages,
  onOpenImageLightbox,
  onOpenPat,
  onJumpToMessage,
  observeRowElement,
  mentionCandidates,
  onMentionClick,
}) => {
  const rowRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const el = rowRef.current;
    if (!el) return undefined;
    observeRowElement(el, rowKey, index);
    return () => {
      observeRowElement(null, rowKey, index);
    };
  }, [observeRowElement, rowKey, index]);

  const dividerLabel = useMemo(() => {
    if (!showDivider) return '';
    const ms = getMessageTimestampMs(msg.createdAt);
    return ms > 0 ? formatDividerTime(new Date(ms)) : '';
  }, [showDivider, msg.createdAt]);

  const emojiTimeLabel = useMemo(
    () => (msg.isEmoji && msg.emojiUrl ? formatBubbleTime(msg.createdAt) : ''),
    [msg.isEmoji, msg.emojiUrl, msg.createdAt]
  );

  const renderBody = () => {
    if (msg.isRecalled) {
      const inner = (
        <span className="text-xs text-gray-400 bg-gray-100 dark:bg-gray-800 px-3 py-1 rounded-full italic">
          {msg.content}
        </span>
      );
      return shouldAnimate ? (
        <motion.div
          variants={messageVariants}
          initial="hidden"
          animate="visible"
          className="flex justify-center my-1"
        >
          {inner}
        </motion.div>
      ) : (
        <div className="flex justify-center my-1">{inner}</div>
      );
    }

    if (
      msg.userId?._id === 'system' ||
      msg.type === 'system' ||
      msg.metadata?.isSystem === true
    ) {
      const isSafetyNotice = msg.metadata?.systemKind === 'persona_deleted_cleanup';
      const inner = isSafetyNotice ? (
        <div className="max-w-lg w-full text-center text-xs leading-relaxed text-amber-800 dark:text-amber-200 bg-amber-50/95 dark:bg-amber-950/45 border border-amber-200/90 dark:border-amber-800/60 px-4 py-2.5 rounded-2xl shadow-sm break-words">
          <span className="font-bold mr-1">🛡️ 安全提示：</span>
          <span>{msg.content}</span>
        </div>
      ) : (
        <span className="text-xs text-gray-400 bg-gray-100 dark:bg-gray-800 px-3 py-1 rounded-full text-center break-words">
          {msg.content}
        </span>
      );
      return shouldAnimate ? (
        <motion.div
          variants={messageVariants}
          initial="hidden"
          animate="visible"
          className="flex justify-center my-2 px-3"
        >
          {inner}
        </motion.div>
      ) : (
        <div className="flex justify-center my-2 px-3">{inner}</div>
      );
    }

    if (msg.isPat === true) {
      const patIcon =
        typeof msg.patData?.icon === 'string' && msg.patData.icon ? msg.patData.icon : '✨';
      const inner = (
        <span className="max-w-full text-center text-xs text-purple-700 dark:text-purple-300 bg-purple-50/90 dark:bg-purple-900/35 border border-purple-200/70 dark:border-purple-700/40 px-3.5 py-1 rounded-full cursor-default shadow-sm break-words">
          <span className="mr-1">{patIcon}</span>
          <span>{applyRoomWordFilter(msg.content, roomBannedWords)}</span>
        </span>
      );
      return shouldAnimate ? (
        <motion.div
          variants={patMessageVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          className="flex justify-center my-1.5 px-4"
        >
          {inner}
        </motion.div>
      ) : (
        <div className="flex justify-center my-1.5 px-4">{inner}</div>
      );
    }

    if (msg.isAction) {
      const pObj =
        typeof msg.personaId === 'object' && msg.personaId !== null ? msg.personaId : null;
      const isActionAi = Boolean(msg.metadata?.isAiReply || msg.aiPersonaId || pObj?.isAi);
      const senderName = formatPersonaNameWithNumber(
        {
          name: pObj?.name || (msg.metadata?.aiPersonaName as string) || undefined,
          displayName:
            pObj?.displayName || (msg.metadata?.personaDisplayName as string) || undefined,
          category: isActionAi
            ? 'ai'
            : pObj?.category ?? (msg.metadata?.personaCategory as string | undefined),
          roleMode: pObj?.roleMode ?? (msg.metadata?.personaRoleMode as string | undefined),
          aiOrigin:
            pObj?.aiOrigin ?? (msg.metadata?.personaAiOrigin as string | null | undefined),
          isAi: isActionAi,
          instanceNumber:
            pObj?.instanceNumber ??
            (msg.metadata?.personaInstanceNumber as number | null | undefined),
          sameNameNumber: pObj?.sameNameNumber,
        },
        '未知用户'
      );
      const inner = (
        <span className="text-xs text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-900/30 px-3 py-1 rounded-full">
          * {senderName} {applyRoomWordFilter(msg.content, roomBannedWords)} *
        </span>
      );
      return shouldAnimate ? (
        <motion.div
          variants={messageVariants}
          initial="hidden"
          animate="visible"
          className="flex justify-center my-1"
        >
          {inner}
        </motion.div>
      ) : (
        <div className="flex justify-center my-1">{inner}</div>
      );
    }

    // 🎨 表情消息
    if (msg.isEmoji && msg.emojiUrl) {
      const pObj =
        typeof msg.personaId === 'object' && msg.personaId !== null ? msg.personaId : null;
      const pId = pObj?._id || (typeof msg.personaId === 'string' ? msg.personaId : undefined);
      const senderName = pObj?.displayName || pObj?.name || '未知用户';
      const avatarUrl = pObj?.avatar || DEFAULT_AVATAR_URL;
      const frameName = getFrameNameFromUrl(pObj?.avatarFrame || pObj?.equipped?.avatarFrame);
      const className = `flex items-start gap-2 ${isSelf ? 'justify-end' : ''}`;
      const body = (
        <>
          {!isSelf && (
            <AvatarFrame
              avatarUrl={avatarUrl}
              frameName={frameName}
              size="sm"
              className="flex-shrink-0 cursor-pointer hover:scale-105 transition"
              onClick={() => pId && navigate(`/persona/${pId}`)}
            />
          )}

          <div className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}>
            <div
              className={`flex items-center flex-wrap gap-1.5 mb-1 ${isSelf ? 'justify-end' : ''}`}
            >
              <span className="text-xs font-medium text-gray-600 dark:text-gray-400">
                {senderName}
              </span>
              {pObj && (
                <RoleIdentityBadges
                  category={pObj.category}
                  roleMode={pObj.roleMode}
                  aiOrigin={pObj.aiOrigin}
                  instanceNumber={pObj.instanceNumber}
                  sameNameNumber={pObj.sameNameNumber}
                />
              )}
              {(msg.speakMode === 'self' || msg.metadata?.speakerMode === 'self') && (
                <SpeakModeTag mode="self" />
              )}
              <span className="text-[10px] text-gray-400">{emojiTimeLabel}</span>
            </div>
            <EmojiMessage
              url={msg.emojiUrl}
              isGif={msg.emojiUrl.includes('.gif')}
              size="md"
            />
          </div>

          {isSelf && (pObj || selectedPersona) && (
            <AvatarFrame
              avatarUrl={pObj?.avatar || selectedPersona?.avatar || DEFAULT_AVATAR_URL}
              frameName={getFrameNameFromUrl(
                pObj?.avatarFrame ||
                  pObj?.equipped?.avatarFrame ||
                  selectedPersona?.avatarFrame ||
                  selectedPersona?.equipped?.avatarFrame
              )}
              size="sm"
              className="flex-shrink-0 cursor-pointer"
            />
          )}
        </>
      );

      return shouldAnimate ? (
        <motion.div
          variants={messageVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          className={className}
        >
          {body}
        </motion.div>
      ) : (
        <div className={className}>{body}</div>
      );
    }

    // 🎁 礼物消息
    if (isGiftMessage(msg.content)) {
      let giftData;
      try {
        giftData = JSON.parse(msg.content);
      } catch {
        return null;
      }
      const className = `flex ${isSelf ? 'justify-end' : 'justify-start'}`;
      const body = (
        <GiftMessage
          fromPersonaName={giftData.fromPersonaName}
          fromPersonaAvatar={giftData.fromPersonaAvatar}
          itemName={giftData.itemName}
          itemImage={giftData.itemImage}
          guardValue={giftData.guardValue}
          message={giftData.message}
          timestamp={msg.createdAt}
        />
      );
      return shouldAnimate ? (
        <motion.div
          variants={messageVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          className={className}
        >
          {body}
        </motion.div>
      ) : (
        <div className={className}>{body}</div>
      );
    }

    // 🧧 红包消息
    if (isRedPacketMessage(msg.content)) {
      let redpacketData;
      try {
        redpacketData = JSON.parse(msg.content);
      } catch {
        return null;
      }
      const expiresAt = redpacketData.expiresAt;
      const isExpired = expiresAt ? nowMs > getMessageTimestampMs(String(expiresAt)) : false;
      const isFinished = redpacketData.status === 'finished';
      const hasClaimed = redpacketData.hasClaimed || false;
      const packetType = redpacketData.redPacketType || redpacketData.type;
      const className = `flex ${isSelf ? 'justify-end' : 'justify-start'}`;
      const body = (
        <RedPacketMessage
          redPacketId={redpacketData.redPacketId}
          senderName={redpacketData.senderName}
          senderAvatar={redpacketData.senderAvatar}
          type={
            packetType === 'random'
              ? 'random'
              : packetType === 'fixed'
              ? 'fixed'
              : packetType === 'personal'
              ? 'personal'
              : 'random'
          }
          totalAmount={redpacketData.totalAmount}
          count={redpacketData.count}
          remainingCount={redpacketData.remainingCount}
          message={redpacketData.message}
          targetPersonaName={redpacketData.targetPersonaName}
          isExpired={isExpired}
          isFinished={isFinished}
          hasClaimed={hasClaimed}
          onClick={() => onOpenRedPacket?.(redpacketData.redPacketId)}
        />
      );
      return shouldAnimate ? (
        <motion.div
          variants={messageVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          className={className}
        >
          {body}
        </motion.div>
      ) : (
        <div className={className}>{body}</div>
      );
    }

    return (
      <MessageBubble
        message={msg}
        isSelf={isSelf}
        isMobile={isMobile}
        navigate={navigate}
        selectedPersona={selectedPersona}
        onTranslate={onTranslate}
        translatingMsgId={translatingMsgId}
        onLongPress={onLongPress}
        onReply={onReply}
        onRegisterTranslate={onRegisterTranslate}
        roomBannedWords={roomBannedWords}
        roomAllowSensitiveImages={roomAllowSensitiveImages}
        onOpenImageLightbox={onOpenImageLightbox}
        onOpenPat={onOpenPat}
        onJumpToMessage={onJumpToMessage}
        shouldAnimate={shouldAnimate}
        preferLazyImage={preferLazyImage}
        mentionCandidates={mentionCandidates}
        onMentionClick={onMentionClick}
      />
    );
  };

  return (
    <div
      ref={rowRef}
      id={`msg-${msg._id}`}
      data-message-id={msg._id}
      data-row-key={rowKey}
      data-row-index={index}
    >
      {showLastReadDivider && (
        <div className="flex items-center my-6 py-1 select-none">
          <div className="flex-1 border-t border-dashed border-red-300 dark:border-red-900/50"></div>
          <span className="mx-4 text-[11px] font-bold tracking-wider text-red-500 dark:text-red-400 bg-red-50 dark:bg-red-950/40 px-3 py-1 rounded-full flex items-center gap-1.5 shadow-sm border border-red-200/50 dark:border-red-900/30">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
            上次阅读到这里
          </span>
          <div className="flex-1 border-t border-dashed border-red-300 dark:border-red-900/50"></div>
        </div>
      )}

      <div className="scroll-mt-10 py-1.5 message-item-contain">
        {showDivider && dividerLabel && (
          <div className="flex justify-center my-4">
            <span className="text-[10px] text-gray-400 bg-gray-100 dark:bg-gray-800 px-3 py-1 rounded-full">
              {dividerLabel}
            </span>
          </div>
        )}
        {renderBody()}
      </div>
    </div>
  );
};

const MessageListRow = React.memo(MessageListRowBase);
MessageListRow.displayName = 'MessageListRow';

const DEFAULT_HIGHLIGHT_CLASSES = [
  'ring-2',
  'ring-blue-400/70',
  'rounded-2xl',
  'bg-blue-50/40',
  'dark:bg-blue-900/20',
  'transition-colors',
];

const MessageListInner = forwardRef<MessageListHandle, MessageListProps>(
  (
    {
      messages,
      user,
      currentUserId,
      myPersonaIds,
      selectedPersona,
      isMobile,
      navigate,
      onReply,
      onRecall,
      onDeleteSelf,
      onOpenRedPacket,
      lastSeenAt,
      roomId,
      initialUnreadCount = 0,
      messagesContainerRef,
      pinnedMessages = [],
      onPinMessage,
      onUnpinMessage,
      isRoomAdmin = false,
      isRoomOwner = false,
      initialLoadEpoch = 0,
      onInitialScrollSettled,
      getSavedScrollAnchor,
      onScrollMetricsChange,
      roomBannedWords,
      roomAllowSensitiveImages = false,
      onOpenImageLightbox,
      onOpenPat,
      onJumpToMessage,
      isPrependingRef,
      roomMemberPersonas,
      roomAiMembers,
    },
    ref
  ) => {
    const { t } = useI18n();
    const safeMessages = useMemo(() => (Array.isArray(messages) ? messages : []), [messages]);
    const lastSeenMs = useMemo(
      () => (lastSeenAt ? getMessageTimestampMs(lastSeenAt) : 0),
      [lastSeenAt]
    );

    // 使用原始字符串签名避免每次新消息到达都改变 mentionCandidates 引用，保护 React.memo 列表性能
    const senderSignature = useMemo(() => {
      const seen = new Map<string, string>();
      for (const m of safeMessages) {
        const p = typeof m.personaId === 'object' && m.personaId ? m.personaId : null;
        if (!p?._id) continue;
        const isAi = Boolean(
          m.aiPersonaId || m.metadata?.isAiReply || p.isAi || p.category === 'ai'
        );
        const formatted = formatPersonaNameWithNumber({
          name: p.name,
          displayName: p.displayName,
          category: isAi ? 'ai' : p.category,
          roleMode: p.roleMode,
          aiOrigin: p.aiOrigin,
          isAi,
          instanceNumber: p.instanceNumber,
          sameNameNumber: p.sameNameNumber,
        });
        seen.set(
          p._id,
          [
            p._id,
            formatted,
            p.displayName || p.name || '',
            isAi ? 'ai' : p.category || '',
            p.roleMode || '',
            p.aiOrigin || '',
            p.instanceNumber ?? p.sameNameNumber ?? '',
            isAi ? '1' : '0',
          ].join('\x1f')
        );
      }
      return Array.from(seen.values()).sort().join('\x1e');
    }, [safeMessages]);

    const mentionCandidates = useMemo<MentionPersonaCandidate[]>(() => {
      const list: MentionPersonaCandidate[] = [];
      if (Array.isArray(roomAiMembers)) {
        for (const m of roomAiMembers) {
          const ai = m.aiPersona;
          const formatted = formatPersonaNameWithNumber({
            name: ai.name,
            category: 'ai',
            aiOrigin: ai.aiOrigin,
            isAi: true,
            instanceNumber: ai.instanceNumber,
          });
          list.push({
            personaId: ai._id,
            linkedPersonaId: ai.linkedPersonaId || null,
            name: formatted,
            displayName: ai.name,
            isAi: true,
            category: 'ai',
            aiOrigin: ai.aiOrigin ?? null,
            instanceNumber: ai.instanceNumber ?? null,
          });
        }
      }
      if (Array.isArray(roomMemberPersonas)) {
        list.push(...roomMemberPersonas);
      }
      if (selectedPersona?._id) {
        list.push({
          personaId: selectedPersona._id,
          userId: selectedPersona.userId,
          name: formatPersonaNameWithNumber(selectedPersona),
          displayName: selectedPersona.displayName || selectedPersona.name,
          isAi: Boolean(selectedPersona.category === 'ai'),
          category: selectedPersona.category,
          roleMode: selectedPersona.roleMode,
          aiOrigin: selectedPersona.aiOrigin ?? null,
          instanceNumber: selectedPersona.instanceNumber ?? selectedPersona.sameNameNumber ?? null,
        });
      }
      if (senderSignature) {
        for (const row of senderSignature.split('\x1e')) {
          const [id, formatted, rawName, category, roleMode, aiOrigin, numRaw, aiFlag] =
            row.split('\x1f');
          if (!id) continue;
          const isAi = aiFlag === '1';
          list.push({
            personaId: id,
            name: formatted || rawName,
            displayName: rawName || formatted,
            isAi,
            category: category || undefined,
            roleMode: roleMode || undefined,
            aiOrigin: aiOrigin || null,
            instanceNumber: numRaw ? Number(numRaw) : null,
          });
        }
      }
      return list;
    }, [roomAiMembers, roomMemberPersonas, selectedPersona, senderSignature]);

    const handleMentionClick = useCallback(
      (seg: Extract<MentionSegment, { type: 'mention' }>) => {
        if (!seg.targetPersonaId) return;
        navigate(`/persona/${encodeURIComponent(seg.targetPersonaId)}`);
      },
      [navigate]
    );

    const effectiveIdentity = useMemo(
      () =>
        getEffectiveIdentityFallback({
          currentUserId: currentUserId || user?.uid || user?._id || null,
          activePersonaId: selectedPersona?._id || null,
          myPersonaIds: myPersonaIds || null,
        }),
      [currentUserId, user?.uid, user?._id, selectedPersona?._id, myPersonaIds]
    );
    const checkIsSelfMessage = useCallback(
      (msg: Message) =>
        isGroupChatMessageSelf({
          rawMsg: msg as unknown as Record<string, unknown>,
          currentUserId: effectiveIdentity.currentUserId,
          selectedPersonaId: effectiveIdentity.activePersonaId,
          myPersonaIds: effectiveIdentity.myPersonaIds,
        }),
      [
        effectiveIdentity.currentUserId,
        effectiveIdentity.activePersonaId,
        effectiveIdentity.myPersonaIds,
      ]
    );

    const messagesEndRef = useRef<HTMLDivElement>(null);
    const [translatingMsgId, setTranslatingMsgId] = useState<string | null>(null);
    const translateRegistryRef = useRef<
      Map<string, { toggleTranslate: () => void; isTranslated: boolean; isTranslatable: boolean }>
    >(new Map());
    const registerTranslateControl = useCallback(
      (
        msgId: string,
        ctrl: { toggleTranslate: () => void; isTranslated: boolean; isTranslatable: boolean } | null
      ) => {
        if (ctrl) {
          translateRegistryRef.current.set(msgId, ctrl);
        } else {
          translateRegistryRef.current.delete(msgId);
        }
      },
      []
    );
    const [contextMenu, setContextMenu] = useState<{
      visible: boolean;
      x: number;
      y: number;
      message: Message | null;
      translateCtrl: {
        toggleTranslate: () => void;
        isTranslated: boolean;
        isTranslatable: boolean;
      } | null;
    }>({ visible: false, x: 0, y: 0, message: null, translateCtrl: null });

    const closeContextMenu = useCallback(() => {
      setContextMenu((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    }, []);

    // ====== 真实窗口化虚拟滚动 + LRU 高度缓存 + 单例 ResizeObserver ======
    const heightCacheRef = useRef<Map<string, number>>(new Map());
    const [heightSnapshot, setHeightSnapshot] = useState<ReadonlyMap<string, number>>(
      () => new Map()
    );
    const [viewportState, setViewportState] = useState<{
      scrollTop: number;
      viewportHeight: number;
    }>({ scrollTop: 0, viewportHeight: 0 });
    const [forcedIncludeIndex, setForcedIncludeIndex] = useState<number | null>(null);
    const [nowMs, setNowMs] = useState<number>(() => Date.now());
    const [liveAnimatedKeys, setLiveAnimatedKeys] = useState<ReadonlySet<string>>(() => new Set());
    const seenKeysForAnimRef = useRef<Set<string>>(new Set());
    const prevAnimRoomIdRef = useRef<string | undefined>(undefined);
    const prevAnimEpochRef = useRef<number>(-1);

    const rowElementsRef = useRef<Map<Element, { key: string; index: number }>>(new Map());
    const pendingHeightUpdatesRef = useRef<
      Map<string, { key: string; index: number; height: number }>
    >(new Map());
    const heightFlushRafRef = useRef<number>(0);
    const resizeObserverRef = useRef<ResizeObserver | null>(null);
    const pendingViewportAnchorRef = useRef<VisibleRowAnchor | null>(null);
    const pendingPinBottomOnFlushRef = useRef<boolean>(false);
    const pinBottomUntilRef = useRef<number>(0);
    const scrollBottomTimersRef = useRef<{
      raf1: number;
      raf2: number;
      settleTimer: number;
    }>({ raf1: 0, raf2: 0, settleTimer: 0 });
    const scrollToMsgTimersRef = useRef<{
      raf1: number;
      raf2: number;
      releaseTimer: number;
    }>({ raf1: 0, raf2: 0, releaseTimer: 0 });

    const clearScrollBottomTimers = useCallback(() => {
      const timers = scrollBottomTimersRef.current;
      if (timers.raf1) {
        cancelAnimationFrame(timers.raf1);
        timers.raf1 = 0;
      }
      if (timers.raf2) {
        cancelAnimationFrame(timers.raf2);
        timers.raf2 = 0;
      }
      if (timers.settleTimer) {
        window.clearTimeout(timers.settleTimer);
        timers.settleTimer = 0;
      }
    }, []);

    const clearScrollToMsgTimers = useCallback(() => {
      const timers = scrollToMsgTimersRef.current;
      if (timers.raf1) {
        cancelAnimationFrame(timers.raf1);
        timers.raf1 = 0;
      }
      if (timers.raf2) {
        cancelAnimationFrame(timers.raf2);
        timers.raf2 = 0;
      }
      if (timers.releaseTimer) {
        window.clearTimeout(timers.releaseTimer);
        timers.releaseTimer = 0;
      }
    }, []);

    const armPinBottom = useCallback((durationMs = 750) => {
      pinBottomUntilRef.current = Math.max(pinBottomUntilRef.current, Date.now() + durationMs);
    }, []);

    const flushPendingHeights = useCallback(() => {
      heightFlushRafRef.current = 0;
      const pending = pendingHeightUpdatesRef.current;
      if (pending.size === 0) return;

      let changed = false;
      const cache = heightCacheRef.current;

      pending.forEach(({ key, height }) => {
        const rounded = Math.round(height);
        if (setCachedHeight(cache, key, rounded, MAX_MEASURED_HEIGHT_ENTRIES)) {
          changed = true;
        }
      });
      pending.clear();

      if (!changed) return;

      // 在提交新的虚拟行高度前捕获可视区首行 DOM 锚点，覆盖首测与二次测高两类变化
      const container = messagesContainerRef.current;
      if (container && !isPrependingRef?.current) {
        const isPinnedActive = pinBottomUntilRef.current > Date.now();
        const metrics = computeChatScrollMetrics({
          scrollTop: container.scrollTop,
          scrollHeight: container.scrollHeight,
          clientHeight: container.clientHeight,
        });
        if (isPinnedActive || metrics.distanceFromBottom <= 4) {
          pendingPinBottomOnFlushRef.current = true;
          pendingViewportAnchorRef.current = null;
        } else {
          pendingPinBottomOnFlushRef.current = false;
          pendingViewportAnchorRef.current = captureFirstVisibleRowAnchor(container);
        }
      } else {
        pendingPinBottomOnFlushRef.current = false;
        pendingViewportAnchorRef.current = null;
      }

      setHeightSnapshot(new Map(cache));
    }, [messagesContainerRef, isPrependingRef]);

    // 高度快照落入 DOM 后立刻在绘制前按锚点无感修正 scrollTop
    useLayoutEffect(() => {
      const container = messagesContainerRef.current;
      if (!container || !container.isConnected) return;

      if (isPrependingRef?.current) {
        pendingPinBottomOnFlushRef.current = false;
        pendingViewportAnchorRef.current = null;
        return;
      }

      if (pendingPinBottomOnFlushRef.current) {
        pendingPinBottomOnFlushRef.current = false;
        const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
        if (Math.abs(container.scrollTop - maxTop) > 1) {
          container.scrollTop = maxTop;
        }
        return;
      }

      const anchor = pendingViewportAnchorRef.current;
      if (!anchor) return;
      pendingViewportAnchorRef.current = null;

      const nextOffset = measureAnchorOffsetTop(container, anchor.messageId);
      if (nextOffset === null) return;
      const diff = nextOffset - anchor.offsetTop;
      if (Math.abs(diff) >= 0.5) {
        container.scrollTop = Math.max(0, container.scrollTop + diff);
      }
    }, [heightSnapshot, messagesContainerRef, isPrependingRef]);

    const scheduleHeightFlush = useCallback(() => {
      if (heightFlushRafRef.current) return;
      heightFlushRafRef.current = requestAnimationFrame(flushPendingHeights);
    }, [flushPendingHeights]);

    useEffect(() => {
      if (typeof ResizeObserver === 'undefined') return undefined;
      const ro = new ResizeObserver((entries) => {
        let hasValid = false;
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const meta = rowElementsRef.current.get(entry.target);
          if (!meta) continue;
          const borderBox = entry.borderBoxSize?.[0]?.blockSize;
          const height =
            typeof borderBox === 'number' && borderBox > 0
              ? borderBox
              : (entry.target as HTMLElement).offsetHeight;
          if (height > 0) {
            pendingHeightUpdatesRef.current.set(meta.key, {
              key: meta.key,
              index: meta.index,
              height,
            });
            hasValid = true;
          }
        }
        if (hasValid) {
          scheduleHeightFlush();
        }
      });
      resizeObserverRef.current = ro;

      // 挂载时补监听已登记的元素
      rowElementsRef.current.forEach((_, el) => {
        ro.observe(el);
      });

      return () => {
        ro.disconnect();
        resizeObserverRef.current = null;
        if (heightFlushRafRef.current) {
          cancelAnimationFrame(heightFlushRafRef.current);
          heightFlushRafRef.current = 0;
        }
      };
    }, [scheduleHeightFlush]);

    const observeRowElement = useCallback(
      (el: HTMLDivElement | null, rowKey: string, index: number) => {
        const ro = resizeObserverRef.current;
        if (!el) {
          // 清理旧节点引用
          rowElementsRef.current.forEach((meta, existingEl) => {
            if (meta.key === rowKey) {
              ro?.unobserve(existingEl);
              rowElementsRef.current.delete(existingEl);
            }
          });
          return;
        }

        // 若同一 key 换了 DOM 节点，先取消旧节点
        rowElementsRef.current.forEach((meta, existingEl) => {
          if (meta.key === rowKey && existingEl !== el) {
            ro?.unobserve(existingEl);
            rowElementsRef.current.delete(existingEl);
          }
        });

        rowElementsRef.current.set(el, { key: rowKey, index });
        ro?.observe(el);

        const measured = el.offsetHeight;
        if (measured > 0) {
          const prev = heightCacheRef.current.get(rowKey);
          if (prev === undefined || Math.abs(prev - measured) >= 2) {
            pendingHeightUpdatesRef.current.set(rowKey, {
              key: rowKey,
              index,
              height: measured,
            });
            scheduleHeightFlush();
          }
        }
      },
      [scheduleHeightFlush]
    );

    // 切换房间时清理高度缓存与观察映射
    useEffect(() => {
      if (prevAnimRoomIdRef.current !== roomId) {
        heightCacheRef.current.clear();
        pendingHeightUpdatesRef.current.clear();
        rowElementsRef.current.clear();
        seenKeysForAnimRef.current.clear();
        prevAnimRoomIdRef.current = roomId;
        prevAnimEpochRef.current = -1;
        pendingViewportAnchorRef.current = null;
        pendingPinBottomOnFlushRef.current = false;
        pinBottomUntilRef.current = 0;
        clearScrollBottomTimers();
        clearScrollToMsgTimers();
        setHeightSnapshot(new Map());
        setForcedIncludeIndex(null);
        setLiveAnimatedKeys(new Set());
      }
    }, [roomId, clearScrollBottomTimers, clearScrollToMsgTimers]);

    useEffect(() => {
      return () => {
        clearScrollBottomTimers();
        clearScrollToMsgTimers();
      };
    }, [clearScrollBottomTimers, clearScrollToMsgTimers]);

    // 仅追踪实时新增的消息键用于弹簧入场动画，历史/回滚行零动画开销（通过 rAF 异步提交状态避免级联重渲染）
    useEffect(() => {
      if (safeMessages.length === 0) return undefined;
      const isInitialBatch = prevAnimEpochRef.current !== initialLoadEpoch;
      let rafId = 0;

      if (isInitialBatch) {
        prevAnimEpochRef.current = initialLoadEpoch;
        const nextSeen = new Set<string>();
        for (let i = 0; i < safeMessages.length; i++) {
          nextSeen.add(getStableMessageRenderKey(safeMessages[i]));
        }
        seenKeysForAnimRef.current = nextSeen;
        rafId = requestAnimationFrame(() => {
          setNowMs(Date.now());
          setLiveAnimatedKeys((prev) => (prev.size === 0 ? prev : new Set()));
        });
        return () => {
          if (rafId) cancelAnimationFrame(rafId);
        };
      }

      // 仅对尾部少量实时新消息开启入场动画（避免 loadMoreMessages 历史前插触发大量动画）
      const tailStart = Math.max(0, safeMessages.length - 4);
      const newlyArrived: string[] = [];
      for (let i = tailStart; i < safeMessages.length; i++) {
        const key = getStableMessageRenderKey(safeMessages[i]);
        if (!seenKeysForAnimRef.current.has(key)) {
          newlyArrived.push(key);
        }
      }
      for (let i = 0; i < safeMessages.length; i++) {
        seenKeysForAnimRef.current.add(getStableMessageRenderKey(safeMessages[i]));
      }
      // 防止 seenKeys 无限制膨胀
      if (seenKeysForAnimRef.current.size > 1500) {
        const keep = new Set<string>();
        for (let i = 0; i < safeMessages.length; i++) {
          keep.add(getStableMessageRenderKey(safeMessages[i]));
        }
        seenKeysForAnimRef.current = keep;
      }

      if (newlyArrived.length > 0) {
        rafId = requestAnimationFrame(() => {
          setNowMs(Date.now());
          setLiveAnimatedKeys((prev) => {
            const next = new Set(prev);
            for (const k of newlyArrived) next.add(k);
            while (next.size > 8) {
              const first = next.values().next().value;
              if (first === undefined) break;
              next.delete(first);
            }
            return next;
          });
        });
      }

      return () => {
        if (rafId) cancelAnimationFrame(rafId);
      };
    }, [safeMessages, initialLoadEpoch]);

    // 预计算每条消息的稳定 key、归属与分割线标志，避免在滚动与行测高时重复解析
    const rowDescriptors = useMemo(() => {
      const list = new Array<{
        msg: Message;
        rowKey: string;
        showDivider: boolean;
        showLastReadDivider: boolean;
        isSelf: boolean;
      }>(safeMessages.length);
      for (let i = 0; i < safeMessages.length; i++) {
        const msg = safeMessages[i];
        const prevMsg = i > 0 ? safeMessages[i - 1] : null;
        const msgMs = getMessageTimestampMs(msg.createdAt);
        const prevMs = prevMsg ? getMessageTimestampMs(prevMsg.createdAt) : 0;
        const showLastReadDivider =
          initialUnreadCount > 0 &&
          lastSeenMs > 0 &&
          msgMs > lastSeenMs &&
          (!prevMsg || prevMs <= lastSeenMs);
        list[i] = {
          msg,
          rowKey: getStableMessageRenderKey(msg),
          showDivider: shouldShowTimeDivider(prevMsg, msg),
          showLastReadDivider,
          isSelf: checkIsSelfMessage(msg),
        };
      }
      return list;
    }, [safeMessages, initialUnreadCount, lastSeenMs, checkIsSelfMessage]);

    // 基于高度快照与前缀和计算虚拟滚动指标（复用已缓存 rowKey，减少高频测高刷新开销）
    const heightMetrics = useMemo(
      () =>
        buildMessageHeightMetrics(safeMessages, heightSnapshot, {
          getKey: (msg, idx) => rowDescriptors[idx]?.rowKey ?? getStableMessageRenderKey(msg),
          isCompactWidth: isMobile,
          getRowFlags: (_msg, idx) => {
            const desc = rowDescriptors[idx];
            return desc
              ? {
                  hasTimeDivider: desc.showDivider,
                  hasUnreadDivider: desc.showLastReadDivider,
                }
              : {};
          },
        }),
      [safeMessages, heightSnapshot, isMobile, rowDescriptors]
    );

    const virtualWindow = useMemo(
      () =>
        computeVirtualWindow({
          count: safeMessages.length,
          offsets: heightMetrics.offsets,
          totalHeight: heightMetrics.totalHeight,
          scrollTop: viewportState.scrollTop,
          viewportHeight: viewportState.viewportHeight,
          threshold: VIRTUALIZATION_THRESHOLD,
          overscanPx: DEFAULT_OVERSCAN_PX,
          forcedIncludeIndex,
        }),
      [
        safeMessages.length,
        heightMetrics.offsets,
        heightMetrics.totalHeight,
        viewportState.scrollTop,
        viewportState.viewportHeight,
        forcedIncludeIndex,
      ]
    );

    // 监听滚动容器 scroll 与尺寸变化（rAF 节流，仅在真正需要刷新窗口时更新 state）
    const syncViewportImpl = useCallback(() => {
      const container = messagesContainerRef.current;
      if (!container || !container.isConnected) return;
      const nextScrollTop = container.scrollTop;
      const nextViewportHeight = container.clientHeight;
      setViewportState((prev) => {
        if (
          Math.abs(prev.scrollTop - nextScrollTop) < 48 &&
          Math.abs(prev.viewportHeight - nextViewportHeight) < 8
        ) {
          return prev;
        }
        return { scrollTop: nextScrollTop, viewportHeight: nextViewportHeight };
      });
    }, [messagesContainerRef]);

    useEffect(() => {
      const container = messagesContainerRef.current;
      if (!container) return undefined;

      let rafId = 0;
      const syncViewport = () => {
        rafId = 0;
        syncViewportImpl();
      };

      const scheduleSync = () => {
        if (rafId) return;
        rafId = requestAnimationFrame(syncViewport);
      };

      const cancelPinBottom = () => {
        pinBottomUntilRef.current = 0;
        clearScrollBottomTimers();
      };

      const handleWheel = (event: WheelEvent) => {
        if (event.deltaY < 0) {
          cancelPinBottom();
        }
      };

      syncViewport();
      container.addEventListener('scroll', scheduleSync, { passive: true });
      container.addEventListener('wheel', handleWheel, { passive: true });
      container.addEventListener('touchstart', cancelPinBottom, { passive: true });
      window.addEventListener('resize', scheduleSync, { passive: true });
      const ro =
        typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleSync) : null;
      ro?.observe(container);

      return () => {
        if (rafId) cancelAnimationFrame(rafId);
        container.removeEventListener('scroll', scheduleSync);
        container.removeEventListener('wheel', handleWheel);
        container.removeEventListener('touchstart', cancelPinBottom);
        window.removeEventListener('resize', scheduleSync);
        ro?.disconnect();
      };
    }, [messagesContainerRef, roomId, syncViewportImpl, clearScrollBottomTimers]);

    const heightMetricsRef = useRef(heightMetrics);
    useEffect(() => {
      heightMetricsRef.current = heightMetrics;
    }, [heightMetrics]);

    // 跨虚拟窗口安全跳转定位（供引用点击、未读跳转、置顶定位统一调用）
    const scrollToMessageImpl = useCallback(
      (
        messageId: string,
        options?: {
          behavior?: ScrollBehavior;
          highlightClasses?: string[];
          highlightDurationMs?: number;
        }
      ): boolean => {
        if (!messageId) return false;
        const targetIndex = safeMessages.findIndex((m) => m._id === messageId);
        if (targetIndex < 0) return false;

        const container = messagesContainerRef.current;
        const behavior = options?.behavior ?? 'smooth';
        const highlightClasses = options?.highlightClasses ?? DEFAULT_HIGHLIGHT_CLASSES;
        const duration = options?.highlightDurationMs ?? 1400;

        const applyHighlight = (el: HTMLElement) => {
          if (!highlightClasses.length) return;
          el.classList.add(...highlightClasses);
          window.setTimeout(() => {
            el.classList.remove(...highlightClasses);
          }, duration);
        };

        const existingEl = document.getElementById(`msg-${messageId}`);
        if (existingEl && container) {
          scrollElementToCenterInContainer(container, existingEl, behavior);
          applyHighlight(existingEl);
          return true;
        }

        if (!container) return false;

        // 目标不在当前虚拟窗口内：先强制展开包含目标，再按估算偏移跳转并在下一帧精确定位
        const metrics = heightMetricsRef.current;
        const approxTop = computeCenteredScrollTop(
          metrics.offsets,
          metrics.heights,
          targetIndex,
          container.clientHeight || 600
        );
        setForcedIncludeIndex(targetIndex);
        container.scrollTop = approxTop;
        setViewportState({
          scrollTop: approxTop,
          viewportHeight: container.clientHeight || 600,
        });

        clearScrollToMsgTimers();
        scrollToMsgTimersRef.current.raf1 = requestAnimationFrame(() => {
          scrollToMsgTimersRef.current.raf1 = 0;
          scrollToMsgTimersRef.current.raf2 = requestAnimationFrame(() => {
            scrollToMsgTimersRef.current.raf2 = 0;
            const mountedEl = document.getElementById(`msg-${messageId}`);
            if (mountedEl && container.isConnected) {
              scrollElementToCenterInContainer(container, mountedEl, 'auto');
              applyHighlight(mountedEl);
              onScrollMetricsChange?.();
            }
            scrollToMsgTimersRef.current.releaseTimer = window.setTimeout(() => {
              scrollToMsgTimersRef.current.releaseTimer = 0;
              setForcedIncludeIndex((cur) => (cur === targetIndex ? null : cur));
            }, 600);
          });
        });

        return true;
      },
      [safeMessages, messagesContainerRef, onScrollMetricsChange, clearScrollToMsgTimers]
    );

    // 虚拟滚动安全滚底：远距离先无感预跳靠近底部，配合短时贴底稳定窗消除未测高行的二次回弹
    const scrollToBottomImpl = useCallback(
      (behavior: ScrollBehavior = 'smooth') => {
        clearScrollBottomTimers();
        const container = messagesContainerRef.current;
        if (!container || !container.isConnected) return;

        armPinBottom(800);
        const resolved = resolveScrollBehavior(behavior);
        const plan = resolveBottomScrollPlan({
          scrollHeight: container.scrollHeight,
          scrollTop: container.scrollTop,
          clientHeight: container.clientHeight,
          preferredBehavior: resolved,
        });

        const snapFlushToBottom = () => {
          if (!container.isConnected || pinBottomUntilRef.current <= Date.now()) return;
          const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
          if (Math.abs(container.scrollTop - maxTop) > 1) {
            container.scrollTop = maxTop;
          }
          setViewportState({ scrollTop: maxTop, viewportHeight: container.clientHeight });
          onScrollMetricsChange?.();
        };

        if (plan.jumpTop !== null) {
          container.scrollTop = plan.jumpTop;
          setViewportState({
            scrollTop: plan.jumpTop,
            viewportHeight: container.clientHeight,
          });
          scrollBottomTimersRef.current.raf1 = requestAnimationFrame(() => {
            scrollBottomTimersRef.current.raf1 = 0;
            scrollBottomTimersRef.current.raf2 = requestAnimationFrame(() => {
              scrollBottomTimersRef.current.raf2 = 0;
              if (!container.isConnected || pinBottomUntilRef.current <= Date.now()) return;
              const targetTop = Math.max(0, container.scrollHeight - container.clientHeight);
              container.scrollTo({ top: targetTop, behavior: plan.followBehavior });
            });
          });
        } else if (resolved === 'auto') {
          const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
          container.scrollTop = maxTop;
          setViewportState({ scrollTop: maxTop, viewportHeight: container.clientHeight });
          onScrollMetricsChange?.();
          scrollBottomTimersRef.current.raf1 = requestAnimationFrame(() => {
            scrollBottomTimersRef.current.raf1 = 0;
            scrollBottomTimersRef.current.raf2 = requestAnimationFrame(() => {
              scrollBottomTimersRef.current.raf2 = 0;
              snapFlushToBottom();
            });
          });
        } else {
          const targetTop = Math.max(0, container.scrollHeight - container.clientHeight);
          container.scrollTo({ top: targetTop, behavior: 'smooth' });
        }

        scrollBottomTimersRef.current.settleTimer = window.setTimeout(() => {
          scrollBottomTimersRef.current.settleTimer = 0;
          snapFlushToBottom();
        }, resolved === 'auto' ? 180 : 520);
      },
      [messagesContainerRef, onScrollMetricsChange, clearScrollBottomTimers, armPinBottom]
    );

    useImperativeHandle(
      ref,
      () => ({
        scrollToMessage: scrollToMessageImpl,
        scrollToBottom: scrollToBottomImpl,
        syncViewport: syncViewportImpl,
      }),
      [scrollToMessageImpl, scrollToBottomImpl, syncViewportImpl]
    );

    // 初始进入房间 / 新消息自动滚底逻辑
    const lastMessageIdRef = useRef<string | null>(null);
    const prevRoomIdRef = useRef<string | undefined>(undefined);
    const hasScrolledInitialRef = useRef<boolean>(false);
    const handledEpochRef = useRef<number>(-1);

    useEffect(() => {
      if (prevRoomIdRef.current !== roomId) {
        lastMessageIdRef.current = null;
        prevRoomIdRef.current = roomId;
        hasScrolledInitialRef.current = false;
        handledEpochRef.current = -1;
      }

      if (safeMessages.length === 0) {
        lastMessageIdRef.current = null;
        return;
      }

      const lastMsg = safeMessages[safeMessages.length - 1];
      const lastMsgStableKey = getStableMessageRenderKey(lastMsg);
      const prevLastMsgId = lastMessageIdRef.current;
      let raf1 = 0;
      let raf2 = 0;

      const scrollToBottomInstant = () => {
        const container = messagesContainerRef.current;
        if (!container) return;
        armPinBottom(750);
        const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
        container.scrollTop = maxTop;
        setViewportState({ scrollTop: maxTop, viewportHeight: container.clientHeight });
        onScrollMetricsChange?.();
      };

      const isInitialOrServerRefresh =
        !hasScrolledInitialRef.current || handledEpochRef.current !== initialLoadEpoch;

      if (isInitialOrServerRefresh) {
        const isVeryFirstForRoom = !hasScrolledInitialRef.current;
        const savedAnchor = isVeryFirstForRoom ? getSavedScrollAnchor?.() ?? null : null;
        const container = messagesContainerRef.current;
        const currentMetrics = container
          ? computeChatScrollMetrics({
              scrollTop: container.scrollTop,
              scrollHeight: container.scrollHeight,
              clientHeight: container.clientHeight,
            })
          : null;

        hasScrolledInitialRef.current = true;
        handledEpochRef.current = initialLoadEpoch;

        if (savedAnchor) {
          raf1 = requestAnimationFrame(() => {
            if (container && container.isConnected) {
              setViewportState({
                scrollTop: container.scrollTop,
                viewportHeight: container.clientHeight,
              });
            }
            onInitialScrollSettled?.();
            onScrollMetricsChange?.();
          });
        } else {
          const wasNearBottom = isVeryFirstForRoom || !currentMetrics || currentMetrics.isAtBottom;

          if (wasNearBottom) {
            raf1 = requestAnimationFrame(() => {
              raf2 = requestAnimationFrame(() => {
                if (isVeryFirstForRoom && initialUnreadCount > 0 && lastSeenMs > 0) {
                  const firstUnreadIdx = safeMessages.findIndex(
                    (m) => getMessageTimestampMs(m.createdAt) > lastSeenMs
                  );
                  if (firstUnreadIdx >= 0) {
                    const targetId = safeMessages[firstUnreadIdx]._id;
                    const jumped = scrollToMessageImpl(targetId, {
                      behavior: 'auto',
                      highlightClasses: [],
                    });
                    if (!jumped) scrollToBottomInstant();
                  } else {
                    scrollToBottomInstant();
                  }
                } else {
                  scrollToBottomInstant();
                }
                onInitialScrollSettled?.();
              });
            });
          } else {
            onInitialScrollSettled?.();
            onScrollMetricsChange?.();
          }
        }
      } else if (lastMsg && lastMsgStableKey !== prevLastMsgId) {
        if (isPrependingRef?.current) {
          return undefined;
        }
        const isSelf = checkIsSelfMessage(lastMsg);
        const container = messagesContainerRef.current;
        const isPinnedActive = pinBottomUntilRef.current > Date.now();
        const isAtBottom =
          isPinnedActive ||
          !container ||
          computeChatScrollMetrics({
            scrollTop: container.scrollTop,
            scrollHeight: container.scrollHeight,
            clientHeight: container.clientHeight,
          }).isAtBottom;

        if (shouldAutoScrollOnNewMessage({ isSelf, isAtBottom })) {
          armPinBottom(750);
          raf1 = requestAnimationFrame(() => {
            raf2 = requestAnimationFrame(() => {
              scrollToBottomInstant();
            });
          });
        } else {
          onScrollMetricsChange?.();
        }
      }

      if (lastMsg) {
        lastMessageIdRef.current = lastMsgStableKey;
      }

      return () => {
        if (raf1) cancelAnimationFrame(raf1);
        if (raf2) cancelAnimationFrame(raf2);
      };
    }, [
      safeMessages,
      checkIsSelfMessage,
      roomId,
      initialUnreadCount,
      lastSeenMs,
      messagesContainerRef,
      initialLoadEpoch,
      onInitialScrollSettled,
      getSavedScrollAnchor,
      onScrollMetricsChange,
      scrollToMessageImpl,
      isPrependingRef,
      armPinBottom,
    ]);

    const handleShare = useCallback(
      async (message: Message) => {
        const ok = await copyTextWithPermission(message.content);
        if (ok) {
          toast.success(t('chat.copied'));
        } else {
          toast.error(t('common.error'));
        }
      },
      [t]
    );

    const handleMessageLongPress = useCallback(
      (message: Message, position: { x: number; y: number }) => {
        const translateCtrl = message._id
          ? translateRegistryRef.current.get(message._id) ?? null
          : null;
        setContextMenu({ visible: true, x: position.x, y: position.y, message, translateCtrl });
      },
      []
    );

    const getMenuItems = useCallback(
      (
        message: Message,
        translateCtrl: {
          toggleTranslate: () => void;
          isTranslated: boolean;
          isTranslatable: boolean;
        } | null
      ): MenuItem[] => {
        const isSelf = checkIsSelfMessage(message);
        const canRecall =
          isSelf &&
          !message.isRecalled &&
          Date.now() - getMessageTimestampMs(message.createdAt) <= 5 * 60 * 1000;
        const canDelete = isSelf && !message.isDeleted;

        const items: MenuItem[] = [
          { key: 'reply', label: t('chat.reply'), onClick: () => onReply(message) },
          { key: 'share', label: t('chat.share'), onClick: () => handleShare(message) },
        ];

        if (!message.isRecalled && onOpenPat) {
          const pObj =
            typeof message.personaId === 'object' && message.personaId !== null
              ? message.personaId
              : null;
          const isAiMsg = Boolean(message.metadata?.isAiReply || message.aiPersonaId || pObj?.isAi);
          const targetName =
            pObj?.displayName ||
            pObj?.name ||
            (message.metadata?.aiPersonaName as string) ||
            '对方';
          const targetId = String(
            (isAiMsg ? message.aiPersonaId || message.metadata?.aiPersonaId : null) ||
              pObj?._id ||
              ''
          );
          const targetUserId = typeof message.userId === 'object' ? message.userId?._id : undefined;
          items.splice(1, 0, {
            key: 'pat',
            label: '拍一拍',
            onClick: () =>
              onOpenPat({
                id: targetId,
                name: targetName,
                userId: isAiMsg ? undefined : targetUserId,
                isAi: isAiMsg,
                category: isAiMsg ? 'ai' : pObj?.category,
                roleMode: pObj?.roleMode,
                aiOrigin:
                  pObj?.aiOrigin ?? (message.metadata?.personaAiOrigin as string | null) ?? null,
                instanceNumber:
                  pObj?.instanceNumber ??
                  (message.metadata?.personaInstanceNumber as number | null) ??
                  null,
                sameNameNumber: pObj?.sameNameNumber ?? null,
              }),
          });
        }

        if (translateCtrl?.isTranslatable) {
          items.splice(1, 0, {
            key: 'translate',
            label: translateCtrl.isTranslated
              ? t('translate.restore', '还原原文')
              : t('translate.action', '智能翻译'),
            onClick: () => translateCtrl.toggleTranslate(),
          });
        }

        if (roomId && (isRoomAdmin || isRoomOwner)) {
          const isPinned = pinnedMessages.some(
            (pm) => pm.messageId?.toString() === message._id?.toString()
          );
          if (isPinned) {
            items.push({
              key: 'unpin',
              label: t('chat.unpin'),
              onClick: () => onUnpinMessage?.(message._id),
            });
          } else {
            items.push({
              key: 'pin',
              label: t('chat.pin'),
              onClick: () => onPinMessage?.(message._id),
            });
          }
        }

        if (canRecall) {
          items.push({ key: 'recall', label: t('chat.recall'), onClick: () => onRecall(message) });
        }

        if (canDelete) {
          items.push({
            key: 'delete',
            label: t('chat.deleteSelf'),
            danger: true,
            onClick: () => onDeleteSelf(message),
          });
        }

        return items;
      },
      [
        checkIsSelfMessage,
        onReply,
        onOpenPat,
        handleShare,
        onRecall,
        onDeleteSelf,
        roomId,
        isRoomAdmin,
        isRoomOwner,
        pinnedMessages,
        onPinMessage,
        onUnpinMessage,
        t,
      ]
    );

    const handleTranslate = useCallback(
      async (content: string, msgId: string) => {
        if (translatingMsgId === msgId) return;
        setTranslatingMsgId(msgId);
        try {
          const translated = await smartConvert(content);
          toast.success(translated, { duration: 5000 });
        } catch {
          toast.error(t('translate.failed'));
        } finally {
          setTranslatingMsgId(null);
        }
      },
      [translatingMsgId, t]
    );

    const menuItems = useMemo(
      () =>
        contextMenu.visible && contextMenu.message
          ? getMenuItems(contextMenu.message, contextMenu.translateCtrl)
          : [],
      [contextMenu.visible, contextMenu.message, contextMenu.translateCtrl, getMenuItems]
    );

    if (safeMessages.length === 0) {
      return (
        <div className="text-center text-gray-400 dark:text-gray-500 py-8">
          {t('chat.noMessages')}
        </div>
      );
    }

    const totalCount = safeMessages.length;
    const recentEagerCutoff = Math.max(0, totalCount - 20);
    const renderedRows: React.ReactNode[] = [];
    for (let i = virtualWindow.startIndex; i <= virtualWindow.endIndex; i++) {
      const desc = rowDescriptors[i];
      if (!desc) continue;
      renderedRows.push(
        <MessageListRow
          key={desc.rowKey}
          msg={desc.msg}
          rowKey={desc.rowKey}
          index={i}
          showDivider={desc.showDivider}
          showLastReadDivider={desc.showLastReadDivider}
          isSelf={desc.isSelf}
          isMobile={isMobile}
          shouldAnimate={liveAnimatedKeys.has(desc.rowKey)}
          preferLazyImage={i < recentEagerCutoff}
          nowMs={nowMs}
          selectedPersona={selectedPersona}
          navigate={navigate}
          onTranslate={handleTranslate}
          translatingMsgId={translatingMsgId === desc.msg._id ? translatingMsgId : null}
          onLongPress={handleMessageLongPress}
          onReply={onReply}
          onRegisterTranslate={registerTranslateControl}
          onOpenRedPacket={onOpenRedPacket}
          roomBannedWords={roomBannedWords}
          roomAllowSensitiveImages={roomAllowSensitiveImages}
          onOpenImageLightbox={onOpenImageLightbox}
          onOpenPat={onOpenPat}
          onJumpToMessage={onJumpToMessage}
          observeRowElement={observeRowElement}
          mentionCandidates={mentionCandidates}
          onMentionClick={handleMentionClick}
        />
      );
    }

    return (
      <div className="w-full">
        {virtualWindow.topSpacerHeight > 0 && (
          <div
            aria-hidden="true"
            style={{ height: `${virtualWindow.topSpacerHeight}px` }}
            className="w-full pointer-events-none"
          />
        )}
        {renderedRows}
        {virtualWindow.bottomSpacerHeight > 0 && (
          <div
            aria-hidden="true"
            style={{ height: `${virtualWindow.bottomSpacerHeight}px` }}
            className="w-full pointer-events-none"
          />
        )}
        <div ref={messagesEndRef} />

        <ContextMenu
          visible={contextMenu.visible}
          x={contextMenu.x}
          y={contextMenu.y}
          items={menuItems}
          onClose={closeContextMenu}
          theme="dark"
        />
      </div>
    );
  }
);

MessageListInner.displayName = 'MessageList';

export const MessageList = React.memo(MessageListInner);
MessageList.displayName = 'MessageList';
