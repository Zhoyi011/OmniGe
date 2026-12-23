// client/src/components/chat/ChatHome.tsx
import React, { useEffect, useState, useRef, useCallback, useMemo, lazy, Suspense } from 'react';
import { useNavigate, useSearchParams, useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Joyride, type Step as JoyrideStep, type EventData } from 'react-joyride';
import { useResponsive } from '../../hooks/useResponsive';
import { useLongPress } from '../../hooks/useLongPress';
import { ContextMenu, type MenuItem } from '../common/ContextMenu';
import DesktopLayout from '../layout/DesktopLayout';
import TabletLayout from '../layout/TabletLayout';
import MobileLayout from '../layout/MobileLayout';
import CreateRoom, { CREATE_ROOM_CROP_SCOPE, CREATE_ROOM_DRAFT_KEY } from './CreateRoom';
import PrivateChat from './PrivateChat';
import FriendList from '../friends/FriendList';
import ChatInput from './ChatInput';
import LinkPreviewContainer from './LinkPreviewContainer';
import toast from 'react-hot-toast';
import { notificationService } from '../../services/Notification';
import { isGroupChatMessageSelf, isSelfAuthoredMessage } from '../../services/notificationHelpers';
import {
  getCachedRoomPersonas,
  getCachedRoomSpeakerId,
  getEffectiveIdentityFallback,
  setCachedRoomSpeakerId,
  updateIdentitySnapshot,
} from '../../services/identitySnapshot';
import { roomApi, personaApi, authApi, uploadApi, aiApi, type Room, type Persona, type Message, type ReplyToInfo } from '../../services/api';
import { socketService } from '../../services/socket';
import { extractUrls, extractStandaloneMusicUrl } from '../../utils/linkParser';
import { copyTextWithPermission } from '../../utils/clipboard';
import AvatarFrame from '../common/AvatarFrame';
import { useQuickSwitchPersona } from '../../hooks/useQuickSwitchPersona';
import { useMessageTranslation } from '../../hooks/useMessageTranslation';
import TranslatableMessage, { BubbleOuterActions } from './TranslatableMessage';
import PatPanel, { type PatSendPayload } from './PatPanel';
import { buildAiPatPrompt } from '../../utils/patActions';
import { buildMentionPayload, hasExactAtMention } from '../../utils/mentionHelper';
import { formatPersonaNameWithNumber, resolvePersonaNumber } from '../../utils/personaNumber';
import { smartConvert } from '../../services/translateApi';
import { Users, MessageCircle, Plus, Search, X, Bot, Clock, Compass, UserPlus, BellRing, Music2, Gift, Mic, Smile, Coins, Archive, History, RefreshCw, WifiOff } from 'lucide-react';
import { parseReplyPreview } from '../../utils/replyPreview';
import { buildSpeakerAwareSuggestContext } from '../../utils/replySuggestHelpers';
import MusicSearchModal from './MusicSearchModal';
import CodeUploadModal from './CodeUploadModal';
import CodeBundleCard from './CodeBundleCard';
import {
  parseCodeBundleContent,
  serializeCodeBundle,
  type CodeBundleFile,
  type SecurityScanResult,
} from '../../utils/codeSandboxHelpers';
import { ChatOriginProvider } from '../../contexts/ChatOriginContext';
import { musicApi } from '../../services/musicApi';
import { EmojiMessage } from '../emoji/EmojiMessage';
import { GiftMessage } from '../gift/GiftMessage';
import { RedPacketMessage } from '../redpacket/RedPacketMessage';
import { RedPacketDetail } from '../redpacket/RedPacketDetail';
import { RedPacketModal } from '../redpacket/RedPacketModal';
import PersonaSwitchPanel from '../common/PersonaSwitchPanel';
import { OnboardingModal, ONBOARDING_CROP_SCOPE, ONBOARDING_DRAFT_KEY } from '../onboarding/OnboardingModal';
import { userApi } from '../../services/userApi';
import { useAppData } from '../../contexts/AppDataContext';
import { useFriend } from '../../contexts/FriendContext';
import { useCropDraft } from '../../contexts/CropDraftContext';
import { useByokPrompt } from '../../contexts/ByokPromptContext';
import { AiRateLimitError, ByokRequiredError } from '../../utils/aiProxyClient';
import { supabase } from '../../lib/supabase';
import { OFFICIAL_WEIMING_PERSONA_ID } from '../../services/friendApi';
import { RoleIdentityBadges, SpeakModeTag } from '../common/RoleBadge';
import { DEFAULT_AVATAR_URL, resolvePersonaAvatar } from '../../constants/assets';
import { groupAiService, type RoomAiMember } from '../../services/groupAiService';
import { useI18n } from '../../i18n/I18nContext';
import AddFriendModal from '../friends/AddFriendModal';
import { applyRoomWordFilter, maskBannedWords } from '../../utils/bannedWordFilter';
import { uploadPostImageToCloudinary } from '../../services/cloudinaryUpload';
import {
  requestMediaModeration,
  type MediaModerationStatus,
} from '../../services/moderationService';
import SafeImage from '../common/SafeImage';
import ImageLightbox, { type LightboxImage } from '../common/ImageLightbox';
import FriendRequests from '../friends/FriendRequests';
import {
  chatArchiveDb,
  archivedToChatMessage,
  CLOUD_RETENTION_MS,
  type RoomArchiveStats,
} from '../../services/chatArchiveDb';
import {
  p2pHistorySync,
  type P2PRoomPeer,
  type P2PTransferSession,
} from '../../services/p2pHistorySync';
import { RoomArchiveModal } from './P2PHistorySyncModal';

// [ChatHome] 组件模块加载

// ========== 动画变体 ==========
const pageVariants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.3 } },
  exit: { opacity: 0, transition: { duration: 0.2 } }
};

const messageVariants = {
  hidden: { opacity: 0, y: 20, scale: 0.95 },
  visible: { 
    opacity: 1, 
    y: 0, 
    scale: 1, 
    transition: { type: 'spring' as const, damping: 20, stiffness: 300 } 
  },
  exit: { opacity: 0, x: -20, transition: { duration: 0.2 } }
};

const patMessageVariants = {
  hidden: { opacity: 0, scale: 0.8, y: 10 },
  visible: { 
    opacity: 1, 
    scale: 1, 
    y: 0, 
    transition: { type: 'spring' as const, damping: 15, stiffness: 400 } 
  },
  exit: { opacity: 0, scale: 0.8, transition: { duration: 0.15 } }
};

// ========== 辅助函数 ==========
const getFrameNameFromUrl = (url: any): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    urlStr = url.image || url.name || '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

// ========== 检查消息类型 ==========
const isMusicMessage = (content: string): boolean => {
  if (!content) return false;
  try {
    const parsed = JSON.parse(content);
    return parsed?.type === 'music';
  } catch {
    return false;
  }
};

const isGiftMessage = (content: string): boolean => {
  if (!content) return false;
  try {
    const parsed = JSON.parse(content);
    return parsed?.type === 'gift';
  } catch {
    return false;
  }
};

const isRedPacketMessage = (content: string): boolean => {
  if (!content) return false;
  try {
    const parsed = JSON.parse(content);
    return parsed?.type === 'redpacket' || 
           parsed?.type === 'random' || 
           parsed?.type === 'fixed' || 
           parsed?.type === 'personal';
  } catch {
    return false;
  }
};

// ========== 时间分隔线 ==========
const shouldShowTimeDivider = (prevMsg: Message | null, currentMsg: Message): boolean => {
  if (!prevMsg) return true;
  const prevTime = new Date(prevMsg.createdAt).getTime();
  const currentTime = new Date(currentMsg.createdAt).getTime();
  const diffMinutes = (currentTime - prevTime) / 1000 / 60;
  return diffMinutes > 30;
};

const formatDividerTime = (date: Date): string => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msgDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  
  if (msgDate.getTime() === today.getTime()) {
    return `今天 ${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
  } else if (msgDate.getTime() === today.getTime() - 86400000) {
    return `昨天 ${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
  } else {
    return `${date.getFullYear()}/${(date.getMonth() + 1).toString().padStart(2, '0')}/${date.getDate().toString().padStart(2, '0')} ${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
  }
};

// ========== 回复预览组件 ==========
const ReplyPreviewBar: React.FC<{
  replyTo: ReplyToInfo;
  onCancel: () => void;
}> = ({ replyTo, onCancel }) => {
  const preview = useMemo(() => parseReplyPreview(replyTo), [replyTo]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 6 }}
      className="flex items-center gap-2.5 px-3 py-2 bg-white/90 dark:bg-slate-800/90 backdrop-blur-md rounded-xl border border-slate-200/80 dark:border-slate-700/80 border-l-[3px] border-l-sky-500 shadow-sm mb-1.5"
    >
      {preview.thumbUrl ? (
        <img
          src={preview.thumbUrl}
          alt={preview.badge || '回复缩略图'}
          className="w-8 h-8 rounded-lg object-cover shrink-0 border border-black/5 dark:border-white/10"
        />
      ) : preview.kind === 'music' ? (
        <div className="w-8 h-8 rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
          <Music2 className="w-4 h-4" />
        </div>
      ) : preview.kind === 'gift' ? (
        <div className="w-8 h-8 rounded-lg bg-pink-500/10 text-pink-600 dark:text-pink-400 flex items-center justify-center shrink-0">
          <Gift className="w-4 h-4" />
        </div>
      ) : preview.kind === 'redpacket' ? (
        <div className="w-8 h-8 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
          <Coins className="w-4 h-4" />
        </div>
      ) : preview.kind === 'audio' ? (
        <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
          <Mic className="w-4 h-4" />
        </div>
      ) : preview.kind === 'emoji' ? (
        <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
          <Smile className="w-4 h-4" />
        </div>
      ) : (
        <svg className="w-4 h-4 text-sky-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
        </svg>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 truncate">
            {replyTo.senderName ? `回复 ${replyTo.senderName}` : '回复消息'}
          </span>
          {preview.badge && (
            <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 shrink-0">· {preview.badge}</span>
          )}
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 truncate leading-snug">
          {preview.text}
        </p>
      </div>
      <button
        type="button"
        onClick={onCancel}
        className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-700/60 transition shrink-0"
        title="取消回复"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </motion.div>
  );
};

// ========== 消息气泡组件 ==========
const MessageBubble: React.FC<{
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
}> = React.memo(({ message, isSelf, isMobile, navigate, selectedPersona, onLongPress, onReply, onRegisterTranslate, roomBannedWords, onOpenImageLightbox, onOpenPat, onJumpToMessage }) => {
  const maskedContent = useMemo(
    () => applyRoomWordFilter(message.content, roomBannedWords),
    [message.content, roomBannedWords]
  );
  const urls = extractUrls(maskedContent);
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

  useEffect(() => {
    if (!onRegisterTranslate || !message._id) return;
    onRegisterTranslate(message._id, {
      toggleTranslate: () => {
        void translation.handleTranslate();
      },
      isTranslated: translation.isTranslated,
      isTranslatable: translation.isTranslatable,
    });
    return () => {
      onRegisterTranslate(message._id, null);
    };
  }, [
    message._id,
    onRegisterTranslate,
    translation.handleTranslate,
    translation.isTranslatable,
    translation.isTranslated,
  ]);
  
  const musicCheck = useMemo(() => {
    if (codeBundle) return false;
    try {
      const parsed = JSON.parse(message.content);
      return parsed?.type === 'music';
    } catch {
      return false;
    }
  }, [codeBundle, message.content]);
  const isRichCard = musicCheck || Boolean(codeBundle);
  
  const longPressProps = useLongPress({
    duration: 500,
    enableMobile: true,
    enableContextMenu: true,
    onLongPress: (e, pos) => {
      if (pos) onLongPress(message, pos);
    },
  });

  const getSenderDisplayName = useCallback(() => {
    const pObj = typeof message.personaId === 'object' && message.personaId !== null ? message.personaId : null;
    return (
      pObj?.displayName ||
      pObj?.name ||
      (message.metadata?.aiPersonaName as string) ||
      '未知用户'
    );
  }, [message.personaId, message.metadata?.aiPersonaName]);
  
  const formatBubbleTime = useCallback((date: Date): string => {
    return `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
  }, []);

  const replyPreview = useMemo(
    () => (message.replyTo ? parseReplyPreview(message.replyTo) : null),
    [message.replyTo]
  );

  const getFrameName = useCallback((): string | null => {
    const pObj = typeof message.personaId === 'object' && message.personaId !== null ? message.personaId : null;
    const frameUrl = pObj?.avatarFrame || pObj?.equipped?.avatarFrame;
    return getFrameNameFromUrl(frameUrl);
  }, [message.personaId]);

  const isAiReply = Boolean(
    message.metadata?.isAiReply ||
    message.aiPersonaId ||
    (typeof message.personaId === 'object' && message.personaId?.isAi)
  );
  const isSelfMode = message.speakMode === 'self' || message.metadata?.speakerMode === 'self';

  const handleClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (isDoubleClickRef.current || isAiReply) return;
    
    clickTimeoutRef.current = setTimeout(() => {
      if (!isDoubleClickRef.current && message.personaId?._id) {
        navigate(`/persona/${message.personaId._id}`);
      }
      clickTimeoutRef.current = null;
    }, 250);
  }, [message.personaId, navigate, isAiReply]);

  const handleDoubleClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();

    if (clickTimeoutRef.current) {
      clearTimeout(clickTimeoutRef.current);
      clickTimeoutRef.current = null;
    }

    isDoubleClickRef.current = true;

    if (message.isRecalled) {
      setTimeout(() => { isDoubleClickRef.current = false; }, 300);
      return;
    }

    const rId = typeof message.roomId === 'string' ? message.roomId : message.roomId?._id;
    if (!rId) {
      setTimeout(() => { isDoubleClickRef.current = false; }, 300);
      return;
    }

    const pObj = typeof message.personaId === 'object' && message.personaId !== null ? message.personaId : null;
    const targetId = String(
      (isAiReply ? message.aiPersonaId || message.metadata?.aiPersonaId : null) ||
        pObj?._id ||
        ''
    );
    const targetUserId = typeof message.userId === 'object' ? message.userId?._id : undefined;

    onOpenPat?.({
      id: targetId,
      name: getSenderDisplayName(),
      userId: isAiReply ? undefined : targetUserId,
      isAi: isAiReply,
      category: isAiReply ? 'ai' : pObj?.category,
      roleMode: pObj?.roleMode,
      aiOrigin: pObj?.aiOrigin ?? (message.metadata?.personaAiOrigin as string | null) ?? null,
      instanceNumber: pObj?.instanceNumber ?? (message.metadata?.personaInstanceNumber as number | null) ?? null,
      sameNameNumber: pObj?.sameNameNumber ?? null,
    });

    setTimeout(() => { isDoubleClickRef.current = false; }, 400);
  }, [message, getSenderDisplayName, isAiReply, onOpenPat]);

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

  const handleTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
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
  }, [message.isRecalled]);

  const handleTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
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
  }, [isSelf, applySwipeVisual]);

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
      return "relative p-0 rounded-xl max-w-full transition-shadow duration-200 select-text touch-pan-y";
    }
    const baseClasses = "relative px-4 py-2.5 rounded-2xl max-w-full transition-shadow duration-200 select-text touch-pan-y";
    if (isSelf) {
      return `${baseClasses} bg-gradient-to-r from-blue-500 to-cyan-500 text-white rounded-br-md shadow-md`;
    }
    return `${baseClasses} bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 rounded-bl-md shadow-sm hover:shadow-md`;
  }, [isSelf, isRichCard]);

  return (
    <>
      <motion.div 
        variants={messageVariants}
        initial="hidden"
        animate="visible"
        exit="exit"
        className={`flex items-start gap-2 ${isSelf ? 'justify-end' : ''} group relative`}
      >
        {!isSelf && (
          <AvatarFrame
            avatarUrl={typeof message.personaId === 'object' ? (message.personaId?.avatar || DEFAULT_AVATAR_URL) : DEFAULT_AVATAR_URL}
            frameName={getFrameName()}
            size="sm"
            className="flex-shrink-0 cursor-pointer hover:scale-105 transition"
            onClick={handleClick}
            onDoubleClick={handleDoubleClick}
          />
        )}
        
        <div className={`relative flex flex-col min-w-0 ${isSelf ? 'items-end' : 'items-start'} max-w-[88%] sm:max-w-[75%]`}>
          {!isSelf && (
            <div 
              onClick={() => {
                if (isAiReply) return;
                const pId = typeof message.personaId === 'object' ? message.personaId?._id : message.personaId;
                if (pId) navigate(`/persona/${pId}`);
              }}
              className={`flex items-center flex-wrap gap-1.5 mb-1 ml-1 ${isAiReply ? '' : 'cursor-pointer hover:text-blue-600 transition'}`}
            >
              <span className="text-sm font-medium text-gray-800 dark:text-gray-200">
                {getSenderDisplayName()}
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
                {getSenderDisplayName()}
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
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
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
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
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
                    typeof message.roomId === 'string'
                      ? message.roomId
                      : message.roomId?._id || ''
                  }
                />
              ) : (message.type === 'image' || message.metadata?.imageUrl) ? (
                <div className="w-[220px] sm:w-[260px]">
                  <SafeImage
                    src={
                      message.moderationStatus === 'blocked'
                        ? ''
                        : String(message.metadata?.imageUrl || '')
                    }
                    alt="聊天图片"
                    status={message.moderationStatus || 'safe'}
                    reason={
                      typeof message.moderationMeta?.reason === 'string'
                        ? message.moderationMeta.reason
                        : undefined
                    }
                    aspectClassName="aspect-[4/3]"
                    onClick={
                      message.moderationStatus === 'blocked' ||
                      message.moderationStatus === 'pending' ||
                      !message.metadata?.imageUrl
                        ? undefined
                        : () =>
                            onOpenImageLightbox?.(
                              String(message.metadata?.imageUrl),
                              `${getSenderDisplayName()} 发送的图片`
                            )
                    }
                  />
                </div>
              ) : (
                <TranslatableMessage 
                  content={maskedContent}
                  isOwn={isSelf}
                  isAudio={message.isAudio}
                  audioUrl={message.audioUrl}
                  audioDuration={message.audioDuration}
                  controller={translation}
                  className={`break-words whitespace-pre-wrap ${
                    isSelf 
                      ? '[&_a]:text-yellow-200 [&_a]:underline [&_a]:hover:text-yellow-100 [&_a]:break-all' 
                      : '[&_a]:text-blue-600 [&_a]:underline [&_a]:hover:text-blue-800 dark:[&_a]:text-blue-400 [&_a]:break-all'
                  }`}
                />
              )}
              
              {!isRichCard && urls.length > 0 && <LinkPreviewContainer urls={urls} isSelf={isSelf} />}
              
              <div className={`flex items-center gap-1 mt-1.5 ${isSelf ? 'justify-end' : 'justify-start'}`}>
                <span className={`text-[10px] ${isRichCard ? 'text-gray-400 dark:text-gray-500 px-1' : isSelf ? 'text-blue-200' : 'text-gray-400'}`}>
                  {formatBubbleTime(new Date(message.createdAt))}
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
              getFrameName() ||
              getFrameNameFromUrl(selectedPersona?.avatarFrame || selectedPersona?.equipped?.avatarFrame)
            }
            size="sm"
            className="flex-shrink-0 cursor-pointer"
            onClick={handleClick}
            onDoubleClick={handleDoubleClick}
          />
        )}
      </motion.div>
    </>
  );
});

MessageBubble.displayName = 'MessageBubble';

// ========== Message Item Wrapper ==========
const VirtualMessageItem: React.FC<{
  id: string;
  children: React.ReactNode;
  estimatedHeight?: number;
  keepAlive?: boolean;
}> = ({ id, children }) => {
  return (
    <div id={`msg-${id}`}>
      {children}
    </div>
  );
};

// ========== 消息列表组件 ==========
const MessageList: React.FC<{
  messages: Message[];
  user: any;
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
  pinnedMessages?: any[];
  onPinMessage?: (messageId: string) => void;
  onUnpinMessage?: (messageId: string) => void;
  isRoomAdmin?: boolean;
  isRoomOwner?: boolean;
  initialLoadEpoch?: number;
  onInitialScrollSettled?: () => void;
  roomBannedWords?: readonly string[];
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
}> = React.memo(({ messages, user, currentUserId, myPersonaIds, selectedPersona, isMobile, navigate, onMessagesChange, onReply, onRecall, onDeleteSelf, onOpenRedPacket, lastSeenAt, roomId, initialUnreadCount = 0, messagesContainerRef, pinnedMessages = [], onPinMessage, onUnpinMessage, isRoomAdmin = false, isRoomOwner = false, initialLoadEpoch = 0, onInitialScrollSettled, roomBannedWords, onOpenImageLightbox, onOpenPat, onJumpToMessage }) => {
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
  }>({ visible: false, x: 0, y: 0, message: null });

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
    const prevLastMsgId = lastMessageIdRef.current;
    let raf1 = 0;
    let raf2 = 0;

    const scrollToBottomInstant = () => {
      const container = messagesContainerRef.current;
      if (!container) return;
      container.scrollTo({ top: container.scrollHeight, behavior: 'auto' });
      container.scrollTop = container.scrollHeight;
    };

    const isInitialOrServerRefresh =
      !hasScrolledInitialRef.current || handledEpochRef.current !== initialLoadEpoch;

    if (isInitialOrServerRefresh) {
      const isVeryFirstForRoom = !hasScrolledInitialRef.current;
      const container = messagesContainerRef.current;
      const wasNearBottom =
        isVeryFirstForRoom ||
        !container ||
        container.scrollHeight - container.scrollTop - container.clientHeight < 220;

      hasScrolledInitialRef.current = true;
      handledEpochRef.current = initialLoadEpoch;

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
              if (element) {
                element.scrollIntoView({ behavior: 'auto', block: 'center' });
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
      }
    } else if (lastMsg && lastMsg._id !== prevLastMsgId) {
      // 收到或发送了全新消息（加载历史时末尾消息 ID 不变，不会触发）
      const isSelf = checkIsSelfMessage(lastMsg);
      const container = messagesContainerRef.current;
      const isNearBottom =
        !container ||
        container.scrollHeight - container.scrollTop - container.clientHeight < 180;

      if (isSelf || isNearBottom) {
        raf1 = requestAnimationFrame(() => {
          raf2 = requestAnimationFrame(() => {
            scrollToBottomInstant();
          });
        });
      }
    }

    if (lastMsg) {
      lastMessageIdRef.current = lastMsg._id;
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
  ]);

  const handleShare = useCallback(async (message: Message) => {
    const ok = await copyTextWithPermission(message.content);
    if (ok) {
      toast.success(t('chat.copied'));
    } else {
      toast.error(t('common.error'));
    }
  }, [t]);

  const handleMessageLongPress = useCallback((message: Message, position: { x: number; y: number }) => {
    setContextMenu({ visible: true, x: position.x, y: position.y, message });
  }, []);

  const getMenuItems = useCallback((message: Message): MenuItem[] => {
    const isSelf = checkIsSelfMessage(message);
    const canRecall = isSelf && !message.isRecalled && (Date.now() - new Date(message.createdAt).getTime()) <= 5 * 60 * 1000;
    const canDelete = isSelf && !message.isDeleted;
    
    const items: MenuItem[] = [
      { key: 'reply', label: t('chat.reply'), onClick: () => onReply(message) },
      { key: 'share', label: t('chat.share'), onClick: () => handleShare(message) },
    ];

    if (!message.isRecalled && onOpenPat) {
      const pObj = typeof message.personaId === 'object' && message.personaId !== null ? message.personaId : null;
      const isAiMsg = Boolean(message.metadata?.isAiReply || message.aiPersonaId || pObj?.isAi);
      const targetName =
        pObj?.displayName ||
        pObj?.name ||
        (message.metadata?.aiPersonaName as string) ||
        '对方';
      const targetId = String(
        (isAiMsg ? message.aiPersonaId || message.metadata?.aiPersonaId : null) || pObj?._id || ''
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
            aiOrigin: pObj?.aiOrigin ?? (message.metadata?.personaAiOrigin as string | null) ?? null,
            instanceNumber: pObj?.instanceNumber ?? (message.metadata?.personaInstanceNumber as number | null) ?? null,
            sameNameNumber: pObj?.sameNameNumber ?? null,
          }),
      });
    }

    const translateCtrl = message._id ? translateRegistryRef.current.get(message._id) : undefined;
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
      const isPinned = pinnedMessages.some(pm => pm.messageId?.toString() === message._id?.toString());
      if (isPinned) {
        items.push({ key: 'unpin', label: t('chat.unpin'), onClick: () => onUnpinMessage?.(message._id) });
      } else {
        items.push({ key: 'pin', label: t('chat.pin'), onClick: () => onPinMessage?.(message._id) });
      }
    }
    
    if (canRecall) {
      items.push({ key: 'recall', label: t('chat.recall'), onClick: () => onRecall(message) });
    }
    
    if (canDelete) {
      items.push({ key: 'delete', label: t('chat.deleteSelf'), danger: true, onClick: () => onDeleteSelf(message) });
    }
    
    return items;
  }, [checkIsSelfMessage, onReply, onOpenPat, handleShare, onRecall, onDeleteSelf, roomId, isRoomAdmin, isRoomOwner, pinnedMessages, onPinMessage, onUnpinMessage, t]);

  const handleTranslate = useCallback(async (content: string, msgId: string) => {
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
  }, [translatingMsgId, t]);

  if (!Array.isArray(messages) || messages.length === 0) {
    return <div className="text-center text-gray-400 dark:text-gray-500 py-8">{t('chat.noMessages')}</div>;
  }

  const safeMessages = Array.isArray(messages) ? messages : [];

  return (
    <motion.div
      initial="initial"
      animate="animate"
      exit="exit"
      variants={pageVariants}
    >
      {safeMessages.map((msg, index) => {
        const prevMsg = index > 0 ? safeMessages[index - 1] : null;
        const showDivider = shouldShowTimeDivider(prevMsg, msg);
        
        // 渲染未读分割线
        const showLastReadDivider = initialUnreadCount > 0 && lastSeenAt && 
          new Date(msg.createdAt) > new Date(lastSeenAt) && 
          (!prevMsg || new Date(prevMsg.createdAt) <= new Date(lastSeenAt));

        return (
          <VirtualMessageItem 
            key={msg._id} 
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
                
                if (msg.userId?._id === 'system') {
                  return (
                    <motion.div 
                      variants={messageVariants}
                      initial="hidden"
                      animate="visible"
                      className="flex justify-center my-1"
                    >
                      <span className="text-xs text-gray-400 bg-gray-100 dark:bg-gray-800 px-3 py-1 rounded-full">
                        {msg.content}
                      </span>
                    </motion.div>
                  );
                }
                
                if (msg.isPat === true) {
                  const patIcon = typeof msg.patData?.icon === 'string' && msg.patData.icon ? msg.patData.icon : '✨';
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
                  const pObj = typeof msg.personaId === 'object' && msg.personaId !== null ? msg.personaId : null;
                  const isActionAi = Boolean(msg.metadata?.isAiReply || msg.aiPersonaId || pObj?.isAi);
                  const senderName = formatPersonaNameWithNumber(
                    {
                      name: pObj?.name || (msg.metadata?.aiPersonaName as string) || undefined,
                      displayName: pObj?.displayName || (msg.metadata?.personaDisplayName as string) || undefined,
                      category: isActionAi ? 'ai' : pObj?.category ?? (msg.metadata?.personaCategory as string | undefined),
                      roleMode: pObj?.roleMode ?? (msg.metadata?.personaRoleMode as string | undefined),
                      aiOrigin: pObj?.aiOrigin ?? (msg.metadata?.personaAiOrigin as string | null | undefined),
                      isAi: isActionAi,
                      instanceNumber: pObj?.instanceNumber ?? (msg.metadata?.personaInstanceNumber as number | null | undefined),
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
                if ((msg as any).isEmoji && (msg as any).emojiUrl) {
                  const pObj = typeof msg.personaId === 'object' && msg.personaId !== null ? msg.personaId : null;
                  const pId = pObj?._id || (typeof msg.personaId === 'string' ? msg.personaId : undefined);
                  const isSelf = checkIsSelfMessage(msg);
                  const senderName = pObj?.displayName || pObj?.name || '未知用户';
                  const avatarUrl = pObj?.avatar || DEFAULT_AVATAR_URL;
                  const frameName = getFrameNameFromUrl(pObj?.avatarFrame || pObj?.equipped?.avatarFrame);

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
                        <div className={`flex items-center flex-wrap gap-1.5 mb-1 ${isSelf ? 'justify-end' : ''}`}>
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
                            {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <EmojiMessage
                          url={(msg as any).emojiUrl}
                          isGif={(msg as any).emojiUrl?.includes('.gif')}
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
                  } catch { return null; }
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
                  } catch { return null; }
                  const isSelf = checkIsSelfMessage(msg);
                  const expiresAt = redpacketData.expiresAt || redpacketData.expiresAt;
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
                        type={packetType === 'random' ? 'random' : packetType === 'fixed' ? 'fixed' : packetType === 'personal' ? 'personal' : 'random'}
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
                    key={msg._id}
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
        items={contextMenu.message ? getMenuItems(contextMenu.message) : []}
        onClose={() => setContextMenu({ ...contextMenu, visible: false })}
        theme="dark"
      />
    </motion.div>
  );
});

MessageList.displayName = 'MessageList';

// ========== 主组件 ==========
const ChatHome = () => {
  // [ChatHome] 主组件渲染
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const { isMobile, isTablet, isDesktop } = useResponsive();
  const { roomId, targetPersonaId } = useParams();
  
  // 🔥 从全局获取数据（自动轮询）
  const {
    rooms,
    pendingRooms,
    unreadTotal,
    friends,
    personas: myAccountPersonas,
    userInfo,
    refreshRooms,
    isInitialized,
    isAuthenticated,
    isLoading: appLoading,
    refreshUserInfo,
  } = useAppData();
  
  const {
    unreadCount: friendRequestCount,
    dmUnreadByPersona,
    lastDmByPersona,
  } = useFriend();
  const [showAddFriendModal, setShowAddFriendModal] = useState(false);
  const [showFriendRequestsModal, setShowFriendRequestsModal] = useState(false);

  const currentRoomIdRef = useRef<string | null>(null);
  const selectedRoomRef = useRef<Room | null>(null);
  const selectedPersonaRef = useRef<Persona | null>(null);
  const initialIdentityFallback = useMemo(
    () =>
      getEffectiveIdentityFallback({
        currentUserId: userInfo?._id ? String(userInfo._id) : null,
        myPersonaIds: (myAccountPersonas || []).map((p) => String(p._id)).filter(Boolean),
      }),
    [userInfo?._id, myAccountPersonas]
  );
  const currentUserIdRef = useRef<string | null>(initialIdentityFallback.currentUserId);
  const myPersonaIdsRef = useRef<Set<string>>(initialIdentityFallback.myPersonaIds);
  const myAccountPersonasRef = useRef<Persona[]>(myAccountPersonas || []);
  const [authChecked, setAuthChecked] = useState(
    Boolean(userInfo || initialIdentityFallback.currentUserId)
  );
  const [user, setUser] = useState<any>(() =>
    userInfo ? { ...userInfo, uid: userInfo._id } : null
  );
  const [messages, setMessages] = useState<Message[]>([]);
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
  const [selectedPersona, setSelectedPersona] = useState<Persona | null>(null);
  const [roomPersonas, setRoomPersonas] = useState<Persona[]>([]);
  const [showChatWindow, setShowChatWindow] = useState(false);
  const [loading, setLoading] = useState(() => !userInfo);
  const [error, setError] = useState('');
  const [isRoomAdmin, setIsRoomAdmin] = useState(false);
  const [isRoomOwner, setIsRoomOwner] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [showRoomMenu, setShowRoomMenu] = useState(false);
  const [showUserList, setShowUserList] = useState(tabParam === 'private' || tabParam === 'ai');
  const [sidebarSearch, setSidebarSearch] = useState('');
  const { getDraft, hasCropResult, clearDraft } = useCropDraft();
  const { openQuickByok } = useByokPrompt();
  const [selectedPrivateChat, setSelectedPrivateChat] = useState<{ id: string; name: string; avatar?: string; number?: number } | null>(null);
  const [showCreateRoom, setShowCreateRoom] = useState<boolean>(() => {
    return Boolean(getDraft<{ isOpen?: boolean }>(CREATE_ROOM_DRAFT_KEY)?.isOpen) || hasCropResult(CREATE_ROOM_CROP_SCOPE);
  });
  const [replyToMessage, setReplyToMessage] = useState<Message | null>(null);
  const [pendingReplyMention, setPendingReplyMention] = useState<{ token: number; name: string } | null>(null);
  const [patPanelTarget, setPatPanelTarget] = useState<{
    id: string;
    name: string;
    userId?: string;
    isAi?: boolean;
    category?: string;
    roleMode?: string;
    aiOrigin?: string | null;
    instanceNumber?: number | null;
    sameNameNumber?: number | null;
  } | null>(null);
  const [roomAiMembers, setRoomAiMembers] = useState<RoomAiMember[]>([]);
  const [aiThinkingNames, setAiThinkingNames] = useState<string[]>([]);
  const inFlightAiTriggerKeysRef = useRef<Set<string>>(new Set());
  const lastAiTriggerAtRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    selectedRoomRef.current = selectedRoom;
  }, [selectedRoom]);

  useEffect(() => {
    myAccountPersonasRef.current = myAccountPersonas || [];
  }, [myAccountPersonas]);

  useEffect(() => {
    selectedPersonaRef.current = selectedPersona;
    if (selectedPersona) {
      socketService.cachePersonaSummary(selectedPersona as unknown as Record<string, any>);
    }
  }, [selectedPersona]);

  useEffect(() => {
    currentUserIdRef.current =
      user?.uid || user?._id || userInfo?._id || initialIdentityFallback.currentUserId || null;
  }, [user?.uid, user?._id, userInfo?._id, initialIdentityFallback.currentUserId]);

  const myPersonaIdSet = useMemo(() => {
    const fallback = getEffectiveIdentityFallback({
      currentUserId: user?.uid || user?._id || userInfo?._id || null,
      activePersonaId: selectedPersona?._id || null,
      myPersonaIds: [
        ...(myAccountPersonas || []).map((p) => String(p._id)).filter(Boolean),
        ...(roomPersonas || []).map((p) => String(p._id)).filter(Boolean),
      ],
    });
    return fallback.myPersonaIds;
  }, [user?.uid, user?._id, userInfo?._id, myAccountPersonas, roomPersonas, selectedPersona?._id]);

  useEffect(() => {
    myPersonaIdsRef.current = myPersonaIdSet;
  }, [myPersonaIdSet]);
  const [speakerMode, setSpeakerMode] = useState<'character' | 'self'>(() => {
    try {
      return localStorage.getItem('omnige_speaker_mode') === 'self' ? 'self' : 'character';
    } catch {
      return 'character';
    }
  });

  const handleSpeakerModeChange = useCallback((mode: 'character' | 'self') => {
    setSpeakerMode(mode);
    try {
      localStorage.setItem('omnige_speaker_mode', mode);
    } catch {
      // ignore storage errors
    }
  }, []);

  // 🧭 统一 Onboarding + 自适应三端 react-joyride 导览系统
  const [showOnboardingModal, setShowOnboardingModal] = useState<boolean>(() => {
    return Boolean(getDraft<{ isOpen?: boolean }>(ONBOARDING_DRAFT_KEY)?.isOpen) || hasCropResult(ONBOARDING_CROP_SCOPE);
  });
  const onboardingTriggeredRef = useRef<string | null>(null);
  const [runLobbyTour, setRunLobbyTour] = useState(false);
  const [runRoomTour, setRunRoomTour] = useState(false);
  const [activeLobbySteps, setActiveLobbySteps] = useState<JoyrideStep[]>([]);
  const [activeRoomSteps, setActiveRoomSteps] = useState<JoyrideStep[]>([]);

  const uKey = user?._id || user?.uid || userInfo?._id;
  const viewportMode = isMobile ? 'mobile' : isTablet ? 'tablet' : 'desktop';

  const filterVisibleJoyrideSteps = useCallback((steps: JoyrideStep[]): JoyrideStep[] => {
    if (typeof document === 'undefined') return steps;
    return steps.filter((step) => {
      if (!step.target || step.target === 'body' || typeof step.target !== 'string') {
        return true;
      }
      const el = document.querySelector(step.target) as HTMLElement | null;
      if (!el) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
  }, []);

  // 大厅引导步骤（严格适配手机 / 平板 / 电脑三端）
  const lobbyTourSteps: JoyrideStep[] = useMemo(() => {
    if (isMobile) {
      return [
        {
          target: 'body',
          placement: 'center',
          content: (
            <div className="text-left leading-relaxed">
              <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2">
                欢迎来到万物阁手机版
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                接下来带您快速了解移动端的菜单入口、扫一扫加群以及底部切换栏。
              </p>
            </div>
          ),
          skipBeacon: true,
        },
        {
          target: '.tour-mobile-menu-btn',
          placement: 'bottom',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                顶部系统抽屉
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                点击此处可管理角色卡、好友、背包、墨香阁、天仪阁及系统设置。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-qr-scanner',
          placement: 'bottom',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                万物阁扫一扫
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                支持摄像头实时扫码与相册识别，一键加入好友或公开语C群聊。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-mobile-tabs',
          placement: 'top',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                底部核心导航栏
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                随时在【聊天大厅】、【动态广场】与【主页中心】之间一键切换。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-room-list',
          placement: 'top',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                群聊、私聊与 AI 伙伴
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                在上方页签切换「群聊」或「私聊」（包含未明与自创 AI 伙伴），点击任意对话即可开演。
              </p>
            </div>
          ),
        },
      ];
    }

    if (isTablet) {
      return [
        {
          target: 'body',
          placement: 'center',
          content: (
            <div className="text-left leading-relaxed">
              <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2">
                欢迎来到万物阁平板版
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                双栏布局兼顾沉浸阅读与高频对戏，先带您熟悉平板端核心控件。
              </p>
            </div>
          ),
          skipBeacon: true,
        },
        {
          target: '.tour-tablet-menu-btn',
          placement: 'bottom',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                侧滑多功能菜单
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                点击打开全功能抽屉，直达角色中心、墨香阁、天仪阁、商城与设置。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-tablet-persona-btn',
          placement: 'bottom',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                主控角色卡入口
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                随时查看并切换当前激活的角色身份，或在角色中心编辑人设与头像。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-qr-scanner',
          placement: 'bottom',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                万物阁扫一扫
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                支持摄像头扫码、相册识图以及输入房间号/好友码快速直达。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-room-list',
          placement: 'right',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
                双栏对戏列表
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                左侧挑选群聊或私聊（含未明与自定义 AI 伙伴），右侧宽屏实时同步剧情。
              </p>
            </div>
          ),
        },
      ];
    }

    return [
      {
        target: 'body',
        placement: 'center',
        content: (
          <div className="text-left leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2">
              欢迎来到万物阁桌面版
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mb-2">
              专门为桌面端对戏玩家打造的多栏协同工作台。
            </p>
            <p className="text-[11px] text-sky-700 dark:text-sky-300 font-medium bg-sky-50 dark:bg-sky-900/30 px-2.5 py-1.5 rounded-lg border border-sky-200 dark:border-sky-800/40">
              快捷键提示：随时按下 <code className="font-bold">Alt + S</code> (Mac: Option + S) 可快捷切换角色！
            </p>
          </div>
        ),
        skipBeacon: true,
      },
      {
        target: '.tour-desktop-sidebar',
        placement: 'right',
        content: (
          <div className="text-left leading-relaxed">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
              左侧全功能导航栏
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              快速访问聊天大厅、动态广场、角色中心、商城、墨香阁、天仪阁及系统设置。
            </p>
          </div>
        ),
      },
      {
        target: '.tour-desktop-user-card',
        placement: 'right',
        content: (
          <div className="text-left leading-relaxed">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
              当前账号与主控角色
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              展示您的角色身份与等级，点击可前往角色中心或随时更换演绎身份。
            </p>
          </div>
        ),
      },
      {
        target: '.tour-qr-scanner',
        placement: 'bottom',
        content: (
          <div className="text-left leading-relaxed">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
              万物阁二维码中心
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              支持调用摄像头、相册选图及手动输入邀约码，轻松加好友或入群。
            </p>
          </div>
        ),
      },
      {
        target: '.tour-room-list',
        placement: 'right',
        content: (
          <div className="text-left leading-relaxed">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
              群聊与私聊列表
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              切换「群聊」或「私聊」（含未明与自创 AI 伙伴），点击任意会话即可在右侧开启沉浸互动。
            </p>
          </div>
        ),
      },
    ];
  }, [isMobile, isTablet]);

  // 群内功能引导步骤
  const roomTourSteps: JoyrideStep[] = useMemo(() => [
    {
      target: 'body',
      placement: 'center',
      content: (
        <div className="text-left leading-relaxed">
          <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2">
            进入角色扮演聊群
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            接下来为您介绍群内的核心对戏工具：顶栏管理、角色切换、AI 共演与动作描写。
          </p>
        </div>
      ),
      skipBeacon: true,
    },
    {
      target: '.tour-room-header',
      placement: 'bottom',
      content: (
        <div className="text-left leading-relaxed">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
            聊群顶栏与设置入口
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            顶栏可搜索聊天记录、查看群成员、设置群内 AI 共演伙伴以及群聊配置。
          </p>
        </div>
      ),
    },
    {
      target: '.tour-persona-btn',
      placement: 'top',
      content: (
        <div className="text-left leading-relaxed">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
            自由切换发言角色
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            点击角色头像可在您名下的多张角色卡间无缝切换；输入条上方还能随时切换「角色说 / 本人说」。
          </p>
        </div>
      ),
    },
    {
      target: '.tour-ai-suggest-btn',
      placement: 'top',
      content: (
        <div className="text-left leading-relaxed">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
            灵感回复助手
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            结合上文与当前身份（角色说 / 本人说）一键生成自然回复；输入 @AI角色名 还能直接召唤群内 AI 伙伴接戏！
          </p>
        </div>
      ),
    },
    {
      target: '.tour-emoji-standard-btn',
      placement: 'top',
      content: (
        <div className="text-left leading-relaxed">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
            表情与自定义贴纸
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            支持标准表情及在贴纸工坊裁剪制作的专属角色表情包。
          </p>
        </div>
      ),
    },
    {
      target: '.tour-chat-input-container',
      placement: 'top',
      content: (
        <div className="text-left leading-relaxed">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1.5">
            剧本输入与动作模式 (/me)
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            输入 <code>/me 动作描写...</code> 即可进入斜体剧本描写模式，也可直接 @ 群内成员或 AI 伙伴。
          </p>
        </div>
      ),
    },
  ], []);

  const startAdaptiveLobbyTour = useCallback(() => {
    const visible = filterVisibleJoyrideSteps(lobbyTourSteps);
    if (visible.length === 0) return;
    setActiveLobbySteps(visible);
    setRunRoomTour(false);
    setRunLobbyTour(true);
  }, [filterVisibleJoyrideSteps, lobbyTourSteps]);

  const startAdaptiveRoomTour = useCallback(() => {
    const visible = filterVisibleJoyrideSteps(roomTourSteps);
    if (visible.length === 0) return;
    setActiveRoomSteps(visible);
    setRunLobbyTour(false);
    setRunRoomTour(true);
  }, [filterVisibleJoyrideSteps, roomTourSteps]);

  // 0. 检查账号是否需要触发统一 Onboarding 弹窗（未完成引导不允许跳过）
  useEffect(() => {
    if (!isInitialized || !isAuthenticated || !userInfo || userInfo._id === 'guest') return;
    if (userInfo.onboarded === false) {
      onboardingTriggeredRef.current = userInfo._id;
      setRunLobbyTour(false);
      setRunRoomTour(false);
      setShowOnboardingModal(true);
    }
  }, [isInitialized, isAuthenticated, userInfo]);

  // 1. 大厅/导航引导（仅在认证与数据就绪且 Onboarding 完成后触发）
  useEffect(() => {
    if (!isInitialized || !isAuthenticated || loading) return;
    if (showOnboardingModal) return;
    if (userInfo && userInfo.onboarded === false) return;
    if (!roomId && uKey && uKey !== 'guest') {
      const hasSeenLobby =
        userInfo?.isTourCompleted ||
        localStorage.getItem(`hasSeenLobbyTour_${uKey}`) ||
        localStorage.getItem('hasSeenLobbyTour');
      if (!hasSeenLobby) {
        localStorage.setItem(`hasSeenLobbyTour_${uKey}`, 'true');
        localStorage.setItem('hasSeenLobbyTour', 'true');
        const timer = setTimeout(() => {
          startAdaptiveLobbyTour();
        }, 900);
        return () => clearTimeout(timer);
      }
    }
  }, [isInitialized, isAuthenticated, loading, roomId, uKey, userInfo, showOnboardingModal, startAdaptiveLobbyTour]);

  // 2. 群内功能引导（当认证就绪且进入具体聊群时触发）
  useEffect(() => {
    if (!isInitialized || !isAuthenticated || loading) return;
    if (showOnboardingModal) return;
    if (userInfo && userInfo.onboarded === false) return;
    if (roomId && selectedRoom && uKey && uKey !== 'guest') {
      const hasSeenRoom =
        userInfo?.isTourCompleted ||
        localStorage.getItem(`hasSeenRoomTour_${uKey}`) ||
        localStorage.getItem('hasSeenRoomTour');
      if (!hasSeenRoom) {
        localStorage.setItem(`hasSeenRoomTour_${uKey}`, 'true');
        localStorage.setItem('hasSeenRoomTour', 'true');
        localStorage.setItem('hasSeenChatTour', 'true');
        const timer = setTimeout(() => {
          startAdaptiveRoomTour();
        }, 1000);
        return () => clearTimeout(timer);
      }
    }
  }, [isInitialized, isAuthenticated, loading, roomId, selectedRoom, uKey, userInfo, showOnboardingModal, startAdaptiveRoomTour]);

  // 3. 监听三端「重温新手导览」自定义事件
  useEffect(() => {
    const handleReplayTour = () => {
      if (uKey && uKey !== 'guest') {
        localStorage.removeItem(`hasSeenLobbyTour_${uKey}`);
        localStorage.removeItem(`hasSeenRoomTour_${uKey}`);
      }
      localStorage.removeItem('hasSeenLobbyTour');
      localStorage.removeItem('hasSeenRoomTour');
      localStorage.removeItem('hasSeenChatTour');
      setShowOnboardingModal(false);
      setTimeout(() => {
        if (selectedRoom && (!isMobile || showChatWindow)) {
          startAdaptiveRoomTour();
        } else {
          startAdaptiveLobbyTour();
        }
      }, 150);
    };

    window.addEventListener('omnige:replay-tour', handleReplayTour);
    return () => window.removeEventListener('omnige:replay-tour', handleReplayTour);
  }, [uKey, selectedRoom, isMobile, showChatWindow, startAdaptiveLobbyTour, startAdaptiveRoomTour]);

  // 4. 视口尺寸跨断点切换时刷新 Joyride 目标步骤，防止定位错位
  const prevViewportModeRef = useRef(viewportMode);
  useEffect(() => {
    if (prevViewportModeRef.current === viewportMode) return;
    prevViewportModeRef.current = viewportMode;
    if (runLobbyTour) {
      setRunLobbyTour(false);
      const timer = setTimeout(() => startAdaptiveLobbyTour(), 220);
      return () => clearTimeout(timer);
    }
    if (runRoomTour) {
      setRunRoomTour(false);
      const timer = setTimeout(() => startAdaptiveRoomTour(), 220);
      return () => clearTimeout(timer);
    }
  }, [viewportMode, runLobbyTour, runRoomTour, startAdaptiveLobbyTour, startAdaptiveRoomTour]);

  const handleOnboardingComplete = useCallback(async () => {
    setShowOnboardingModal(false);
    await refreshUserInfo().catch(() => {});
    if (uKey && uKey !== 'guest') {
      localStorage.removeItem(`hasSeenLobbyTour_${uKey}`);
      localStorage.removeItem(`hasSeenRoomTour_${uKey}`);
    }
    localStorage.removeItem('hasSeenLobbyTour');
    localStorage.removeItem('hasSeenRoomTour');
    setTimeout(() => {
      if (selectedRoom && (!isMobile || showChatWindow)) {
        startAdaptiveRoomTour();
      } else {
        startAdaptiveLobbyTour();
      }
    }, 450);
  }, [refreshUserInfo, uKey, selectedRoom, isMobile, showChatWindow, startAdaptiveLobbyTour, startAdaptiveRoomTour]);

  const handleLobbyTourCallback = useCallback((data: EventData) => {
    const { status, type, action } = data;
    if (status === 'finished' || status === 'skipped' || type === 'tour:end' || action === 'skip' || action === 'close') {
      setRunLobbyTour(false);
      if (uKey && uKey !== 'guest') {
        localStorage.setItem(`hasSeenLobbyTour_${uKey}`, 'true');
      }
      localStorage.setItem('hasSeenLobbyTour', 'true');
      if (status === 'skipped' || action === 'skip') {
        userApi.updateProfile({ isTourCompleted: true }).catch(() => {});
      }
      if (status === 'finished') {
        toast.success('已完成大厅导览，点击任意群聊或 AI 伙伴开始吧');
      }
    }
  }, [uKey]);

  const handleRoomTourCallback = useCallback((data: EventData) => {
    const { status, type, action } = data;
    if (status === 'finished' || status === 'skipped' || type === 'tour:end' || action === 'skip' || action === 'close') {
      setRunRoomTour(false);
      if (uKey && uKey !== 'guest') {
        localStorage.setItem(`hasSeenRoomTour_${uKey}`, 'true');
      }
      localStorage.setItem('hasSeenRoomTour', 'true');
      localStorage.setItem('hasSeenChatTour', 'true');
      userApi.updateProfile({ isTourCompleted: true }).catch(() => {});
      if (status === 'finished') {
        toast.success('全套新手导览已完成，祝你玩得开心！');
      }
    }
  }, [uKey]);
  
  // 🆕 局部搜索、置顶、正在输入状态
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [pinnedMessages, setPinnedMessages] = useState<any[]>([]);
  const [typingUsers, setTypingUsers] = useState<Record<string, { name: string; timestamp: number }>>({});
  const [chatLightbox, setChatLightbox] = useState<{ isOpen: boolean; images: LightboxImage[] }>({
    isOpen: false,
    images: [],
  });

  // 实时监听当前房间消息更新（例如后端敏感图审核从 pending -> warning/blocked + 自动撤回）
  useEffect(() => {
    const activeRoomId = selectedRoom?._id;
    if (!activeRoomId || !/^[0-9a-f-]{36}$/i.test(activeRoomId)) return;

    const channel = supabase
      .channel(`room_messages_moderation_${activeRoomId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `room_id=eq.${activeRoomId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, any> | undefined;
          if (!row?.id) return;
          const msgId = String(row.id);
          const rawStatus = String(row.moderation_status || 'safe');
          const status: MediaModerationStatus =
            rawStatus === 'pending' ||
            rawStatus === 'warning' ||
            rawStatus === 'blocked' ||
            rawStatus === 'safe'
              ? rawStatus
              : 'safe';
          setMessages((prev) =>
            prev.map((m) =>
              m._id === msgId
                ? {
                    ...m,
                    isRecalled: row.is_recalled != null ? Boolean(row.is_recalled) : m.isRecalled,
                    content: row.content != null ? String(row.content) : m.content,
                    moderationStatus: status,
                    moderationMeta:
                      row.moderation_meta && typeof row.moderation_meta === 'object'
                        ? (row.moderation_meta as Record<string, unknown>)
                        : m.moderationMeta,
                    metadata:
                      row.metadata && typeof row.metadata === 'object'
                        ? (row.metadata as Record<string, any>)
                        : m.metadata,
                  }
                : m
            )
          );
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [selectedRoom?._id]);

  // 监听 typingUsers 定时清除过期状态
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      let changed = false;
      const updated = { ...typingUsers };
      for (const [key, val] of Object.entries(updated)) {
        if (now - val.timestamp > 4000) {
          delete updated[key];
          changed = true;
        }
      }
      if (changed) {
        setTypingUsers(updated);
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [typingUsers]);

  // 同步当前聊天室的置顶消息列表，并在切换聊天室时重置搜索状态
  useEffect(() => {
    if (selectedRoom) {
      setPinnedMessages(selectedRoom.pinnedMessages || []);
      setSearchQuery('');
      setShowSearchBar(false);
      setTypingUsers({});
    } else {
      setPinnedMessages([]);
      setTypingUsers({});
    }
  }, [selectedRoom?._id]);

  const handlePinMessage = useCallback(async (messageId: string) => {
    if (!selectedRoom) return;
    try {
      const res = await roomApi.pinMessage(selectedRoom._id, messageId);
      if (res.success) {
        toast.success(res.message);
        setPinnedMessages(res.pinnedMessages || []);
        setSelectedRoom(prev => prev ? { ...prev, pinnedMessages: res.pinnedMessages } : null);
      } else {
        toast.error((res as any).error || '置顶失败');
      }
    } catch (err: any) {
      toast.error(err.message || '置顶失败');
    }
  }, [selectedRoom]);

  const handleUnpinMessage = useCallback(async (messageId: string) => {
    if (!selectedRoom) return;
    try {
      const res = await roomApi.unpinMessage(selectedRoom._id, messageId);
      if (res.success) {
        toast.success(res.message);
        setPinnedMessages(res.pinnedMessages || []);
        setSelectedRoom(prev => prev ? { ...prev, pinnedMessages: res.pinnedMessages } : null);
      } else {
        toast.error((res as any).error || '取消置顶失败');
      }
    } catch (err: any) {
      toast.error(err.message || '取消置顶失败');
    }
  }, [selectedRoom]);

  // 🎵 音乐搜索弹窗状态
  const [showMusicSearch, setShowMusicSearch] = useState(false);
  // 💻 前端代码上传与沙箱预览弹窗状态
  const [showCodeUpload, setShowCodeUpload] = useState(false);
  
  // 🧧 红包相关状态
  const [showRedPacketModal, setShowRedPacketModal] = useState(false);
  const [selectedRedPacketId, setSelectedRedPacketId] = useState<string | null>(null);
  const [showRedPacketDetail, setShowRedPacketDetail] = useState(false);
  
  // 🧠 AI 建议相关状态
  const [isGeneratingSuggest, setIsGeneratingSuggest] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);
  
  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [oldestMessageDate, setOldestMessageDate] = useState<string | null>(null);
  const [initialLoadEpoch, setInitialLoadEpoch] = useState(0);
  const messagesContainerRef = useRef<HTMLDivElement>(null);

  // 🆕 群历史归档 & P2P 补位状态
  const [showArchiveModal, setShowArchiveModal] = useState(false);
  const [localArchiveStats, setLocalArchiveStats] = useState<RoomArchiveStats | null>(null);
  const [p2pPeers, setP2pPeers] = useState<P2PRoomPeer[]>([]);
  const [p2pSessions, setP2pSessions] = useState<P2PTransferSession[]>([]);
  const [isRequestingBackfill, setIsRequestingBackfill] = useState(false);

  // 🆕 WhatsApp-style smooth infinite scroll refs and layout effect
  const isPrependingRef = useRef(false);
  const prevScrollHeightRef = useRef(0);
  const prevScrollTopRef = useRef(0);
  const initialScrollSettledRef = useRef(false);

  const handleInitialScrollSettled = useCallback(() => {
    initialScrollSettledRef.current = true;
  }, []);

  React.useLayoutEffect(() => {
    if (isPrependingRef.current && messagesContainerRef.current) {
      const container = messagesContainerRef.current;
      const newScrollHeight = container.scrollHeight;
      container.scrollTop = newScrollHeight - prevScrollHeightRef.current + prevScrollTopRef.current;
      isPrependingRef.current = false;
    }
  }, [messages]);

  const syncLocalHistoryIntoTimeline = useCallback(async (targetRoomId: string) => {
    if (!targetRoomId || currentRoomIdRef.current !== targetRoomId) return;
    const stats = await chatArchiveDb.getRoomArchiveStats(targetRoomId);
    setLocalArchiveStats(stats);

    const allArchived = await chatArchiveDb.getAllRoomMessages(targetRoomId);
    if (allArchived.length === 0) return;

    const container = messagesContainerRef.current;
    if (container) {
      isPrependingRef.current = true;
      prevScrollHeightRef.current = container.scrollHeight;
      prevScrollTopRef.current = container.scrollTop;
    }

    setMessages((prev) => {
      const mergedMap = new Map<string, Message>();
      for (const arch of allArchived) {
        mergedMap.set(arch.id, archivedToChatMessage(arch));
      }
      for (const m of prev) {
        // 保留云端完整头像/角色徽章字段
        mergedMap.set(m._id, m);
      }
      const sorted = Array.from(mergedMap.values()).sort(
        (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
      );
      if (sorted.length > 0) {
        setOldestMessageDate(sorted[0].createdAt);
      }
      return sorted;
    });
  }, []);

  useEffect(() => {
    const rid = selectedRoom?._id;
    const uid = user?.uid || user?._id;
    if (!rid || !uid) {
      setP2pPeers([]);
      setP2pSessions([]);
      setLocalArchiveStats(null);
      return;
    }

    const release = p2pHistorySync.joinRoom(rid, selectedRoom.name || '群聊', {
      accountDedupKey: String(uid),
    });

    const syncP2P = () => {
      setP2pPeers(p2pHistorySync.getPeers(rid));
      setP2pSessions(p2pHistorySync.getSessions(rid));
    };
    syncP2P();
    void chatArchiveDb.getRoomArchiveStats(rid).then(setLocalArchiveStats);

    const unsub = p2pHistorySync.subscribe(syncP2P);
    const onArchiveUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ roomId?: string; stats?: RoomArchiveStats }>).detail;
      if (detail?.roomId === rid) {
        if (detail.stats) setLocalArchiveStats(detail.stats);
        else void chatArchiveDb.getRoomArchiveStats(rid).then(setLocalArchiveStats);
      }
    };
    const onSyncCompleted = (e: Event) => {
      const detail = (e as CustomEvent<{ roomId?: string }>).detail;
      if (detail?.roomId === rid) {
        void syncLocalHistoryIntoTimeline(rid);
      }
    };

    window.addEventListener('omnige:archive-updated', onArchiveUpdated);
    window.addEventListener('omnige:p2p-sync-completed', onSyncCompleted);
    return () => {
      unsub();
      window.removeEventListener('omnige:archive-updated', onArchiveUpdated);
      window.removeEventListener('omnige:p2p-sync-completed', onSyncCompleted);
      release();
    };
  }, [
    selectedRoom?._id,
    selectedRoom?.name,
    user?.uid,
    user?._id,
    syncLocalHistoryIntoTimeline,
  ]);

  // 🆕 未读消息与回到最底部导航状态
  const [lastSeenAt, setLastSeenAt] = useState<string | null>(null);
  const [initialUnreadCount, setInitialUnreadCount] = useState<number>(0);
  const [showScrollBottomBtn, setShowScrollBottomBtn] = useState<boolean>(false);
  
  const [showPersonaQuickSwitch, setShowPersonaQuickSwitch] = useState(false);
  const [personaSearchTerm, setPersonaSearchTerm] = useState('');
  const [availablePersonas, setAvailablePersonas] = useState<Persona[]>([]);
  const personaSwitchPanelRef = useRef<HTMLDivElement>(null);

  // 🆕 跳转到上次阅读位置
  const handleJumpToLastRead = useCallback(() => {
    if (!lastSeenAt || messages.length === 0) return;
    // 寻找第一个发布时间大于 lastSeenAt 的消息
    const firstUnread = messages.find(m => new Date(m.createdAt) > new Date(lastSeenAt));
    if (firstUnread) {
      const element = document.getElementById(`msg-${firstUnread._id}`);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        
        // 终极优化：点击新消息按钮跳转后，经过4秒阅读时间，自动消除红线和按钮
        setTimeout(() => {
          setInitialUnreadCount(0);
          setLastSeenAt(null);
        }, 4000);
      } else {
        toast.error('未找到消息位置');
      }
    } else {
      // 如果没有找到大于 lastSeenAt 的，就到第一条
      const firstMsg = messages[0];
      if (firstMsg) {
        document.getElementById(`msg-${firstMsg._id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [messages, lastSeenAt]);

  // 🆕 回到最底部
  const handleScrollToBottom = useCallback(() => {
    const container = messagesContainerRef.current;
    if (container) {
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
    }
  }, []);

  // ========== 🧠 生成灵感回复 ==========
  const handleGenerateSuggest = useCallback(async () => {
    if (!selectedRoom || isGeneratingSuggest) {
      if (!selectedRoom) toast.error('请先选择一个聊天室');
      return;
    }

    const runSuggest = async () => {
      setIsGeneratingSuggest(true);
      try {
        const styleProfile = buildSpeakerAwareSuggestContext({
          messages,
          speakerMode,
          currentUserId: user?._id || user?.uid,
          currentUserName: user?.displayName || user?.username,
          selectedPersona,
        });

        const recentMessages: Array<{ role: 'user' | 'ai' | 'other'; content: string; personaName?: string }> =
          styleProfile.transcript.map((entry) => ({
            role: entry.isOwnIdentity ? ('user' as const) : ('other' as const),
            content: entry.text,
            personaName: entry.speakerLabel,
          }));

        const result = await aiApi.getSuggest(
          selectedRoom._id,
          recentMessages,
          styleProfile
        );

        if (result.success && result.suggestion) {
          setAiSuggestion(result.suggestion);
          toast.success('灵感回复已生成，点击"使用"填入输入框', { duration: 3000 });
          setTimeout(() => {
            setAiSuggestion(null);
          }, 8000);
        } else {
          toast.error('生成灵感回复失败，请稍后再试');
        }
      } catch (err: any) {
        if (err instanceof ByokRequiredError) {
          openQuickByok({
            reason: '生成灵感回复需先配置个人 AI API Key（仅消耗个人额度）',
            onSuccess: () => {
              void runSuggest();
            },
          });
          return;
        }
        console.error('生成灵感回复失败:', err);
        toast.error(err?.message || '生成灵感回复失败，请稍后再试');
      } finally {
        setIsGeneratingSuggest(false);
      }
    };

    await runSuggest();
  }, [selectedRoom, messages, speakerMode, user, selectedPersona, isGeneratingSuggest, openQuickByok]);

  const handleClearSuggestion = useCallback(() => {
    setAiSuggestion(null);
  }, []);

  const saveRoomSpeakerPersona = useCallback((targetRoomId: string, personaId: string) => {
    setCachedRoomSpeakerId(targetRoomId, personaId, currentUserIdRef.current);
  }, []);

  const loadRoomPersonas = useCallback(async () => {
    const targetRoomId = selectedRoom?._id;
    if (!targetRoomId) {
      setRoomPersonas([]);
      setAvailablePersonas([]);
      setSelectedPersona(null);
      return;
    }

    const uid = currentUserIdRef.current;
    const storedRoomPid = getCachedRoomSpeakerId(targetRoomId, uid);
    const cachedJoined = getCachedRoomPersonas(targetRoomId, uid);
    const fallbackSeed =
      cachedJoined.length > 0
        ? cachedJoined
        : storedRoomPid
        ? myAccountPersonasRef.current.filter((p) => p._id === storedRoomPid)
        : [];

    if (fallbackSeed.length > 0) {
      setRoomPersonas(fallbackSeed);
      setAvailablePersonas(fallbackSeed);
      const currentObj = selectedPersonaRef.current;
      const instantPick =
        (currentObj && fallbackSeed.find((p) => p._id === currentObj._id)) ||
        (storedRoomPid && fallbackSeed.find((p) => p._id === storedRoomPid)) ||
        fallbackSeed[0];
      setSelectedPersona(instantPick);
    }

    try {
      const joined = await roomApi.getMyRoomJoinedPersonas(targetRoomId);
      if (selectedRoomRef.current?._id !== targetRoomId) return;

      setRoomPersonas(joined);
      setAvailablePersonas(joined);

      if (joined.length === 0) {
        setSelectedPersona(null);
        if (uid) {
          updateIdentitySnapshot(uid, {
            roomId: targetRoomId,
            roomJoinedPersonas: [],
            roomSpeakerPersonaId: null,
          });
        }
        return;
      }

      const latestStoredRoomPid = getCachedRoomSpeakerId(targetRoomId, uid);
      const currentPersonaObj = selectedPersonaRef.current;
      const preferredPersona =
        (currentPersonaObj && joined.find((p) => p._id === currentPersonaObj._id)) ||
        (latestStoredRoomPid && joined.find((p) => p._id === latestStoredRoomPid)) ||
        joined[0];
      setSelectedPersona(preferredPersona);

      if (uid) {
        updateIdentitySnapshot(uid, {
          roomId: targetRoomId,
          roomJoinedPersonas: joined,
          roomSpeakerPersonaId: preferredPersona?._id || null,
        });
      }
    } catch (error) {
      console.error('加载群内已加入角色失败:', error);
      if (fallbackSeed.length === 0) {
        setRoomPersonas([]);
        setAvailablePersonas([]);
        setSelectedPersona(null);
      }
    }
  }, [selectedRoom?._id]);

  const loadAvailablePersonas = useCallback(async () => {
    await loadRoomPersonas();
  }, [loadRoomPersonas]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (personaSwitchPanelRef.current && !personaSwitchPanelRef.current.contains(e.target as Node)) {
        setShowPersonaQuickSwitch(false);
        setPersonaSearchTerm('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleQuickSwitchPersona = useCallback(async (persona: Persona) => {
    if (!selectedRoom) return;

    const isJoinedInRoom = roomPersonas.some((p) => p._id === persona._id);
    if (!isJoinedInRoom) {
      toast.error('该角色尚未加入当前群聊，请先申请入群');
      return;
    }

    if (selectedPersona?._id === persona._id) {
      setShowPersonaQuickSwitch(false);
      return;
    }

    setSelectedPersona(persona);
    saveRoomSpeakerPersona(selectedRoom._id, persona._id);

    if (user) {
      socketService.switchPersona(user.uid || user._id, persona._id);
    }

    toast.success(`群内发言已切换至 ${persona.displayName || persona.name}`, { icon: '🎭', duration: 2000 });
    setShowPersonaQuickSwitch(false);
    setPersonaSearchTerm('');
  }, [selectedRoom, roomPersonas, selectedPersona, user, saveRoomSpeakerPersona]);

  const { personaCount } = useQuickSwitchPersona({
    enabled: selectedRoom !== null && availablePersonas.length > 1,
    personas: availablePersonas,
    currentPersona: selectedPersona,
    onSwitch: handleQuickSwitchPersona,
    shortcutKey: 'Tab'
  });

  const handleMessagesChange = useCallback((newMessages: Message[]) => {
    setMessages(newMessages);
  }, []);

  const handleRecall = useCallback(async (message: Message) => {
    const diffMinutes = (Date.now() - new Date(message.createdAt).getTime()) / 1000 / 60;
    if (diffMinutes > 5) {
      toast.error('只能撤回5分钟内的消息');
      return;
    }
    
    try {
      await roomApi.recallMessage(message._id);
      toast.success('消息已撤回');
      
      setMessages(prev => prev.map(msg => 
        msg._id === message._id 
          ? { 
              ...msg, 
              content: `${msg.personaId?.displayName || msg.personaId?.name || '用户'} 撤回了一条消息`, 
              isRecalled: true 
            }
          : msg
      ));
    } catch (error: any) {
      toast.error(error.message || '撤回失败');
    }
  }, []);

  const handleDeleteSelf = useCallback(async (message: Message) => {
    try {
      await roomApi.deleteMessage(message._id);
      toast.success('消息已删除（仅自己不可见）');
      setMessages(prev => prev.filter(m => m._id !== message._id));
    } catch (error: any) {
      toast.error(error.message || '删除失败');
    }
  }, []);

  const handleJumpToMessage = useCallback((targetMsgId: string) => {
    if (!targetMsgId) return;
    const el = document.getElementById(`msg-${targetMsgId}`);
    if (!el) {
      toast('原消息不在当前已加载范围内，可上滑加载更多历史记录', { duration: 2200 });
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-2', 'ring-blue-400/70', 'rounded-2xl', 'bg-blue-50/40', 'dark:bg-blue-900/20', 'transition-colors');
    window.setTimeout(() => {
      el.classList.remove('ring-2', 'ring-blue-400/70', 'rounded-2xl', 'bg-blue-50/40', 'dark:bg-blue-900/20');
    }, 1400);
  }, []);

  const handleOpenPat = useCallback(
    (target: {
      id: string;
      name: string;
      userId?: string;
      isAi?: boolean;
      category?: string;
      roleMode?: string;
      aiOrigin?: string | null;
      instanceNumber?: number | null;
      sameNameNumber?: number | null;
    }) => {
      if (!selectedRoom) return;
      const matchedAi = roomAiMembers.find((member) => {
        const aiId = member.aiPersona._id;
        const linkedId = member.aiPersona.linkedPersonaId || '';
        const aiName = (member.aiPersona.name || '').trim().toLowerCase();
        return (
          (target.id && (target.id === aiId || (linkedId && target.id === linkedId))) ||
          (target.isAi && aiName && aiName === target.name.trim().toLowerCase())
        );
      });
      if (matchedAi) {
        setPatPanelTarget({
          ...target,
          id: matchedAi.aiPersona._id,
          name: matchedAi.aiPersona.name,
          isAi: true,
          category: 'ai',
          aiOrigin: matchedAi.aiPersona.aiOrigin,
          instanceNumber:
            matchedAi.aiPersona.aiOrigin === 'public'
              ? matchedAi.aiPersona.instanceNumber ?? null
              : null,
          sameNameNumber: null,
        });
      } else {
        setPatPanelTarget(target);
      }
    },
    [selectedRoom, roomAiMembers]
  );

  const handleReply = useCallback((message: Message) => {
    setReplyToMessage(message);
    const pObj = typeof message.personaId === 'object' && message.personaId !== null ? message.personaId : null;
    const isAiMsg = Boolean(message.metadata?.isAiReply || message.aiPersonaId || pObj?.isAi);
    const rawName = (
      pObj?.displayName ||
      pObj?.name ||
      (message.metadata?.aiPersonaName as string) ||
      ''
    ).trim();
    if (rawName) {
      const formattedTarget = formatPersonaNameWithNumber({
        name: pObj?.name || (message.metadata?.aiPersonaName as string) || rawName,
        displayName: pObj?.displayName || (message.metadata?.aiPersonaName as string) || rawName,
        category: isAiMsg ? 'ai' : pObj?.category ?? (message.metadata?.personaCategory as string | undefined),
        roleMode: pObj?.roleMode ?? (message.metadata?.personaRoleMode as string | undefined),
        aiOrigin: pObj?.aiOrigin ?? (message.metadata?.personaAiOrigin as string | null | undefined),
        isAi: isAiMsg,
        instanceNumber: pObj?.instanceNumber ?? (message.metadata?.personaInstanceNumber as number | null | undefined),
        sameNameNumber: pObj?.sameNameNumber,
      });
      setPendingReplyMention({ token: Date.now() + Math.random(), name: formattedTarget });
    }
  }, []);

  const handleCancelReply = useCallback(() => {
    setReplyToMessage(null);
  }, []);

  const triggerAiMemberSafely = useCallback(
    async (params: {
      member: RoomAiMember;
      callerDisplayName: string;
      callerSpeakerMode: 'character' | 'self';
      userMessageText: string;
      reasonLabel: string;
      cooldownMs?: number;
      replyToMessage?: Message | null;
      triggerMessage?: Message | null;
    }): Promise<'ok' | 'byok_required' | 'rate_limited' | 'error' | 'skipped'> => {
      if (!selectedRoom) return 'skipped';
      const {
        member,
        callerDisplayName,
        callerSpeakerMode,
        userMessageText,
        reasonLabel,
        cooldownMs = 2000,
        replyToMessage: quotedMsg,
        triggerMessage,
      } = params;
      const guardKey = `${selectedRoom._id}:${member.aiPersona._id}`;
      const now = Date.now();
      const lastAt = lastAiTriggerAtRef.current.get(guardKey) || 0;
      if (inFlightAiTriggerKeysRef.current.has(guardKey) || now - lastAt < cooldownMs) {
        return 'skipped';
      }

      inFlightAiTriggerKeysRef.current.add(guardKey);
      lastAiTriggerAtRef.current.set(guardKey, now);
      setAiThinkingNames((prev) => Array.from(new Set([...prev, member.aiPersona.name])));
      try {
        const aiReplies = await groupAiService.triggerGroupAiReply({
          roomId: selectedRoom._id,
          roomName: selectedRoom.name,
          aiPersona: member.aiPersona,
          callerName: callerDisplayName,
          callerSpeakerMode,
          userMessageText,
          activePersonaName: selectedPersona?.displayName || selectedPersona?.name,
          replyToMessage: quotedMsg,
          triggerMessage,
          onSegmentSent: (segMsg) => {
            setMessages((prev) => (prev.some((m) => m._id === segMsg._id) ? prev : [...prev, segMsg]));
          },
        });
        if (Array.isArray(aiReplies) && aiReplies.length > 0) {
          setMessages((prev) => {
            const existing = new Set(prev.map((m) => m._id));
            const next = aiReplies.filter((m) => !existing.has(m._id));
            return next.length > 0 ? [...prev, ...next] : prev;
          });
        }
        return 'ok';
      } catch (aiErr: any) {
        if (aiErr instanceof ByokRequiredError) {
          openQuickByok({
            reason: `${reasonLabel} @${member.aiPersona.name} 需要先配置个人 AI API Key（仅消耗个人额度）`,
            onSuccess: () => {
              inFlightAiTriggerKeysRef.current.delete(guardKey);
              lastAiTriggerAtRef.current.delete(guardKey);
              void triggerAiMemberSafely(params);
            },
          });
          return 'byok_required';
        }
        if (aiErr instanceof AiRateLimitError) {
          console.warn('群聊 AI 共演触发限流（已脱敏）:', {
            keySource: aiErr.keySource,
            keyField: aiErr.keyField,
            keyHint: aiErr.keyHint || null,
            model: aiErr.model || null,
            projectNumber: aiErr.projectNumber,
            quotaKind: aiErr.quotaKind,
            retryAfterMs: aiErr.retryAfterMs,
          });
          toast.error(aiErr.message, { duration: 6500 });
          return 'rate_limited';
        }
        console.error('群聊 AI 共演回复失败:', aiErr);
        toast.error(aiErr?.message || `${member.aiPersona.name} 暂时无法回应`);
        return 'error';
      } finally {
        inFlightAiTriggerKeysRef.current.delete(guardKey);
        setAiThinkingNames((prev) => prev.filter((n) => n !== member.aiPersona.name));
      }
    },
    [selectedRoom, selectedPersona, openQuickByok]
  );

  const handleSendPat = useCallback(
    async (payload: PatSendPayload) => {
      if (!selectedRoom || !user) {
        toast.error('请先选择聊天室');
        return;
      }
      const effectiveMode: 'character' | 'self' = speakerMode;
      const joinedSpeakerPersona = selectedPersona?._id
        ? roomPersonas.find((p) => p._id === selectedPersona._id) || null
        : null;
      const pid = joinedSpeakerPersona ? joinedSpeakerPersona._id : null;
      const actorDisplayName =
        effectiveMode === 'self'
          ? user?.displayName || user?.username || (selectedPersona ? formatPersonaNameWithNumber(selectedPersona) : payload.actorName || '你')
          : selectedPersona
          ? formatPersonaNameWithNumber(selectedPersona)
          : user?.displayName || user?.username || payload.actorName || '你';

      const activeBannedWords = selectedRoom.bannedWords;
      const patText =
        Array.isArray(activeBannedWords) && activeBannedWords.length > 0
          ? maskBannedWords(payload.renderedText, activeBannedWords).masked
          : payload.renderedText;

      const actorNum = effectiveMode === 'character' ? resolvePersonaNumber(selectedPersona) : null;
      const patData = {
        actionId: payload.action.id,
        icon: payload.action.icon,
        name: payload.action.name,
        pattern: payload.action.pattern,
        actorName: actorDisplayName,
        actorPersonaId: pid,
        actorNumber: actorNum,
        actorCategory: effectiveMode === 'character' ? selectedPersona?.category ?? null : null,
        targetPersonaId: payload.targetPersonaId,
        targetPersonaName: payload.targetPersonaName,
        targetNumber: payload.targetInstanceNumber ?? null,
        targetCategory: payload.targetIsAi ? 'ai' : payload.targetCategory ?? null,
        targetUserId: payload.targetUserId,
        targetIsAi: Boolean(payload.targetIsAi),
      };

      const { message } = await roomApi.sendMessageWithReply(selectedRoom._id, patText, pid, {
        isPat: true,
        patData,
        speakMode: effectiveMode,
        mentions: [
          {
            ...(payload.targetUserId ? { userId: payload.targetUserId } : {}),
            ...(payload.targetPersonaId ? { personaId: payload.targetPersonaId } : {}),
            name: payload.targetPersonaName,
            ...(payload.targetIsAi ? { isAi: true } : {}),
          },
        ],
        metadata: {
          speakerMode: effectiveMode,
          patData,
          ...(selectedPersona
            ? {
                personaName: selectedPersona.name,
                personaDisplayName: selectedPersona.displayName || selectedPersona.name,
                personaAvatar: selectedPersona.avatar,
                personaCategory: selectedPersona.category,
                personaRoleMode: selectedPersona.roleMode,
                personaAiOrigin: selectedPersona.aiOrigin ?? null,
                personaInstanceNumber: resolvePersonaNumber(selectedPersona),
                personaAvatarFrame:
                  selectedPersona.avatarFrame || selectedPersona.equipped?.avatarFrame || null,
              }
            : {}),
        },
      });

      void chatArchiveDb.upsertMessages(selectedRoom._id, [message], 'cloud', { silent: true });
      setMessages((prev) => {
        const next = prev.some((m) => m._id === message._id) ? prev : [...prev, message];
        try {
          localStorage.setItem(`cached_messages_${selectedRoom._id}`, JSON.stringify(next.slice(-40)));
        } catch {
          // ignore cache failure
        }
        return next;
      });

      // 若拍的是群内 AI 角色，防抖/防重复触发 AI 回应
      if (roomAiMembers.length > 0) {
        const matchedAi = roomAiMembers.find((member) => {
          const aiId = member.aiPersona._id;
          const linkedId = member.aiPersona.linkedPersonaId || '';
          const aiName = (member.aiPersona.name || '').trim().toLowerCase();
          return (
            (payload.targetPersonaId &&
              (payload.targetPersonaId === aiId ||
                (linkedId && payload.targetPersonaId === linkedId))) ||
            (payload.targetIsAi && aiName && payload.targetPersonaName.trim().toLowerCase().startsWith(aiName))
          );
        });
        if (matchedAi) {
          const targetFormattedAiName = formatPersonaNameWithNumber({
            name: matchedAi.aiPersona.name,
            category: 'ai',
            aiOrigin: matchedAi.aiPersona.aiOrigin,
            isAi: true,
            instanceNumber: matchedAi.aiPersona.instanceNumber,
          });
          void triggerAiMemberSafely({
            member: matchedAi,
            callerDisplayName: actorDisplayName,
            callerSpeakerMode: effectiveMode,
            userMessageText: buildAiPatPrompt({
              actorName: actorDisplayName,
              targetName: targetFormattedAiName,
              patText,
            }),
            reasonLabel: '拍一拍召唤',
            cooldownMs: 2500,
          });
        }
      }
    },
    [selectedRoom, user, speakerMode, selectedPersona, roomPersonas, roomAiMembers, triggerAiMemberSafely]
  );

  const handleSwitchRoomPersona = useCallback(async (persona: Persona) => {
    if (!selectedRoom) return;
    const isJoinedInRoom = roomPersonas.some((p) => p._id === persona._id);
    if (!isJoinedInRoom) {
      toast.error('该角色尚未加入当前群聊，请先申请入群');
      return;
    }
    setSelectedPersona(persona);
    saveRoomSpeakerPersona(selectedRoom._id, persona._id);
    if (user) {
      socketService.switchPersona(user.uid || user._id, persona._id);
    }
    toast.success(`群内发言已切换至 ${persona.displayName || persona.name}`);
  }, [selectedRoom, roomPersonas, user, saveRoomSpeakerPersona]);

  // ========== 🎨 发送消息 ==========
  const handleSendMessage = useCallback(async (
    content: string, 
    isAction = false, 
    personaId?: string,
    isEmoji = false,
    _emojiId?: string,
    msgSpeakerMode?: 'character' | 'self',
    forcePlainLink = false
  ) => {
    if (!selectedRoom || !user) {
      toast.error('请先选择聊天室');
      return;
    }
    if (!isEmoji && !content.trim()) return;
    const effectiveMode: 'character' | 'self' = msgSpeakerMode || speakerMode;
    const candidatePid = personaId || selectedPersona?._id || null;
    const joinedSpeakerPersona = candidatePid
      ? roomPersonas.find((p) => p._id === candidatePid) || null
      : null;

    if (effectiveMode === 'character') {
      if (!joinedSpeakerPersona) {
        toast.error('当前角色尚未加入本群，请先申请角色入群后再发言');
        return;
      }
    }
    const pid = joinedSpeakerPersona ? joinedSpeakerPersona._id : null;
    let messageContent: string;
    if (isEmoji) {
      messageContent = '[表情]';
    } else if (isAction) {
      messageContent = `/me ${content}`;
    } else {
      messageContent = content;
    }

    // 群敏感词发送前拦截替换（全员生效，含群主/管理员，等长 * 替换）
    const activeBannedWords = selectedRoom?.bannedWords;
    if (!isEmoji && Array.isArray(activeBannedWords) && activeBannedWords.length > 0) {
      const maskResult = maskBannedWords(messageContent, activeBannedWords);
      if (maskResult.hitCount > 0) {
        messageContent = maskResult.masked;
        toast('部分内容命中本群敏感词，已自动替换为 *', { duration: 2200 });
      }
    }

    const standaloneMusicUrl =
      !isEmoji && !isAction && !forcePlainLink ? extractStandaloneMusicUrl(content) : null;
    if (standaloneMusicUrl) {
      const resolved = await musicApi.resolveMediaUrl(standaloneMusicUrl).catch(() => null);
      const fallbackPlatform =
        standaloneMusicUrl.includes('b23.tv') || standaloneMusicUrl.includes('bilibili.com')
          ? 'bilibili'
          : standaloneMusicUrl.includes('youtu')
          ? 'youtube'
          : 'audio';
      messageContent = JSON.stringify(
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
    
    const currentReplyMsg = replyToMessage;
    const currentReplyId = currentReplyMsg?._id;
    setReplyToMessage(null);

    const replyTargetPersonaObj =
      currentReplyMsg && typeof currentReplyMsg.personaId === 'object' && currentReplyMsg.personaId !== null
        ? currentReplyMsg.personaId
        : null;
    const replyTargetIsAi = Boolean(
      currentReplyMsg &&
        (currentReplyMsg.metadata?.isAiReply ||
          currentReplyMsg.aiPersonaId ||
          replyTargetPersonaObj?.isAi)
    );
    const rawReplyTargetName =
      replyTargetPersonaObj?.displayName ||
      replyTargetPersonaObj?.name ||
      (currentReplyMsg?.metadata?.aiPersonaName as string) ||
      '';
    const replyTargetName = rawReplyTargetName
      ? formatPersonaNameWithNumber({
          name: replyTargetPersonaObj?.name || (currentReplyMsg?.metadata?.aiPersonaName as string) || rawReplyTargetName,
          displayName: replyTargetPersonaObj?.displayName || (currentReplyMsg?.metadata?.aiPersonaName as string) || rawReplyTargetName,
          category: replyTargetIsAi
            ? 'ai'
            : replyTargetPersonaObj?.category ?? (currentReplyMsg?.metadata?.personaCategory as string | undefined),
          roleMode: replyTargetPersonaObj?.roleMode ?? (currentReplyMsg?.metadata?.personaRoleMode as string | undefined),
          aiOrigin: replyTargetPersonaObj?.aiOrigin ?? (currentReplyMsg?.metadata?.personaAiOrigin as string | null | undefined),
          isAi: replyTargetIsAi,
          instanceNumber:
            replyTargetPersonaObj?.instanceNumber ??
            (currentReplyMsg?.metadata?.personaInstanceNumber as number | null | undefined),
          sameNameNumber: replyTargetPersonaObj?.sameNameNumber,
        })
      : '';
    const replyTargetUserId =
      currentReplyMsg && typeof currentReplyMsg.userId === 'object'
        ? currentReplyMsg.userId?._id
        : undefined;
    const replyTargetPersonaId =
      (replyTargetIsAi
        ? currentReplyMsg?.aiPersonaId || (currentReplyMsg?.metadata?.aiPersonaId as string | undefined)
        : undefined) || replyTargetPersonaObj?._id;

    const mentionCandidates = [
      ...roomAiMembers.map((m) => ({
        personaId: m.aiPersona._id,
        name: formatPersonaNameWithNumber({
          name: m.aiPersona.name,
          category: 'ai',
          aiOrigin: m.aiPersona.aiOrigin,
          isAi: true,
          instanceNumber: m.aiPersona.instanceNumber,
        }),
        isAi: true,
      })),
      ...roomPersonas.map((p) => ({
        personaId: p._id,
        name: formatPersonaNameWithNumber(p),
        userId: p.userId,
        isAi: Boolean(p.category === 'ai'),
      })),
    ];
    const mentionsPayload = isEmoji
      ? []
      : buildMentionPayload({
          text: messageContent,
          replyTarget: currentReplyMsg
            ? {
                userId: replyTargetIsAi ? undefined : replyTargetUserId,
                personaId: replyTargetPersonaId,
                name: replyTargetName,
                isAi: replyTargetIsAi,
              }
            : null,
          candidates: mentionCandidates,
        });

    try {
      if (selectedPersona) {
        socketService.cachePersonaSummary(selectedPersona as unknown as Record<string, any>);
      }
      const { message } = await roomApi.sendMessageWithReply(selectedRoom._id, messageContent, pid, {
        isAction,
        replyToId: currentReplyId,
        mentions: mentionsPayload,
        isEmoji,
        emojiUrl: isEmoji ? content : undefined,
        speakMode: effectiveMode,
        metadata: {
          speakerMode: effectiveMode,
          ...(currentReplyMsg
            ? {
                replyToUserId: replyTargetIsAi ? null : replyTargetUserId || null,
                replyToPersonaId: replyTargetPersonaId || null,
              }
            : {}),
          ...(selectedPersona
            ? {
                personaName: selectedPersona.name,
                personaDisplayName: selectedPersona.displayName || selectedPersona.name,
                personaAvatar: selectedPersona.avatar,
                personaCategory: selectedPersona.category,
                personaRoleMode: selectedPersona.roleMode,
                personaAiOrigin: selectedPersona.aiOrigin ?? null,
                personaInstanceNumber: selectedPersona.instanceNumber ?? selectedPersona.sameNameNumber ?? null,
                personaAvatarFrame:
                  selectedPersona.avatarFrame || selectedPersona.equipped?.avatarFrame || null,
              }
            : {}),
        },
      });

      void chatArchiveDb.upsertMessages(selectedRoom._id, [message], 'cloud', { silent: true });
      setMessages((prev) => {
        const next = prev.some((m) => m._id === message._id) ? prev : [...prev, message];
        try {
          localStorage.setItem(`cached_messages_${selectedRoom._id}`, JSON.stringify(next.slice(-40)));
        } catch {
          // ignore cache failure
        }
        return next;
      });

      // 检测是否 @ 了群内 AI，或引用回复了群内 AI 消息（去重、单条最多触发 2 位）
      if (!isEmoji && roomAiMembers.length > 0) {
        const triggeredMap = new Map<string, RoomAiMember>();

        // 1) 引用回复目标属于 AI 角色
        if (currentReplyMsg) {
          const replyAi = roomAiMembers.find((member) => {
            const aiId = member.aiPersona._id;
            const linkedId = member.aiPersona.linkedPersonaId || '';
            const aiName = (member.aiPersona.name || '').trim().toLowerCase();
            return (
              (replyTargetPersonaId &&
                (replyTargetPersonaId === aiId || (linkedId && replyTargetPersonaId === linkedId))) ||
              (currentReplyMsg.replyTo?.aiPersonaId &&
                currentReplyMsg.replyTo.aiPersonaId === aiId) ||
              (replyTargetIsAi && aiName && aiName === replyTargetName.trim().toLowerCase())
            );
          });
          if (replyAi) {
            triggeredMap.set(replyAi.aiPersona._id, replyAi);
          }
        }

        // 2) 文本中 @ 了 AI 角色（精确边界匹配，兼容 @名称 与 @名称 #编号）
        for (const member of roomAiMembers) {
          const bareName = (member.aiPersona?.name || '').trim();
          const formattedAiName = formatPersonaNameWithNumber({
            name: bareName,
            category: 'ai',
            aiOrigin: member.aiPersona.aiOrigin,
            isAi: true,
            instanceNumber: member.aiPersona.instanceNumber,
          });
          if (
            (formattedAiName && hasExactAtMention(content, formattedAiName)) ||
            (bareName && hasExactAtMention(content, bareName))
          ) {
            triggeredMap.set(member.aiPersona._id, member);
          }
        }

        const triggeredAis = Array.from(triggeredMap.values()).slice(0, 2);

        if (triggeredAis.length > 0) {
          const callerDisplayName = selectedPersona
            ? formatPersonaNameWithNumber(selectedPersona)
            : effectiveMode === 'self'
            ? '匿名旅人'
            : '旅人';

          const contextText = currentReplyMsg
            ? `（引用「${replyTargetName || '消息'}」：“${String(currentReplyMsg.content || '').slice(0, 120)}”）\n${messageContent}`
            : messageContent;

          for (const member of triggeredAis) {
            const outcome = await triggerAiMemberSafely({
              member,
              callerDisplayName,
              callerSpeakerMode: effectiveMode,
              userMessageText: contextText,
              reasonLabel: currentReplyMsg ? '引用回复召唤' : '召唤',
              cooldownMs: 2500,
              replyToMessage: currentReplyMsg,
              triggerMessage: message,
            });
            // 若第一位 AI 已触发缺失密钥或限流，立即停止同一条消息下的后续 AI 调用以免放大 429
            if (outcome === 'byok_required' || outcome === 'rate_limited') {
              break;
            }
          }
        }
      }
    } catch (error: any) {
      console.error('发送消息失败:', error);
      toast.error(error?.message || '发送失败，请稍后重试');
    }
  }, [selectedRoom, selectedPersona, roomPersonas, user, replyToMessage, speakerMode, roomAiMembers, triggerAiMemberSafely]);

  // ========== 🎙️ 发送语音消息 ==========
  const handleSendAudio = useCallback(async (audioBlob: Blob, duration: number) => {
    if (!selectedRoom || !user) {
      toast.error('请先选择聊天室');
      return;
    }
    const joinedSpeaker = selectedPersona
      ? roomPersonas.find((p) => p._id === selectedPersona._id) || null
      : null;
    if (speakerMode === 'character' && !joinedSpeaker) {
      toast.error('当前角色尚未加入本群，请先申请角色入群后再发言');
      return;
    }
    
    try {
      const uploadResult = await uploadApi.uploadAudio(audioBlob);
      
      if (!uploadResult.success || !uploadResult.url) {
        throw new Error('上传失败');
      }
      
      const currentReplyId = replyToMessage?._id;
      if (joinedSpeaker) {
        socketService.cachePersonaSummary(joinedSpeaker as unknown as Record<string, any>);
      }
      const { message } = await roomApi.sendMessageWithReply(
        selectedRoom._id,
        '[语音消息]',
        joinedSpeaker?._id || null,
        {
          isAction: false,
          replyToId: currentReplyId,
          isAudio: true,
          audioUrl: uploadResult.url,
          audioDuration: duration,
          speakMode: speakerMode,
          metadata: {
            speakerMode,
            ...(joinedSpeaker
              ? {
                  personaName: joinedSpeaker.name,
                  personaDisplayName: joinedSpeaker.displayName || joinedSpeaker.name,
                  personaAvatar: joinedSpeaker.avatar,
                  personaCategory: joinedSpeaker.category,
                  personaRoleMode: joinedSpeaker.roleMode,
                  personaAiOrigin: joinedSpeaker.aiOrigin ?? null,
                  personaInstanceNumber: joinedSpeaker.instanceNumber ?? joinedSpeaker.sameNameNumber ?? null,
                  personaAvatarFrame:
                    joinedSpeaker.avatarFrame || joinedSpeaker.equipped?.avatarFrame || null,
                }
              : {}),
          },
        }
      );

      void chatArchiveDb.upsertMessages(selectedRoom._id, [message], 'cloud', { silent: true });
      setMessages((prev) => (prev.some((m) => m._id === message._id) ? prev : [...prev, message]));
      setReplyToMessage(null);
      toast.success('语音消息已发送');
    } catch (error: any) {
      console.error('发送语音消息失败:', error);
      toast.error(error?.message || '发送失败，请重试');
    }
  }, [selectedRoom, selectedPersona, roomPersonas, user, replyToMessage, speakerMode]);

  // ========== 🖼️ 发送图片消息（直传 Cloudinary + 自动触发 Sightengine 审核） ==========
  const handleSendImage = useCallback(async (file: File) => {
    if (!selectedRoom || !user) {
      toast.error('请先选择聊天室');
      return;
    }
    const joinedSpeaker = selectedPersona
      ? roomPersonas.find((p) => p._id === selectedPersona._id) || null
      : null;
    if (speakerMode === 'character' && !joinedSpeaker) {
      toast.error('当前角色尚未加入本群，请先申请角色入群后再发送图片');
      return;
    }

    const loadingToast = toast.loading('正在上传图片...');
    try {
      const uploaded = await uploadPostImageToCloudinary(file, {
        tags: ['chat-image'],
      });
      const currentReplyId = replyToMessage?._id;
      if (joinedSpeaker) {
        socketService.cachePersonaSummary(joinedSpeaker as unknown as Record<string, any>);
      }

      const { message } = await roomApi.sendMessageWithReply(
        selectedRoom._id,
        '[图片]',
        joinedSpeaker?._id || null,
        {
          isAction: false,
          replyToId: currentReplyId,
          speakMode: speakerMode,
          type: 'image',
          moderationStatus: 'pending',
          mediaPublicIds: uploaded.publicId ? [uploaded.publicId] : [],
          metadata: {
            speakerMode,
            imageUrl: uploaded.url,
            imagePublicId: uploaded.publicId,
            imageWidth: uploaded.width,
            imageHeight: uploaded.height,
            ...(joinedSpeaker
              ? {
                  personaName: joinedSpeaker.name,
                  personaDisplayName: joinedSpeaker.displayName || joinedSpeaker.name,
                  personaAvatar: joinedSpeaker.avatar,
                  personaCategory: joinedSpeaker.category,
                  personaRoleMode: joinedSpeaker.roleMode,
                  personaAiOrigin: joinedSpeaker.aiOrigin ?? null,
                  personaInstanceNumber:
                    joinedSpeaker.instanceNumber ?? joinedSpeaker.sameNameNumber ?? null,
                  personaAvatarFrame:
                    joinedSpeaker.avatarFrame || joinedSpeaker.equipped?.avatarFrame || null,
                }
              : {}),
          },
        }
      );

      void chatArchiveDb.upsertMessages(selectedRoom._id, [message], 'cloud', { silent: true });
      setMessages((prev) => (prev.some((m) => m._id === message._id) ? prev : [...prev, message]));
      setReplyToMessage(null);
      toast.success('图片已发送，正在进行安全检测', { id: loadingToast });

      // 异步调用 Sightengine 分级审核与自动处置
      void requestMediaModeration({
        targetType: 'message',
        targetId: message._id,
        items: [{ url: uploaded.url, publicId: uploaded.publicId }],
      }).then((modRes) => {
        const first = modRes.items[0];
        setMessages((prev) =>
          prev.map((m) =>
            m._id === message._id
              ? {
                  ...m,
                  moderationStatus: modRes.overallStatus,
                  isRecalled: modRes.recalled ? true : m.isRecalled,
                  content: modRes.recalled ? '[图片因违规已被系统自动撤回]' : m.content,
                  moderationMeta: {
                    ...(m.moderationMeta || {}),
                    reason: first?.reason,
                  },
                }
              : m
          )
        );
        if (modRes.overallStatus === 'blocked') {
          toast.error('该图片涉嫌严重违规，已被系统自动清除并撤回');
        } else if (modRes.overallStatus === 'warning') {
          toast('该图片被标记为敏感内容，已自动启用毛玻璃遮罩');
        }
      });
    } catch (error: any) {
      toast.error(error?.message || '图片发送失败，请重试', { id: loadingToast });
    }
  }, [selectedRoom, selectedPersona, roomPersonas, user, replyToMessage, speakerMode]);

  // ========== 🎵 分享音乐 ==========
  const handleShareMusic = useCallback(async (music: any) => {
    if (!selectedRoom || !user) {
      toast.error('请先选择聊天室');
      return;
    }
    const joinedSpeaker = selectedPersona
      ? roomPersonas.find((p) => p._id === selectedPersona._id) || null
      : null;
    if (speakerMode === 'character' && !joinedSpeaker) {
      toast.error('当前角色尚未加入本群，请先申请角色入群后再分享音乐');
      return;
    }
    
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
    
    try {
      if (joinedSpeaker) {
        socketService.cachePersonaSummary(joinedSpeaker as unknown as Record<string, any>);
      }
      const { message } = await roomApi.sendMessageWithReply(
        selectedRoom._id,
        JSON.stringify(musicData),
        joinedSpeaker?._id || null,
        {
          isAction: false,
          replyToId: replyToMessage?._id,
          speakMode: speakerMode,
          metadata: {
            speakerMode,
            ...(joinedSpeaker
              ? {
                  personaName: joinedSpeaker.name,
                  personaDisplayName: joinedSpeaker.displayName || joinedSpeaker.name,
                  personaAvatar: joinedSpeaker.avatar,
                  personaCategory: joinedSpeaker.category,
                  personaRoleMode: joinedSpeaker.roleMode,
                  personaAiOrigin: joinedSpeaker.aiOrigin ?? null,
                  personaInstanceNumber: joinedSpeaker.instanceNumber ?? joinedSpeaker.sameNameNumber ?? null,
                  personaAvatarFrame:
                    joinedSpeaker.avatarFrame || joinedSpeaker.equipped?.avatarFrame || null,
                }
              : {}),
          },
        }
      );
      void chatArchiveDb.upsertMessages(selectedRoom._id, [message], 'cloud', { silent: true });
      setMessages((prev) => (prev.some((m) => m._id === message._id) ? prev : [...prev, message]));
      setReplyToMessage(null);
      toast.success(`🎵 分享歌曲: ${music.title}`);
      setShowMusicSearch(false);
    } catch (error: any) {
      console.error('分享音乐失败:', error);
      toast.error(error?.message || '分享歌曲失败');
    }
  }, [selectedRoom, selectedPersona, roomPersonas, user, replyToMessage, speakerMode]);

  // ========== 💻 发送前端代码文件包 ==========
  const handleSendCodeBundle = useCallback(async (files: CodeBundleFile[], scan: SecurityScanResult) => {
    if (!selectedRoom || !user) {
      toast.error('请先选择聊天室');
      throw new Error('未选择聊天室');
    }
    const joinedSpeaker = selectedPersona
      ? roomPersonas.find((p) => p._id === selectedPersona._id) || null
      : null;
    if (speakerMode === 'character' && !joinedSpeaker) {
      toast.error('当前角色尚未加入本群，请先申请角色入群后再发送代码文件');
      throw new Error('角色未入群');
    }
    if (!scan.safe) {
      toast.error('检测到高危代码模式，已阻止发送');
      throw new Error('代码安全扫描未通过');
    }

    const payloadJson = serializeCodeBundle(files, scan);
    if (joinedSpeaker) {
      socketService.cachePersonaSummary(joinedSpeaker as unknown as Record<string, unknown>);
    }
    const { message } = await roomApi.sendMessageWithReply(
      selectedRoom._id,
      payloadJson,
      joinedSpeaker?._id || null,
      {
        type: 'code_bundle',
        isAction: false,
        replyToId: replyToMessage?._id,
        speakMode: speakerMode,
        metadata: {
          speakerMode,
          codeFileCount: files.length,
          ...(joinedSpeaker
            ? {
                personaName: joinedSpeaker.name,
                personaDisplayName: joinedSpeaker.displayName || joinedSpeaker.name,
                personaAvatar: joinedSpeaker.avatar,
                personaCategory: joinedSpeaker.category,
                personaRoleMode: joinedSpeaker.roleMode,
                personaAiOrigin: joinedSpeaker.aiOrigin ?? null,
                personaInstanceNumber: joinedSpeaker.instanceNumber ?? joinedSpeaker.sameNameNumber ?? null,
                personaAvatarFrame:
                  joinedSpeaker.avatarFrame || joinedSpeaker.equipped?.avatarFrame || null,
              }
            : {}),
        },
      }
    );
    void chatArchiveDb.upsertMessages(selectedRoom._id, [message], 'cloud', { silent: true });
    setMessages((prev) => (prev.some((m) => m._id === message._id) ? prev : [...prev, message]));
    setReplyToMessage(null);
    toast.success(`已发送 ${files.length} 个代码文件`);
  }, [selectedRoom, selectedPersona, roomPersonas, user, replyToMessage, speakerMode]);

  // ========== 🧧 打开红包 ==========
  const handleOpenRedPacket = useCallback((redPacketId: string) => {
    setSelectedRedPacketId(redPacketId);
    setShowRedPacketDetail(true);
  }, []);

  // ========== 加载消息 ==========
  const loadInitialMessages = useCallback(async () => {
    if (!selectedRoom || !user) return;
    
    const targetRoomId = selectedRoom._id;
    const isRoomChanged = currentRoomIdRef.current !== targetRoomId;
    currentRoomIdRef.current = targetRoomId;

    const cacheKey = `cached_messages_${targetRoomId}`;
    
    // 只有在真正切换房间时才重新清空消息 state，防止同房间后台刷新把消息重置变空
    if (isRoomChanged) {
      setMessages([]);
    }

    // 1. 尝试从本地储存读取缓存
    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed);
          setOldestMessageDate(parsed[0].createdAt);
          setHasMoreMessages(true); // 默认为有更多，允许向上滑动加载
          setLoading(false); // 结束加载状态以展示缓存
        }
      }
    } catch (e) {
      console.warn('❌ 读取本地消息缓存失败:', e);
    }
    
    try {
      // 🆕 动态计算拉取的消息数量：确保所有未读消息均一次性拉取成功
      const unreadCount = selectedRoom.unreadCount || initialUnreadCount || 0;
      const fetchLimit = Math.max(40, Math.min(unreadCount + 10, 150));
      
      const response = await roomApi.getMessagesWithLimit(targetRoomId, fetchLimit);
      
      // 保护机制：确保返回时未切换房间
      if (currentRoomIdRef.current === targetRoomId) {
        if (response && response.messages && Array.isArray(response.messages)) {
          const uniqueMessages = response.messages.filter((msg, index, self) => 
            index === self.findIndex(m => m._id === msg._id)
          );
          
          if (uniqueMessages.length > 0) {
            void chatArchiveDb
              .upsertMessages(targetRoomId, uniqueMessages, 'cloud', { silent: true })
              .then(() => chatArchiveDb.getRoomArchiveStats(targetRoomId))
              .then((stats) => {
                if (currentRoomIdRef.current === targetRoomId) {
                  setLocalArchiveStats(stats);
                }
              })
              .catch(() => {});

            let mergedMessages = uniqueMessages;
            let effectiveHasMore = response.hasMore;

            if (!response.hasMore && uniqueMessages.length < 40) {
              const localOlder = await chatArchiveDb.getMessagesRange(targetRoomId, {
                beforeIso: uniqueMessages[0].createdAt,
                limit: 40 - uniqueMessages.length,
              });
              if (localOlder.length > 0) {
                const map = new Map<string, Message>();
                for (const item of localOlder) {
                  map.set(item.id, archivedToChatMessage(item));
                }
                for (const msg of uniqueMessages) {
                  map.set(msg._id, msg);
                }
                mergedMessages = Array.from(map.values()).sort(
                  (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
                );
                const evenOlder = await chatArchiveDb.getMessagesRange(targetRoomId, {
                  beforeIso: mergedMessages[0].createdAt,
                  limit: 1,
                });
                effectiveHasMore = evenOlder.length > 0;
              }
            }

            setMessages(mergedMessages);
            setOldestMessageDate(mergedMessages[0].createdAt);
            setHasMoreMessages(effectiveHasMore);
            setInitialLoadEpoch((n) => n + 1);
            
            // 2. 将加载的消息存入本地储存
            try {
              localStorage.setItem(cacheKey, JSON.stringify(uniqueMessages));
            } catch (e) {
              console.warn('❌ 写入本地消息缓存失败:', e);
            }
          } else {
            const localLatest = await chatArchiveDb.getMessagesRange(targetRoomId, { limit: 40 });
            if (localLatest.length > 0) {
              const restored = localLatest.slice(-40).map(archivedToChatMessage);
              const earlierCheck = await chatArchiveDb.getMessagesRange(targetRoomId, {
                beforeIso: restored[0].createdAt,
                limit: 1,
              });
              setMessages(restored);
              setOldestMessageDate(restored[0].createdAt);
              setHasMoreMessages(earlierCheck.length > 0);
            } else {
              // 如果 API 返回空数组，但已有缓存/已存消息，保持原 state 不做无故清空覆盖
              setMessages(prev => (prev.length > 0 ? prev : []));
              setHasMoreMessages(false);
            }
            setInitialLoadEpoch((n) => n + 1);
          }
        }
        socketService.joinRoom(targetRoomId, user.uid, selectedPersonaRef.current?._id || '');
      }
    } catch (err) { 
      console.error('❌ [loadInitialMessages] 加载消息失败:', err); 
    } finally {
      if (currentRoomIdRef.current === targetRoomId) {
        setLoading(false);
      }
    }
  }, [selectedRoom?._id, user?.uid, initialUnreadCount]);

  const loadMoreMessages = useCallback(async () => {
    if (!selectedRoom || isLoadingMore || !hasMoreMessages || !oldestMessageDate) {
      return;
    }
    
    const container = messagesContainerRef.current;
    if (!container) return;
    
    // 记录加载前的滚动高度和滚动位置
    const previousScrollHeight = container.scrollHeight;
    const previousScrollTop = container.scrollTop;
    
    setIsLoadingMore(true);
    
    try {
      const [response, localOlder] = await Promise.all([
        roomApi
          .getMessagesWithLimit(selectedRoom._id, 40, oldestMessageDate)
          .catch(() => ({ messages: [] as Message[], hasMore: false })),
        chatArchiveDb.getMessagesRange(selectedRoom._id, {
          beforeIso: oldestMessageDate,
          limit: 40,
        }),
      ]);

      const cloudMessages = Array.isArray(response?.messages) ? response.messages : [];
      if (cloudMessages.length > 0) {
        void chatArchiveDb.upsertMessages(selectedRoom._id, cloudMessages, 'cloud', { silent: true });
      }

      const combinedMap = new Map<string, Message>();
      for (const item of localOlder) {
        combinedMap.set(item.id, archivedToChatMessage(item));
      }
      for (const msg of cloudMessages) {
        combinedMap.set(msg._id, msg);
      }
      const combinedSorted = Array.from(combinedMap.values()).sort(
        (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
      );

      if (combinedSorted.length > 0) {
        isPrependingRef.current = true;
        prevScrollHeightRef.current = previousScrollHeight;
        prevScrollTopRef.current = previousScrollTop;

        setMessages(prev => {
          const existingIds = new Set(prev.map(m => m._id));
          const newMessages = combinedSorted.filter(m => !existingIds.has(m._id));
          return [...newMessages, ...prev];
        });
        const newOldest = combinedSorted[0].createdAt;
        setOldestMessageDate(newOldest);

        const evenOlderLocal = await chatArchiveDb.getMessagesRange(selectedRoom._id, {
          beforeIso: newOldest,
          limit: 1,
        });
        setHasMoreMessages(Boolean(response?.hasMore) || evenOlderLocal.length > 0);
      } else {
        setHasMoreMessages(false);
      }
    } catch (err) {
      console.error('❌ [loadMoreMessages] 加载更多消息失败:', err);
    } finally {
      setIsLoadingMore(false);
    }
  }, [selectedRoom, isLoadingMore, hasMoreMessages, oldestMessageDate]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;

    const handleScroll = () => {
      if (!initialScrollSettledRef.current) return;
      if (
        container.scrollTop <= 100 &&
        hasMoreMessages &&
        !isLoadingMore &&
        container.scrollHeight > container.clientHeight + 40
      ) {
        loadMoreMessages();
      }
      
      // 检测是否已读完最新消息 (已滚动到底部附近，距离底部小于 120px)
      const isAtOrNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight <= 120;
      if (isAtOrNearBottom && initialUnreadCount > 0) {
        setInitialUnreadCount(0);
        setLastSeenAt(null);
      }

      // 检测是否向上滚动偏离底部
      const isUp = container.scrollHeight - container.scrollTop - container.clientHeight > 300;
      setShowScrollBottomBtn(isUp);
    };

    container.addEventListener('scroll', handleScroll);
    
    return () => {
      container.removeEventListener('scroll', handleScroll);
    };
  }, [hasMoreMessages, isLoadingMore, loadMoreMessages, initialUnreadCount]);

  // ========== 认证和初始化（优先使用全局水合用户，消除重复 getCurrentUser RTT） ==========
  useEffect(() => {
    let cancelled = false;
    if (userInfo) {
      setUser({ ...userInfo, uid: userInfo._id });
      setAuthChecked(true);
      setLoading(false);
      try {
        localStorage.setItem('userId', userInfo._id);
      } catch {
        // ignore
      }
      return;
    }
    authApi
      .getCurrentUser()
      .then((current) => {
        if (!cancelled && current) {
          setUser({ ...current, uid: current._id });
          try {
            localStorage.setItem('userId', current._id);
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          setAuthChecked(true);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [userInfo]);

  // 监听 URL 参数 roomId，自动选择对应的已加入群聊房间（有本地缓存房间的不再被 appLoading 阻塞）
  useEffect(() => {
    if (!isInitialized || !rooms) return;
    if (roomId) {
      const room = rooms.find(r => r._id === roomId);
      if (room) {
        if (!selectedRoom || selectedRoom._id !== roomId) {
          // 保存进入房间前的最后阅读时间和未读消息数
          setLastSeenAt((room as any).lastReadAt || null);
          setInitialUnreadCount(room.unreadCount || 0);
          setShowScrollBottomBtn(false);
          
          roomApi.markRead(room._id).catch(() => {});
          
          setSelectedRoom(room);
          setSelectedPrivateChat(null);
          setShowUserList(false);
          setReplyToMessage(null);
          setAiSuggestion(null);
          if (isMobile) setShowChatWindow(true);
        }
      } else if (!appLoading) {
        // 未加入或已退出该群：若是待审批群跳转入群状态页，否则返回大厅避免越权拉取消息
        currentRoomIdRef.current = null;
        setSelectedRoom(null);
        setMessages([]);
        const isPending = (pendingRooms || []).some((pr) => pr._id === roomId);
        navigate(isPending ? `/join/${roomId}` : '/chat', { replace: true });
      }
    }
  }, [isInitialized, appLoading, roomId, rooms, pendingRooms, isMobile, selectedRoom?._id, navigate]);

  // 监听 URL 参数 targetPersonaId，自动加载/选择对应的私聊
  useEffect(() => {
    if (targetPersonaId) {
      if (!selectedPrivateChat || selectedPrivateChat.id !== targetPersonaId) {
        // 先看是不是在好友 / AI 伙伴列表里
        const friend = friends?.find(f => f.friend && (f.friend._id === targetPersonaId || f.friend.id === targetPersonaId));
        if (friend && friend.friend) {
          setSelectedPrivateChat({
            id: targetPersonaId,
            name: friend.friend.displayName || friend.friend.name,
            avatar: friend.friend.avatar,
            number: friend.friend.instanceNumber ?? friend.friend.sameNameNumber
          });
          setSelectedRoom(null);
          setShowUserList(true);
          setReplyToMessage(null);
          setAiSuggestion(null);
          if (isMobile) setShowChatWindow(true);
        } else {
          // 否则，从 personaApi 加载该角色或 AI 伙伴的信息
          const fetchTargetPersona = async () => {
            try {
              const data = await personaApi.getPersonaDetail(targetPersonaId);
              if (data) {
                setSelectedPrivateChat({
                  id: targetPersonaId,
                  name: data.displayName || data.name,
                  avatar: data.avatar,
                  number: data.instanceNumber ?? data.sameNameNumber
                });
                setSelectedRoom(null);
                setShowUserList(true);
                setReplyToMessage(null);
                setAiSuggestion(null);
                if (isMobile) setShowChatWindow(true);
              }
            } catch {
              const aiRes = await supabase
                .from('ai_personas')
                .select('id, name, avatar_url, instance_number, is_default, linked_persona_id')
                .eq('id', targetPersonaId)
                .maybeSingle();
              if (aiRes.data) {
                setSelectedPrivateChat({
                  id: aiRes.data.id,
                  name: aiRes.data.name,
                  avatar: resolvePersonaAvatar({
                    id: aiRes.data.id,
                    linkedId: aiRes.data.linked_persona_id,
                    name: aiRes.data.name,
                    category: 'ai',
                    isAi: true,
                    isDefault: Boolean(aiRes.data.is_default),
                    avatarUrl: aiRes.data.avatar_url,
                  }),
                  number: aiRes.data.instance_number ?? undefined
                });
                setSelectedRoom(null);
                setShowUserList(true);
                setReplyToMessage(null);
                setAiSuggestion(null);
                if (isMobile) setShowChatWindow(true);
              }
            }
          };
          fetchTargetPersona();
        }
      }
    }
  }, [targetPersonaId, friends, isMobile, selectedPrivateChat?.id]);

  // 当 URL 中既没有 roomId 也没有 targetPersonaId 时，根据 tabParam 同步 Tab 视图状态
  useEffect(() => {
    if (!roomId && !targetPersonaId) {
      if (tabParam === 'ai') {
        const targetAiId = searchParams.get('aiId');
        if (targetAiId) {
          navigate(`/private-chat/${targetAiId}`, { replace: true });
        } else {
          navigate('/chat?tab=private', { replace: true });
        }
      } else if (tabParam === 'private') {
        setShowUserList(true);
        setSelectedRoom(null);
        setSelectedPrivateChat(null);
        if (isMobile) setShowChatWindow(false);
      } else {
        setShowUserList(false);
        setSelectedRoom(null);
        setSelectedPrivateChat(null);
      }
    }
  }, [roomId, targetPersonaId, tabParam, isMobile, navigate, searchParams]);

  // ⚡ 全局 Smart Polling 触发房间最新消息静默拉取与平滑增量追加 + 自动修复“旅人”占位角色信息
  useEffect(() => {
    const handleSmartPollChat = async () => {
      const activeRoom = selectedRoomRef.current;
      if (!activeRoom || !activeRoom._id) return;
      try {
        const response = await roomApi.getMessagesWithLimit(activeRoom._id, 30);
        if (response && Array.isArray(response.messages) && response.messages.length > 0) {
          void chatArchiveDb.upsertMessages(activeRoom._id, response.messages, 'cloud', { silent: true });
          setMessages((prev) => {
            const incomingById = new Map<string, Message>();
            for (const m of response.messages) {
              incomingById.set(m._id, m);
            }

            let changed = false;
            const merged = prev.map((oldMsg) => {
              const fresh = incomingById.get(oldMsg._id);
              if (!fresh) return oldMsg;
              const oldIsFallback =
                !oldMsg.personaId?.name ||
                oldMsg.personaId.name === '旅人' ||
                !oldMsg.personaId.avatar;
              const freshHasIdentity =
                Boolean(fresh.personaId?.name && fresh.personaId.name !== '旅人') ||
                Boolean(fresh.personaId?.avatar && fresh.personaId.avatar !== oldMsg.personaId?.avatar);
              if (oldIsFallback && freshHasIdentity) {
                changed = true;
                return fresh;
              }
              return oldMsg;
            });

            const existingIds = new Set(merged.map((m) => m._id));
            const newMsgs = response.messages.filter((m: any) => !existingIds.has(m._id));
            if (newMsgs.length > 0) {
              changed = true;
            }
            if (!changed) return prev;

            const nextList = newMsgs.length > 0 ? [...merged, ...newMsgs] : merged;
            try {
              localStorage.setItem(
                `cached_messages_${activeRoom._id}`,
                JSON.stringify(nextList.slice(-40))
              );
            } catch {
              // ignore storage error
            }
            return nextList;
          });
        }
      } catch {
        // 静默失败
      }
    };

    window.addEventListener('smart_poll_chat_messages', handleSmartPollChat);
    return () => {
      window.removeEventListener('smart_poll_chat_messages', handleSmartPollChat);
    };
  }, [selectedRoom?._id]);

  const loadRoomPermissions = useCallback(async () => {
    const uid = user?.uid || user?._id;
    if (!selectedRoom?._id || !uid || !/^[0-9a-f-]{36}$/i.test(selectedRoom._id)) {
      setIsRoomAdmin(false);
      setIsRoomOwner(false);
      setPendingCount(0);
      return;
    }

    try {
      const [{ data: roomRow }, { data: memberRows }] = await Promise.all([
        supabase
          .from('rooms')
          .select('creator_user_id')
          .eq('id', selectedRoom._id)
          .maybeSingle(),
        supabase
          .from('room_members')
          .select('role')
          .eq('room_id', selectedRoom._id)
          .eq('user_id', uid)
          .eq('status', 'active'),
      ]);

      const roles = (memberRows || []).map((r: any) => String(r.role || 'member'));
      const ownerFlag =
        roomRow?.creator_user_id === uid ||
        selectedRoom.creatorUserId === uid ||
        roles.includes('owner');
      const adminFlag = ownerFlag || roles.includes('admin');
      setIsRoomOwner(Boolean(ownerFlag));
      setIsRoomAdmin(Boolean(adminFlag));

      if (adminFlag) {
        const [{ count: memberPending }, { count: aiPending }] = await Promise.all([
          supabase
            .from('room_members')
            .select('id', { count: 'exact', head: true })
            .eq('room_id', selectedRoom._id)
            .eq('status', 'pending'),
          supabase
            .from('room_ai_members')
            .select('id', { count: 'exact', head: true })
            .eq('room_id', selectedRoom._id)
            .eq('status', 'pending'),
        ]);
        setPendingCount((memberPending || 0) + (aiPending || 0));
      } else {
        setPendingCount(0);
      }
    } catch {
      setIsRoomOwner(false);
      setIsRoomAdmin(false);
      setPendingCount(0);
    }
  }, [selectedRoom?._id, selectedRoom?.creatorUserId, user?.uid, user?._id]);

  useEffect(() => {
    void loadRoomPermissions();
  }, [loadRoomPermissions]);

  // selectedPersonaRef 已在上方同步维护

  const loadRoomAiMembers = useCallback(async () => {
    if (!selectedRoom?._id) {
      setRoomAiMembers([]);
      return;
    }
    try {
      const members = await groupAiService.getRoomAiMembers(selectedRoom._id);
      setRoomAiMembers(members);
    } catch (error) {
      console.error('加载群内 AI 角色失败:', error);
    }
  }, [selectedRoom?._id]);

  useEffect(() => {
    if (selectedRoom?._id) {
      void loadRoomPersonas();
      void loadRoomAiMembers();
    } else {
      setRoomPersonas([]);
      setAvailablePersonas([]);
      setSelectedPersona(null);
      setRoomAiMembers([]);
    }
  }, [selectedRoom?._id, loadRoomPersonas, loadRoomAiMembers]);

  useEffect(() => {
    const handleFocusRefresh = () => {
      void loadRoomAiMembers();
      void loadRoomPermissions();
      void loadRoomPersonas();
    };
    window.addEventListener('focus', handleFocusRefresh);
    window.addEventListener('omnige:room-ai-updated', handleFocusRefresh);
    return () => {
      window.removeEventListener('focus', handleFocusRefresh);
      window.removeEventListener('omnige:room-ai-updated', handleFocusRefresh);
    };
  }, [loadRoomAiMembers, loadRoomPermissions, loadRoomPersonas]);

  // ========== Socket 连接与事件（不破坏全局 Friend / AppData 监听器） ==========
  useEffect(() => {
    if (!authChecked || !user) return;
    const token = localStorage.getItem('token') || '';
    const userId = user.uid || user._id || localStorage.getItem('userId');
    if (!userId) return;

    socketService.connect(token, String(userId));
  }, [authChecked, user?.uid, user?._id]);

  useEffect(() => {
    if (!authChecked || !user) return;

    const handleNewMessage = (message: any) => {
      const activeRoom = selectedRoomRef.current;
      const activePersona = selectedPersonaRef.current;
      const msgRoomId = typeof message.roomId === 'string' ? message.roomId : message.roomId?._id;

      // 仅将属于当前已打开群聊的消息合入当前对话窗口，防止串房
      if (!msgRoomId || !activeRoom || msgRoomId === activeRoom._id) {
        if (activeRoom) {
          void chatArchiveDb.upsertMessages(activeRoom._id, [message], 'cloud', { silent: true });
        }
        setMessages((prev) => {
          const existingIdx = prev.findIndex((m) => m._id === message._id);
          let updated: Message[];
          if (existingIdx >= 0) {
            const oldMsg = prev[existingIdx];
            const oldIsFallback =
              !oldMsg.personaId?.name || oldMsg.personaId.name === '旅人' || !oldMsg.personaId.avatar;
            const incomingIsRich = Boolean(
              message.personaId?.name && message.personaId.name !== '旅人'
            );
            if (!oldIsFallback || !incomingIsRich) {
              return prev;
            }
            updated = [...prev];
            updated[existingIdx] = message;
          } else {
            updated = [...prev, message];
          }

          if (activeRoom) {
            try {
              localStorage.setItem(
                `cached_messages_${activeRoom._id}`,
                JSON.stringify(updated.slice(-40))
              );
            } catch {
              // ignore storage errors
            }
          }
          return updated;
        });
      }

      const effectiveIdentity = getEffectiveIdentityFallback({
        currentUserId: currentUserIdRef.current || user?.uid || user?._id || null,
        activePersonaId: activePersona?._id || null,
        myPersonaIds: myPersonaIdsRef.current,
      });

      const isSelf = isSelfAuthoredMessage({
        rawMsg: message,
        currentUserId: effectiveIdentity.currentUserId,
        activePersonaId: effectiveIdentity.activePersonaId,
        myPersonaIds: effectiveIdentity.myPersonaIds,
      });
      if (!isSelf && !message.isEmoji && !isGiftMessage(message.content) && !isRedPacketMessage(message.content)) {
        const frameName = getFrameNameFromUrl(message.personaId?.avatarFrame || message.personaId?.equipped?.avatarFrame);
        toast.custom(
          (t) => (
            <div
              className={`bg-white dark:bg-gray-800 rounded-xl shadow-lg p-3 flex items-center gap-3 cursor-pointer ${
                t.visible ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
              }`}
              onClick={() => toast.dismiss(t.id)}
            >
              <AvatarFrame
                avatarUrl={message.personaId?.avatar || ''}
                frameName={frameName}
                size="sm"
                className="notification"
              />
              <div className="flex-1 min-w-0">
                <p className="font-medium text-sm truncate text-gray-800 dark:text-gray-200">
                  {message.personaId?.displayName || message.personaId?.name || '旅人'}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                  {message.content || '[表情]'}
                </p>
              </div>
            </div>
          ),
          { duration: 3000, position: 'top-right' }
        );
        notificationService.onNewMessage();
      }

      if (msgRoomId && activeRoom && activeRoom._id === msgRoomId) {
        try {
          void roomApi.markRead(activeRoom._id);
        } catch (e) {
          console.error('自动已读失败:', e);
        }
      }
    };

    const handleMessageRecalled = (data: { messageId: string; recalledByName?: string }) => {
      setMessages((prev) =>
        prev.map((msg) =>
          msg._id === data.messageId
            ? {
                ...msg,
                content: `${msg.personaId?.displayName || msg.personaId?.name || '用户'} 撤回了一条消息`,
                isRecalled: true,
              }
            : msg
        )
      );
    };

    const handleMessageDeleted = (data: { messageId: string }) => {
      setMessages((prev) => prev.filter((m) => m._id !== data.messageId));
    };

    const handleReconnect = () => {
      if (currentRoomIdRef.current) {
        loadInitialMessages();
      }
    };

    const handleUserTyping = (data: any) => {
      const activeRoom = selectedRoomRef.current;
      const activePersona = selectedPersonaRef.current;
      if (data.roomId === activeRoom?._id && data.personaId !== activePersona?._id) {
        setTypingUsers((prev) => {
          const updated = { ...prev };
          if (data.isTyping) {
            updated[data.personaId] = { name: data.personaName, timestamp: Date.now() };
          } else {
            delete updated[data.personaId];
          }
          return updated;
        });
      }
    };

    const handleRoomOnlineCount = (_data: { roomId: string; count: number }) => {
      // 全局数据自动更新
    };

    const handleRedpacketSent = (data: any) => {
      const activeRoom = selectedRoomRef.current;
      const redpacketMessage = {
        _id: `temp_redpacket_${Date.now()}_${Math.random()}`,
        content: JSON.stringify({
          type: data.type || 'redpacket',
          redPacketId: data.redPacketId,
          senderName: data.senderPersonaName,
          redPacketType: data.type,
          totalAmount: data.totalAmount,
          count: data.count,
          remainingCount: data.remainingCount,
          message: data.message,
          targetPersonaName: data.targetPersonaId || undefined,
          createdAt: data.createdAt,
          status: 'active',
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        }),
        isAction: false,
        createdAt: data.createdAt,
        roomId: activeRoom?._id,
        personaId: {
          _id: data.senderPersonaId,
          name: data.senderPersonaName,
          displayName: data.senderPersonaName,
          avatar: undefined,
        },
        userId: { _id: '' },
      };

      setMessages((prev) => [...prev, redpacketMessage]);
    };

    const handleRedpacketClaimed = (data: any) => {
      setMessages((prev) =>
        prev.map((msg) => {
          if (isRedPacketMessage(msg.content)) {
            try {
              const content = JSON.parse(msg.content);
              if (content.redPacketId === data.redPacketId) {
                content.remainingCount = data.remainingCount;
                if (data.isFinished) content.status = 'finished';
                return { ...msg, content: JSON.stringify(content) };
              }
            } catch {
              // ignore
            }
          }
          return msg;
        })
      );
    };

    const handleRedpacketFinished = (data: any) => {
      setMessages((prev) =>
        prev.map((msg) => {
          if (isRedPacketMessage(msg.content)) {
            try {
              const content = JSON.parse(msg.content);
              if (content.redPacketId === data.redPacketId) {
                content.status = 'finished';
                content.remainingCount = 0;
                return { ...msg, content: JSON.stringify(content) };
              }
            } catch {
              // ignore
            }
          }
          return msg;
        })
      );
    };

    socketService.onNewMessage(handleNewMessage);
    socketService.on('message-recalled', handleMessageRecalled);
    socketService.on('message-deleted', handleMessageDeleted);
    socketService.on('reconnect', handleReconnect);
    socketService.on('user-typing', handleUserTyping);
    socketService.onRoomOnlineCount(handleRoomOnlineCount);
    socketService.on('redpacket-sent', handleRedpacketSent);
    socketService.on('redpacket-claimed', handleRedpacketClaimed);
    socketService.on('redpacket-finished', handleRedpacketFinished);

    return () => {
      socketService.offNewMessage(handleNewMessage);
      socketService.off('message-recalled', handleMessageRecalled);
      socketService.off('message-deleted', handleMessageDeleted);
      socketService.off('reconnect', handleReconnect);
      socketService.off('user-typing', handleUserTyping);
      socketService.offRoomOnlineCount(handleRoomOnlineCount);
      socketService.off('redpacket-sent', handleRedpacketSent);
      socketService.off('redpacket-claimed', handleRedpacketClaimed);
      socketService.off('redpacket-finished', handleRedpacketFinished);
    };
  }, [authChecked, user?.uid, user?._id]);

  useEffect(() => {
    const roomIdStr = selectedRoom?._id;
    const uidStr = user?.uid;

    if (!roomIdStr || !uidStr) return;
    
    initialScrollSettledRef.current = false;
    setHasMoreMessages(true);
    setIsLoadingMore(false);
    setOldestMessageDate(null);
    
    loadInitialMessages();
    
    return () => { 
      if (roomIdStr) {
        socketService.leaveRoom(roomIdStr); 
      }
    };
  }, [selectedRoom?._id, user?.uid, loadInitialMessages]);

  // ========== 选择房间等 ==========
  const handleSelectRoom = useCallback(async (room: Room) => {
    navigate(`/chat/${room._id}`);
  }, [navigate]);

  const handleBackToList = useCallback(() => { 
    setShowChatWindow(false); 
    setSelectedPrivateChat(null);
    setSelectedRoom(null);
    setReplyToMessage(null);
    setAiSuggestion(null);
    navigate(showUserList ? '/chat?tab=private' : '/chat');
  }, [navigate, showUserList]);

  const handleLeaveRoom = async () => {
    if (!selectedRoom) return;
    const leavingRoomId = selectedRoom._id;
    const uid = user?.uid || user?._id;
    toast.custom((t) => (
      <div className={`bg-white dark:bg-gray-800 rounded-2xl shadow-2xl p-6 max-w-sm mx-4 border border-gray-100 dark:border-gray-700 ${t.visible ? 'animate-in fade-in slide-in-from-bottom-2' : 'animate-out fade-out slide-out-to-bottom-2'}`}>
        <p className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-2">退出群聊</p>
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">确定要退出「{selectedRoom.name}」吗？</p>
        <div className="flex gap-3">
          <button onClick={() => toast.dismiss(t.id)} className="flex-1 py-2 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-700 transition">取消</button>
          <button onClick={async () => {
            toast.dismiss(t.id);
            try {
              if (uid) {
                const { error: leaveErr } = await supabase
                  .from('room_members')
                  .delete()
                  .eq('room_id', leavingRoomId)
                  .eq('user_id', uid);
                if (leaveErr) throw leaveErr;
              }
              toast.success('已退出群聊');
              socketService.leaveRoom(leavingRoomId);
              currentRoomIdRef.current = null;
              setSelectedRoom(null);
              setMessages([]);
              setReplyToMessage(null);
              setAiSuggestion(null);
              setShowChatWindow(false);
              if (refreshRooms) {
                await refreshRooms();
              }
              navigate('/chat', { replace: true });
            } catch (err: any) {
              toast.error(err?.message || '退出群聊失败');
            }
          }} className="flex-1 py-2 bg-red-500 text-white rounded-xl hover:bg-red-600 transition shadow-md">确定退出</button>
        </div>
      </div>
    ), { duration: Infinity });
  };

  const handleReport = () => toast('举报功能开发中，请通过邮件联系我们：zhoyi.lee@gmail.com', { icon: '📧', duration: 5000 });

  if (!authChecked) return <div className="min-h-[100dvh] bg-slate-950 flex items-center justify-center"><div className="text-white/70 text-base font-medium">正在加载万物阁...</div></div>;
  if (error) return <div className="h-[100dvh] flex items-center justify-center bg-gray-50 dark:bg-gray-900"><div className="text-center"><div className="text-6xl mb-4">😢</div><p className="text-red-500 mb-6">{error}</p><button onClick={() => setError('')} className="bg-gradient-to-r from-blue-500 to-cyan-500 text-white px-6 py-3 rounded-xl shadow-md hover:shadow-lg transition">重试</button></div></div>;

  // ========== 渲染函数 ==========
  const renderChatList = () => {
    const q = sidebarSearch.trim().toLowerCase();
    const roomList = (rooms || []).filter((r) => !q || r.name.toLowerCase().includes(q));
    const pendingRoomList = (pendingRooms || []).filter((r) => !q || r.name.toLowerCase().includes(q));
    const friendList = (friends || []).filter((f) => {
      const name = (f.friend?.displayName || f.friend?.name || '').toLowerCase();
      return !q || name.includes(q);
    });
    const aiPartners = friendList.filter(
      (f) => f.friend?.category === 'ai' || f.friend?._id === OFFICIAL_WEIMING_PERSONA_ID
    );
    const humanFriends = friendList.filter(
      (f) => !(f.friend?.category === 'ai' || f.friend?._id === OFFICIAL_WEIMING_PERSONA_ID)
    );
    
    return (
      <div className="h-full flex flex-col bg-white dark:bg-gray-900">
        <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex-shrink-0">
          <div className="bg-gray-100 dark:bg-gray-800 rounded-full px-4 py-2.5 flex items-center text-gray-400">
            <Search className="w-4 h-4 mr-2 flex-shrink-0" />
            <input
              type="text"
              value={sidebarSearch}
              onChange={(e) => setSidebarSearch(e.target.value)}
              placeholder={showUserList ? '搜索 AI 伙伴或好友' : '搜索已加入的群聊'}
              className="bg-transparent flex-1 min-w-0 outline-none text-gray-600 dark:text-gray-300 placeholder-gray-400 text-base sm:text-sm"
            />
            {sidebarSearch && (
              <button
                type="button"
                onClick={() => setSidebarSearch('')}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 ml-1"
                aria-label="清空搜索"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
        {!showUserList ? (
          <div className="px-4 py-2 flex items-center gap-2 flex-shrink-0">
            <button onClick={() => setShowCreateRoom(true)} className="flex-1 min-h-[40px] bg-gradient-to-r from-blue-500 to-cyan-500 text-white py-2 px-3 rounded-xl hover:from-blue-600 hover:to-cyan-600 transition flex items-center justify-center gap-1.5 shadow-md text-xs sm:text-sm font-medium whitespace-nowrap">
              <Plus className="w-4 h-4" />
              创建聊天室
            </button>
            <button
              type="button"
              onClick={() => navigate('/search?tab=room')}
              className="min-h-[40px] px-3 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium whitespace-nowrap"
              title="搜索并加入公开群聊"
            >
              <Compass className="w-4 h-4 text-sky-500" />
              发现公开群
            </button>
          </div>
        ) : (
          <div className="px-4 py-2 space-y-2 flex-shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAddFriendModal(true)}
                className="flex-1 min-h-[38px] bg-gradient-to-r from-sky-500 to-cyan-500 text-white py-2 px-3 rounded-xl hover:from-sky-600 hover:to-cyan-600 transition flex items-center justify-center gap-1.5 shadow-sm text-xs sm:text-sm font-medium whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4" />
                添加好友
              </button>
              <button
                type="button"
                onClick={() => setShowFriendRequestsModal(true)}
                className="relative min-h-[38px] px-3 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium whitespace-nowrap"
              >
                <BellRing className="w-4 h-4 text-sky-500" />
                申请
                {friendRequestCount > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.5 text-[10px] leading-none rounded-full bg-rose-500 text-white font-bold">
                    {friendRequestCount > 99 ? '99+' : friendRequestCount}
                  </span>
                )}
              </button>
            </div>
            {isMobile && (
              <button
                type="button"
                onClick={() => {
                  setSelectedPrivateChat(null);
                  setShowChatWindow(true);
                }}
                className="w-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 py-2 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition flex items-center justify-center gap-2 text-xs font-medium"
              >
                <Users className="w-4 h-4 text-sky-500" />
                <span>打开好友与 AI 管理中心</span>
              </button>
            )}
          </div>
        )}
        
        <div className="flex border-b border-gray-200 dark:border-gray-800 flex-shrink-0">
          <button 
            onClick={() => { 
              setShowUserList(false); 
              setSelectedRoom(null); 
              setSelectedPrivateChat(null); 
              if (isMobile) setShowChatWindow(false);
              navigate('/chat');
            }} 
            className={`flex-1 py-2.5 text-sm font-medium transition relative ${!showUserList ? 'text-blue-600 dark:text-blue-400' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'}`}
          >
            <MessageCircle className="w-4 h-4 inline mr-1" />
            群聊
            {!showUserList && <div className="absolute bottom-0 left-1/4 right-1/4 h-0.5 bg-gradient-to-r from-blue-500 to-cyan-500 rounded-full" />}
          </button>
          <button 
            onClick={() => { 
              setShowUserList(true); 
              setSelectedRoom(null); 
              setSelectedPrivateChat(null); 
              if (isMobile) setShowChatWindow(false);
              navigate('/chat?tab=private');
            }} 
            className={`flex-1 py-2.5 text-sm font-medium transition relative ${showUserList ? 'text-blue-600 dark:text-blue-400' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'}`}
          >
            <Users className="w-4 h-4 inline mr-1" />
            私聊
            {showUserList && <div className="absolute bottom-0 left-1/4 right-1/4 h-0.5 bg-gradient-to-r from-blue-500 to-cyan-500 rounded-full" />}
          </button>
        </div>
        
        <div className="tour-room-list flex-1 min-h-0 overflow-y-auto">
          {!showUserList && !loading && roomList.length === 0 && pendingRoomList.length === 0 && (
            <div className="text-center py-12 flex flex-col items-center gap-3 px-4">
              <svg className="w-20 h-20 text-gray-300 dark:text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
              <p className="text-gray-400 dark:text-gray-500 text-sm">{q ? '未找到匹配群聊' : '还没有加入任何聊天室'}</p>
              {!q && (
                <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => navigate('/search?tab=room')}
                    className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-4 py-2 rounded-xl text-sm font-medium hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                  >
                    去搜索发现公开群
                  </button>
                  <button onClick={() => setShowCreateRoom(true)} className="bg-gradient-to-r from-blue-500 to-cyan-500 text-white px-4 py-2 rounded-xl text-sm font-medium hover:shadow-lg transition shadow-md">创建新聊天室 →</button>
                </div>
              )}
            </div>
          )}
          {!showUserList && roomList.length > 0 && (
            roomList.map(room => (
              <div 
                key={room._id} 
                onClick={() => handleSelectRoom(room)} 
                className={`px-4 py-3.5 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer border-b border-gray-100 dark:border-gray-800 active:bg-gray-100 transition ${selectedRoom?._id === room._id && !isMobile ? 'bg-sky-50/90 dark:bg-sky-950/30 ring-1 ring-inset ring-sky-200 dark:ring-sky-800/60' : ''}`}
              >
                <div className="flex items-center gap-3">
                  <div className="relative flex-shrink-0">
                    {room.avatar ? (
                      <img
                        src={room.avatar}
                        alt={room.name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover shadow-md border border-slate-200/70 dark:border-slate-700/70"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-400 to-cyan-500 flex items-center justify-center text-white font-bold text-lg shadow-md">
                        {room?.name?.charAt(0) || '?'}
                      </div>
                    )}
                    {room.onlineCount ? (
                      <div className="absolute -bottom-1 -right-1 bg-emerald-500 text-white text-[10px] px-1.5 py-0.5 rounded-full border-2 border-white dark:border-gray-900 font-medium">
                        {room.onlineCount}
                      </div>
                    ) : null}
                  </div>
                  
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-baseline">
                      <div className="flex items-center gap-2 min-w-0">
                        <h3 className="font-medium text-gray-800 dark:text-gray-200 truncate">{room.name}</h3>
                        {room.unreadCount > 0 ? (
                          <span className="bg-red-500 text-white text-[10px] px-2 py-0.5 rounded-full font-medium flex-shrink-0">
                            {room.unreadCount > 99 ? '99+' : room.unreadCount}
                          </span>
                        ) : null}
                      </div>
                      <span className="text-xs text-gray-400 ml-2 flex-shrink-0">{room.messageCount || 0} 条</span>
                    </div>
                    
                    {room.lastMessage ? (
                      <div className="mt-0.5 flex items-center gap-1 min-w-0">
                        {(room.hasUnreadMention || (room.unreadMentionCount ?? 0) > 0) && (
                          <span className="text-xs font-semibold text-red-500 dark:text-red-400 flex-shrink-0">
                            [有人@我]
                          </span>
                        )}
                        {room.lastMessage.isAction ? (
                          <p className="text-xs text-purple-500 dark:text-purple-400 truncate min-w-0">
                            * {room.lastMessage.senderName} {applyRoomWordFilter(room.lastMessage.content, room.bannedWords)} *
                          </p>
                        ) : (
                          <p className="text-xs text-gray-400 truncate min-w-0">
                            <span className="font-medium text-gray-500 dark:text-gray-400">{room.lastMessage.senderName}:</span>{' '}
                            {(() => {
                              const filtered = applyRoomWordFilter(room.lastMessage.content, room.bannedWords);
                              return filtered.length > 35 ? filtered.substring(0, 35) + '...' : filtered;
                            })()}
                          </p>
                        )}
                      </div>
                    ) : (room.hasUnreadMention || (room.unreadMentionCount ?? 0) > 0) ? (
                      <p className="text-xs font-semibold text-red-500 dark:text-red-400 mt-0.5">[有人@我]</p>
                    ) : (
                      <p className="text-xs text-gray-400 mt-0.5">暂无消息</p>
                    )}
                    
                    <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-gray-400">
                      {room.creatorAvatar && (
                        <img
                          src={room.creatorAvatar}
                          alt={room.creatorName || '群主'}
                          referrerPolicy="no-referrer"
                          className="w-3.5 h-3.5 rounded-full object-cover shrink-0 border border-gray-200 dark:border-gray-700"
                        />
                      )}
                      <span className="truncate">群主: {room.creatorName || '星海群主'}</span>
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}

          {!showUserList && pendingRoomList.length > 0 && (
            <div className="border-t border-gray-100 dark:border-gray-800 bg-amber-50/40 dark:bg-amber-950/10">
              <div className="px-4 py-2 flex items-center justify-between text-xs font-semibold text-amber-700 dark:text-amber-300">
                <span className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  待审批加入的群聊
                </span>
                <span className="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/40 text-[11px]">
                  {pendingRoomList.length}
                </span>
              </div>
              {pendingRoomList.map((room) => (
                <div
                  key={`pending-${room._id}`}
                  onClick={() => navigate(`/join/${room._id}`)}
                  className="px-4 py-3 hover:bg-amber-50/80 dark:hover:bg-amber-950/25 cursor-pointer border-t border-amber-100/70 dark:border-amber-900/30 transition flex items-center gap-3"
                >
                  {room.avatar ? (
                    <img
                      src={room.avatar}
                      alt={room.name}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-full object-cover shrink-0 border border-amber-200 dark:border-amber-800"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-white font-bold text-sm shrink-0">
                      {room?.name?.charAt(0) || '?'}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-gray-800 dark:text-gray-200 truncate">
                        {room.name}
                      </span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 shrink-0">
                        待审核
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate mt-0.5">
                      点击查看申请进度或撤回申请
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {showUserList && (
            <div className="divide-y divide-gray-100 dark:divide-gray-800">
              {aiPartners.length > 0 && (
                <div>
                  <div className="px-4 py-2 bg-sky-50/60 dark:bg-sky-950/30 text-[11px] font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
                    <Bot className="w-3.5 h-3.5" />
                    <span>AI 专属伙伴</span>
                  </div>
                  {aiPartners.map((item) => {
                    const target = item.friend;
                    if (!target) return null;
                    const tid = target._id || target.id || '';
                    const isSelected = selectedPrivateChat?.id === tid && !isMobile;
                    const unread = dmUnreadByPersona[tid] || 0;
                    const lastMsg = lastDmByPersona[tid];
                    const frameName = getFrameNameFromUrl(target.avatarFrame || target.equipped?.avatarFrame);
                    return (
                      <div
                        key={`ai-${tid || item.id || item._id}`}
                        onClick={() => {
                          if (isMobile) setShowChatWindow(true);
                          navigate(`/private-chat/${tid}`);
                        }}
                        className={`px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800 transition ${
                          isSelected ? 'bg-sky-50/90 dark:bg-sky-950/30 ring-1 ring-inset ring-sky-200 dark:ring-sky-800/60' : ''
                        }`}
                      >
                        <AvatarFrame
                          avatarUrl={target.avatar || DEFAULT_AVATAR_URL}
                          frameName={frameName}
                          size="sm"
                          className="flex-shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                              <span className="font-medium text-sm text-gray-800 dark:text-gray-200 truncate">
                                {target.displayName || target.name}
                              </span>
                              <RoleIdentityBadges
                                category={target.category || 'ai'}
                                roleMode={target.roleMode}
                                aiOrigin={target.aiOrigin}
                                instanceNumber={target.instanceNumber}
                                sameNameNumber={target.sameNameNumber}
                              />
                            </div>
                            {unread > 0 && (
                              <span className="bg-rose-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-semibold flex-shrink-0">
                                {unread > 99 ? '99+' : unread}
                              </span>
                            )}
                          </div>
                          {(lastMsg?.content || target.signature || target.description) && (
                            <p className="text-xs text-gray-400 truncate mt-0.5">
                              {lastMsg?.content || target.signature || target.description}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {humanFriends.length > 0 && (
                <div>
                  <div className="px-4 py-2 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    角色好友 ({humanFriends.length})
                  </div>
                  {humanFriends.map((item) => {
                    const target = item.friend;
                    if (!target) return null;
                    const tid = target._id || target.id || '';
                    const isSelected = selectedPrivateChat?.id === tid && !isMobile;
                    const unread = dmUnreadByPersona[tid] || 0;
                    const lastMsg = lastDmByPersona[tid];
                    const frameName = getFrameNameFromUrl(target.avatarFrame || target.equipped?.avatarFrame);
                    return (
                      <div
                        key={`fr-${tid || item.id || item._id}`}
                        onClick={() => {
                          if (isMobile) setShowChatWindow(true);
                          navigate(`/private-chat/${tid}`);
                        }}
                        className={`px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800 transition ${
                          isSelected ? 'bg-sky-50/90 dark:bg-sky-950/30 ring-1 ring-inset ring-sky-200 dark:ring-sky-800/60' : ''
                        }`}
                      >
                        <AvatarFrame
                          avatarUrl={target.avatar || DEFAULT_AVATAR_URL}
                          frameName={frameName}
                          size="sm"
                          className="flex-shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                              <span className="font-medium text-sm text-gray-800 dark:text-gray-200 truncate">
                                {target.displayName || target.name}
                              </span>
                              <RoleIdentityBadges
                                category={target.category}
                                roleMode={target.roleMode}
                                aiOrigin={target.aiOrigin}
                                instanceNumber={target.instanceNumber}
                                sameNameNumber={target.sameNameNumber}
                              />
                            </div>
                            {unread > 0 && (
                              <span className="bg-rose-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-semibold flex-shrink-0">
                                {unread > 99 ? '99+' : unread}
                              </span>
                            )}
                          </div>
                          {(lastMsg?.content || target.signature || target.description) && (
                            <p className="text-xs text-gray-400 truncate mt-0.5">
                              {lastMsg?.content || target.signature || target.description}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {aiPartners.length === 0 && humanFriends.length === 0 && (
                <div className="text-center py-10 px-4 text-sm text-gray-400 dark:text-gray-500">
                  {q ? '未找到匹配好友或 AI 伙伴' : '点击上方「添加好友」或右侧好友面板开始聊天'}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderChatWindow = () => {
    if (isMobile && !showChatWindow) return null;

    if (selectedPrivateChat) {
      return (
        <PrivateChat
          isOpen={true}
          embedded={true}
          onClose={() => {
            setSelectedPrivateChat(null);
            handleBackToList();
          }}
          targetPersonaId={selectedPrivateChat.id}
          targetPersonaName={selectedPrivateChat.name}
          targetPersonaAvatar={selectedPrivateChat.avatar}
          targetPersonaNumber={selectedPrivateChat.number}
        />
      );
    }

    if (showUserList) {
      return (
        <FriendList 
          onSelectFriend={(personaId) => {
            setShowUserList(true);
            if (isMobile) {
              setShowChatWindow(true);
            }
            navigate(`/private-chat/${personaId}`);
          }}
          onClose={() => setShowUserList(false)}
        />
      );
    }
    
    if (!selectedRoom) {
      return (
        <div className="h-full flex items-center justify-center text-gray-400">
          选择一个聊天室开始聊天
        </div>
      );
    }
    
    const headerStyle = (() => {
      if (!selectedRoom?.headerBg) return {};
      const bg = selectedRoom.headerBg;
      if (bg.startsWith('#') || bg.startsWith('rgb') || bg.startsWith('linear-gradient')) {
        return { background: bg };
      }
      if (bg.startsWith('http') || bg.startsWith('/')) {
        return { backgroundImage: `url(${bg})`, backgroundSize: 'cover', backgroundPosition: 'center' };
      }
      return {};
    })();

    const hasCustomBg = !!selectedRoom?.headerBg;
    const headerClass = (() => {
      if (!selectedRoom?.headerBg) return 'bg-white/90 dark:bg-gray-800/90 border-b border-gray-100 dark:border-gray-700';
      const bg = selectedRoom.headerBg;
      if (bg.startsWith('#') || bg.startsWith('rgb') || bg.startsWith('linear-gradient') || bg.startsWith('http') || bg.startsWith('/')) {
        return 'text-white border-b border-white/10 shadow-lg';
      }
      return `${bg} text-white border-b border-white/10 shadow-lg`; // e.g. Tailwind gradients
    })();

    const accentStyle = (() => {
      if (!selectedRoom?.accentColor) return {};
      return { color: selectedRoom.accentColor };
    })();

    const accentBgStyle = (() => {
      if (!selectedRoom?.accentColor) return {};
      return { backgroundColor: selectedRoom.accentColor };
    })();

    const filteredMessages = messages.filter(msg => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return msg.content && typeof msg.content === 'string' && msg.content.toLowerCase().includes(q);
    });

    return (
      <div className="h-full min-h-0 min-w-0 flex flex-col bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800">
        <div style={headerStyle} className={`tour-room-header backdrop-blur-xl px-2.5 sm:px-4 py-2 sm:py-2 flex items-center gap-2 sm:gap-3 flex-shrink-0 shadow-sm transition-all duration-300 ${headerClass}`}>
          {isMobile && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleBackToList();
              }}
              aria-label="返回会话列表"
              title="返回会话列表"
              className={`relative z-10 shrink-0 min-w-[40px] min-h-[40px] flex items-center justify-center p-2 rounded-full transition cursor-pointer ${hasCustomBg ? 'hover:bg-white/10' : 'hover:bg-gray-100 dark:hover:bg-gray-700'}`}
            >
              <svg className={`w-5 h-5 ${hasCustomBg ? 'text-white' : 'text-gray-600 dark:text-gray-300'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
          )}
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <div className="relative flex-shrink-0">
              {selectedRoom?.avatar ? (
                <img
                  src={selectedRoom.avatar}
                  alt={selectedRoom.name}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-full object-cover shadow-md border border-white/40"
                />
              ) : (
                <div 
                  style={accentBgStyle} 
                  className={`w-9 h-9 rounded-full flex items-center justify-center text-white font-bold shadow-md ${!selectedRoom?.accentColor ? 'bg-gradient-to-br from-blue-400 to-cyan-500' : ''}`}
                >
                  {selectedRoom?.name?.charAt(0) || '?'}
                </div>
              )}
              {selectedRoom?.onlineCount ? <div className="absolute -bottom-1 -right-1 bg-emerald-500 text-white text-[10px] px-1.5 py-0.5 rounded-full border-2 border-white dark:border-gray-800">{selectedRoom.onlineCount}</div> : null}
            </div>
            <div className="min-w-0 flex-1 overflow-hidden">
              <h2 className={`font-medium text-sm sm:text-[15px] leading-tight truncate ${hasCustomBg ? 'text-white font-bold' : 'text-gray-800 dark:text-gray-200'}`} style={!hasCustomBg ? accentStyle : {}}>
                {selectedRoom?.name || '请选择聊天室'}
              </h2>
              <button 
                onClick={() => setShowPersonaQuickSwitch(true)}
                className={`text-xs truncate max-w-full transition flex items-center gap-1 ${hasCustomBg ? 'text-white/80 hover:text-white' : 'text-gray-500 dark:text-gray-400 hover:text-blue-500'}`}
              >
                {selectedPersona ? (
                  <>
                    <span className="truncate">发言: {formatPersonaNameWithNumber(selectedPersona)}</span>
                    <svg className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </>
                ) : (
                  <>
                    <span className="truncate">未选入群角色</span>
                    <svg className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </>
                )}
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {selectedRoom && (
              <button 
                onClick={() => {
                  setShowSearchBar(!showSearchBar);
                  if (showSearchBar) setSearchQuery('');
                }} 
                className={`min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center p-2 sm:p-1.5 rounded-full transition ${showSearchBar ? (hasCustomBg ? 'bg-white/20 text-white' : 'bg-blue-100 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400') : (hasCustomBg ? 'hover:bg-white/10 text-white/90' : 'hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400')}`} 
                title="搜索当前房间消息"
              >
                <Search className="w-5 h-5 sm:w-[18px] sm:h-[18px]" />
              </button>
            )}
            {selectedRoom && (isRoomAdmin || isRoomOwner) && (
              <button onClick={() => navigate(`/room/${selectedRoom._id}/pending`)} className={`min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center p-2 sm:p-1.5 rounded-full transition relative ${hasCustomBg ? 'hover:bg-white/10 text-white/90' : 'hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400'}`} title="待审核申请">
                <svg className="w-5 h-5 sm:w-[18px] sm:h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                {pendingCount > 0 && <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">{pendingCount > 99 ? '99+' : pendingCount}</span>}
              </button>
            )}
            {selectedRoom && (
              <button onClick={() => setShowRoomMenu(!showRoomMenu)} className={`min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center p-2 sm:p-1.5 rounded-full transition ${hasCustomBg ? 'hover:bg-white/10 text-white/90' : 'hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400'}`} title="群菜单">
                <svg className="w-5 h-5 sm:w-[18px] sm:h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" /></svg>
              </button>
            )}
          </div>
        </div>

        {/*置顶消息 Banner */}
        {selectedRoom && pinnedMessages.length > 0 && (
          <div className="bg-amber-500/5 dark:bg-amber-500/10 border-b border-amber-500/10 px-4 py-2 flex items-center justify-between text-xs text-amber-700 dark:text-amber-400 gap-3 flex-shrink-0 animate-fadeIn select-none">
            <div className="flex items-center gap-2 min-w-0">
              <span className="bg-amber-100 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 p-1 rounded-md flex-shrink-0">
                <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20"><path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" /></svg>
              </span>
              <div className="truncate">
                <span className="font-bold">置顶消息: </span>
                <span>{applyRoomWordFilter(pinnedMessages[pinnedMessages.length - 1].content, selectedRoom?.bannedWords)}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button 
                onClick={() => {
                  const pm = pinnedMessages[pinnedMessages.length - 1];
                  const element = document.getElementById(`msg-${pm.messageId}`);
                  if (element) {
                    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    element.classList.add('ring-2', 'ring-amber-400', 'ring-offset-2');
                    setTimeout(() => element.classList.remove('ring-2', 'ring-amber-400', 'ring-offset-2'), 2000);
                  } else {
                    toast.error('置顶消息太久远，无法在当前加载的记录中定位');
                  }
                }}
                className="text-[10px] bg-amber-500/10 hover:bg-amber-500/20 px-2 py-0.5 rounded transition"
              >
                定位
              </button>
              {(isRoomAdmin || isRoomOwner) && (
                <button 
                  onClick={() => handleUnpinMessage(pinnedMessages[pinnedMessages.length - 1].messageId)} 
                  className="text-[10px] text-red-600 dark:text-red-400 bg-red-500/10 hover:bg-red-500/20 px-2 py-0.5 rounded transition"
                >
                  取消置顶
                </button>
              )}
            </div>
          </div>
        )}

        {/* 局部搜索区域 */}
        {showSearchBar && (
          <div className="px-4 py-2 bg-gray-50 dark:bg-gray-800 border-b border-gray-150 dark:border-gray-700 flex items-center gap-2 flex-shrink-0 animate-fadeIn">
            <Search className="w-4 h-4 text-gray-400 flex-shrink-0" />
            <input 
              type="text" 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="在当前房间消息记录中搜索..." 
              className="flex-1 min-w-0 bg-transparent border-none outline-none text-base sm:text-xs text-gray-700 dark:text-gray-200"
              autoFocus
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

        <div className="flex-1 relative flex flex-col min-h-0 overflow-hidden">
          <div 
            ref={messagesContainerRef}
            className="flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain touch-pan-y min-h-0 p-3 sm:px-5 sm:py-3.5 space-y-3 bg-inherit"
          >
            {isLoadingMore && (
              <div className="text-center py-2">
                <span className="text-xs text-slate-400">正在加载更早的消息...</span>
              </div>
            )}

            {selectedRoom && !isLoadingMore && !hasMoreMessages && (() => {
              const oldestMs = oldestMessageDate ? Date.parse(oldestMessageDate) : Date.now();
              const isPast30Days = Date.now() - oldestMs >= CLOUD_RETENTION_MS - 24 * 60 * 60 * 1000;
              const assistPeers = p2pPeers.filter((p) => p.allowAssist && p.hasArchive);
              const rangeSession = p2pSessions.find((s) => s.mode === 'range') || null;
              const boundaryIso = oldestMessageDate || new Date(Date.now() - CLOUD_RETENTION_MS).toISOString();
              return (
                <div className="mx-auto max-w-md bg-white/85 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 text-center space-y-2 shadow-sm">
                  <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <History className="w-3.5 h-3.5 text-sky-500" />
                    <span>
                      {isPast30Days
                        ? '已到达 30 天云端保留边界'
                        : '云端及本地暂未见更早历史'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {oldestMessageDate
                      ? `当前最早记录：${new Date(oldestMessageDate).toLocaleString()} · 本地已持久归档 ${localArchiveStats?.count || messages.length} 条`
                      : `本地已持久归档 ${localArchiveStats?.count || messages.length} 条`}
                  </p>
                  {rangeSession && (
                    <div className="bg-slate-50 dark:bg-slate-800/70 rounded-xl p-2.5 text-left space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-medium text-slate-700 dark:text-slate-200">
                        <span className="flex items-center gap-1">
                          {rangeSession.status === 'timeout' || rangeSession.status === 'failed' ? (
                            <WifiOff className="w-3.5 h-3.5 text-amber-500" />
                          ) : (
                            <RefreshCw className="w-3 h-3 text-sky-500 animate-spin" />
                          )}
                          <span>
                            {rangeSession.status === 'completed'
                              ? `已从匿名协助节点补拉 ${rangeSession.insertedMessages} 条缺失记录`
                              : rangeSession.status === 'timeout' || rangeSession.status === 'failed'
                              ? '匿名补拉连接超时/中断'
                              : `正在从匿名协助节点补拉（${rangeSession.completedChunks}/${Math.max(1, rangeSession.totalChunks)} 片）`}
                          </span>
                        </span>
                      </div>
                      {rangeSession.errorMessage && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-snug">
                          {rangeSession.errorMessage}
                        </p>
                      )}
                    </div>
                  )}
                  <div className="flex items-center justify-center gap-2 pt-0.5 flex-wrap">
                    <button
                      type="button"
                      disabled={isRequestingBackfill || assistPeers.length === 0}
                      onClick={async () => {
                        setIsRequestingBackfill(true);
                        try {
                          await p2pHistorySync.requestMissingRange({
                            roomId: selectedRoom._id,
                            roomName: selectedRoom.name,
                            endIso: boundaryIso,
                          });
                          toast.success('已向在线匿名协助节点发起缺失历史补拉');
                        } catch (err: any) {
                          toast.error(err?.message || '发起匿名补拉失败');
                        } finally {
                          setIsRequestingBackfill(false);
                        }
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold disabled:opacity-45 transition inline-flex items-center gap-1.5"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>
                        {assistPeers.length > 0
                          ? `匿名补拉缺失历史 (${assistPeers.length} 个节点)`
                          : '暂无在线匿名协助节点'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowArchiveModal(true)}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition inline-flex items-center gap-1.5"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>历史归档与匿名补位</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            <ChatOriginProvider
              value={
                selectedRoom
                  ? {
                      route: `/chat/${selectedRoom._id}`,
                      label: selectedRoom.name,
                      type: 'room',
                      roomId: selectedRoom._id,
                    }
                  : null
              }
            >
              <MessageList 
                messages={filteredMessages} 
                user={user} 
                currentUserId={uKey || currentUserIdRef.current}
                myPersonaIds={myPersonaIdSet}
                selectedPersona={selectedPersona} 
                isMobile={isMobile} 
                navigate={navigate}
                onMessagesChange={handleMessagesChange}
                onReply={handleReply}
                onRecall={handleRecall}
                onDeleteSelf={handleDeleteSelf}
                onOpenRedPacket={handleOpenRedPacket}
                lastSeenAt={lastSeenAt}
                roomId={selectedRoom?._id}
                initialUnreadCount={initialUnreadCount}
                messagesContainerRef={messagesContainerRef}
                pinnedMessages={pinnedMessages}
                onPinMessage={handlePinMessage}
                onUnpinMessage={handleUnpinMessage}
                isRoomAdmin={isRoomAdmin}
                isRoomOwner={isRoomOwner}
                initialLoadEpoch={initialLoadEpoch}
                onInitialScrollSettled={handleInitialScrollSettled}
                roomBannedWords={selectedRoom?.bannedWords}
                onOpenImageLightbox={(url, alt) =>
                  setChatLightbox({ isOpen: true, images: [{ url, alt }] })
                }
                onOpenPat={handleOpenPat}
                onJumpToMessage={handleJumpToMessage}
              />
            </ChatOriginProvider>
          </div>

          {/* Floating Actions for Navigation */}
          <div className="absolute bottom-4 right-4 z-20 flex flex-col gap-2 items-end">
            {initialUnreadCount > 0 && lastSeenAt && (
              <button
                onClick={handleJumpToLastRead}
                className="flex items-center gap-1.5 bg-red-500 hover:bg-red-600 text-white text-[11px] font-bold px-3 py-2 rounded-full shadow-lg transition-all transform hover:scale-105 active:scale-95 select-none border border-red-400/30"
                title="跳转到上次阅读位置"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 10l7-7m0 0l7 7m-7-7v18" />
                </svg>
                <span>{initialUnreadCount} 条新消息</span>
              </button>
            )}

            {showScrollBottomBtn && (
              <button
                onClick={handleScrollToBottom}
                className="p-2.5 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white rounded-full shadow-lg border border-gray-100 dark:border-gray-700 transition-all transform hover:scale-110 active:scale-90 flex items-center justify-center select-none"
                title="回到最底部"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 13l-7 7-7-7" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {replyToMessage && (() => {
          const rPersona = typeof replyToMessage.personaId === 'object' && replyToMessage.personaId !== null ? replyToMessage.personaId : null;
          const rIsAi = Boolean(replyToMessage.metadata?.isAiReply || replyToMessage.aiPersonaId || rPersona?.isAi);
          const rSenderName = formatPersonaNameWithNumber(
            {
              name: rPersona?.name || (replyToMessage.metadata?.aiPersonaName as string) || undefined,
              displayName: rPersona?.displayName || (replyToMessage.metadata?.personaDisplayName as string) || undefined,
              category: rIsAi ? 'ai' : rPersona?.category ?? (replyToMessage.metadata?.personaCategory as string | undefined),
              roleMode: rPersona?.roleMode ?? (replyToMessage.metadata?.personaRoleMode as string | undefined),
              aiOrigin: rPersona?.aiOrigin ?? (replyToMessage.metadata?.personaAiOrigin as string | null | undefined),
              isAi: rIsAi,
              instanceNumber: rPersona?.instanceNumber ?? (replyToMessage.metadata?.personaInstanceNumber as number | null | undefined),
              sameNameNumber: rPersona?.sameNameNumber,
            },
            ''
          );
          return (
            <div className="px-4">
              <ReplyPreviewBar
                replyTo={{
                  _id: replyToMessage._id,
                  content: applyRoomWordFilter(replyToMessage.content, selectedRoom?.bannedWords),
                  type: replyToMessage.type,
                  moderationStatus: replyToMessage.moderationStatus,
                  metadata: replyToMessage.metadata,
                  senderName: rSenderName || undefined,
                  isRecalled: replyToMessage.isRecalled || false,
                  isDeleted: replyToMessage.isDeleted || false,
                  isAudio: replyToMessage.isAudio || false,
                  isEmoji: replyToMessage.isEmoji || false,
                  emojiUrl: replyToMessage.emojiUrl,
                }}
                onCancel={handleCancelReply}
              />
            </div>
          );
        })()}

        {/* 输入状态指示器 */}
        {Object.keys(typingUsers).length > 0 && (
          <div className="px-4 py-1 text-[10px] text-blue-600 dark:text-blue-400 flex items-center gap-1.5 bg-blue-500/5 dark:bg-blue-500/10 border-t border-blue-500/10 flex-shrink-0">
            <div className="flex gap-1">
              <span className="w-1 h-1 bg-blue-500 dark:bg-blue-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
              <span className="w-1 h-1 bg-blue-500 dark:bg-blue-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
              <span className="w-1 h-1 bg-blue-500 dark:bg-blue-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
            </div>
            <span>
              {Object.values(typingUsers).map(u => u.name).join(', ')} 正在输入...
            </span>
          </div>
        )}

        <ChatInput
          onSendMessage={handleSendMessage}
          onSendAudio={handleSendAudio}
          onSendImage={handleSendImage}
          onOpenMusicSearch={() => setShowMusicSearch(true)}
          onOpenCodeUpload={() => setShowCodeUpload(true)}
          disabled={!selectedRoom}
          roomId={selectedRoom?._id}
          selectedPersona={selectedPersona}
          roomPersonas={roomPersonas}
          onSwitchPersona={handleSwitchRoomPersona}
          onLoadRoomPersonas={loadRoomPersonas}
          onApplyNewPersona={() => selectedRoom && navigate(`/join/${selectedRoom._id}`)}
          placeholder="输入消息... "
          aiSuggestion={aiSuggestion}
          onUseSuggestion={handleClearSuggestion}
          onGetSuggest={handleGenerateSuggest}
          speakerMode={speakerMode}
          onSpeakerModeChange={handleSpeakerModeChange}
          roomAiMembers={roomAiMembers}
          aiThinkingNames={aiThinkingNames}
          pendingReplyMention={pendingReplyMention}
          onTyping={(isTyping) => {
            if (selectedRoom && selectedPersona) {
              socketService.sendTyping(selectedRoom._id, {
                personaId: selectedPersona._id,
                personaName: formatPersonaNameWithNumber(selectedPersona),
                isTyping
              });
            }
          }}
        />
        
        <MusicSearchModal
          isOpen={showMusicSearch}
          onClose={() => setShowMusicSearch(false)}
          onSelect={handleShareMusic}
          onSendLink={(url, opts) =>
            handleSendMessage(url, false, undefined, false, undefined, undefined, opts?.forcePlainLink)
          }
        />

        <CodeUploadModal
          isOpen={showCodeUpload}
          onClose={() => setShowCodeUpload(false)}
          onSend={handleSendCodeBundle}
        />

        <RedPacketModal
          isOpen={showRedPacketModal}
          onClose={() => setShowRedPacketModal(false)}
          roomId={selectedRoom?._id || ''}
          onSuccess={() => {}}
        />

        <ImageLightbox
          images={chatLightbox.images}
          initialIndex={0}
          isOpen={chatLightbox.isOpen}
          onClose={() => setChatLightbox({ isOpen: false, images: [] })}
        />

        {patPanelTarget && selectedRoom && (
          <PatPanel
            isOpen={Boolean(patPanelTarget)}
            onClose={() => setPatPanelTarget(null)}
            targetPersonaId={patPanelTarget.id}
            targetPersonaName={patPanelTarget.name}
            targetUserId={patPanelTarget.userId}
            targetIsAi={patPanelTarget.isAi}
            targetCategory={patPanelTarget.category}
            targetRoleMode={patPanelTarget.roleMode}
            targetAiOrigin={patPanelTarget.aiOrigin}
            targetInstanceNumber={patPanelTarget.instanceNumber}
            targetSameNameNumber={patPanelTarget.sameNameNumber}
            actorName={
              speakerMode === 'self'
                ? user?.displayName || user?.username || (selectedPersona ? formatPersonaNameWithNumber(selectedPersona) : undefined)
                : selectedPersona ? formatPersonaNameWithNumber(selectedPersona) : user?.displayName || user?.username
            }
            roomId={selectedRoom._id}
            onSendPat={handleSendPat}
          />
        )}

        {selectedRedPacketId && (
          <RedPacketDetail
            isOpen={showRedPacketDetail}
            onClose={() => {
              setShowRedPacketDetail(false);
              setSelectedRedPacketId(null);
            }}
            redPacketId={selectedRedPacketId}
            onClaimSuccess={() => {
              loadInitialMessages();
            }}
          />
        )}

        <AnimatePresence>
          {showPersonaQuickSwitch && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[10000] bg-black/50 backdrop-blur-sm"
              onClick={() => {
                setShowPersonaQuickSwitch(false);
                setPersonaSearchTerm('');
              }}
            >
              <div 
                ref={personaSwitchPanelRef}
                className="absolute"
                style={{
                  top: isMobile ? '50%' : 'calc(4rem + 8px)',
                  bottom: 'auto',
                  left: isMobile ? '50%' : '1rem',
                  right: 'auto',
                  transform: isMobile ? 'translate(-50%, -50%)' : 'none',
                  marginTop: '0'
                }}
              >
                <PersonaSwitchPanel
                  personas={availablePersonas}
                  currentPersona={selectedPersona}
                  onSelect={handleQuickSwitchPersona}
                  onApplyNewPersona={() => selectedRoom && navigate(`/join/${selectedRoom._id}`)}
                  onClose={() => {
                    setShowPersonaQuickSwitch(false);
                    setPersonaSearchTerm('');
                  }}
                  position={isMobile ? 'bottom' : 'top'}
                  align="left"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  return (
    <div className="h-[100dvh] w-full flex flex-col min-h-0 overflow-hidden bg-inherit">
      {isDesktop && (
        <DesktopLayout>
          <div className="flex-1 min-h-0 flex min-w-0">
            <div className="w-[264px] xl:w-[296px] border-r border-gray-200 dark:border-gray-700 flex-shrink-0 flex flex-col min-h-0 bg-white dark:bg-gray-900">
              {renderChatList()}
            </div>
            <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-inherit">
              {renderChatWindow()}
            </div>
          </div>
        </DesktopLayout>
      )}
      {isTablet && (
        <TabletLayout>
          <div className="flex-1 min-h-0 flex min-w-0">
            <div className="w-72 border-r border-gray-200 dark:border-gray-700 flex-shrink-0 flex flex-col min-h-0 bg-white dark:bg-gray-900">
              {renderChatList()}
            </div>
            <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-inherit">
              {renderChatWindow()}
            </div>
          </div>
        </TabletLayout>
      )}
      {isMobile && (
        <MobileLayout hideBottomNav={showChatWindow || Boolean(roomId) || Boolean(targetPersonaId)}>
          <div className="flex-1 min-h-0 min-w-0 flex flex-col bg-inherit overflow-hidden">
            {!showChatWindow ? renderChatList() : renderChatWindow()}
          </div>
        </MobileLayout>
      )}
      
      <AnimatePresence>
        {showRoomMenu && selectedRoom && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[9999]" onClick={() => setShowRoomMenu(false)}>
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="absolute right-4 top-20 mt-2 w-56 bg-white dark:bg-gray-800 rounded-xl shadow-xl border border-gray-100 dark:border-gray-700 py-1.5"
              onClick={(e) => e.stopPropagation()}>
              <button onClick={() => { navigate(`/group/${selectedRoom._id}`); setShowRoomMenu(false); }} className="w-full px-4 py-2.5 text-left text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-3 transition">群资料</button>
              <button onClick={() => { navigate(`/room/${selectedRoom._id}/members`); setShowRoomMenu(false); }} className="w-full px-4 py-2.5 text-left text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-3 transition">成员列表</button>
              <button onClick={() => { setShowArchiveModal(true); setShowRoomMenu(false); }} className="w-full px-4 py-2.5 text-left text-sm text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/30 flex items-center gap-2.5 transition">
                <Archive className="w-4 h-4" />
                <span>历史归档与匿名补位</span>
              </button>
              {(isRoomAdmin || isRoomOwner) && <button onClick={() => { navigate(`/group/${selectedRoom._id}/settings`); setShowRoomMenu(false); }} className="w-full px-4 py-2.5 text-left text-sm text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 flex items-center gap-3 transition">群管理</button>}
              <div className="border-t border-gray-100 dark:border-gray-700 my-1"></div>
              <button onClick={() => { handleReport(); setShowRoomMenu(false); }} className="w-full px-4 py-2.5 text-left text-sm text-orange-600 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-900/30 flex items-center gap-3 transition">举报群组</button>
              <button onClick={() => { setShowRoomMenu(false); setTimeout(handleLeaveRoom, 150); }} className="w-full px-4 py-2.5 text-left text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 flex items-center gap-3 transition">退出群聊</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {selectedRoom && (
        <RoomArchiveModal
          isOpen={showArchiveModal}
          onClose={() => setShowArchiveModal(false)}
          roomId={selectedRoom._id}
          roomName={selectedRoom.name}
          oldestLoadedIso={oldestMessageDate}
        />
      )}

      {/* 创建房间弹窗（挂载于根节点，避免响应式断点切换丢失状态） */}
      {showCreateRoom && (
        <CreateRoom
          onClose={() => {
            clearDraft(CREATE_ROOM_DRAFT_KEY);
            setShowCreateRoom(false);
          }}
          onSuccess={() => {
            clearDraft(CREATE_ROOM_DRAFT_KEY);
            setShowCreateRoom(false);
            refreshRooms();
          }}
        />
      )}

      {/* 添加好友 & 好友申请弹窗（跨三端一致） */}
      <AddFriendModal
        isOpen={showAddFriendModal}
        onClose={() => setShowAddFriendModal(false)}
      />
      <FriendRequests
        isOpen={showFriendRequestsModal}
        onClose={() => setShowFriendRequestsModal(false)}
        onAccept={(personaId) => {
          setShowFriendRequestsModal(false);
          if (personaId) {
            if (isMobile) setShowChatWindow(true);
            navigate(`/private-chat/${personaId}`);
          }
        }}
      />

      {/* 统一三端新手初始化向导 */}
      <OnboardingModal
        isOpen={showOnboardingModal}
        onClose={() => {
          if (userInfo?.onboarded) {
            clearDraft(ONBOARDING_DRAFT_KEY);
            setShowOnboardingModal(false);
          }
        }}
        onComplete={handleOnboardingComplete}
        allowSkip={false}
      />

      {/* 阶段 1：自适应大厅/导航引导 */}
      {runLobbyTour && !showOnboardingModal && (
        <Joyride
          steps={activeLobbySteps.length > 0 ? activeLobbySteps : lobbyTourSteps}
          run={true}
          continuous={true}
          scrollToFirstStep={true}
          onEvent={handleLobbyTourCallback}
          options={{
            buttons: ['back', 'close', 'primary', 'skip'],
            closeButtonAction: 'skip',
            showProgress: true,
            primaryColor: '#0284c7',
            backgroundColor: '#ffffff',
            arrowColor: '#ffffff',
            textColor: '#0f172a',
            overlayColor: 'rgba(15, 23, 42, 0.5)',
            zIndex: 10000,
          }}
          styles={{
            buttonClose: { display: 'none' },
            tooltipContainer: { textAlign: 'left' },
          }}
          locale={{
            back: '上一步',
            close: '我知道了',
            last: '完成大厅引导',
            next: '下一步',
            skip: '跳过',
          }}
        />
      )}

      {/* 阶段 2：自适应群内功能引导 */}
      {runRoomTour && !showOnboardingModal && (
        <Joyride
          steps={activeRoomSteps.length > 0 ? activeRoomSteps : roomTourSteps}
          run={true}
          continuous={true}
          scrollToFirstStep={true}
          onEvent={handleRoomTourCallback}
          options={{
            buttons: ['back', 'close', 'primary', 'skip'],
            closeButtonAction: 'skip',
            showProgress: true,
            primaryColor: '#0284c7',
            backgroundColor: '#ffffff',
            arrowColor: '#ffffff',
            textColor: '#0f172a',
            overlayColor: 'rgba(15, 23, 42, 0.5)',
            zIndex: 10000,
          }}
          styles={{
            buttonClose: { display: 'none' },
            tooltipContainer: { textAlign: 'left' },
          }}
          locale={{
            back: '上一步',
            close: '我知道了',
            last: '完成全套引导',
            next: '下一步',
            skip: '跳过',
          }}
        />
      )}

    </div>
  );
};

export default ChatHome;