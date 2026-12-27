// client/src/components/chat/MessageList.tsx
// 聊天消息列表组件（React.memo 隔离重渲染，支持未读分割线、时间分组、表情/礼物/红包/动作/拍一拍/普通消息及右键菜单）

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import AvatarFrame from '../common/AvatarFrame';
import { ContextMenu, type MenuItem } from '../common/ContextMenu';
import { RoleIdentityBadges, SpeakModeTag } from '../common/RoleBadge';
import { EmojiMessage } from '../emoji/EmojiMessage';
import { GiftMessage } from '../gift/GiftMessage';
import { RedPacketMessage } from '../redpacket/RedPacketMessage';
import { MessageBubble } from './MessageBubble';
import {
  formatDividerTime,
  getFrameNameFromUrl,
  isGiftMessage,
  isMusicMessage,
  isRedPacketMessage,
  messageVariants,
  pageVariants,
  patMessageVariants,
  shouldShowTimeDivider,
} from './chatHomeHelpers';

import {
  computeChatScrollMetrics,
  scrollElementToCenterInContainer,
  shouldAutoScrollOnNewMessage,
  type ChatScrollAnchor,
} from '../../utils/scrollHelpers';

const VirtualMessageItem: React.FC<{
  id: string;
  children: React.ReactNode;
  estimatedHeight?: number;
  keepAlive?: boolean;
}> = ({ id, children }) => {
  return (
    <div id={`msg-${id}`} data-message-id={id}>
      {children}
    </div>
  );
};

interface MessageListUserRef {
  uid?: string | null;
  _id?: string | null;
}

interface PinnedMessageRef {
  messageId?: string | { toString(): string } | null;
}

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
  onOpenPat?: (target: {
    id: string;
    name: string;
    userId?: string;
    isAi?: boolean;
    category?: string;
    roleMode?: string;
    aiOrigin?: string | null;
    instanceNumber?: number | null;
    sameNameNumber?: number | null;
  }) => void;
  onJumpToMessage?: (messageId: string) => void;
}

const MessageListBase: React.FC<MessageListProps> = ({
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
}) => {
  const { t } = useI18n();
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

  const lastMessageIdRef = useRef<string | null>(null);
  const prevRoomIdRef = useRef<string | undefined>(undefined);
  const hasScrolledInitialRef = useRef<boolean>(false);
  const handledEpochRef = useRef<number>(-1);

  useEffect(() => {
    // 切换聊天室时重置
    if (prevRoomIdRef.current !== roomId) {
      lastMessageIdRef.current = null;
      prevRoomIdRef.current = roomId;
      hasScrolledInitialRef.current = false;
      handledEpochRef.current = -1;
    }

    if (messages.length === 0) {
      lastMessageIdRef.current = null;
      return;
    }

    const lastMsg = messages[messages.length - 1];
    const lastMsgStableKey = getStableMessageRenderKey(lastMsg);
    const prevLastMsgId = lastMessageIdRef.current;
    let raf1 = 0;
    let raf2 = 0;

    const scrollToBottomInstant = () => {
      const container = messagesContainerRef.current;
      if (!container) return;
      const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
      container.scrollTop = maxTop;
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

      // 若该会话已有已保存锚点（例如跨断点重挂载或回到曾阅读过的房间），绝不强制滚回顶部/未读线或覆盖位置
      if (savedAnchor) {
        raf1 = requestAnimationFrame(() => {
          onInitialScrollSettled?.();
          onScrollMetricsChange?.();
        });
      } else {
        const wasNearBottom = isVeryFirstForRoom || !currentMetrics || currentMetrics.isAtBottom;

        if (wasNearBottom) {
          raf1 = requestAnimationFrame(() => {
            raf2 = requestAnimationFrame(() => {
              if (isVeryFirstForRoom && initialUnreadCount > 0 && lastSeenAt) {
                const firstUnread = messages.find(
                  (m) => new Date(m.createdAt) > new Date(lastSeenAt)
                );
                const element = firstUnread
                  ? document.getElementById(`msg-${firstUnread._id}`)
                  : null;
                if (element && container) {
                  scrollElementToCenterInContainer(container, element, 'auto');
                  onScrollMetricsChange?.();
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
      // 收到或发送了全新消息（加载历史或乐观临时 ID 原地替换为真实 ID 时末尾稳定键不变，不会触发闪烁滚动）
      const isSelf = checkIsSelfMessage(lastMsg);
      const container = messagesContainerRef.current;
      const isAtBottom = !container
        ? true
        : computeChatScrollMetrics({
            scrollTop: container.scrollTop,
            scrollHeight: container.scrollHeight,
            clientHeight: container.clientHeight,
          }).isAtBottom;

      if (shouldAutoScrollOnNewMessage({ isSelf, isAtBottom })) {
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
    messages,
    checkIsSelfMessage,
    roomId,
    initialUnreadCount,
    lastSeenAt,
    messagesContainerRef,
    initialLoadEpoch,
    onInitialScrollSettled,
    getSavedScrollAnchor,
    onScrollMetricsChange,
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
        Date.now() - new Date(message.createdAt).getTime() <= 5 * 60 * 1000;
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

  if (!Array.isArray(messages) || messages.length === 0) {
    return (
      <div className="text-center text-gray-400 dark:text-gray-500 py-8">
        {t('chat.noMessages')}
      </div>
    );
  }

  const safeMessages = Array.isArray(messages) ? messages : [];

  return (
    <motion.div initial="initial" animate="animate" exit="exit" variants={pageVariants}>
      {safeMessages.map((msg, index) => {
        const prevMsg = index > 0 ? safeMessages[index - 1] : null;
        const showDivider = shouldShowTimeDivider(prevMsg, msg);

        // 渲染未读分割线
        const showLastReadDivider =
          initialUnreadCount > 0 &&
          lastSeenAt &&
          new Date(msg.createdAt) > new Date(lastSeenAt) &&
          (!prevMsg || new Date(prevMsg.createdAt) <= new Date(lastSeenAt));

        const stableKey = getStableMessageRenderKey(msg);
        return (
          <VirtualMessageItem
            key={stableKey}
            id={msg._id}
            keepAlive={isMusicMessage(msg.content) || msg.isAudio}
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

            <div className="scroll-mt-10 py-1 message-item-contain">
              {showDivider && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex justify-center my-4"
                >
                  <span className="text-[10px] text-gray-400 bg-gray-100 dark:bg-gray-800 px-3 py-1 rounded-full">
                    {formatDividerTime(new Date(msg.createdAt))}
                  </span>
                </motion.div>
              )}

              {(() => {
                if (msg.isRecalled) {
                  return (
                    <motion.div
                      variants={messageVariants}
                      initial="hidden"
                      animate="visible"
                      className="flex justify-center my-1"
                    >
                      <span className="text-xs text-gray-400 bg-gray-100 dark:bg-gray-800 px-3 py-1 rounded-full italic">
                        {msg.content}
                      </span>
                    </motion.div>
                  );
                }

                if (
                  msg.userId?._id === 'system' ||
                  msg.type === 'system' ||
                  msg.metadata?.isSystem === true
                ) {
                  const isSafetyNotice =
                    msg.metadata?.systemKind === 'persona_deleted_cleanup';
                  return (
                    <motion.div
                      variants={messageVariants}
                      initial="hidden"
                      animate="visible"
                      className="flex justify-center my-2 px-3"
                    >
                      {isSafetyNotice ? (
                        <div className="max-w-lg w-full text-center text-xs leading-relaxed text-amber-800 dark:text-amber-200 bg-amber-50/95 dark:bg-amber-950/45 border border-amber-200/90 dark:border-amber-800/60 px-4 py-2.5 rounded-2xl shadow-sm break-words">
                          <span className="font-bold mr-1">🛡️ 安全提示：</span>
                          <span>{msg.content}</span>
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400 bg-gray-100 dark:bg-gray-800 px-3 py-1 rounded-full text-center break-words">
                          {msg.content}
                        </span>
                      )}
                    </motion.div>
                  );
                }

                if (msg.isPat === true) {
                  const patIcon =
                    typeof msg.patData?.icon === 'string' && msg.patData.icon
                      ? msg.patData.icon
                      : '✨';
                  return (
                    <motion.div
                      variants={patMessageVariants}
                      initial="hidden"
                      animate="visible"
                      exit="exit"
                      className="flex justify-center my-1.5 px-4"
                    >
                      <span className="max-w-full text-center text-xs text-purple-700 dark:text-purple-300 bg-purple-50/90 dark:bg-purple-900/35 border border-purple-200/70 dark:border-purple-700/40 px-3.5 py-1 rounded-full cursor-default shadow-sm break-words">
                        <span className="mr-1">{patIcon}</span>
                        <span>{applyRoomWordFilter(msg.content, roomBannedWords)}</span>
                      </span>
                    </motion.div>
                  );
                }

                if (msg.isAction) {
                  const pObj =
                    typeof msg.personaId === 'object' && msg.personaId !== null
                      ? msg.personaId
                      : null;
                  const isActionAi = Boolean(
                    msg.metadata?.isAiReply || msg.aiPersonaId || pObj?.isAi
                  );
                  const senderName = formatPersonaNameWithNumber(
                    {
                      name: pObj?.name || (msg.metadata?.aiPersonaName as string) || undefined,
                      displayName:
                        pObj?.displayName ||
                        (msg.metadata?.personaDisplayName as string) ||
                        undefined,
                      category: isActionAi
                        ? 'ai'
                        : pObj?.category ?? (msg.metadata?.personaCategory as string | undefined),
                      roleMode: pObj?.roleMode ?? (msg.metadata?.personaRoleMode as string | undefined),
                      aiOrigin:
                        pObj?.aiOrigin ??
                        (msg.metadata?.personaAiOrigin as string | null | undefined),
                      isAi: isActionAi,
                      instanceNumber:
                        pObj?.instanceNumber ??
                        (msg.metadata?.personaInstanceNumber as number | null | undefined),
                      sameNameNumber: pObj?.sameNameNumber,
                    },
                    '未知用户'
                  );
                  return (
                    <motion.div
                      variants={messageVariants}
                      initial="hidden"
                      animate="visible"
                      className="flex justify-center my-1"
                    >
                      <span className="text-xs text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-900/30 px-3 py-1 rounded-full">
                        * {senderName} {applyRoomWordFilter(msg.content, roomBannedWords)} *
                      </span>
                    </motion.div>
                  );
                }

                // 🎨 表情消息
                if (msg.isEmoji && msg.emojiUrl) {
                  const pObj =
                    typeof msg.personaId === 'object' && msg.personaId !== null
                      ? msg.personaId
                      : null;
                  const pId =
                    pObj?._id || (typeof msg.personaId === 'string' ? msg.personaId : undefined);
                  const isSelf = checkIsSelfMessage(msg);
                  const senderName = pObj?.displayName || pObj?.name || '未知用户';
                  const avatarUrl = pObj?.avatar || DEFAULT_AVATAR_URL;
                  const frameName = getFrameNameFromUrl(
                    pObj?.avatarFrame || pObj?.equipped?.avatarFrame
                  );

                  return (
                    <motion.div
                      key={msg._id}
                      variants={messageVariants}
                      initial="hidden"
                      animate="visible"
                      exit="exit"
                      className={`flex items-start gap-2 ${isSelf ? 'justify-end' : ''}`}
                    >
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
                          <span className="text-[10px] text-gray-400">
                            {new Date(msg.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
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
                    </motion.div>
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
                  const isSelf = checkIsSelfMessage(msg);
                  return (
                    <motion.div
                      key={msg._id}
                      variants={messageVariants}
                      initial="hidden"
                      animate="visible"
                      exit="exit"
                      className={`flex ${isSelf ? 'justify-end' : 'justify-start'}`}
                    >
                      <GiftMessage
                        fromPersonaName={giftData.fromPersonaName}
                        fromPersonaAvatar={giftData.fromPersonaAvatar}
                        itemName={giftData.itemName}
                        itemImage={giftData.itemImage}
                        guardValue={giftData.guardValue}
                        message={giftData.message}
                        timestamp={msg.createdAt}
                      />
                    </motion.div>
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
                  const isSelf = checkIsSelfMessage(msg);
                  const expiresAt = redpacketData.expiresAt;
                  const isExpired = new Date() > new Date(expiresAt);
                  const isFinished = redpacketData.status === 'finished';
                  const hasClaimed = redpacketData.hasClaimed || false;
                  const packetType = redpacketData.redPacketType || redpacketData.type;
                  return (
                    <motion.div
                      key={msg._id}
                      variants={messageVariants}
                      initial="hidden"
                      animate="visible"
                      exit="exit"
                      className={`flex ${isSelf ? 'justify-end' : 'justify-start'}`}
                    >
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
                    </motion.div>
                  );
                }

                const isSelf = checkIsSelfMessage(msg);

                return (
                  <MessageBubble
                    key={stableKey}
                    message={msg}
                    isSelf={isSelf}
                    isMobile={isMobile}
                    navigate={navigate}
                    selectedPersona={selectedPersona}
                    onTranslate={handleTranslate}
                    translatingMsgId={translatingMsgId}
                    onLongPress={handleMessageLongPress}
                    onReply={onReply}
                    onRegisterTranslate={registerTranslateControl}
                    roomBannedWords={roomBannedWords}
                    roomAllowSensitiveImages={roomAllowSensitiveImages}
                    onOpenImageLightbox={onOpenImageLightbox}
                    onOpenPat={onOpenPat}
                    onJumpToMessage={onJumpToMessage}
                  />
                );
              })()}
            </div>
          </VirtualMessageItem>
        );
      })}
      <div ref={messagesEndRef} />

      <ContextMenu
        visible={contextMenu.visible}
        x={contextMenu.x}
        y={contextMenu.y}
        items={
          contextMenu.message ? getMenuItems(contextMenu.message, contextMenu.translateCtrl) : []
        }
        onClose={() => setContextMenu({ ...contextMenu, visible: false })}
        theme="dark"
      />
    </motion.div>
  );
};

export const MessageList = React.memo(MessageListBase);
MessageList.displayName = 'MessageList';
