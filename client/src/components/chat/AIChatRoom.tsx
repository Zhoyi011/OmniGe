// client/src/components/chat/AIChatRoom.tsx
import React, { useRef, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAIChat } from '../../contexts/aiChatContextShared';
import AISettings from './AISettings';
import UserPersonaSettings from './UserPersonaSettings';
import { useMessageTranslation } from '../../hooks/useMessageTranslation';
import TranslatableMessage, { BubbleOuterActions } from './TranslatableMessage';
import { LyricsSearchModal } from '../lyrics/LyricsSearchModal';
import SafeImage from '../common/SafeImage';
import { parseStructuredImageForDisplay } from '../../utils/aiVisionContext';
import {
  RotateCw,
  Play,
  Drama,
  Clapperboard,
  Music,
  Send,
  Plus,
  ChevronDown,
  Trash2,
  User,
  SlidersHorizontal,
  MoreVertical,
} from 'lucide-react';

interface Props {
  onClose?: () => void;
}

const AIChatMessageItem: React.FC<{
  msg: {
    role: 'user' | 'assistant' | string;
    content: string;
    timestamp: string | number | Date;
    moderationStatus?: 'safe' | 'pending' | 'warning' | 'blocked';
    moderationMeta?: Record<string, unknown> | null;
    metadata?: Record<string, unknown> | null;
  };
  myPersona: { name?: string; avatar?: string } | null;
  currentAI: { name?: string; avatar?: string } | null;
}> = React.memo(({ msg, myPersona, currentAI }) => {
  const isOwn = msg.role === 'user';
  const parsedImage = React.useMemo(
    () =>
      parseStructuredImageForDisplay({
        content: msg.content,
        moderationStatus: msg.moderationStatus,
        moderationMeta: msg.moderationMeta || null,
        metadata: msg.metadata || null,
      }),
    [msg.content, msg.moderationStatus, msg.moderationMeta, msg.metadata]
  );
  const { containerRef: translationContainerRef, controller: translation } =
    useMessageTranslation({
      content: msg.content || '',
      disabled: parsedImage.isImage,
      isOwn,
    });
  const isRichCard = Boolean(translation.musicData || parsedImage.isImage);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`flex min-w-0 ${isOwn ? 'justify-end' : 'justify-start'}`}
    >
      <div
        className={`flex items-start gap-2 sm:gap-2.5 max-w-[90%] sm:max-w-[78%] min-w-0 ${
          isOwn ? 'flex-row-reverse' : ''
        }`}
      >
        {isOwn ? (
          myPersona?.avatar ? (
            <img
              src={myPersona.avatar}
              alt={myPersona.name}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover shrink-0 shadow"
            />
          ) : (
            <div className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-white text-xs font-bold shadow bg-gradient-to-r from-blue-500 to-indigo-600">
              {myPersona?.name?.charAt(0) || '我'}
            </div>
          )
        ) : currentAI?.avatar ? (
          <img
            src={currentAI.avatar}
            alt={currentAI.name}
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-full object-cover shrink-0 shadow"
          />
        ) : (
          <div className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-white text-xs font-bold shadow bg-gradient-to-br from-sky-500 to-indigo-600">
            {currentAI?.name?.charAt(0) || 'A'}
          </div>
        )}

        <div
          ref={translationContainerRef}
          className={`relative group/bubble flex items-center gap-1.5 max-w-full min-w-0 ${
            isOwn ? 'flex-row-reverse' : 'flex-row'
          }`}
        >
          <div
            className={
              isRichCard
                ? 'min-w-0 max-w-full'
                : `min-w-0 max-w-full px-3.5 sm:px-4 py-2.5 rounded-2xl text-sm leading-relaxed break-words ${
                    isOwn
                      ? 'bg-gradient-to-r from-sky-500 to-indigo-600 text-white rounded-tr-none shadow-md'
                      : 'bg-white dark:bg-slate-800/95 text-slate-800 dark:text-slate-100 rounded-tl-none shadow-sm border border-slate-200/70 dark:border-slate-700/80'
                  }`
            }
          >
            {parsedImage.isImage ? (
              <div className="w-[210px] sm:w-[260px]">
                <SafeImage
                  src={parsedImage.url}
                  alt="聊天图片"
                  status={parsedImage.status}
                  reason={parsedImage.reason}
                  isPrivateOrPersonal
                  aspectClassName="aspect-[4/3]"
                />
              </div>
            ) : (
              <TranslatableMessage
                content={msg.content}
                isOwn={isOwn}
                controller={translation}
                className="break-words whitespace-pre-wrap max-w-full"
              />
            )}
            <div
              className={`text-[10px] mt-1.5 ${
                isRichCard ? 'text-slate-400 px-1' : isOwn ? 'text-sky-100' : 'text-slate-400'
              }`}
            >
              {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </div>
          </div>

          <BubbleOuterActions isOwn={isOwn} translation={translation} />
        </div>
      </div>
    </motion.div>
  );
});

AIChatMessageItem.displayName = 'AIChatMessageItem';

const AIChatRoom: React.FC<Props> = ({ onClose }) => {
  const {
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
    setMyPersona,
    setShowAISelector,
    setShowAISettings,
    setShowMySettings,
    handleSwitchAI,
    loadData,
    handleSend,
    handleRoleplayAction,
    handleClearHistory,
  } = useAIChat();

  const [aiModalMode, setAiModalMode] = useState<'create' | 'edit'>('edit');
  const [showLyricsModal, setShowLyricsModal] = useState(false);
  const [actionInputModal, setActionInputModal] = useState<{
    open: boolean;
    type: 'action_insert' | 'change_scene' | null;
  }>({
    open: false,
    type: null,
  });
  const [actionPromptText, setActionPromptText] = useState('');
  const [showMobileActions, setShowMobileActions] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const mobileActionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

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

  const getReplyStyleLabel = (style: string) => {
    switch (style) {
      case 'short':
        return '简短';
      case 'medium':
        return '适中';
      case 'detailed':
        return '细腻';
      default:
        return '适中';
    }
  };

  const submitActionPrompt = () => {
    if (!actionPromptText.trim() || !actionInputModal.type) return;
    void handleRoleplayAction(actionInputModal.type, actionPromptText.trim());
    setActionPromptText('');
    setActionInputModal({ open: false, type: null });
  };

  const myCustomAIs = aiList.filter((ai) => ai.userId && ai.userId === currentUserId);
  const officialAIs = aiList.filter((ai) => !ai.userId || ai.userId !== currentUserId);

  return (
    <div className="h-full min-h-0 flex flex-col relative overflow-x-hidden bg-gradient-to-br from-sky-50/70 via-slate-50 to-indigo-50/60 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      {/* 顶部栏 */}
      <div className="bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border-b border-slate-200/70 dark:border-slate-800 px-2.5 sm:px-4 py-2 sm:py-2.5 flex items-center gap-2 sm:gap-2.5 shrink-0 shadow-sm z-20">
        {onClose && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="relative z-10 min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition flex items-center justify-center shrink-0 cursor-pointer"
            title="返回"
            aria-label="返回会话列表"
          >
            <svg className="w-5 h-5 text-slate-600 dark:text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
        )}

        {/* AI 头像与选择器触发区 */}
        <button
          type="button"
          onClick={() => setShowAISelector(!showAISelector)}
          className="flex items-center gap-2 sm:gap-2.5 flex-1 min-w-0 overflow-hidden text-left hover:bg-slate-100/70 dark:hover:bg-slate-800/70 px-1.5 sm:px-2 py-1 rounded-2xl transition"
        >
          {currentAI?.avatar ? (
            <img
              src={currentAI.avatar}
              alt={currentAI.name}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full object-cover border border-sky-200 dark:border-slate-700 shrink-0 shadow-sm"
            />
          ) : (
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center text-white font-bold shrink-0 shadow-sm">
              {currentAI?.name?.charAt(0) || 'A'}
            </div>
          )}

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="font-semibold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                {currentAI?.name || '选择或创建 AI 角色'}
              </h2>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform shrink-0 ${
                  showAISelector ? 'rotate-180' : ''
                }`}
              />
            </div>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
              {currentAI
                ? `${getReplyStyleLabel(currentAI.replyStyle)} · ${currentAI.personality || '云端持久记忆对戏'}`
                : '点击创建你的专属 AI 搭档'}
            </p>
          </div>
        </button>

        {/* 操作按钮组 */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowLyricsModal(true)}
            className="min-w-[40px] min-h-[40px] hover:bg-sky-50 dark:hover:bg-slate-800 text-sky-600 dark:text-sky-400 rounded-xl transition flex items-center justify-center shrink-0"
            title="搜歌词与对戏引用"
            aria-label="搜歌词与对戏引用"
          >
            <Music className="w-4 h-4" />
          </button>

          {/* 桌面/平板端展开按钮 */}
          <div className="hidden sm:flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setAiModalMode('create');
                setShowAISettings(true);
              }}
              className="px-2.5 py-1.5 min-h-[38px] rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold transition flex items-center gap-1 shadow-sm whitespace-nowrap"
              title="新建自定义 AI 角色"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新建 AI</span>
            </button>

            <button
              type="button"
              onClick={handleClearHistory}
              className="min-w-[38px] min-h-[38px] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-xl transition flex items-center justify-center"
              title="清空对戏记录"
            >
              <Trash2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setShowMySettings(true)}
              className="min-w-[38px] min-h-[38px] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-xl transition flex items-center justify-center"
              title="我的角色设定"
            >
              <User className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setAiModalMode(currentAI ? 'edit' : 'create');
                setShowAISettings(true);
              }}
              className="min-w-[38px] min-h-[38px] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-xl transition flex items-center justify-center"
              title="当前 AI 设定"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          </div>

          {/* 手机端紧凑操作菜单 */}
          <div className="relative sm:hidden" ref={mobileActionsRef}>
            <button
              type="button"
              onClick={() => setShowMobileActions((prev) => !prev)}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              title="更多对戏菜单"
              aria-label="更多对戏菜单"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {showMobileActions && (
              <div className="absolute right-0 top-full mt-1.5 w-44 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 z-50">
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileActions(false);
                    setAiModalMode('create');
                    setShowAISettings(true);
                  }}
                  className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>新建自定义 AI</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileActions(false);
                    setAiModalMode(currentAI ? 'edit' : 'create');
                    setShowAISettings(true);
                  }}
                  className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <SlidersHorizontal className="w-4 h-4 shrink-0" />
                  <span>当前 AI 设定</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileActions(false);
                    setShowMySettings(true);
                  }}
                  className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <User className="w-4 h-4 shrink-0" />
                  <span>我的角色设定</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileActions(false);
                    handleClearHistory();
                  }}
                  className="w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2.5"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>清空对戏记录</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* AI 选择抽屉（区分自建与官方预设） */}
      <AnimatePresence>
        {showAISelector && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="absolute top-[62px] left-3 right-3 sm:left-4 sm:right-auto sm:w-96 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 z-50 max-h-[65dvh] flex flex-col overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                切换 AI 对戏搭档（保留各自聊天记录）
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowAISelector(false);
                  setAiModalMode('create');
                  setShowAISettings(true);
                }}
                className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> 新建自定义 AI
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-3">
              {myCustomAIs.length > 0 && (
                <div>
                  <div className="px-2 py-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                    我的自定义 AI ({myCustomAIs.length})
                  </div>
                  <div className="space-y-1">
                    {myCustomAIs.map((ai) => (
                      <button
                        key={ai._id}
                        type="button"
                        onClick={() => handleSwitchAI(ai)}
                        className={`w-full px-3 py-2.5 rounded-xl text-left flex items-center gap-3 transition ${
                          currentAI?._id === ai._id
                            ? 'bg-sky-50 dark:bg-sky-950/40 ring-1 ring-sky-200 dark:ring-sky-800'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <img
                          src={ai.avatar}
                          alt={ai.name}
                          className="w-9 h-9 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-xs text-slate-900 dark:text-white truncate">
                            {ai.name}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {ai.personality || ai.description || '自定义角色'}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">
                  官方精选 AI ({officialAIs.length})
                </div>
                <div className="space-y-1">
                  {officialAIs.map((ai) => (
                    <button
                      key={ai._id}
                      type="button"
                      onClick={() => handleSwitchAI(ai)}
                      className={`w-full px-3 py-2.5 rounded-xl text-left flex items-center gap-3 transition ${
                        currentAI?._id === ai._id
                          ? 'bg-sky-50 dark:bg-sky-950/40 ring-1 ring-sky-200 dark:ring-sky-800'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <img
                        src={ai.avatar}
                        alt={ai.name}
                        className="w-9 h-9 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-xs text-slate-900 dark:text-white truncate">
                          {ai.name}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {ai.personality || ai.description}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 消息列表 */}
      <div
        className="flex-1 overflow-y-auto overflow-x-hidden min-h-0 p-3 sm:p-4 space-y-4 custom-scrollbar"
        onClick={() => {
          if (showAISelector) setShowAISelector(false);
        }}
      >
        {messages.length === 0 ? (
          <div className="text-center text-slate-400 dark:text-slate-500 py-12">
            <div className="w-16 h-16 rounded-full bg-sky-500/10 border border-sky-500/20 flex items-center justify-center mx-auto mb-3 text-sky-500">
              <Drama className="w-8 h-8" />
            </div>
            <p className="text-base font-medium text-slate-700 dark:text-slate-300">
              开启与 {currentAI?.name || 'AI 搭档'} 的沉浸式对戏
            </p>
            <p className="text-xs text-slate-400 mt-1">
              所有对话记录自动同步云端，随时切换其他 AI 角色也不会丢失上下文
            </p>
          </div>
        ) : (
          messages.map((msg, index) => (
            <AIChatMessageItem
              key={index}
              msg={msg}
              myPersona={myPersona}
              currentAI={currentAI}
            />
          ))
        )}

        {loading && (
          <div className="flex justify-start">
            <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl rounded-tl-none px-4 py-3 shadow-sm flex items-center gap-2">
              <span className="text-xs text-sky-600 dark:text-sky-400 italic font-medium">
                {currentAI?.name || 'AI'} 正在构思戏份...
              </span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* 对戏快捷辅助栏 */}
      <div className="w-full max-w-full px-3 sm:px-4 py-2 bg-white/70 dark:bg-slate-900/80 border-t border-slate-200/60 dark:border-slate-800 flex flex-wrap items-center gap-1.5 text-xs shrink-0">
        <span className="text-slate-400 shrink-0 font-medium hidden sm:inline">对戏工具:</span>
        <button
          type="button"
          onClick={() => handleRoleplayAction('regenerate')}
          disabled={loading || cooldownTime > 0 || !currentAI}
          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap transition"
        >
          <RotateCw className="w-3.5 h-3.5 text-sky-500 shrink-0" />
          重生成
        </button>
        <button
          type="button"
          onClick={() => handleRoleplayAction('continue')}
          disabled={loading || cooldownTime > 0 || !currentAI}
          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap transition"
        >
          <Play className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
          继续描写
        </button>
        <button
          type="button"
          onClick={() => setActionInputModal({ open: true, type: 'action_insert' })}
          disabled={loading || cooldownTime > 0 || !currentAI}
          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap transition"
        >
          <Drama className="w-3.5 h-3.5 text-pink-500 shrink-0" />
          插入心理/动作
        </button>
        <button
          type="button"
          onClick={() => setActionInputModal({ open: true, type: 'change_scene' })}
          disabled={loading || cooldownTime > 0 || !currentAI}
          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap transition"
        >
          <Clapperboard className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          切换场景
        </button>
        <button
          type="button"
          onClick={() => setShowLyricsModal(true)}
          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 flex items-center gap-1 whitespace-nowrap transition"
        >
          <Music className="w-3.5 h-3.5 shrink-0" />
          引用歌词
        </button>
      </div>

      {/* 输入区 */}
      <div className="px-2.5 sm:px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl shrink-0 border-t border-slate-200/70 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleSend();
            }}
            placeholder={
              !currentAI
                ? '请先在右上角新建或选择一位 AI 角色...'
                : cooldownTime > 0
                ? `冷却中 (${cooldownTime}s)...`
                : `与 ${currentAI.name} 对戏（可用 *动作* 增加描写）...`
            }
            className="flex-1 min-w-0 min-h-[44px] rounded-2xl px-4 py-2.5 text-base sm:text-sm bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white border border-transparent focus:border-sky-500 focus:bg-white dark:focus:bg-slate-700 focus:outline-none transition"
            disabled={loading || cooldownTime > 0 || !currentAI}
            enterKeyHint="send"
          />
          <button
            type="button"
            onClick={() => void handleSend()}
            disabled={!inputValue.trim() || loading || cooldownTime > 0 || !currentAI}
            className={`px-4 sm:px-5 py-2.5 min-w-[44px] min-h-[44px] rounded-2xl text-sm font-medium transition flex items-center justify-center gap-1.5 shrink-0 ${
              inputValue.trim() && !loading && cooldownTime === 0 && currentAI
                ? 'bg-gradient-to-r from-sky-500 to-indigo-600 text-white shadow-md hover:opacity-95'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
            }`}
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">{cooldownTime > 0 ? `${cooldownTime}s` : '发送'}</span>
          </button>
        </div>
      </div>

      {/* 剧本/心理/场景 插入弹窗 */}
      {actionInputModal.open && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md"
          onClick={() => setActionInputModal({ open: false, type: null })}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-sky-100 dark:border-slate-700 rounded-3xl p-6 shadow-2xl space-y-4 text-slate-800 dark:text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold flex items-center gap-2">
              {actionInputModal.type === 'action_insert' ? '插入剧本 / 心理活动描写' : '切换剧情场景'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {actionInputModal.type === 'action_insert'
                ? '输入角色当下的内心独白或神情动作，引导 AI 自然接戏。'
                : '描述期望切换的新场景时间、地点与环境氛围。'}
            </p>
            <textarea
              value={actionPromptText}
              onChange={(e) => setActionPromptText(e.target.value)}
              placeholder={
                actionInputModal.type === 'action_insert'
                  ? '输入当前角色动作、神情或内心活动提示...'
                  : '描述新的场景时间、地点与环境氛围...'
              }
              className="w-full h-24 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 transition resize-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActionInputModal({ open: false, type: null })}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold hover:bg-slate-200 transition"
              >
                取消
              </button>
              <button
                type="button"
                onClick={submitActionPrompt}
                disabled={!actionPromptText.trim()}
                className="px-4 py-2 rounded-xl bg-sky-500 text-white text-xs font-bold hover:bg-sky-600 transition disabled:opacity-50"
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
            setInputValue(inputValue ? `${inputValue}\n${lyricText}` : lyricText);
          } else {
            setInputValue(lyricText);
            setTimeout(() => {
              void handleSend();
            }, 100);
          }
        }}
      />

      {showAISettings && (
        <AISettings
          aiPersona={aiModalMode === 'create' ? null : currentAI}
          mode={aiModalMode}
          onClose={() => setShowAISettings(false)}
        />
      )}

      {showMySettings && (
        <UserPersonaSettings
          myPersona={myPersona}
          onClose={() => setShowMySettings(false)}
          onUpdate={(updated) => setMyPersona(updated)}
        />
      )}
    </div>
  );
};

export default AIChatRoom;
