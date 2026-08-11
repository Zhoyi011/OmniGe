// client/src/components/chat/ChatHome.tsx
import React, { useEffect, useState, useRef, useCallback, useMemo, lazy, Suspense } from 'react';
import { useNavigate, useSearchParams, useParams } from 'react-router-dom';
import { motion, AnimatePresence, type PanInfo } from 'framer-motion';
import { Joyride, type Step as JoyrideStep } from 'react-joyride';
import { auth } from '../../firebase/config';
import { useResponsive } from '../../hooks/useResponsive';
import { useLongPress } from '../../hooks/useLongPress';
import { ContextMenu, type MenuItem } from '../common/ContextMenu';
import DesktopLayout from '../layout/DesktopLayout';
import TabletLayout from '../layout/TabletLayout';
import MobileLayout from '../layout/MobileLayout';
import CreateRoom from './CreateRoom';
import PrivateChat from './PrivateChat';
import FriendList from '../friends/FriendList';
import ChatInput from './ChatInput';
import AIChatRoom from './AIChatRoom';
import LinkPreviewContainer from './LinkPreviewContainer';
import toast from 'react-hot-toast';
import { notificationService } from '../../services/Notification';
import { roomApi, personaApi, authApi, uploadApi, aiApi, type Room, type Persona, type Message, type ReplyToInfo } from '../../services/api';
import { socketService } from '../../services/socket';
import { extractUrls } from '../../utils/linkParser';
import AvatarFrame from '../common/AvatarFrame';
import { useQuickSwitchPersona } from '../../hooks/useQuickSwitchPersona';
import TranslatableMessage from './TranslatableMessage';
import PatPanel from './PatPanel';
import { smartConvert } from '../../services/translateApi';
import { Users, MessageCircle, Sparkles, Plus, Search, X } from 'lucide-react';
import MusicSearchModal from './MusicSearchModal';
import { EmojiMessage } from '../emoji/EmojiMessage';
import { GiftMessage } from '../gift/GiftMessage';
import { RedPacketMessage } from '../redpacket/RedPacketMessage';
import { RedPacketDetail } from '../redpacket/RedPacketDetail';
import { RedPacketModal } from '../redpacket/RedPacketModal';
import PersonaSwitchPanel from '../common/PersonaSwitchPanel';
import { useAppData } from '../../contexts/AppDataContext';
import { WeddingHallModal } from '../wedding/WeddingHallModal';

// [ChatHome] 组件模块加载

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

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
  const isHidden = replyTo.isRecalled || replyTo.isDeleted;
  return (
    <motion.div 
      initial={{ opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="flex items-center gap-2 px-3 py-2 bg-gray-100 dark:bg-gray-800 rounded-t-lg border-l-4 border-blue-500 mb-2"
    >
      <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
      </svg>
      <div className="flex-1 min-w-0">
        <span className="text-xs font-medium text-blue-600 dark:text-blue-400">回复消息</span>
        <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
          {isHidden ? '[消息已不可见]' : replyTo.content}
        </p>
      </div>
      <button onClick={onCancel} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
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
}> = React.memo(({ message, isSelf, isMobile, navigate, selectedPersona, onTranslate, translatingMsgId, onLongPress, onReply }) => {
  const urls = extractUrls(message.content);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const dragRef = useRef<HTMLDivElement>(null);
  
  const [showPatPanel, setShowPatPanel] = useState(false);
  const [patTarget, setPatTarget] = useState<{ id: string; name: string } | null>(null);
  const clickTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDoubleClickRef = useRef(false);
  
  const musicCheck = useMemo(() => {
    try {
      const parsed = JSON.parse(message.content);
      return parsed?.type === 'music';
    } catch {
      return false;
    }
  }, [message.content]);
  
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
    let name = pObj?.displayName || pObj?.name || '未知用户';
    const number = pObj?.sameNameNumber;
    const hasNumberInName = /#\d+/.test(name);
    if (hasNumberInName) return name;
    return number ? `${name} #${number}` : name;
  }, [message.personaId]);
  
  const formatBubbleTime = useCallback((date: Date): string => {
    return `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
  }, []);

  const isReplyHidden = message.replyTo && (message.replyTo.isRecalled || message.replyTo.isDeleted);

  const getFrameName = useCallback((): string | null => {
    const pObj = typeof message.personaId === 'object' && message.personaId !== null ? message.personaId : null;
    const frameUrl = pObj?.avatarFrame || pObj?.equipped?.avatarFrame;
    return getFrameNameFromUrl(frameUrl);
  }, [message.personaId]);

  const handleClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (isDoubleClickRef.current) return;
    
    clickTimeoutRef.current = setTimeout(() => {
      if (!isDoubleClickRef.current && message.personaId?._id) {
        navigate(`/persona/${message.personaId._id}`);
      }
      clickTimeoutRef.current = null;
    }, 250);
  }, [message.personaId, navigate]);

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
    
    const roomId = typeof message.roomId === 'string' ? message.roomId : message.roomId?._id;
    if (!roomId) {
      setTimeout(() => { isDoubleClickRef.current = false; }, 300);
      return;
    }
    
    setPatTarget({
      id: message.personaId?._id || '',
      name: getSenderDisplayName()
    });
    setShowPatPanel(true);
    
    setTimeout(() => { isDoubleClickRef.current = false; }, 500);
  }, [message, getSenderDisplayName]);

  const handleDrag = useCallback((_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const maxOffset = 80;
    if (isSelf) {
      const newOffset = Math.max(-maxOffset, Math.min(0, info.offset.x));
      setSwipeOffset(newOffset);
    } else {
      const newOffset = Math.min(maxOffset, Math.max(0, info.offset.x));
      setSwipeOffset(newOffset);
    }
  }, [isSelf]);

  const handleDragEnd = useCallback(() => {
    const threshold = 50;
    if (Math.abs(swipeOffset) >= threshold) {
      onReply(message);
      if (window.navigator && window.navigator.vibrate) {
        window.navigator.vibrate(50);
      }
      toast.success(`回复 ${getSenderDisplayName()}`, { icon: '💬', duration: 1500 });
    }
    setSwipeOffset(0);
  }, [swipeOffset, onReply, message, getSenderDisplayName]);

  const getBubbleClasses = useCallback(() => {
    const baseClasses = "relative px-4 py-2.5 rounded-2xl max-w-full transition-all duration-200 select-text";
    if (isSelf) {
      return `${baseClasses} bg-gradient-to-r from-blue-500 to-cyan-500 text-white rounded-br-md shadow-md`;
    }
    return `${baseClasses} bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 rounded-bl-md shadow-sm hover:shadow-md`;
  }, [isSelf]);

  const getBubbleStyle = useCallback((): React.CSSProperties => {
    if (swipeOffset !== 0) {
      return {
        transform: `translateX(${swipeOffset}px)`,
        transition: 'transform 0.1s ease-out',
      };
    }
    return {};
  }, [swipeOffset]);

  const replyButtonClasses = `absolute top-1/2 -translate-y-1/2 p-2 rounded-full bg-blue-500 text-white shadow-md hover:bg-blue-600 transition-all duration-200 z-10 ${
    isSelf ? '-left-12' : '-right-12'
  }`;

  const roomId = typeof message.roomId === 'string' ? message.roomId : message.roomId?._id;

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
            avatarUrl={typeof message.personaId === 'object' ? (message.personaId?.avatar || '/default-avatar.png') : '/default-avatar.png'}
            frameName={getFrameName()}
            size="sm"
            className="flex-shrink-0 cursor-pointer hover:scale-105 transition"
            onClick={handleClick}
            onDoubleClick={handleDoubleClick}
          />
        )}
        
        <div className={`relative ${isSelf ? 'items-end' : ''} max-w-[75%]`}>
          {!isSelf && (
            <div 
              onClick={() => {
                const pId = typeof message.personaId === 'object' ? message.personaId?._id : message.personaId;
                if (pId) navigate(`/persona/${pId}`);
              }}
              className="flex items-baseline gap-2 mb-1 ml-1 cursor-pointer hover:text-blue-600 transition"
            >
              <span className="text-sm font-medium text-gray-800 dark:text-gray-200">
                {getSenderDisplayName()}
              </span>
            </div>
          )}
          
          {isSelf && (
            <div className="flex justify-end mb-1 mr-1">
              <span className="text-sm font-medium text-blue-600 dark:text-blue-400">
                {getSenderDisplayName()}
              </span>
            </div>
          )}
          
          <motion.div
            ref={dragRef}
            drag={isMobile ? "x" : false}
            dragConstraints={{ left: isSelf ? -80 : 0, right: isSelf ? 0 : 80 }}
            dragElastic={0.5}
            dragMomentum={false}
            onDrag={handleDrag}
            onDragEnd={handleDragEnd}
            style={getBubbleStyle()}
            className={getBubbleClasses()}
            {...longPressProps}
            whileHover={{ scale: 1.01 }}
            transition={{ type: 'spring', stiffness: 400, damping: 25 }}
          >
            {message.replyTo && (
              <div className="mb-2 pb-2 border-b border-gray-200 dark:border-gray-700">
                <div className="flex items-center gap-1 mb-1">
                  <svg className="w-3 h-3 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                  </svg>
                  <span className="text-[10px] font-medium text-gray-500 dark:text-gray-400">回复</span>
                </div>
                <p className={`text-xs truncate ${isSelf ? 'text-blue-200' : 'text-gray-500 dark:text-gray-400'}`}>
                  {isReplyHidden ? '[消息已不可见]' : message.replyTo.content}
                </p>
              </div>
            )}
            
            <TranslatableMessage 
              content={message.content}
              isOwn={isSelf}
              isAudio={message.isAudio}
              audioUrl={message.audioUrl}
              audioDuration={message.audioDuration}
              className={`break-words whitespace-pre-wrap ${
                isSelf 
                  ? '[&_a]:text-yellow-200 [&_a]:underline [&_a]:hover:text-yellow-100 [&_a]:break-all' 
                  : '[&_a]:text-blue-600 [&_a]:underline [&_a]:hover:text-blue-800 dark:[&_a]:text-blue-400 [&_a]:break-all'
              }`}
            />
            
            {!musicCheck && urls.length > 0 && <LinkPreviewContainer urls={urls} isSelf={isSelf} />}
            
            <div className={`flex items-center gap-1 mt-1.5 ${isSelf ? 'justify-end' : 'justify-start'}`}>
              <span className={`text-[10px] ${isSelf ? 'text-blue-200' : 'text-gray-400'}`}>
                {formatBubbleTime(new Date(message.createdAt))}
              </span>
            </div>
          </motion.div>

          <motion.button
            initial={{ opacity: 0, scale: 0.8 }}
            whileHover={{ scale: 1.1, opacity: 1 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => onReply(message)}
            className={`${replyButtonClasses} opacity-0 group-hover:opacity-100 transition-all duration-200 hover:scale-110 active:scale-95`}
            title="回复"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
            </svg>
          </motion.button>
        </div>

        {isSelf && selectedPersona && (
          <AvatarFrame
            avatarUrl={selectedPersona.avatar || ''}
            frameName={getFrameNameFromUrl(selectedPersona.avatarFrame || selectedPersona.equipped?.avatarFrame)}
            size="sm"
            className="flex-shrink-0 cursor-pointer"
            onClick={handleClick}
            onDoubleClick={handleDoubleClick}
          />
        )}
      </motion.div>

      {patTarget && roomId && (
        <PatPanel
          isOpen={showPatPanel}
          onClose={() => {
            setShowPatPanel(false);
            setPatTarget(null);
          }}
          targetPersonaId={patTarget.id}
          targetPersonaName={patTarget.name}
          roomId={roomId}
          onSuccess={() => {}}
        />
      )}
    </>
  );
});

MessageBubble.displayName = 'MessageBubble';

// ========== Virtual Message Item Wrapper for extreme performance with thousands of messages ==========
const VirtualMessageItem: React.FC<{
  id: string;
  children: React.ReactNode;
  estimatedHeight?: number;
  keepAlive?: boolean;
}> = ({ id, children, estimatedHeight = 90 }) => {
  return (
    <div
      id={`msg-${id}`}
      style={{
        contentVisibility: 'auto',
        containIntrinsicSize: `auto ${estimatedHeight}px`,
      }}
    >
      {children}
    </div>
  );
};

// ========== 消息列表组件 ==========
const MessageList: React.FC<{
  messages: Message[];
  user: any;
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
}> = React.memo(({ messages, user, selectedPersona, isMobile, navigate, onMessagesChange, onReply, onRecall, onDeleteSelf, onOpenRedPacket, lastSeenAt, roomId, initialUnreadCount = 0, messagesContainerRef, pinnedMessages = [], onPinMessage, onUnpinMessage, isRoomAdmin = false, isRoomOwner = false }) => {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [translatingMsgId, setTranslatingMsgId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    visible: boolean;
    x: number;
    y: number;
    message: Message | null;
  }>({ visible: false, x: 0, y: 0, message: null });

  const lastMessageIdRef = useRef<string | null>(null);
  const prevRoomIdRef = useRef<string | undefined>(undefined);
  const hasScrolledInitialRef = useRef<boolean>(false);

  useEffect(() => {
    // 切换聊天室时重置
    if (prevRoomIdRef.current !== roomId) {
      lastMessageIdRef.current = null;
      prevRoomIdRef.current = roomId;
      hasScrolledInitialRef.current = false;
    }

    if (messages.length === 0) {
      lastMessageIdRef.current = null;
      return;
    }

    const lastMsg = messages[messages.length - 1];
    const prevLastMsgId = lastMessageIdRef.current;

    if (!hasScrolledInitialRef.current) {
      // 首次加载当前聊天室消息（或切换房间后的首次渲染/数据填充）
      hasScrolledInitialRef.current = true;
      
      if (initialUnreadCount > 0 && lastSeenAt) {
        const firstUnread = messages.find(m => new Date(m.createdAt) > new Date(lastSeenAt));
        if (firstUnread) {
          setTimeout(() => {
            const element = document.getElementById(`msg-${firstUnread._id}`);
            if (element) {
              element.scrollIntoView({ behavior: 'auto', block: 'center' });
            } else {
              const container = messagesContainerRef.current;
              if (container) {
                container.scrollTop = container.scrollHeight;
              }
            }
          }, 80);
        } else {
          setTimeout(() => {
            const container = messagesContainerRef.current;
            if (container) {
              container.scrollTop = container.scrollHeight;
            }
          }, 80);
          setTimeout(() => {
            const container = messagesContainerRef.current;
            if (container) {
              container.scrollTop = container.scrollHeight;
            }
          }, 350);
        }
      } else {
        setTimeout(() => {
          const container = messagesContainerRef.current;
          if (container) {
            container.scrollTop = container.scrollHeight;
          }
        }, 80);
        setTimeout(() => {
          const container = messagesContainerRef.current;
          if (container) {
            container.scrollTop = container.scrollHeight;
          }
        }, 350);
      }
    } else if (lastMsg && lastMsg._id !== prevLastMsgId) {
      // 收到或发送了全新消息（加载历史时末尾消息 ID 不变，不会触发）
      const isSelf = selectedPersona && lastMsg.personaId?._id === selectedPersona._id;
      let shouldScroll = false;
      
      if (isSelf) {
        shouldScroll = true;
      } else {
        // 他人发送的消息，仅当用户已经接近底部时才自动滚
        const container = messagesEndRef.current?.parentElement;
        if (container) {
          const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 300;
          if (isNearBottom) {
            shouldScroll = true;
          }
        } else {
          shouldScroll = true;
        }
      }

      if (shouldScroll) {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }
    }

    if (lastMsg) {
      lastMessageIdRef.current = lastMsg._id;
    }
  }, [messages, selectedPersona, roomId, initialUnreadCount, lastSeenAt, messagesContainerRef]);

  const handleShare = useCallback(async (message: Message) => {
    try {
      await navigator.clipboard.writeText(message.content);
      toast.success('消息已复制到剪贴板');
    } catch (error) {
      toast.error('复制失败');
    }
  }, []);

  const handleMessageLongPress = useCallback((message: Message, position: { x: number; y: number }) => {
    setContextMenu({ visible: true, x: position.x, y: position.y, message });
  }, []);

  const getMenuItems = useCallback((message: Message): MenuItem[] => {
    const isSelf = selectedPersona && message.personaId?._id === selectedPersona._id;
    const canRecall = isSelf && !message.isRecalled && (Date.now() - new Date(message.createdAt).getTime()) <= 5 * 60 * 1000;
    const canDelete = isSelf && !message.isDeleted;
    
    const items: MenuItem[] = [
      { key: 'reply', label: '回复', onClick: () => onReply(message) },
      { key: 'share', label: '分享', onClick: () => handleShare(message) },
    ];
    
    if (roomId && (isRoomAdmin || isRoomOwner)) {
      const isPinned = pinnedMessages.some(pm => pm.messageId?.toString() === message._id?.toString());
      if (isPinned) {
        items.push({ key: 'unpin', label: '取消置顶', onClick: () => onUnpinMessage?.(message._id) });
      } else {
        items.push({ key: 'pin', label: '置顶消息', onClick: () => onPinMessage?.(message._id) });
      }
    }
    
    if (canRecall) {
      items.push({ key: 'recall', label: '撤回消息', onClick: () => onRecall(message) });
    }
    
    if (canDelete) {
      items.push({ key: 'delete', label: '删除（仅自己）', danger: true, onClick: () => onDeleteSelf(message) });
    }
    
    return items;
  }, [selectedPersona, onReply, handleShare, onRecall, onDeleteSelf, roomId, isRoomAdmin, isRoomOwner, pinnedMessages, onPinMessage, onUnpinMessage]);

  const handleTranslate = useCallback(async (content: string, msgId: string) => {
    if (translatingMsgId === msgId) return;
    setTranslatingMsgId(msgId);
    try {
      const translated = await smartConvert(content);
      toast.success(`译文：${translated}`, { duration: 5000 });
    } catch { 
      toast.error('翻译失败'); 
    } finally { 
      setTranslatingMsgId(null); 
    }
  }, [translatingMsgId]);

  if (!Array.isArray(messages) || messages.length === 0) {
    return <div className="text-center text-gray-400 dark:text-gray-500 py-8">还没有消息，开始聊天吧 👋</div>;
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
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping"></span>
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
                  return (
                    <motion.div 
                      variants={patMessageVariants}
                      initial="hidden"
                      animate="visible"
                      exit="exit"
                      className="flex justify-center my-1"
                    >
                      <motion.span 
                        whileHover={{ scale: 1.02 }}
                        className="text-xs text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-900/30 px-3 py-1 rounded-full cursor-default shadow-sm"
                      >
                        ✨ {msg.content} ✨
                      </motion.span>
                    </motion.div>
                  );
                }
                
                if (msg.isAction) {
                  const pObj = typeof msg.personaId === 'object' && msg.personaId !== null ? msg.personaId : null;
                  const senderName = pObj?.displayName || pObj?.name || '未知用户';
                  return (
                    <motion.div 
                      variants={messageVariants}
                      initial="hidden"
                      animate="visible"
                      className="flex justify-center my-1"
                    >
                      <span className="text-xs text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-900/30 px-3 py-1 rounded-full">
                        * {senderName} {msg.content} *
                      </span>
                    </motion.div>
                  );
                }
                
                // 🎨 表情消息
                if ((msg as any).isEmoji && (msg as any).emojiUrl) {
                  const pObj = typeof msg.personaId === 'object' && msg.personaId !== null ? msg.personaId : null;
                  const pId = pObj?._id || (typeof msg.personaId === 'string' ? msg.personaId : undefined);
                  const isSelf = selectedPersona && pId === selectedPersona._id;
                  const senderName = pObj?.displayName || pObj?.name || '未知用户';
                  const avatarUrl = pObj?.avatar || '/default-avatar.png';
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
                        <div className={`flex items-center gap-2 mb-1 ${isSelf ? 'justify-end' : ''}`}>
                          <span className="text-xs font-medium text-gray-600 dark:text-gray-400">
                            {senderName}
                          </span>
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
                      
                      {isSelf && selectedPersona && (
                        <AvatarFrame
                          avatarUrl={selectedPersona.avatar || ''}
                          frameName={getFrameNameFromUrl(selectedPersona.avatarFrame || selectedPersona.equipped?.avatarFrame)}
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
                  const pId = typeof msg.personaId === 'object' && msg.personaId !== null ? msg.personaId._id : (typeof msg.personaId === 'string' ? msg.personaId : undefined);
                  const isSelf = selectedPersona && pId === selectedPersona._id;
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
                  const pId = typeof msg.personaId === 'object' && msg.personaId !== null ? msg.personaId._id : (typeof msg.personaId === 'string' ? msg.personaId : undefined);
                  const isSelf = selectedPersona && pId === selectedPersona._id;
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
                
                const pId = typeof msg.personaId === 'object' && msg.personaId !== null ? msg.personaId._id : (typeof msg.personaId === 'string' ? msg.personaId : undefined);
                const isSelf = selectedPersona && pId === selectedPersona._id;
                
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
  const { rooms, unreadTotal, switchPersona, friends, userInfo, refreshRooms } = useAppData();
  
  const currentRoomIdRef = useRef<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [currentPersona, setCurrentPersona] = useState<Persona | null>(null);
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
  const [selectedPersona, setSelectedPersona] = useState<Persona | null>(null);
  const [roomPersonas, setRoomPersonas] = useState<Persona[]>([]);
  const [showChatWindow, setShowChatWindow] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isRoomAdmin, setIsRoomAdmin] = useState(false);
  const [isRoomOwner, setIsRoomOwner] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [showRoomMenu, setShowRoomMenu] = useState(false);
  const [showUserList, setShowUserList] = useState(tabParam === 'private');
  const [showAIChat, setShowAIChat] = useState(tabParam === 'ai');
  const [selectedPrivateChat, setSelectedPrivateChat] = useState<{ id: string; name: string; avatar?: string; number?: number } | null>(null);
  const [showCreateRoom, setShowCreateRoom] = useState(false);
  const [showWeddingHall, setShowWeddingHall] = useState(false);
  const [replyToMessage, setReplyToMessage] = useState<Message | null>(null);

  // 🧭 react-joyride 双阶段 Onboarding 导览系统状态（一用户只需引导一次）
  const [runLobbyTour, setRunLobbyTour] = useState(false);
  const [runRoomTour, setRunRoomTour] = useState(false);

  const uKey = user?._id || user?.uid || userInfo?._id;

  // 1. 大厅/导航引导 (当不在聊群 roomId 且用户账号已确认为有效非 guest 时触发)
  useEffect(() => {
    if (!roomId && uKey && uKey !== 'guest') {
      const hasSeenLobby = 
        localStorage.getItem(`hasSeenLobbyTour_${uKey}`) || 
        localStorage.getItem('hasSeenLobbyTour') || 
        localStorage.getItem('hasSeenChatTour');
      if (!hasSeenLobby) {
        // 关键修复：一旦判定未看过，立即先写入 localStorage 锁定，防止重复拉起/刷新重新弹出
        localStorage.setItem(`hasSeenLobbyTour_${uKey}`, 'true');
        localStorage.setItem('hasSeenLobbyTour', 'true');
        const timer = setTimeout(() => {
          setRunLobbyTour(true);
        }, 1200);
        return () => clearTimeout(timer);
      }
    }
  }, [roomId, uKey]);

  // 2. 群内功能引导 (当用户真正进入聊群即 roomId 存在时触发)
  useEffect(() => {
    if (roomId && uKey && uKey !== 'guest') {
      const hasSeenRoom = 
        localStorage.getItem(`hasSeenRoomTour_${uKey}`) || 
        localStorage.getItem('hasSeenRoomTour') || 
        localStorage.getItem('hasSeenChatTour');
      if (!hasSeenRoom) {
        // 关键修复：写入 localStorage 锁定
        localStorage.setItem(`hasSeenRoomTour_${uKey}`, 'true');
        localStorage.setItem('hasSeenRoomTour', 'true');
        localStorage.setItem('hasSeenChatTour', 'true');
        const timer = setTimeout(() => {
          setRunRoomTour(true);
        }, 1500);
        return () => clearTimeout(timer);
      }
    }
  }, [roomId, uKey]);

  // 大厅引导步骤 (区分手机版与电脑端)
  const lobbyTourSteps: JoyrideStep[] = useMemo(() => {
    if (isMobile) {
      return [
        {
          target: 'body',
          placement: 'center',
          content: (
            <div className="text-left leading-relaxed">
              <h3 className="text-base font-bold text-gray-800 dark:text-white mb-2 flex items-center gap-2">
                ✨ 欢迎来到万物阁 RP Chat 移动版！
              </h3>
              <p className="text-xs text-gray-600 dark:text-gray-300">
                在开始剧本演绎之前，先为您介绍系统菜单与控制面板的使用方式。
              </p>
            </div>
          ),
          locale: { skip: <strong aria-label="skip" className="cursor-pointer hover:text-red-500">跳过</strong> },
          disableBeacon: true,
        },
        {
          target: '.tour-mobile-menu-btn',
          placement: 'bottom',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-gray-800 dark:text-white mb-1.5 flex items-center gap-1.5">
                ☰ 顶部系统菜单
              </h4>
              <p className="text-xs text-gray-600 dark:text-gray-300">
                点击顶部菜单按钮，可随时查看角色主页设置、好友互动、墨香阁小说、天仪阁、商城以及系统设置。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-mobile-tabs',
          placement: 'top',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-gray-800 dark:text-white mb-1.5 flex items-center gap-1.5">
                📱 底部功能导航栏
              </h4>
              <p className="text-xs text-gray-600 dark:text-gray-300">
                底部导航栏方便您在【聊天大厅】、【动态广场】、【主页/探索】、【墨香阁】之间一键快速切换。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-room-list',
          placement: 'top',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-gray-800 dark:text-white mb-1.5 flex items-center gap-1.5">
                💬 角色扮演聊群列表
              </h4>
              <p className="text-xs text-gray-600 dark:text-gray-300">
                点击列表中任意公开聊天室即可加入，开启专属的角色扮演与互动衍生之旅！
              </p>
            </div>
          ),
        },
      ];
    } else {
      return [
        {
          target: 'body',
          placement: 'center',
          content: (
            <div className="text-left leading-relaxed">
              <h3 className="text-base font-bold text-gray-800 dark:text-white mb-2 flex items-center gap-2">
                ✨ 欢迎来到万物阁 RP Chat 电脑大屏版！
              </h3>
              <p className="text-xs text-gray-600 dark:text-gray-300 mb-2">
                专门为桌面端对戏玩家打造的高效且沉浸的角色扮演大厅。
              </p>
              <p className="text-[11px] text-blue-600 dark:text-blue-400 font-medium bg-blue-50 dark:bg-blue-900/30 px-2.5 py-1.5 rounded-lg border border-blue-100 dark:border-blue-800/40">
                💡 桌面快捷键技巧：随时按下 <code className="font-bold bg-white dark:bg-gray-800 px-1 py-0.5 rounded shadow-sm">Alt + S</code> (Mac 上为 <code className="font-bold bg-white dark:bg-gray-800 px-1 py-0.5 rounded shadow-sm">Option + S</code>) 可召唤无缝角色快捷切换悬浮面板！
              </p>
            </div>
          ),
          locale: { skip: <strong aria-label="skip" className="cursor-pointer hover:text-red-500">跳过</strong> },
          disableBeacon: true,
        },
        {
          target: '.tour-desktop-sidebar',
          placement: 'right',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-gray-800 dark:text-white mb-1.5 flex items-center gap-1.5">
                🖥️ 桌面端多功能导航栏
              </h4>
              <p className="text-xs text-gray-600 dark:text-gray-300">
                一键通达聊天大厅、动态广场、角色中心、万物商城、墨香阁小说创作、天仪阁、钻石钱包及系统设置，支持自由收缩展开。
              </p>
            </div>
          ),
        },
        {
          target: '.tour-desktop-user-card',
          placement: 'right',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-gray-800 dark:text-white mb-1.5 flex items-center gap-1.5">
                🎭 个人账号与主控角色卡
              </h4>
              <p className="text-xs text-gray-600 dark:text-gray-300">
                显示您当前激活角色的人设名、守护者勋章与经验等级。点击卡片可快速切换至您的其他角色身份！
              </p>
            </div>
          ),
        },
        {
          target: '.tour-room-list',
          placement: 'right',
          content: (
            <div className="text-left leading-relaxed">
              <h4 className="text-sm font-bold text-gray-800 dark:text-white mb-1.5 flex items-center gap-1.5">
                💬 聊群与对戏列表
              </h4>
              <p className="text-xs text-gray-600 dark:text-gray-300">
                支持按“群聊”、“私聊”或“AI 对戏”分类过滤，点击任意聊群即可在右侧宽屏展示实时对戏窗口！
              </p>
            </div>
          ),
        },
      ];
    }
  }, [isMobile]);

  // 群内功能引导步骤
  const roomTourSteps: JoyrideStep[] = useMemo(() => [
    {
      target: 'body',
      placement: 'center',
      content: (
        <div className="text-left leading-relaxed">
          <h3 className="text-base font-bold text-gray-800 dark:text-white mb-2 flex items-center gap-2">
            🎉 成功进入角色扮演聊群！
          </h3>
          <p className="text-xs text-gray-600 dark:text-gray-300">
            接下来为您介绍群内专属的 5 大演绎与互动辅助功能：
          </p>
        </div>
      ),
      locale: { skip: <strong aria-label="skip" className="cursor-pointer hover:text-red-500">跳过</strong> },
      disableBeacon: true,
    },
    {
      target: '.tour-room-header',
      placement: 'bottom',
      content: (
        <div className="text-left leading-relaxed">
          <h4 className="text-sm font-bold text-gray-800 dark:text-white mb-1.5 flex items-center gap-1.5">
            📌 聊群顶栏与对戏看板
          </h4>
          <p className="text-xs text-gray-600 dark:text-gray-300">
            顶栏展示聊天室名称、在线人数与置顶消息规则。您还可在此搜索群内历史消息，或打开群成员面板。
          </p>
        </div>
      ),
    },
    {
      target: '.tour-persona-btn',
      placement: 'top',
      content: (
        <div className="text-left leading-relaxed">
          <h4 className="text-sm font-bold text-gray-800 dark:text-white mb-1.5 flex items-center gap-1.5">
            🎭 自由切换发言角色
          </h4>
          <p className="text-xs text-gray-600 dark:text-gray-300">
            点击输入框旁边的角色头像，即可在您创建的所有【角色（Persona）】身份间无缝切换，以不同人设参与对戏！
          </p>
        </div>
      ),
    },
    {
      target: '.tour-ai-suggest-btn',
      placement: 'top',
      content: (
        <div className="text-left leading-relaxed">
          <h4 className="text-sm font-bold text-gray-800 dark:text-white mb-1.5 flex items-center gap-1.5">
            💡 AI 剧情与台词辅助
          </h4>
          <p className="text-xs text-gray-600 dark:text-gray-300">
            卡文或想不到好台词？点击此按钮，AI 将结合聊群上下文及您角色的人设，生成最贴切的台词供您一键采纳！
          </p>
        </div>
      ),
    },
    {
      target: '.tour-emoji-standard-btn',
      placement: 'top',
      content: (
        <div className="text-left leading-relaxed">
          <h4 className="text-sm font-bold text-gray-800 dark:text-white mb-1.5 flex items-center gap-1.5">
            😊 表情与角色贴纸
          </h4>
          <p className="text-xs text-gray-600 dark:text-gray-300">
            插入标准 Unicode 表情，或快速发送您解锁的精美角色专属贴纸包与动画 GIF。
          </p>
        </div>
      ),
    },
    {
      target: '.tour-chat-input-container',
      placement: 'top',
      content: (
        <div className="text-left leading-relaxed">
          <h4 className="text-sm font-bold text-gray-800 dark:text-white mb-1.5 flex items-center gap-1.5">
            ✍️ 剧本输入与动作模式 (/me)
          </h4>
          <p className="text-xs text-gray-600 dark:text-gray-300">
            在此输入消息。输入 <code>/me 眼神冷冽地看向对方...</code> 即可进入专属<strong>动作描写模式</strong>，大幅提升语感与剧情沉浸度！
          </p>
        </div>
      ),
    },
  ], []);

  const handleLobbyTourCallback = useCallback((data: any) => {
    const { status, type } = data;
    // 无论是 finished, skipped, close, reset 还是 tour:end，均安全关闭引导并彻底持久化
    if (['finished', 'skipped', 'close', 'closed', 'reset'].includes(status) || type === 'tour:end') {
      setRunLobbyTour(false);
      if (uKey && uKey !== 'guest') {
        localStorage.setItem(`hasSeenLobbyTour_${uKey}`, 'true');
      }
      localStorage.setItem('hasSeenLobbyTour', 'true');
      if (status === 'finished') {
        toast.success('🧭 完成大厅导航介绍！点击任意聊群即可进入对戏~', { icon: '✨' });
      }
    }
  }, [uKey]);

  const handleRoomTourCallback = useCallback((data: any) => {
    const { status, type } = data;
    if (['finished', 'skipped', 'close', 'closed', 'reset'].includes(status) || type === 'tour:end') {
      setRunRoomTour(false);
      if (uKey && uKey !== 'guest') {
        localStorage.setItem(`hasSeenRoomTour_${uKey}`, 'true');
      }
      localStorage.setItem('hasSeenRoomTour', 'true');
      localStorage.setItem('hasSeenChatTour', 'true');
      if (status === 'finished') {
        toast.success('🎉 恭喜完成新手导览！尽情体验角色扮演吧！', { icon: '✨' });
      }
    }
  }, [uKey]);
  
  // 🆕 局部搜索、置顶、正在输入状态
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [pinnedMessages, setPinnedMessages] = useState<any[]>([]);
  const [typingUsers, setTypingUsers] = useState<Record<string, { name: string; timestamp: number }>>({});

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
  const messagesContainerRef = useRef<HTMLDivElement>(null);

  // 🆕 WhatsApp-style smooth infinite scroll refs and layout effect
  const isPrependingRef = useRef(false);
  const prevScrollHeightRef = useRef(0);
  const prevScrollTopRef = useRef(0);

  React.useLayoutEffect(() => {
    if (isPrependingRef.current && messagesContainerRef.current) {
      const container = messagesContainerRef.current;
      const newScrollHeight = container.scrollHeight;
      container.scrollTop = newScrollHeight - prevScrollHeightRef.current + prevScrollTopRef.current;
      isPrependingRef.current = false;
    }
  }, [messages]);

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

  // ========== 🧠 生成 AI 建议 ==========
  const handleGenerateSuggest = useCallback(async () => {
    if (!selectedRoom || isGeneratingSuggest) {
      if (!selectedRoom) toast.error('请先选择一个聊天室');
      return;
    }
    
    setIsGeneratingSuggest(true);
    
    try {
      const recentMessages: Array<{ role: 'user' | 'ai' | 'other'; content: string; personaName?: string }> = 
        messages.slice(-15).map(msg => ({
          role: msg.personaId?._id === selectedPersona?._id ? ('user' as const) : ('other' as const),
          content: msg.content,
          personaName: msg.personaId?.displayName || msg.personaId?.name || '用户',
        }));
      
      const result = await aiApi.getSuggest(selectedRoom._id, recentMessages);
      
      if (result.success && result.suggestion) {
        setAiSuggestion(result.suggestion);
        toast.success('AI 已生成建议，点击"使用建议"填入输入框', { icon: '✨', duration: 3000 });
        setTimeout(() => {
          setAiSuggestion(null);
        }, 8000);
      } else {
        toast.error('生成建议失败，请稍后再试');
      }
    } catch (error) {
      console.error('生成建议失败:', error);
      toast.error('生成建议失败，请稍后再试');
    } finally {
      setIsGeneratingSuggest(false);
    }
  }, [selectedRoom, messages, selectedPersona, isGeneratingSuggest]);

  const handleClearSuggestion = useCallback(() => {
    setAiSuggestion(null);
  }, []);

  const saveLastUsedPersona = useCallback((personaId: string) => {
    localStorage.setItem('lastUsedPersonaId', personaId);
  }, []);

  const loadAvailablePersonas = useCallback(async () => {
    if (!selectedRoom) return;
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/room/${selectedRoom._id}/my-personas`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : (Array.isArray(data?.personas) ? data.personas : []);
        const available = list.filter((p: Persona) => p && p.status === 'approved');
        setAvailablePersonas(available);
      } else {
        setAvailablePersonas([]);
      }
    } catch (error) {
      console.error('加载可用角色失败:', error);
      setAvailablePersonas([]);
    }
  }, [selectedRoom?._id]);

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

  useEffect(() => {
    if (selectedRoom?._id) {
      loadAvailablePersonas();
    }
  }, [selectedRoom?._id, loadAvailablePersonas]);

  const handleQuickSwitchPersona = useCallback(async (persona: Persona) => {
    if (!selectedRoom) return;
    
    if (selectedPersona?._id === persona._id) {
      setShowPersonaQuickSwitch(false);
      return;
    }
    
    try {
      const success = await switchPersona(persona);
      if (success) {
        setSelectedPersona(persona);
        saveLastUsedPersona(persona._id);
        
        const token = localStorage.getItem('token');
        const roomsRes = await fetch(`${API_BASE}/room/my-rooms`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await roomsRes.json();
        // 🔥 不再 setRooms，使用全局数据会自动更新
        if (data.currentPersona) setCurrentPersona(data.currentPersona);
        
        if (selectedRoom && user) {
          socketService.switchPersona(user.uid, persona._id);
        }
        
        toast.success(`已切换至 ${persona.displayName || persona.name}`, { icon: '🎭', duration: 2000 });
        setShowPersonaQuickSwitch(false);
        setPersonaSearchTerm('');
      } else {
        toast.error('切换失败');
      }
    } catch (err: any) {
      toast.error(err.message || '切换失败');
    }
  }, [selectedRoom, selectedPersona, user, saveLastUsedPersona, switchPersona]);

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

  const fetchPendingCount = useCallback(async () => {
    if (!selectedRoom || (!isRoomAdmin && !isRoomOwner)) return;
    try {
      const token = localStorage.getItem('token');
      if (!token) return;
      const res = await fetch(`${API_BASE}/room/${selectedRoom._id}/pending`, { headers: { 'Authorization': `Bearer ${token}` } });
      if (!res.ok) {
        if (res.status === 401) return; // Silent return on unauthorized
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      setPendingCount(Array.isArray(data) ? data.length : 0);
    } catch (error) { console.error('获取待审核数量失败:', error); }
  }, [selectedRoom, isRoomAdmin, isRoomOwner]);

  useEffect(() => {
    if (selectedRoom && (isRoomAdmin || isRoomOwner)) {
      fetchPendingCount();
      const interval = setInterval(fetchPendingCount, 30000);
      return () => clearInterval(interval);
    }
  }, [selectedRoom, isRoomAdmin, isRoomOwner, fetchPendingCount]);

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
    if (!confirm('删除后仅你自己看不到这条消息，其他人仍可见。确定吗？')) return;
    
    try {
      await roomApi.deleteMessage(message._id);
      toast.success('消息已删除（仅自己不可见）');
      setMessages(prev => prev.filter(m => m._id !== message._id));
    } catch (error: any) {
      toast.error(error.message || '删除失败');
    }
  }, []);

  const handleReply = useCallback((message: Message) => {
    setReplyToMessage(message);
    toast.success(`正在回复 ${message.personaId?.displayName || message.personaId?.name}`, { icon: '💬', duration: 2000 });
  }, []);

  const handleCancelReply = useCallback(() => {
    setReplyToMessage(null);
  }, []);

  const handleSwitchRoomPersona = useCallback(async (persona: Persona) => {
    setSelectedPersona(persona);
    saveLastUsedPersona(persona._id);
    try {
      const token = localStorage.getItem('token');
      await fetch(`${API_BASE}/room/active-persona`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ personaId: persona._id })
      });
      const roomsRes = await fetch(`${API_BASE}/room/my-rooms`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await roomsRes.json();
      // 🔥 不再 setRooms，使用全局数据会自动更新
      if (data.currentPersona) setCurrentPersona(data.currentPersona);
      toast.success(`已切换至 ${persona.displayName || persona.name}`);
    } catch (error) {
      console.error('切换角色失败:', error);
      toast.error('切换失败');
    }
  }, [saveLastUsedPersona]);

  // ========== 🎨 发送消息 ==========
  const handleSendMessage = useCallback((
    content: string, 
    isAction = false, 
    personaId?: string,
    isEmoji = false,
    emojiId?: string
  ) => {
    if (!selectedRoom || !user) {
      toast.error('请先选择聊天室');
      return;
    }
    if (!isEmoji && !content.trim()) return;
    const pid = personaId || selectedPersona?._id;
    if (!pid) {
      toast.error('请选择发言角色');
      return;
    }
    
    let messageContent: string;
    if (isEmoji) {
      messageContent = '[表情]';
    } else if (isAction) {
      messageContent = `/me ${content}`;
    } else {
      messageContent = content;
    }
    
    socketService.emit('send-message', {
      roomId: selectedRoom._id,
      userId: user.uid,
      personaId: pid,
      content: messageContent,
      isAction,
      replyToId: replyToMessage?._id,
      isEmoji,
      emojiId,
      emojiUrl: isEmoji ? content : undefined,
    });
    
    setReplyToMessage(null);
  }, [selectedRoom, selectedPersona, user, replyToMessage]);

  // ========== 🎙️ 发送语音消息 ==========
  const handleSendAudio = useCallback(async (audioBlob: Blob, duration: number) => {
    if (!selectedRoom || !user) {
      toast.error('请先选择聊天室');
      return;
    }
    if (!selectedPersona) {
      toast.error('请选择发言角色');
      return;
    }
    
    try {
      const uploadResult = await uploadApi.uploadAudio(audioBlob);
      
      if (!uploadResult.success || !uploadResult.url) {
        throw new Error('上传失败');
      }
      
      socketService.emit('send-message', {
        roomId: selectedRoom._id,
        userId: user.uid,
        personaId: selectedPersona._id,
        content: '[语音消息]',
        isAction: false,
        replyToId: replyToMessage?._id,
        isAudio: true,
        audioUrl: uploadResult.url,
        audioDuration: duration,
      });
      
      setReplyToMessage(null);
      toast.success('语音消息已发送');
    } catch (error) {
      console.error('发送语音消息失败:', error);
      toast.error('发送失败，请重试');
    }
  }, [selectedRoom, selectedPersona, user, replyToMessage]);

  // ========== 🎵 分享音乐 ==========
  const handleShareMusic = useCallback((music: any) => {
    if (!selectedRoom || !user) {
      toast.error('请先选择聊天室');
      return;
    }
    if (!selectedPersona) {
      toast.error('请选择发言角色');
      return;
    }
    
    const musicData = {
      type: 'music',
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
    
    socketService.emit('send-message', {
      roomId: selectedRoom._id,
      userId: user.uid,
      personaId: selectedPersona._id,
      content: JSON.stringify(musicData),
      isAction: false,
      replyToId: replyToMessage?._id,
    });
    
    toast.success(`🎵 分享歌曲: ${music.title}`);
    setShowMusicSearch(false);
  }, [selectedRoom, selectedPersona, user, replyToMessage]);

  // ========== 🧧 打开红包 ==========
  const handleOpenRedPacket = useCallback((redPacketId: string) => {
    setSelectedRedPacketId(redPacketId);
    setShowRedPacketDetail(true);
  }, []);

  // ========== 加载消息 ==========
  const loadInitialMessages = useCallback(async () => {
    if (!selectedRoom || !selectedPersona || !user) return;
    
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
            setMessages(uniqueMessages);
            setOldestMessageDate(uniqueMessages[0].createdAt);
            setHasMoreMessages(response.hasMore);
            
            // 2. 将加载的消息存入本地储存
            try {
              localStorage.setItem(cacheKey, JSON.stringify(uniqueMessages));
            } catch (e) {
              console.warn('❌ 写入本地消息缓存失败:', e);
            }
          } else {
            // 如果 API 返回空数组，但已有缓存/已存消息，保持原 state 不做无故清空覆盖
            setMessages(prev => (prev.length > 0 ? prev : []));
            setHasMoreMessages(false);
          }
        }
        socketService.joinRoom(targetRoomId, user.uid, selectedPersona._id);
      }
    } catch (err) { 
      console.error('❌ [loadInitialMessages] 加载消息失败:', err); 
    } finally {
      if (currentRoomIdRef.current === targetRoomId) {
        setLoading(false);
      }
    }
  }, [selectedRoom?._id, selectedPersona?._id, user?.uid, initialUnreadCount]);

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
      const response = await roomApi.getMessagesWithLimit(
        selectedRoom._id, 
        40, 
        oldestMessageDate
      );
      
      if (response.messages && response.messages.length > 0) {
        // 在触发状态更新之前保存状态和标志位
        isPrependingRef.current = true;
        prevScrollHeightRef.current = previousScrollHeight;
        prevScrollTopRef.current = previousScrollTop;

        setMessages(prev => {
          const existingIds = new Set(prev.map(m => m._id));
          const newMessages = response.messages.filter(m => !existingIds.has(m._id));
          return [...newMessages, ...prev];
        });
        setOldestMessageDate(response.messages[0].createdAt);
        setHasMoreMessages(response.hasMore);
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
      if (container.scrollTop <= 100 && hasMoreMessages && !isLoadingMore) {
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

  // ========== 认证和初始化 ==========
  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(async (firebaseUser) => {
      if (!firebaseUser) { navigate('/'); return; }
      setUser(firebaseUser);
      setAuthChecked(true);
      try { const token = localStorage.getItem('token'); if (token) await authApi.getCurrentUser(); } catch {}
    });
    return () => unsubscribe();
  }, [navigate]);

  useEffect(() => {
    if (!authChecked || !user) return;
    const loadData = async () => {
      try {
        setLoading(true);
        const token = localStorage.getItem('token');
        const userInfo = await authApi.getCurrentUser();
        if (userInfo && userInfo._id) {
          localStorage.setItem('userId', userInfo._id);
          console.log('✅ 已保存 userId:', userInfo._id);
        }
        const [personasData, activePersonaRes] = await Promise.all([
          personaApi.getMyPersonas().catch(() => []),
          roomApi.getActivePersona().catch(() => ({ activePersona: null }))
        ]);
        const personasList = Array.isArray(personasData) ? personasData : (Array.isArray((personasData as any)?.personas) ? (personasData as any).personas : []);
        const approved = personasList.filter((p: Persona) => p && p.status === 'approved');
        setPersonas(approved);
        
        if (activePersonaRes && activePersonaRes.activePersona) {
          setSelectedPersona(activePersonaRes.activePersona.personaId || activePersonaRes.activePersona);
        } else if (approved.length > 0) {
          const lastUsedId = localStorage.getItem('lastUsedPersonaId');
          if (lastUsedId) {
            const lastUsed = approved.find(p => p._id === lastUsedId);
            if (lastUsed) {
              await roomApi.setActivePersona(lastUsed._id);
              setSelectedPersona(lastUsed);
            } else {
              await roomApi.setActivePersona(approved[0]._id);
              setSelectedPersona(approved[0]);
            }
          } else {
            await roomApi.setActivePersona(approved[0]._id);
            setSelectedPersona(approved[0]);
          }
        }
      } catch (err: any) { setError(err.message || '加载失败'); } finally { setLoading(false); }
    };
    loadData();
  }, [authChecked, user]);

  useEffect(() => {
    const handlePersonaChanged = (e: CustomEvent) => {
      const newPersona = e.detail;
      if (newPersona) {
        setSelectedPersona(newPersona);
        setCurrentPersona(newPersona);
      }
    };
    
    window.addEventListener('personaChanged', handlePersonaChanged as EventListener);
    return () => window.removeEventListener('personaChanged', handlePersonaChanged as EventListener);
  }, []);

  // 监听 URL 参数 roomId，自动选择对应的群聊房间
  useEffect(() => {
    if (!rooms) return;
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
          setShowAIChat(false);
          setReplyToMessage(null);
          setAiSuggestion(null);
          if (isMobile) setShowChatWindow(true);
        }
      } else if (rooms.length > 0) {
        // 如果房间在用户房间列表中已不存在（例如退群了），清空选中房间并强行调至 /chat 避免重复 load
        currentRoomIdRef.current = null;
        setSelectedRoom(null);
        setMessages([]);
        navigate('/chat', { replace: true });
      }
    }
  }, [roomId, rooms, isMobile, selectedRoom?._id, navigate]);

  // 监听 URL 参数 targetPersonaId，自动加载/选择对应的私聊
  useEffect(() => {
    if (targetPersonaId) {
      if (!selectedPrivateChat || selectedPrivateChat.id !== targetPersonaId) {
        // 先看是不是在好友列表里
        const friend = friends?.find(f => f.friend && (f.friend._id === targetPersonaId || f.friend.id === targetPersonaId));
        if (friend && friend.friend) {
          setSelectedPrivateChat({
            id: targetPersonaId,
            name: friend.friend.name,
            avatar: friend.friend.avatar,
            number: friend.friend.sameNameNumber
          });
          setSelectedRoom(null);
          setShowUserList(false);
          setShowAIChat(false);
          setReplyToMessage(null);
          setAiSuggestion(null);
          if (isMobile) setShowChatWindow(true);
        } else {
          // 否则，从 API 加载该角色的公共信息
          const fetchTargetPersona = async () => {
            try {
              const res = await fetch(`${API_BASE}/persona/${targetPersonaId}`, {
                headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
              });
              if (res.ok) {
                const data = await res.json();
                setSelectedPrivateChat({
                  id: targetPersonaId,
                  name: data.name,
                  avatar: data.avatar,
                  number: data.sameNameNumber
                });
                setSelectedRoom(null);
                setShowUserList(false);
                setShowAIChat(false);
                setReplyToMessage(null);
                setAiSuggestion(null);
                if (isMobile) setShowChatWindow(true);
              }
            } catch (err) {
              console.error('Failed to load target persona:', err);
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
        setShowAIChat(true);
        setShowUserList(false);
        setSelectedRoom(null);
        setSelectedPrivateChat(null);
        if (isMobile) setShowChatWindow(true);
      } else if (tabParam === 'private') {
        setShowUserList(true);
        setShowAIChat(false);
        setSelectedRoom(null);
        setSelectedPrivateChat(null);
        if (isMobile) setShowChatWindow(true);
      } else {
        setShowAIChat(false);
        setShowUserList(false);
        setSelectedRoom(null);
        setSelectedPrivateChat(null);
      }
    }
  }, [roomId, targetPersonaId, tabParam, isMobile]);

  // ⚡ 全局 Smart Polling 触发房间最新消息静默拉取与平滑增量追加
  useEffect(() => {
    const handleSmartPollChat = async () => {
      if (!selectedRoom || !selectedRoom._id) return;
      try {
        const response = await roomApi.getMessagesWithLimit(selectedRoom._id, 30);
        if (response && Array.isArray(response.messages) && response.messages.length > 0) {
          setMessages(prev => {
            const existingIds = new Set(prev.map(m => m._id));
            const newMsgs = response.messages.filter((m: any) => !existingIds.has(m._id));
            if (newMsgs.length === 0) return prev;
            return [...prev, ...newMsgs];
          });
        }
      } catch (err) {
        // 静默失败
      }
    };

    window.addEventListener('smart_poll_chat_messages', handleSmartPollChat);
    return () => {
      window.removeEventListener('smart_poll_chat_messages', handleSmartPollChat);
    };
  }, [selectedRoom?._id]);

  useEffect(() => {
    // 立即同步重置，防止切换房间时短暂使用旧权限引发 403 API 异常
    setIsRoomAdmin(false);
    setIsRoomOwner(false);
    setPendingCount(0);

    if (!selectedRoom || !selectedPersona) return;
    
    const loadPermissions = async () => {
      try {
        const token = localStorage.getItem('token');
        const res = await fetch(`${API_BASE}/room/${selectedRoom._id}/members`, { headers: { 'Authorization': `Bearer ${token}` } });
        if (!res.ok) { setIsRoomAdmin(false); setIsRoomOwner(false); return; }
        const members = await res.json();
        const current = members.find((m: any) => m.personaId?._id === selectedPersona._id);
        setIsRoomAdmin(current?.role === 'admin' || current?.role === 'owner');
        setIsRoomOwner(current?.role === 'owner');
      } catch { setIsRoomAdmin(false); setIsRoomOwner(false); }
    };
    loadPermissions();
  }, [selectedRoom?._id, selectedPersona?._id]);

  const selectedPersonaRef = useRef(selectedPersona);
  useEffect(() => {
    selectedPersonaRef.current = selectedPersona;
  }, [selectedPersona]);

  const loadRoomPersonas = useCallback(async () => {
    if (!selectedRoom?._id) return;
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/room/${selectedRoom._id}/my-personas`, { headers: { 'Authorization': `Bearer ${token}` } });
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        setRoomPersonas(data);
        const currentPersona = selectedPersonaRef.current;
        if (!data.find((p: Persona) => p._id === currentPersona?._id)) {
          setSelectedPersona(data[0]);
        }
      }
    } catch (error) { console.error('加载群 Persona 失败:', error); }
  }, [selectedRoom?._id]);

  useEffect(() => {
    if (selectedRoom?._id) {
      loadRoomPersonas();
    }
  }, [selectedRoom?._id, loadRoomPersonas]);

  // ========== Socket 事件 ==========
  useEffect(() => {
    if (!authChecked || !user) return;
    const token = localStorage.getItem('token');
    const userId = localStorage.getItem('userId');
    if (!token) return;

    console.log('🔌 连接 Socket, userId:', userId);
    socketService.connect(token, userId || undefined);

    const handleNewMessage = (message: any) => {
      console.log('📨 [Socket] 收到新消息:', {
        id: message._id,
        content: message.content,
        isAudio: message.isAudio,
        isEmoji: message.isEmoji,
        emojiUrl: message.emojiUrl,
      });
      
      setMessages(prev => {
        if (prev.some(m => m._id === message._id)) {
          return prev;
        }
        const updated = [...prev, message];
        if (selectedRoom) {
          try {
            localStorage.setItem(`cached_messages_${selectedRoom._id}`, JSON.stringify(updated.slice(-40)));
          } catch (e) {
            console.warn('❌ 写入本地新消息缓存失败:', e);
          }
        }
        return updated;
      });
      
      const isSelf = selectedPersona && message.personaId?._id === selectedPersona._id;
      if (!isSelf && !message.isEmoji && !isGiftMessage(message.content) && !isRedPacketMessage(message.content)) {
        const frameName = getFrameNameFromUrl(message.personaId?.avatarFrame || message.personaId?.equipped?.avatarFrame);
        toast.custom((t) => (
          <div className={`bg-white dark:bg-gray-800 rounded-xl shadow-lg p-3 flex items-center gap-3 cursor-pointer ${t.visible ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'}`}
            onClick={() => toast.dismiss(t.id)}>
            <AvatarFrame
              avatarUrl={message.personaId?.avatar || ''}
              frameName={frameName}
              size="sm"
              className="notification"
            />
            <div className="flex-1 min-w-0">
              <p className="font-medium text-sm truncate text-gray-800 dark:text-gray-200">{message.personaId?.displayName || message.personaId?.name}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{message.content || '[表情]'}</p>
            </div>
          </div>
        ), { duration: 3000, position: 'top-right' });
        notificationService.onNewMessage(message, user?.uid, selectedPersona?._id, selectedPersona?.name);
      }
      
      const msgRoomId = typeof message.roomId === 'string' ? message.roomId : message.roomId?._id;
      if (msgRoomId && selectedRoom) {
        if (selectedRoom._id === msgRoomId) {
          try {
            roomApi.markRead(selectedRoom._id);
          } catch (e) {
            console.error('自动已读失败:', e);
          }
        } else {
          // 🔥 不再 setRooms，使用全局数据会自动更新
        }
      }
    };

    const handleMessageRecalled = (data: { messageId: string; recalledByName: string }) => {
      setMessages(prev => prev.map(msg => 
        msg._id === data.messageId 
          ? { ...msg, content: `${msg.personaId?.displayName || msg.personaId?.name || '用户'} 撤回了一条消息`, isRecalled: true }
          : msg
      ));
    };

    const handleMessageDeleted = (data: { messageId: string }) => {
      console.log('其他用户删除了消息:', data.messageId);
    };

    const handleReconnect = () => {
      console.log('🔄 [Socket] 重新连接成功，重新加载初始消息并重新加入房间');
      if (currentRoomIdRef.current) {
        loadInitialMessages();
      }
    };

    const handleUserTyping = (data: any) => {
      if (data.roomId === selectedRoom?._id && data.personaId !== selectedPersona?._id) {
        setTypingUsers(prev => {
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

    socketService.onNewMessage(handleNewMessage);
    socketService.on('message-recalled', handleMessageRecalled);
    socketService.on('message-deleted', handleMessageDeleted);
    socketService.on('reconnect', handleReconnect);
    socketService.on('user-typing', handleUserTyping);
    socketService.onRoomOnlineCount((data) => {
      // 🔥 不再 setRooms，使用全局数据会自动更新
    });

    socketService.on('redpacket-sent', (data) => {
      console.log('🧧 收到红包消息:', data);
      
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
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
        }),
        isAction: false,
        createdAt: data.createdAt,
        roomId: selectedRoom?._id,
        personaId: {
          _id: data.senderPersonaId,
          name: data.senderPersonaName,
          displayName: data.senderPersonaName,
          avatar: undefined
        },
        userId: { _id: '' }
      };
      
      setMessages(prev => [...prev, redpacketMessage]);
    });

    socketService.on('redpacket-claimed', (data) => {
      console.log('🧧 红包被抢:', data);
      setMessages(prev => prev.map(msg => {
        if (isRedPacketMessage(msg.content)) {
          try {
            const content = JSON.parse(msg.content);
            if (content.redPacketId === data.redPacketId) {
              content.remainingCount = data.remainingCount;
              if (data.isFinished) content.status = 'finished';
              return { ...msg, content: JSON.stringify(content) };
            }
          } catch (e) {}
        }
        return msg;
      }));
    });

    socketService.on('redpacket-finished', (data) => {
      console.log('🧧 红包已抢完:', data);
      setMessages(prev => prev.map(msg => {
        if (isRedPacketMessage(msg.content)) {
          try {
            const content = JSON.parse(msg.content);
            if (content.redPacketId === data.redPacketId) {
              content.status = 'finished';
              content.remainingCount = 0;
              return { ...msg, content: JSON.stringify(content) };
            }
          } catch (e) {}
        }
        return msg;
      }));
    });

    return () => {
      socketService.off('message-recalled', handleMessageRecalled);
      socketService.off('message-deleted', handleMessageDeleted);
      socketService.off('reconnect', handleReconnect);
      socketService.off('user-typing', handleUserTyping);
      socketService.off('redpacket-sent');
      socketService.off('redpacket-claimed');
      socketService.off('redpacket-finished');
      socketService.removeAllListeners();
      socketService.disconnect();
    };
  }, [authChecked, user?.uid, selectedPersona?._id, selectedRoom?._id]);

  useEffect(() => {
    const roomIdStr = selectedRoom?._id;
    const personaIdStr = selectedPersona?._id;
    const uidStr = user?.uid;

    if (!roomIdStr || !personaIdStr || !uidStr) return;
    
    setHasMoreMessages(true);
    setIsLoadingMore(false);
    setOldestMessageDate(null);
    
    loadInitialMessages();
    
    return () => { 
      if (roomIdStr) {
        socketService.leaveRoom(roomIdStr); 
      }
    };
  }, [selectedRoom?._id, selectedPersona?._id, user?.uid]);

  // ========== 选择房间等 ==========
  const handleSelectRoom = useCallback(async (room: Room) => {
    let persona = selectedPersona;
    
    if (!persona) {
      const lastUsedId = localStorage.getItem('lastUsedPersonaId');
      if (lastUsedId && personas.length > 0) {
        persona = personas.find(p => p._id === lastUsedId);
        if (persona) {
          try {
            await switchPersona(persona);
            setSelectedPersona(persona);
          } catch (e) {
            console.error('恢复角色失败:', e);
          }
        }
      }
    }
    
    if (!persona) { 
      toast.error('请先选择一个角色'); 
      return; 
    }

    navigate(`/chat/${room._id}`);
  }, [selectedPersona, personas, switchPersona, navigate]);

  const handleBackToList = useCallback(() => { 
    setShowChatWindow(false); 
    setSelectedPrivateChat(null);
    setSelectedRoom(null);
    setShowAIChat(false);
    setReplyToMessage(null);
    setAiSuggestion(null);
    navigate('/chat');
  }, [navigate]);

  const handleLeaveRoom = async () => {
    if (!selectedRoom) return;
    const leavingRoomId = selectedRoom._id;
    toast.custom((t) => (
      <div className={`bg-white dark:bg-gray-800 rounded-2xl shadow-2xl p-6 max-w-sm mx-4 border border-gray-100 dark:border-gray-700 ${t.visible ? 'animate-in fade-in slide-in-from-bottom-2' : 'animate-out fade-out slide-out-to-bottom-2'}`}>
        <p className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-2">退出群聊</p>
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">确定要退出「{selectedRoom.name}」吗？</p>
        <div className="flex gap-3">
          <button onClick={() => toast.dismiss(t.id)} className="flex-1 py-2 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-700 transition">取消</button>
          <button onClick={async () => {
            toast.dismiss(t.id);
            try {
              const token = localStorage.getItem('token');
              const res = await fetch(`${API_BASE}/room/${leavingRoomId}/leave`, {
                method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
              });
              const data = await res.json();
              if (res.ok) {
                toast.success(data.message || '已退出');
                // 1. 显式调用 socket 离开对应房间
                socketService.leaveRoom(leavingRoomId);
                // 2. 清理 currentRoomIdRef 与 selectedRoom 本地状态
                currentRoomIdRef.current = null;
                setSelectedRoom(null);
                setMessages([]);
                setReplyToMessage(null);
                setAiSuggestion(null);
                setShowChatWindow(false);
                // 3. 刷新全局 Room 列表
                if (refreshRooms) {
                  refreshRooms();
                }
                // 4. 重定向回 /chat，清空 URL 中的 roomId 参数
                navigate('/chat', { replace: true });
              } else toast.error(data.error || '退出失败');
            } catch { toast.error('退出失败'); }
          }} className="flex-1 py-2 bg-red-500 text-white rounded-xl hover:bg-red-600 transition shadow-md">确定退出</button>
        </div>
      </div>
    ), { duration: Infinity });
  };

  const handleReport = () => toast('举报功能开发中，请通过邮件联系我们：zhoyi.lee@gmail.com', { icon: '📧', duration: 5000 });

  if (!authChecked) return <div className="min-h-screen bg-gradient-to-br from-gray-900 to-gray-800 flex items-center justify-center"><div className="text-white/60 text-lg animate-pulse">加载中...</div></div>;
  if (error) return <div className="h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900"><div className="text-center"><div className="text-6xl mb-4">😢</div><p className="text-red-500 mb-6">{error}</p><button onClick={() => window.location.reload()} className="bg-gradient-to-r from-blue-500 to-cyan-500 text-white px-6 py-3 rounded-xl shadow-md hover:shadow-lg transition">重试</button></div></div>;

  // ========== 渲染函数 ==========
  const renderChatList = () => {
    // 🔥 使用全局 rooms 数据
    const roomList = rooms || [];
    
    return (
      <div className="h-full flex flex-col bg-white dark:bg-gray-900">
        <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex-shrink-0">
          <div className="bg-gray-100 dark:bg-gray-800 rounded-full px-4 py-2.5 flex items-center text-gray-400">
            <svg className="w-5 h-5 mr-2 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
            <input type="text" placeholder="搜索聊天" className="bg-transparent flex-1 outline-none text-gray-600 dark:text-gray-300 placeholder-gray-400 text-sm" />
          </div>
        </div>
        <div className="px-4 py-2 flex-shrink-0">
          <button onClick={() => setShowCreateRoom(true)} className="w-full bg-gradient-to-r from-blue-500 to-cyan-500 text-white py-2.5 rounded-xl hover:from-blue-600 hover:to-cyan-600 transition flex items-center justify-center gap-2 shadow-md text-sm font-medium">
            <Plus className="w-5 h-5" />
            创建新聊天室
          </button>
        </div>
        
        <div className="flex border-b border-gray-200 dark:border-gray-800 flex-shrink-0">
          <button 
            onClick={() => { 
              setShowAIChat(true); 
              setShowUserList(false); 
              setSelectedRoom(null); 
              setSelectedPrivateChat(null); 
              if (isMobile) setShowChatWindow(true);
              navigate('/chat?tab=ai');
            }} 
            className={`flex-1 py-2.5 text-sm font-medium transition relative ${showAIChat ? 'text-purple-600 dark:text-purple-400' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'}`}
          >
            <Sparkles className="w-4 h-4 inline mr-1" />
            AI 对戏
            {showAIChat && <div className="absolute bottom-0 left-1/4 right-1/4 h-0.5 bg-gradient-to-r from-purple-500 to-pink-500 rounded-full" />}
          </button>
          <button 
            onClick={() => { 
              setShowAIChat(false); 
              setShowUserList(false); 
              setSelectedRoom(null); 
              setSelectedPrivateChat(null); 
              if (isMobile) setShowChatWindow(true);
              navigate('/chat');
            }} 
            className={`flex-1 py-2.5 text-sm font-medium transition relative ${!showUserList && !showAIChat ? 'text-blue-600 dark:text-blue-400' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'}`}
          >
            <MessageCircle className="w-4 h-4 inline mr-1" />
            群聊
            {!showUserList && !showAIChat && <div className="absolute bottom-0 left-1/4 right-1/4 h-0.5 bg-gradient-to-r from-blue-500 to-cyan-500 rounded-full" />}
          </button>
          <button 
            onClick={() => { 
              setShowUserList(true); 
              setShowAIChat(false); 
              setSelectedRoom(null); 
              setSelectedPrivateChat(null); 
              if (isMobile) setShowChatWindow(true);
              navigate('/chat?tab=private');
            }} 
            className={`flex-1 py-2.5 text-sm font-medium transition relative ${showUserList ? 'text-blue-600 dark:text-blue-400' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'}`}
          >
            <Users className="w-4 h-4 inline mr-1" />
            私聊
            {showUserList && <div className="absolute bottom-0 left-1/4 right-1/4 h-0.5 bg-gradient-to-r from-blue-500 to-cyan-500 rounded-full" />}
          </button>
        </div>
        
        <div className="tour-room-list flex-1 overflow-y-auto">
          {showCreateRoom && <CreateRoom onClose={() => setShowCreateRoom(false)} onSuccess={() => window.location.reload()} />}
          {!showUserList && !showAIChat && !loading && roomList.length === 0 && (
            <div className="text-center py-12 flex flex-col items-center gap-3 px-4">
              <svg className="w-20 h-20 text-gray-300 dark:text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
              <p className="text-gray-400 dark:text-gray-500">还没有加入任何聊天室</p>
              <button onClick={() => setShowCreateRoom(true)} className="mt-2 bg-gradient-to-r from-blue-500 to-cyan-500 text-white px-4 py-2 rounded-xl text-sm font-medium hover:shadow-lg transition shadow-md">创建新聊天室 →</button>
            </div>
          )}
          {!showUserList && !showAIChat && roomList.length > 0 && (
            roomList.map(room => (
              <div 
                key={room._id} 
                onClick={() => handleSelectRoom(room)} 
                className={`px-4 py-3.5 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer border-b border-gray-100 dark:border-gray-800 active:bg-gray-100 transition ${selectedRoom?._id === room._id && !isMobile ? 'bg-blue-50 dark:bg-gray-800 border-l-4 border-blue-500' : ''}`}
              >
                <div className="flex items-center gap-3">
                  <div className="relative flex-shrink-0">
                    <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-400 to-cyan-500 flex items-center justify-center text-white font-bold text-lg shadow-md">
                      {room?.name?.charAt(0) || '?'}
                    </div>
                    {room.onlineCount ? (
                      <div className="absolute -bottom-1 -right-1 bg-green-500 text-white text-[10px] px-1.5 py-0.5 rounded-full border-2 border-white font-medium">
                        {room.onlineCount}
                      </div>
                    ) : (
                      <div className="absolute -bottom-1 -right-1 w-3.5 h-3.5 bg-gray-400 rounded-full border-2 border-white"></div>
                    )}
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
                      <div className="mt-0.5">
                        {room.lastMessage.isAction ? (
                          <p className="text-xs text-purple-500 dark:text-purple-400 truncate">
                            * {room.lastMessage.senderName} {room.lastMessage.content} *
                          </p>
                        ) : (
                          <p className="text-xs text-gray-400 truncate">
                            <span className="font-medium text-gray-500 dark:text-gray-400">{room.lastMessage.senderName}:</span>{' '}
                            {room.lastMessage.content.length > 35 ? room.lastMessage.content.substring(0, 35) + '...' : room.lastMessage.content}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-gray-400 mt-0.5">暂无消息</p>
                    )}
                    
                    <p className="text-[10px] text-gray-400 mt-0.5">群主: {room.creatorName || '?'}</p>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  };

  const renderChatWindow = () => {
    if (showUserList) {
      return (
        <FriendList 
          onSelectFriend={(personaId, personaName, personaAvatar, personaNumber) => {
            setShowUserList(false);
            if (isMobile) {
              setShowChatWindow(true);
            }
            navigate(`/private-chat/${personaId}`);
          }}
          onClose={() => setShowUserList(false)}
        />
      );
    }
    
    if (isMobile && !showChatWindow) return null;
    
    if (showAIChat) {
      return <AIChatRoom onClose={isMobile ? handleBackToList : undefined} />;
    }
    
    if (selectedPrivateChat) {
      return (
        <PrivateChat
          isOpen={true}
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
      <div className="h-full flex flex-col bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800">
        <div style={headerStyle} className={`backdrop-blur-xl px-4 py-3 flex items-center gap-3 flex-shrink-0 shadow-sm transition-all duration-300 ${headerClass}`}>
          {isMobile && <button onClick={handleBackToList} className={`p-1.5 rounded-full transition ${hasCustomBg ? 'hover:bg-white/10' : 'hover:bg-gray-100 dark:hover:bg-gray-700'}`}><svg className={`w-5 h-5 ${hasCustomBg ? 'text-white' : 'text-gray-600 dark:text-gray-300'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg></button>}
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <div className="relative flex-shrink-0">
              <div 
                style={accentBgStyle} 
                className={`w-10 h-10 rounded-full flex items-center justify-center text-white font-bold shadow-md ${!selectedRoom?.accentColor ? 'bg-gradient-to-br from-blue-400 to-cyan-500' : ''}`}
              >
                {selectedRoom?.name?.charAt(0) || '?'}
              </div>
              {selectedRoom?.onlineCount ? <div className="absolute -bottom-1 -right-1 bg-green-500 text-white text-[10px] px-1.5 py-0.5 rounded-full border-2 border-white">{selectedRoom.onlineCount}</div> : <div className="absolute -bottom-1 -right-1 w-3 h-3 bg-gray-400 rounded-full border-2 border-white"></div>}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className={`font-medium truncate ${hasCustomBg ? 'text-white font-bold' : 'text-gray-800 dark:text-gray-200'}`} style={!hasCustomBg ? accentStyle : {}}>
                {selectedRoom?.name || '请选择聊天室'}
              </h2>
              <button 
                onClick={() => setShowPersonaQuickSwitch(true)}
                className={`text-xs truncate transition flex items-center gap-1 ${hasCustomBg ? 'text-white/80 hover:text-white' : 'text-gray-500 dark:text-gray-400 hover:text-blue-500'}`}
              >
                {selectedPersona ? (
                  <>
                    发言: {selectedPersona.displayName || selectedPersona.name}
                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </>
                ) : '请先选择角色'}
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {selectedRoom && (
              <button
                onClick={() => setShowWeddingHall(true)}
                className={`p-2 rounded-full transition ${hasCustomBg ? 'hover:bg-white/10 text-pink-300' : 'hover:bg-pink-50 dark:hover:bg-pink-950/30 text-pink-500'}`}
                title="婚礼大厅"
              >
                <span className="text-lg">💒</span>
              </button>
            )}
            {selectedRoom && (
              <button 
                onClick={() => {
                  setShowSearchBar(!showSearchBar);
                  if (showSearchBar) setSearchQuery('');
                }} 
                className={`p-2 rounded-full transition ${showSearchBar ? (hasCustomBg ? 'bg-white/20 text-white' : 'bg-blue-100 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400') : (hasCustomBg ? 'hover:bg-white/10 text-white/90' : 'hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400')}`} 
                title="搜索当前房间消息"
              >
                <Search className="w-5 h-5" />
              </button>
            )}
            {selectedRoom && (isRoomAdmin || isRoomOwner) && (
              <button onClick={() => navigate(`/room/${selectedRoom._id}/pending`)} className={`p-2 rounded-full transition relative ${hasCustomBg ? 'hover:bg-white/10 text-white/90' : 'hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400'}`} title="待审核申请">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                {pendingCount > 0 && <span className="absolute top-1 right-1 w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse"></span>}
              </button>
            )}
            {selectedRoom && (
              <button onClick={() => setShowRoomMenu(!showRoomMenu)} className={`p-2 rounded-full transition ${hasCustomBg ? 'hover:bg-white/10 text-white/90' : 'hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400'}`} title="群菜单">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" /></svg>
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
                <span>{pinnedMessages[pinnedMessages.length - 1].content}</span>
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
              className="flex-1 bg-transparent border-none outline-none text-xs text-gray-700 dark:text-gray-200"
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
            className="flex-1 overflow-y-auto min-h-0 p-4 space-y-4 bg-inherit"
          >
            <MessageList 
              messages={filteredMessages} 
              user={user} 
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
            />
            {isLoadingMore && (
              <div className="text-center py-2">
                <span className="text-xs text-gray-400">加载更早的消息...</span>
              </div>
            )}
            {!hasMoreMessages && messages.length > 0 && (
              <div className="text-center py-2">
                <span className="text-xs text-gray-400">✨ 已到底部 ✨</span>
              </div>
            )}
          </div>

          {/* Floating Actions for Navigation */}
          <div className="absolute bottom-4 right-4 z-20 flex flex-col gap-2 items-end">
            {initialUnreadCount > 0 && lastSeenAt && (
              <button
                onClick={handleJumpToLastRead}
                className="flex items-center gap-1.5 bg-red-500 hover:bg-red-600 text-white text-[11px] font-bold px-3 py-2 rounded-full shadow-lg transition-all transform hover:scale-105 active:scale-95 animate-bounce select-none border border-red-400/30"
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
                <svg className="w-4 h-4 animate-bounce" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 13l-7 7-7-7" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {replyToMessage && (
          <div className="px-4">
            <ReplyPreviewBar
              replyTo={{
                _id: replyToMessage._id,
                content: replyToMessage.content,
                isRecalled: replyToMessage.isRecalled || false,
                isDeleted: replyToMessage.isDeleted || false
              }}
              onCancel={handleCancelReply}
            />
          </div>
        )}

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
          onOpenMusicSearch={() => setShowMusicSearch(true)}
          disabled={!selectedRoom}
          roomId={selectedRoom?._id}
          selectedPersona={selectedPersona}
          roomPersonas={roomPersonas}
          onSwitchPersona={handleSwitchRoomPersona}
          onLoadRoomPersonas={loadRoomPersonas}
          placeholder="输入消息... "
          aiSuggestion={aiSuggestion}
          onUseSuggestion={handleClearSuggestion}
          onGetSuggest={handleGenerateSuggest}  
          onTyping={(isTyping) => {
            if (selectedRoom && selectedPersona) {
              socketService.emit('typing', {
                roomId: selectedRoom._id,
                personaId: selectedPersona._id,
                personaName: selectedPersona.displayName || selectedPersona.name,
                isTyping
              });
            }
          }}
        />
        
        <MusicSearchModal
          isOpen={showMusicSearch}
          onClose={() => setShowMusicSearch(false)}
          onSelect={handleShareMusic}
        />

        <RedPacketModal
          isOpen={showRedPacketModal}
          onClose={() => setShowRedPacketModal(false)}
          roomId={selectedRoom?._id || ''}
          onSuccess={() => {}}
        />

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
    <div className="h-full w-full bg-inherit">
      {isDesktop && (
        <DesktopLayout>
          <div className="h-full flex">
            <div className="w-80 border-r border-gray-200 dark:border-gray-700 flex-shrink-0 bg-white dark:bg-gray-900">
              {renderChatList()}
            </div>
            <div className="flex-1 bg-inherit">
              {renderChatWindow()}
            </div>
          </div>
        </DesktopLayout>
      )}
      {isTablet && (
        <TabletLayout>
          <div className="h-full flex">
            <div className="w-72 border-r border-gray-200 dark:border-gray-700 flex-shrink-0 bg-white dark:bg-gray-900">
              {renderChatList()}
            </div>
            <div className="flex-1 bg-inherit">
              {renderChatWindow()}
            </div>
          </div>
        </TabletLayout>
      )}
      {isMobile && (
        <MobileLayout>
          <div className="h-full bg-inherit">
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
              {(isRoomAdmin || isRoomOwner) && <button onClick={() => { navigate(`/group/${selectedRoom._id}/settings`); setShowRoomMenu(false); }} className="w-full px-4 py-2.5 text-left text-sm text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 flex items-center gap-3 transition">群管理</button>}
              <div className="border-t border-gray-100 dark:border-gray-700 my-1"></div>
              <button onClick={() => { handleReport(); setShowRoomMenu(false); }} className="w-full px-4 py-2.5 text-left text-sm text-orange-600 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-900/30 flex items-center gap-3 transition">举报群组</button>
              <button onClick={() => { setShowRoomMenu(false); setTimeout(handleLeaveRoom, 150); }} className="w-full px-4 py-2.5 text-left text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 flex items-center gap-3 transition">退出群聊</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 阶段 1：大厅/导航引导 */}
      <Joyride
        steps={lobbyTourSteps}
        run={runLobbyTour}
        continuous={true}
        showSkipButton={true}
        showProgress={true}
        callback={handleLobbyTourCallback}
        styles={{
          options: {
            primaryColor: '#3b82f6',
            backgroundColor: '#ffffff',
            arrowColor: '#ffffff',
            textColor: '#1f2937',
            overlayColor: 'rgba(0, 0, 0, 0.45)',
            zIndex: 10000,
          },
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

      {/* 阶段 2：群内功能引导 */}
      <Joyride
        steps={roomTourSteps}
        run={runRoomTour}
        continuous={true}
        showSkipButton={true}
        showProgress={true}
        callback={handleRoomTourCallback}
        styles={{
          options: {
            primaryColor: '#3b82f6',
            backgroundColor: '#ffffff',
            arrowColor: '#ffffff',
            textColor: '#1f2937',
            overlayColor: 'rgba(0, 0, 0, 0.45)',
            zIndex: 10000,
          },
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

      {/* 全量三端自适应婚礼大厅 Modal */}
      <WeddingHallModal
        isOpen={showWeddingHall}
        onClose={() => setShowWeddingHall(false)}
        currentUser={userInfo || user}
      />
    </div>
  );
};

export default ChatHome;