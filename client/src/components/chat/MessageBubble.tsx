// client/src/components/chat/MessageBubble.tsx
// 聊天消息气泡组件（React.memo 隔离重渲染，支持左/右滑回复、长按菜单、翻译、富媒体卡片与引用定位）

import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { motion } from 'framer-motion';
import { useLongPress } from '../../hooks/useLongPress';
import { useMessageTranslation } from '../../hooks/useMessageTranslation';
import type { Message, Persona } from '../../services/api';
import { extractUrls } from '../../utils/linkParser';
import { parseReplyPreview } from '../../utils/replyPreview';
import { parseCodeBundleContent } from '../../utils/codeSandboxHelpers';
import { Loader2 } from 'lucide-react';
import { applyRoomWordFilter } from '../../utils/bannedWordFilter';
import { isMessageSending } from '../../utils/optimisticMessageHelpers';
import type { MentionPersonaCandidate, MentionSegment } from '../../utils/mentionHelper';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import AvatarFrame from '../common/AvatarFrame';
import SafeImage from '../common/SafeImage';
import { RoleIdentityBadges, SpeakModeTag } from '../common/RoleBadge';
import LinkPreviewContainer from './LinkPreviewContainer';
import TranslatableMessage, { BubbleOuterActions } from './TranslatableMessage';
import CodeBundleCard from './CodeBundleCard';
import {
  formatBubbleTime,
  getFrameNameFromUrl,
  isMusicMessage,
  messageVariants,
} from './chatHomeHelpers';

export interface MessageBubbleProps {
  message: Message;
  isSelf: boolean;
  isMobile: boolean;
  navigate: (path: string) => void;
  selectedPersona: Persona | null;
  onTranslate: (content: string, msgId: string) => void;
  translatingMsgId: string | null;
  onLongPress: (message: Message, position: { x: number; y: number }) => void;
  onReply: (message: Message) => void;
  onRegisterTranslate?: (
    msgId: string,
    ctrl: { toggleTranslate: () => void; isTranslated: boolean; isTranslatable: boolean } | null
  ) => void;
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
  /** 仅对实时新到达的消息播放弹簧入场动画，虚拟化回滚挂载的历史行使用零开销静态容器 */
  shouldAnimate?: boolean;
  /** 历史消息图片启用 lazy 加载，降低长列表滚动时的解码与内存压力 */
  preferLazyImage?: boolean;
  /** 房间与历史消息中可解析的 @提及 角色候选目录（需引用稳定以保持 memo 性能） */
  mentionCandidates?: MentionPersonaCandidate[];
  onMentionClick?: (segment: Extract<MentionSegment, { type: 'mention' }>) => void;
}

const MessageBubbleBase: React.FC<MessageBubbleProps> = ({
  message,
  isSelf,
  navigate,
  selectedPersona,
  onLongPress,
  onReply,
  onRegisterTranslate,
  roomBannedWords,
  roomAllowSensitiveImages = false,
  onOpenImageLightbox,
  onOpenPat,
  onJumpToMessage,
  shouldAnimate = false,
  preferLazyImage = false,
  mentionCandidates,
  onMentionClick,
}) => {
  const maskedContent = useMemo(
    () => applyRoomWordFilter(message.content, roomBannedWords),
    [message.content, roomBannedWords]
  );
  const urls = useMemo(() => extractUrls(maskedContent), [maskedContent]);
  const dragRef = useRef<HTMLDivElement>(null);
  const swipeIconRef = useRef<HTMLDivElement>(null);
  const swipeStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    dx: number;
    axis: 'none' | 'x' | 'y';
  }>({ active: false, pointerId: null, startX: 0, startY: 0, dx: 0, axis: 'none' });
  const clickTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDoubleClickRef = useRef(false);
  const codeBundle = useMemo(() => {
    if (message.type !== 'code_bundle' && !message.content.includes('"code_bundle"')) {
      return null;
    }
    return parseCodeBundleContent(message.content);
  }, [message.content, message.type]);

  const { containerRef: translationContainerRef, controller: translation } =
    useMessageTranslation({
      content: maskedContent,
      isAudio: message.isAudio,
      disabled: Boolean(codeBundle),
      isOwn: isSelf,
    });

  const {
    handleTranslate: toggleTranslateMessage,
    isTranslated,
    isTranslatable,
  } = translation;

  useEffect(() => {
    if (!onRegisterTranslate || !message._id) return;
    onRegisterTranslate(message._id, {
      toggleTranslate: () => {
        void toggleTranslateMessage();
      },
      isTranslated,
      isTranslatable,
    });
    return () => {
      onRegisterTranslate(message._id, null);
    };
  }, [message._id, onRegisterTranslate, toggleTranslateMessage, isTranslatable, isTranslated]);

  useEffect(() => {
    return () => {
      if (clickTimeoutRef.current) {
        clearTimeout(clickTimeoutRef.current);
        clickTimeoutRef.current = null;
      }
    };
  }, []);

  const musicCheck = useMemo(() => {
    if (codeBundle) return false;
    return isMusicMessage(message.content);
  }, [codeBundle, message.content]);
  const isRichCard = musicCheck || Boolean(codeBundle);

  const lastLongPressAtRef = useRef(0);
  const shouldSuppressMentionClick = useCallback(
    () => Date.now() - lastLongPressAtRef.current < 650,
    []
  );

  const longPressProps = useLongPress({
    duration: 500,
    enableMobile: true,
    enableContextMenu: true,
    onLongPress: (_e, pos) => {
      lastLongPressAtRef.current = Date.now();
      if (pos) onLongPress(message, pos);
    },
  });

  const senderDisplayName = useMemo(() => {
    const pObj =
      typeof message.personaId === 'object' && message.personaId !== null
        ? message.personaId
        : null;
    return (
      pObj?.displayName ||
      pObj?.name ||
      (message.metadata?.aiPersonaName as string) ||
      '未知用户'
    );
  }, [message.personaId, message.metadata?.aiPersonaName]);

  const formattedTime = useMemo(() => formatBubbleTime(message.createdAt), [message.createdAt]);

  const replyPreview = useMemo(
    () => (message.replyTo ? parseReplyPreview(message.replyTo) : null),
    [message.replyTo]
  );

  const frameName = useMemo((): string | null => {
    const pObj =
      typeof message.personaId === 'object' && message.personaId !== null
        ? message.personaId
        : null;
    const frameUrl = pObj?.avatarFrame || pObj?.equipped?.avatarFrame;
    return getFrameNameFromUrl(frameUrl);
  }, [message.personaId]);

  const isAiReply = Boolean(
    message.metadata?.isAiReply ||
      message.aiPersonaId ||
      (typeof message.personaId === 'object' && message.personaId?.isAi)
  );
  const isSelfMode = message.speakMode === 'self' || message.metadata?.speakerMode === 'self';

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (isDoubleClickRef.current || isAiReply) return;

      clickTimeoutRef.current = setTimeout(() => {
        if (!isDoubleClickRef.current && message.personaId?._id) {
          navigate(`/persona/${message.personaId._id}`);
        }
        clickTimeoutRef.current = null;
      }, 250);
    },
    [message.personaId, navigate, isAiReply]
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();

      if (clickTimeoutRef.current) {
        clearTimeout(clickTimeoutRef.current);
        clickTimeoutRef.current = null;
      }

      isDoubleClickRef.current = true;

      if (message.isRecalled) {
        setTimeout(() => {
          isDoubleClickRef.current = false;
        }, 300);
        return;
      }

      const rId = typeof message.roomId === 'string' ? message.roomId : message.roomId?._id;
      if (!rId) {
        setTimeout(() => {
          isDoubleClickRef.current = false;
        }, 300);
        return;
      }

      const pObj =
        typeof message.personaId === 'object' && message.personaId !== null
          ? message.personaId
          : null;
      const targetId = String(
        (isAiReply ? message.aiPersonaId || message.metadata?.aiPersonaId : null) ||
          pObj?._id ||
          ''
      );
      const targetUserId = typeof message.userId === 'object' ? message.userId?._id : undefined;

      onOpenPat?.({
        id: targetId,
        name: senderDisplayName,
        userId: isAiReply ? undefined : targetUserId,
        isAi: isAiReply,
        category: isAiReply ? 'ai' : pObj?.category,
        roleMode: pObj?.roleMode,
        aiOrigin: pObj?.aiOrigin ?? (message.metadata?.personaAiOrigin as string | null) ?? null,
        instanceNumber:
          pObj?.instanceNumber ?? (message.metadata?.personaInstanceNumber as number | null) ?? null,
        sameNameNumber: pObj?.sameNameNumber ?? null,
      });

      setTimeout(() => {
        isDoubleClickRef.current = false;
      }, 400);
    },
    [message, senderDisplayName, isAiReply, onOpenPat]
  );

  // ========== 轴锁定丝滑滑动回复（零 React 重渲染，不抢占纵向滚动，不回弹打架） ==========
  const applySwipeVisual = useCallback((dx: number, animated: boolean) => {
    const bubbleEl = dragRef.current;
    const iconEl = swipeIconRef.current;
    const transition = animated ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
    if (bubbleEl) {
      bubbleEl.style.transition = transition;
      bubbleEl.style.transform = dx === 0 ? '' : `translate3d(${dx}px, 0, 0)`;
    }
    if (iconEl) {
      const progress = Math.min(1, Math.abs(dx) / 52);
      iconEl.style.transition = animated ? 'opacity 180ms ease, transform 180ms ease' : 'none';
      iconEl.style.opacity = String(progress);
      iconEl.style.transform = `translateY(-50%) scale(${0.65 + progress * 0.35})`;
    }
  }, []);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (e.touches.length !== 1 || message.isRecalled) return;
      const t0 = e.touches[0];
      swipeStateRef.current = {
        active: true,
        pointerId: null,
        startX: t0.clientX,
        startY: t0.clientY,
        dx: 0,
        axis: 'none',
      };
    },
    [message.isRecalled]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const st = swipeStateRef.current;
      if (!st.active || e.touches.length !== 1) return;
      const t0 = e.touches[0];
      const rawDx = t0.clientX - st.startX;
      const rawDy = t0.clientY - st.startY;

      if (st.axis === 'none') {
        if (Math.abs(rawDy) > 10 && Math.abs(rawDy) >= Math.abs(rawDx)) {
          // 判定为纵向滚动，立即放弃横向手势
          st.axis = 'y';
          st.active = false;
          return;
        }
        if (Math.abs(rawDx) > 12 && Math.abs(rawDx) > Math.abs(rawDy) * 1.35) {
          st.axis = 'x';
        } else {
          return;
        }
      }

      if (st.axis !== 'x') return;

      const maxDrag = 72;
      const clampedDx = isSelf
        ? Math.max(-maxDrag, Math.min(0, rawDx))
        : Math.min(maxDrag, Math.max(0, rawDx));

      if (clampedDx !== 0) {
        st.dx = clampedDx;
        applySwipeVisual(clampedDx, false);
      }
    },
    [isSelf, applySwipeVisual]
  );

  const finishSwipe = useCallback(() => {
    const st = swipeStateRef.current;
    const finalDx = st.dx;
    const wasHorizontal = st.axis === 'x';
    st.active = false;
    st.axis = 'none';
    st.dx = 0;

    if (wasHorizontal) {
      applySwipeVisual(0, true);
      if (Math.abs(finalDx) >= 52) {
        onReply(message);
        if (typeof window !== 'undefined' && window.navigator?.vibrate) {
          window.navigator.vibrate(30);
        }
      }
    }
  }, [applySwipeVisual, onReply, message]);

  const getBubbleClasses = useCallback(() => {
    if (isRichCard) {
      return 'relative p-0 rounded-xl max-w-full transition-shadow duration-200 select-text touch-pan-y';
    }
    const baseClasses =
      'relative px-4 py-2.5 rounded-2xl max-w-full transition-shadow duration-200 select-text touch-pan-y';
    if (isSelf) {
      return `${baseClasses} bg-gradient-to-r from-blue-500 to-cyan-500 text-white rounded-br-md shadow-md`;
    }
    return `${baseClasses} bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 rounded-bl-md shadow-sm hover:shadow-md`;
  }, [isSelf, isRichCard]);

  const rowClassName = `flex items-start gap-2 ${isSelf ? 'justify-end' : ''} group relative`;
  const bubbleBody = (
    <>
      {!isSelf && (
        <AvatarFrame
          avatarUrl={
            typeof message.personaId === 'object'
              ? message.personaId?.avatar || DEFAULT_AVATAR_URL
              : DEFAULT_AVATAR_URL
          }
          frameName={frameName}
          size="sm"
          className="flex-shrink-0 cursor-pointer hover:scale-105 transition"
          onClick={handleClick}
          onDoubleClick={handleDoubleClick}
        />
      )}

      <div
        className={`relative flex flex-col min-w-0 ${isSelf ? 'items-end' : 'items-start'} max-w-[88%] sm:max-w-[75%]`}
      >
        {!isSelf && (
          <div
            onClick={() => {
              if (isAiReply) return;
              const pId =
                typeof message.personaId === 'object' ? message.personaId?._id : message.personaId;
              if (pId) navigate(`/persona/${pId}`);
            }}
            className={`flex items-center flex-wrap gap-1.5 mb-1 ml-1 ${isAiReply ? '' : 'cursor-pointer hover:text-blue-600 transition'}`}
          >
            <span className="text-sm font-medium text-gray-800 dark:text-gray-200">
              {senderDisplayName}
            </span>
            {typeof message.personaId === 'object' && message.personaId && (
              <RoleIdentityBadges
                category={isAiReply ? 'ai' : message.personaId.category}
                roleMode={message.personaId.roleMode}
                aiOrigin={message.personaId.aiOrigin}
                instanceNumber={message.personaId.instanceNumber}
                sameNameNumber={message.personaId.sameNameNumber}
              />
            )}
            {isAiReply && <SpeakModeTag isAi />}
            {!isAiReply && isSelfMode && <SpeakModeTag mode="self" />}
          </div>
        )}

        {isSelf && (
          <div className="flex items-center flex-wrap justify-end gap-1.5 mb-1 mr-1">
            {isSelfMode && <SpeakModeTag mode="self" />}
            {typeof message.personaId === 'object' && message.personaId && (
              <RoleIdentityBadges
                category={message.personaId.category}
                roleMode={message.personaId.roleMode}
                aiOrigin={message.personaId.aiOrigin}
                instanceNumber={message.personaId.instanceNumber}
                sameNameNumber={message.personaId.sameNameNumber}
              />
            )}
            <span className="text-sm font-medium text-blue-600 dark:text-blue-400">
              {senderDisplayName}
            </span>
          </div>
        )}

        <div
          ref={translationContainerRef}
          className={`relative group/bubble flex items-center gap-1.5 max-w-full min-w-0 ${
            isSelf ? 'flex-row-reverse' : 'flex-row'
          }`}
        >
          {/* 滑动回复提示图标（直接由 ref 控制透明度和缩放） */}
          <div
            ref={swipeIconRef}
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 z-0 flex items-center justify-center"
            style={{
              opacity: 0,
              left: isSelf ? undefined : '-32px',
              right: isSelf ? '-32px' : undefined,
            }}
            aria-hidden="true"
          >
            <div className="w-7 h-7 rounded-full bg-blue-500/15 dark:bg-blue-400/20 text-blue-600 dark:text-blue-300 flex items-center justify-center border border-blue-500/20">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2.2}
                  d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"
                />
              </svg>
            </div>
          </div>

          <div
            ref={dragRef}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={finishSwipe}
            onTouchCancel={finishSwipe}
            className={getBubbleClasses()}
            {...longPressProps}
          >
            {replyPreview && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (message.replyTo?._id) {
                    onJumpToMessage?.(message.replyTo._id);
                  }
                }}
                className={
                  isRichCard
                    ? 'w-full text-left mb-1.5 px-3 py-2 rounded-xl bg-white/95 dark:bg-gray-800/95 border border-gray-200/80 dark:border-gray-700/80 shadow-sm hover:opacity-90 transition cursor-pointer'
                    : `w-full text-left mb-2 pb-2 border-b hover:opacity-90 transition cursor-pointer ${isSelf ? 'border-white/25' : 'border-gray-200 dark:border-gray-700'}`
                }
                title="点击定位到被引用消息"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {replyPreview.thumbUrl && (
                    <img
                      src={replyPreview.thumbUrl}
                      alt={replyPreview.badge || '引用'}
                      className="w-6 h-6 rounded object-cover shrink-0"
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1 mb-0.5">
                      <svg
                        className={`w-3 h-3 shrink-0 ${
                          isRichCard || !isSelf ? 'text-gray-400' : 'text-blue-100/80'
                        }`}
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"
                        />
                      </svg>
                      <span
                        className={`text-[10px] font-medium truncate ${
                          isRichCard || !isSelf
                            ? 'text-gray-500 dark:text-gray-400'
                            : 'text-blue-100'
                        }`}
                      >
                        {message.replyTo?.senderName ? `回复 ${message.replyTo.senderName}` : '回复'}
                        {replyPreview.badge ? ` · ${replyPreview.badge}` : ''}
                      </span>
                    </div>
                    <p
                      className={`text-xs truncate ${
                        isRichCard || !isSelf
                          ? 'text-gray-600 dark:text-gray-300'
                          : 'text-blue-50/95'
                      }`}
                    >
                      {applyRoomWordFilter(replyPreview.text, roomBannedWords)}
                    </p>
                  </div>
                </div>
              </button>
            )}

            {codeBundle ? (
              <CodeBundleCard
                bundle={codeBundle}
                instanceId={message._id}
                roomKey={
                  typeof message.roomId === 'string' ? message.roomId : message.roomId?._id || ''
                }
              />
            ) : message.type === 'image' || message.metadata?.imageUrl ? (() => {
              const rawImgUrl = String(message.metadata?.imageUrl || '').trim();
              const allowHighSensitiveForMsg = Boolean(
                roomAllowSensitiveImages &&
                  (message.moderationMeta?.highSensitiveAllowed ||
                    message.metadata?.highSensitiveAllowed)
              );
              const safeImgSrc =
                message.moderationStatus === 'blocked' && !allowHighSensitiveForMsg
                  ? ''
                  : rawImgUrl;
              const canOpenLightbox = Boolean(
                safeImgSrc &&
                  !message.isRecalled &&
                  message.moderationStatus !== 'pending' &&
                  (message.moderationStatus !== 'blocked' || allowHighSensitiveForMsg)
              );
              const msgRoomId =
                typeof message.roomId === 'string' ? message.roomId : message.roomId?._id || '';
              return (
                <div className="w-[220px] sm:w-[260px]">
                  <SafeImage
                    src={safeImgSrc}
                    alt="聊天图片"
                    status={message.moderationStatus || 'safe'}
                    reason={
                      typeof message.moderationMeta?.reason === 'string'
                        ? message.moderationMeta.reason
                        : undefined
                    }
                    allowHighSensitive={allowHighSensitiveForMsg}
                    roomId={msgRoomId}
                    targetId={message._id}
                    aspectClassName="aspect-[4/3]"
                    loading={preferLazyImage ? 'lazy' : 'eager'}
                    onClick={
                      canOpenLightbox
                        ? () =>
                            onOpenImageLightbox?.(
                              safeImgSrc,
                              `${senderDisplayName} 发送的图片`
                            )
                        : undefined
                    }
                  />
                </div>
              );
            })() : (
              <TranslatableMessage
                content={maskedContent}
                isOwn={isSelf}
                isAudio={message.isAudio}
                audioUrl={message.audioUrl}
                audioDuration={message.audioDuration}
                controller={translation}
                mentions={message.mentions}
                mentionCandidates={mentionCandidates}
                onMentionClick={onMentionClick}
                shouldSuppressMentionClick={shouldSuppressMentionClick}
                className={`break-words whitespace-pre-wrap ${
                  isSelf
                    ? '[&_a]:text-yellow-200 [&_a]:underline [&_a]:hover:text-yellow-100 [&_a]:break-all'
                    : '[&_a]:text-blue-600 [&_a]:underline [&_a]:hover:text-blue-800 dark:[&_a]:text-blue-400 [&_a]:break-all'
                }`}
              />
            )}

            {!isRichCard && urls.length > 0 && <LinkPreviewContainer urls={urls} isSelf={isSelf} />}

            <div className={`flex items-center gap-1 mt-1.5 ${isSelf ? 'justify-end' : 'justify-start'}`}>
              {isMessageSending(message) && (
                <span
                  className={`inline-flex items-center gap-1 text-[10px] ${
                    isRichCard
                      ? 'text-sky-600 dark:text-sky-400'
                      : isSelf
                      ? 'text-blue-100'
                      : 'text-slate-400'
                  }`}
                >
                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                  <span>发送中</span>
                </span>
              )}
              <span
                className={`text-[10px] ${
                  isRichCard
                    ? 'text-gray-400 dark:text-gray-500 px-1'
                    : isSelf
                    ? 'text-blue-200'
                    : 'text-gray-400'
                }`}
              >
                {formattedTime}
              </span>
            </div>
          </div>

          <BubbleOuterActions
            isOwn={isSelf}
            translation={translation}
            onReply={() => onReply(message)}
          />
        </div>
      </div>

      {isSelf && (
        <AvatarFrame
          avatarUrl={
            (typeof message.personaId === 'object' && message.personaId?.avatar) ||
            selectedPersona?.avatar ||
            DEFAULT_AVATAR_URL
          }
          frameName={
            frameName ||
            getFrameNameFromUrl(
              selectedPersona?.avatarFrame || selectedPersona?.equipped?.avatarFrame
            )
          }
          size="sm"
          className="flex-shrink-0 cursor-pointer"
          onClick={handleClick}
          onDoubleClick={handleDoubleClick}
        />
      )}
    </>
  );

  if (!shouldAnimate) {
    return <div className={rowClassName}>{bubbleBody}</div>;
  }

  return (
    <motion.div
      variants={messageVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      className={rowClassName}
    >
      {bubbleBody}
    </motion.div>
  );
};

export const MessageBubble = React.memo(MessageBubbleBase);
MessageBubble.displayName = 'MessageBubble';