// client/src/components/chat/MessageBubble.tsx
import React, { useState, useRef, useMemo } from 'react';
import { motion, type PanInfo } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { useLongPress } from '../../hooks/useLongPress';
import { useResponsive } from '../../hooks/useResponsive';
import AvatarFrame from '../common/AvatarFrame';
import { LevelBadge } from '../common/LevelBadge';
import TranslatableMessage from './TranslatableMessage';
import LinkPreviewContainer from './LinkPreviewContainer';
import PatPanel from './PatPanel';
import { type Message, type Persona, type ReplyToInfo } from '../../services/api';
import { extractUrls } from '../../utils/linkParser';
import { parseReplyPreview } from '../../utils/replyPreview';
import toast from 'react-hot-toast';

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

// ========== 动画变体 ==========
const messageVariants = {
  hidden: { opacity: 0, scale: 0.8, y: 15 },
  visible: { 
    opacity: 1, 
    scale: 1, 
    y: 0, 
    transition: { 
      type: 'spring' as const, 
      damping: 18, 
      stiffness: 350,
      mass: 0.8
    } 
  },
  exit: { opacity: 0, scale: 0.8, transition: { duration: 0.15 } }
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

// ========== 子组件：回复预览 ==========
const ReplyPreview: React.FC<{
  replyTo: ReplyToInfo;
  isSelf: boolean;
  isMusicCard?: boolean;
}> = ({ replyTo, isSelf, isMusicCard = false }) => {
  const preview = useMemo(() => parseReplyPreview(replyTo), [replyTo]);
  return (
    <div
      className={
        isMusicCard
          ? 'mb-1.5 px-3 py-2 rounded-xl bg-white/95 dark:bg-gray-800/95 border border-gray-200/80 dark:border-gray-700/80 shadow-sm'
          : `mb-2 pb-2 border-b ${isSelf ? 'border-white/25' : 'border-gray-200 dark:border-gray-700'}`
      }
    >
      <div className="flex items-center gap-2 min-w-0">
        {preview.thumbUrl && (
          <img
            src={preview.thumbUrl}
            alt={preview.badge || '引用'}
            className="w-6 h-6 rounded object-cover shrink-0"
          />
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1 mb-0.5">
            <svg
              className={`w-3 h-3 shrink-0 ${
                isMusicCard || !isSelf ? 'text-gray-400' : 'text-blue-100/80'
              }`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
            </svg>
            <span
              className={`text-[10px] font-medium ${
                isMusicCard || !isSelf ? 'text-gray-500 dark:text-gray-400' : 'text-blue-100'
              }`}
            >
              回复{preview.badge ? ` · ${preview.badge}` : ''}
            </span>
          </div>
          <p
            className={`text-xs truncate ${
              isMusicCard || !isSelf ? 'text-gray-600 dark:text-gray-300' : 'text-blue-50/95'
            }`}
          >
            {preview.text}
          </p>
        </div>
      </div>
    </div>
  );
};

// ========== 主组件 ==========
interface MessageBubbleProps {
  message: Message;
  isSelf: boolean;
  isMobile: boolean;
  navigate: (path: string) => void;
  selectedPersona: Persona | null;
  onTranslate: (content: string, msgId: string) => void;
  translatingMsgId: string | null;
  onLongPress: (message: Message, position: { x: number; y: number }) => void;
  onReply: (message: Message) => void;
}

const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  isSelf,
  isMobile,
  navigate,
  selectedPersona,
  onTranslate,
  translatingMsgId,
  onLongPress,
  onReply,
}) => {
  const urls = extractUrls(message.content);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const dragRef = useRef<HTMLDivElement>(null);
  
  const [showPatPanel, setShowPatPanel] = useState(false);
  const [patTarget, setPatTarget] = useState<{ id: string; name: string } | null>(null);
  const clickTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDoubleClickRef = useRef(false);

  // ========== 长按 ==========
  const longPressProps = useLongPress({
    duration: 500,
    enableMobile: true,
    enableContextMenu: true,
    onLongPress: (e, pos) => {
      if (pos) onLongPress(message, pos);
    },
  });

  // ========== 获取发送者名称 ==========
  const getSenderDisplayName = (): string => {
    const pObj = typeof message.personaId === 'object' && message.personaId !== null ? message.personaId : null;
    let name = pObj?.displayName || pObj?.name || '未知用户';
    const number = pObj?.sameNameNumber;
    const hasNumberInName = /#\d+/.test(name);
    if (hasNumberInName) return name;
    return number ? `${name} #${number}` : name;
  };

  // ========== 格式化时间 ==========
  const formatBubbleTime = (date: Date): string => {
    return `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
  };

  // ========== 获取头像框名称 ==========
  const getFrameName = (): string | null => {
    const pObj = typeof message.personaId === 'object' && message.personaId !== null ? message.personaId : null;
    const frameUrl = pObj?.avatarFrame || pObj?.equipped?.avatarFrame;
    return getFrameNameFromUrl(frameUrl);
  };

  // ========== 获取等级 ==========
  const getSenderLevel = (): number => {
    const pObj = typeof message.personaId === 'object' && message.personaId !== null ? message.personaId : null;
    return pObj?.level || 1;
  };

  const getSenderTitle = (): string => {
    const pObj = typeof message.personaId === 'object' && message.personaId !== null ? message.personaId : null;
    return pObj?.title || '🌱 初入万物';
  };

  const renderRoomTitle = () => {
    const role = message.personaId?.roomRole;
    const rTitle = message.personaId?.roomTitle;
    if (!rTitle) return null;

    let badgeClass = '';
    if (role === 'owner') {
      badgeClass = 'bg-amber-500/15 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400 border border-amber-500/30';
    } else if (role === 'admin') {
      badgeClass = 'bg-blue-500/15 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400 border border-blue-500/30';
    } else {
      badgeClass = 'bg-teal-500/10 text-teal-600 dark:bg-teal-500/20 dark:text-teal-400 border border-teal-500/20';
    }

    return (
      <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-bold tracking-tight uppercase ${badgeClass} shadow-sm`}>
        {rTitle}
      </span>
    );
  };

  // ========== 点击事件（单击跳转角色页，双击拍一拍） ==========
  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isDoubleClickRef.current) return;
    
    clickTimeoutRef.current = setTimeout(() => {
      if (!isDoubleClickRef.current && message.personaId?._id) {
        navigate(`/persona/${message.personaId._id}`);
      }
      clickTimeoutRef.current = null;
    }, 250);
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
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
  };

  // ========== 滑动回复 ==========
  const handleDrag = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    // 跟踪并限制滑动偏移量，防止拉动过长
    const offset = info.offset.x;
    const maxDrag = 80;
    if (isSelf) {
      // 自己的消息只能向左滑回复 (負值)
      setSwipeOffset(offset < 0 ? Math.max(-maxDrag, offset) : 0);
    } else {
      // 别人的消息只能向右滑回复 (正值)
      setSwipeOffset(offset > 0 ? Math.min(maxDrag, offset) : 0);
    }
  };

  const handleDragEnd = () => {
    const threshold = 60; // 60px threshold
    if (isSelf && swipeOffset <= -threshold) {
      onReply(message);
      if (window.navigator && window.navigator.vibrate) {
        window.navigator.vibrate(50);
      }
      toast.success(`回复 ${getSenderDisplayName()}`, { icon: '💬', duration: 1500 });
    } else if (!isSelf && swipeOffset >= threshold) {
      onReply(message);
      if (window.navigator && window.navigator.vibrate) {
        window.navigator.vibrate(50);
      }
      toast.success(`回复 ${getSenderDisplayName()}`, { icon: '💬', duration: 1500 });
    }
    setSwipeOffset(0);
  };

  // ========== 气泡样式 ==========
  const getBubbleClasses = (): string => {
    const isAudio = message.isAudio;
    const isMusic = isMusicMessage(message.content);
    
    if (isMusic) {
      return "relative p-0 rounded-xl max-w-full transition-all duration-200 select-text";
    }
    
    const baseClasses = isAudio 
      ? "relative p-1 rounded-xl max-w-full transition-all duration-200 select-text" 
      : "relative px-4 py-2.5 rounded-2xl max-w-full transition-all duration-200 select-text";
    
    if (isSelf) {
      return `${baseClasses} bg-gradient-to-r from-blue-500 to-cyan-500 text-white rounded-br-md shadow-md`;
    }
    return `${baseClasses} bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 rounded-bl-md shadow-sm hover:shadow-md`;
  };

  const getBubbleStyle = (): React.CSSProperties => {
    return {
      transformOrigin: isSelf ? 'bottom right' : 'bottom left',
    };
  };

  const replyButtonClasses = `hidden sm:inline-flex items-center justify-center absolute top-1/2 -translate-y-1/2 p-2 rounded-full bg-blue-500 text-white shadow-md hover:bg-blue-600 transition-all duration-200 z-10 ${
    isSelf ? '-left-12' : '-right-12'
  }`;

  const isReplyHidden = message.replyTo && (message.replyTo.isRecalled || message.replyTo.isDeleted);
  const roomId = typeof message.roomId === 'string' ? message.roomId : message.roomId?._id;

  // ========== 渲染 ==========
  return (
    <>
      <motion.div 
        variants={messageVariants}
        initial="hidden"
        animate="visible"
        exit="exit"
        style={{ transformOrigin: isSelf ? 'right bottom' : 'left bottom' }}
        className={`flex items-start gap-2 ${isSelf ? 'justify-end' : ''} group relative`}
      >
        {/* 对方头像 */}
        {!isSelf && (
          <AvatarFrame
            avatarUrl={message.personaId?.avatar || ''}
            frameName={getFrameName()}
            size="sm"
            className="flex-shrink-0 cursor-pointer hover:scale-105 transition"
            onClick={handleClick}
            onDoubleClick={handleDoubleClick}
          />
        )}
        
        {/* 消息内容容器 */}
        <div className={`relative flex flex-col min-w-0 ${isSelf ? 'items-end' : 'items-start'} max-w-[84%] sm:max-w-[75%]`}>
          {/* 发送者名称 + 等级 + 头衔 */}
          {!isSelf && (
            <div 
              onClick={() => { if (message.personaId?._id) navigate(`/persona/${message.personaId._id}`); }}
              className="flex items-center gap-1.5 mb-1 ml-1 cursor-pointer hover:text-blue-600 transition flex-wrap"
            >
              <span className="text-sm font-medium text-gray-800 dark:text-gray-200">
                {getSenderDisplayName()}
              </span>
              {renderRoomTitle()}
              {/* 🆕 等级徽章 */}
              <LevelBadge level={getSenderLevel()} size="sm" />
              {/* 🆕 头衔 */}
              <span className="text-[10px] text-gray-400 dark:text-gray-500">
                {getSenderTitle()}
              </span>
            </div>
          )}
          
          {/* 自己的名称 */}
          {isSelf && (
            <div className="flex items-center justify-end gap-1.5 mb-1 mr-1 flex-wrap">
              <span className="text-[10px] text-gray-400 dark:text-gray-500">
                {getSenderTitle()}
              </span>
              <LevelBadge level={getSenderLevel()} size="sm" />
              {renderRoomTitle()}
              <span className="text-sm font-medium text-blue-600 dark:text-blue-400">
                {getSenderDisplayName()}
              </span>
            </div>
          )}
          
          {/* 滑动回复指示器 (揭示效果) */}
          {swipeOffset !== 0 && (
            <div 
              className="absolute top-1/2 -translate-y-1/2 flex items-center justify-center pointer-events-none z-0"
              style={{
                left: isSelf ? undefined : '-40px',
                right: isSelf ? '-40px' : undefined,
                opacity: Math.min(1, Math.abs(swipeOffset) / 50),
                transform: `scale(${Math.min(1.1, 0.5 + Math.abs(swipeOffset) / 100)})`,
              }}
            >
              <div className="w-8 h-8 rounded-full bg-blue-500/10 dark:bg-blue-400/20 flex items-center justify-center text-blue-500 dark:text-blue-400 shadow-sm border border-blue-500/20">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                </svg>
              </div>
            </div>
          )}

          {/* 消息气泡 */}
          <motion.div
            ref={dragRef}
            drag={isMobile ? "x" : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.15}
            dragMomentum={false}
            onDrag={handleDrag}
            onDragEnd={handleDragEnd}
            style={getBubbleStyle()}
            className={getBubbleClasses()}
            {...longPressProps}
            whileHover={{ scale: 1.01 }}
            transition={{ type: 'spring', stiffness: 400, damping: 25 }}
          >
            {/* 回复引用 */}
            {message.replyTo && (
              <ReplyPreview 
                replyTo={message.replyTo} 
                isSelf={isSelf}
                isMusicCard={isMusicMessage(message.content)}
              />
            )}
            
            {/* 消息内容 */}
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
            
            {/* 链接预览 */}
            {!isMusicMessage(message.content) && urls.length > 0 && (
              <LinkPreviewContainer urls={urls} isSelf={isSelf} />
            )}
            
            {/* 时间戳 */}
            <div className={`flex items-center gap-1 mt-1.5 ${isSelf ? 'justify-end' : 'justify-start'}`}>
              <span className={`text-[10px] ${isSelf ? 'text-blue-200' : 'text-gray-400'}`}>
                {formatBubbleTime(new Date(message.createdAt))}
              </span>
            </div>
          </motion.div>

          {/* 回复按钮（悬浮） */}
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

        {/* 自己的头像 */}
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

      {/* 拍一拍面板 */}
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
};

// ========== 导出 ==========
export default MessageBubble;