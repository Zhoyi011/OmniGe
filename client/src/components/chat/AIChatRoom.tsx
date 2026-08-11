import React, { useRef, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { type AIPersona } from '../../types/ai';
import { useAIChat } from '../../contexts/AIChatContext';
import AISettings from './AISettings';
import UserPersonaSettings from './UserPersonaSettings';
import TranslatableMessage from './TranslatableMessage';
import { LyricsSearchModal } from '../lyrics/LyricsSearchModal';
import { RotateCw, Play, Drama, Clapperboard, Music, Send } from 'lucide-react';
import toast from 'react-hot-toast';

interface Props {
  onClose?: () => void;  // 手机端返回用
}

const AIChatRoom: React.FC<Props> = ({ onClose }) => {
  const {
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
    setCurrentAI,
    setMyPersona,
    setShowAISelector,
    setShowAISettings,
    setShowMySettings,
    handleSwitchAI,
    loadData,
    handleSend,
    handleRoleplayAction,
    handleClearHistory
  } = useAIChat();

  const [showLyricsModal, setShowLyricsModal] = useState(false);
  const [actionInputModal, setActionInputModal] = useState<{ open: boolean; type: 'action_insert' | 'change_scene' | null }>({
    open: false,
    type: null
  });
  const [actionPromptText, setActionPromptText] = useState('');

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // 初始化加载数据
  useEffect(() => {
    loadData();
  }, [loadData]);

  // 滚动至最新消息
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const getReplyStyleLabel = (style: string) => {
    switch (style) {
      case 'short': return '简短';
      case 'medium': return '适中';
      case 'detailed': return '详细';
      default: return '适中';
    }
  };

  const submitActionPrompt = () => {
    if (!actionPromptText.trim() || !actionInputModal.type) return;
    handleRoleplayAction(actionInputModal.type, actionPromptText.trim());
    setActionPromptText('');
    setActionInputModal({ open: false, type: null });
  };

  return (
    <div className="h-full flex flex-col bg-gradient-to-br from-purple-50 via-slate-50 to-pink-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      {/* 头部 */}
      <div className="bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border-b border-gray-100 dark:border-slate-800 px-4 py-3 flex items-center gap-3 flex-shrink-0 shadow-sm z-10">
        {onClose && (
          <button onClick={onClose} className="p-1.5 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-full transition">
            <svg className="w-5 h-5 text-gray-600 dark:text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
        )}
        
        {/* AI 头像和名称 */}
        <div className="relative">
          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-purple-500 to-indigo-600 flex items-center justify-center text-white font-bold shadow-md">
            {currentAI?.name?.charAt(0) || 'A'}
          </div>
          <div className="absolute -bottom-1 -right-1 w-3 h-3 bg-emerald-500 rounded-full border-2 border-white dark:border-slate-900"></div>
        </div>
        
        <div className="flex-1 min-w-0 cursor-pointer" onClick={() => setShowAISelector(!showAISelector)}>
          <div className="flex items-center gap-2">
            <h2 className="font-semibold text-gray-800 dark:text-slate-100 truncate">
              {currentAI?.name || 'AI 角色'}
            </h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-purple-500/10 text-purple-600 dark:text-purple-300 border border-purple-500/20">
              沉浸对戏中
            </span>
          </div>
          <p className="text-xs text-gray-500 dark:text-slate-400 truncate">
            {getReplyStyleLabel(currentAI?.replyStyle || 'short')} · {currentAI?.personality?.substring(0, 25) || '沉浸式角色扮演'}
          </p>
        </div>

        {/* 设置按钮组 */}
        <div className="flex items-center gap-1">
          <button
            onClick={() => setShowLyricsModal(true)}
            className="p-2 hover:bg-purple-50 dark:hover:bg-purple-950/40 text-purple-600 dark:text-purple-400 rounded-full transition"
            title="🎵 搜歌词与对戏引用"
          >
            <Music className="w-5 h-5" />
          </button>
          <button
            onClick={handleClearHistory}
            className="p-2 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-full transition"
            title="清空对戏记录"
          >
            <svg className="w-5 h-5 text-gray-600 dark:text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </button>
          <button
            onClick={() => setShowMySettings(true)}
            className="p-2 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-full transition"
            title="我的角色人设"
          >
            <svg className="w-5 h-5 text-gray-600 dark:text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
          </button>
          <button
            onClick={() => setShowAISettings(true)}
            className="p-2 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-full transition"
            title="AI 人设与设定"
          >
            <svg className="w-5 h-5 text-gray-600 dark:text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </button>
        </div>
      </div>

      {/* AI 选择器下拉 */}
      <AnimatePresence>
        {showAISelector && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="absolute top-16 left-4 right-4 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-gray-100 dark:border-slate-800 z-50 max-h-64 overflow-y-auto"
          >
            {aiList.map(ai => (
              <button
                key={ai._id}
                onClick={() => handleSwitchAI(ai)}
                className={`w-full px-4 py-3 text-left flex items-center gap-3 hover:bg-gray-50 dark:hover:bg-slate-800 transition ${
                  currentAI?._id === ai._id ? 'bg-purple-50 dark:bg-purple-950/40' : ''
                }`}
              >
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-purple-400 to-pink-500 flex items-center justify-center text-white text-xs font-bold">
                  {ai?.name?.charAt(0) || 'A'}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-gray-800 dark:text-slate-100">{ai.name}</span>
                    {ai.isDefault && <span className="text-[10px] bg-gray-200 dark:bg-slate-800 px-1.5 py-0.5 rounded-full">默认</span>}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-slate-400 truncate">{ai.personality || ai.description?.substring(0, 30)}</p>
                </div>
                {currentAI?._id === ai._id && (
                  <svg className="w-4 h-4 text-purple-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                )}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 消息列表 */}
      <div className="flex-1 overflow-y-auto min-h-0 p-4 space-y-4 custom-scrollbar">
        {messages.length === 0 ? (
          <div className="text-center text-gray-400 dark:text-slate-500 py-12">
            <div className="w-16 h-16 rounded-full bg-purple-500/10 border border-purple-500/20 flex items-center justify-center mx-auto mb-3 text-purple-400">
              <Drama className="w-8 h-8 animate-pulse" />
            </div>
            <p className="text-base font-medium text-gray-700 dark:text-slate-300">开启与 {currentAI?.name} 的沉浸式对戏</p>
            <p className="text-xs text-gray-400 mt-1">支持 *动作描写*、【神态描写】与剧情互动辅助工具</p>
          </div>
        ) : (
          messages.map((msg, index) => (
            <motion.div
              key={index}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div className={`flex items-start gap-2 max-w-[85%] ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                <div className={`w-8 h-8 rounded-full flex-shrink-0 flex items-center justify-center text-white text-xs font-bold shadow ${
                  msg.role === 'user'
                    ? 'bg-gradient-to-r from-blue-500 to-indigo-600'
                    : 'bg-gradient-to-br from-purple-500 to-indigo-600'
                }`}>
                  {msg.role === 'user' ? (myPersona?.name?.charAt(0) || '我') : (currentAI?.name?.charAt(0) || 'A')}
                </div>
                <div className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-tr-none shadow-md'
                    : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-tl-none shadow border border-slate-100 dark:border-slate-800/80'
                }`}>
                  <TranslatableMessage
                    content={msg.content}
                    isOwn={msg.role === 'user'}
                  />
                  <div className={`text-[10px] mt-1.5 ${msg.role === 'user' ? 'text-blue-200' : 'text-slate-400'}`}>
                    {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              </div>
            </motion.div>
          ))
        )}
        {loading && (
          <div className="flex justify-start">
            <div className="bg-white dark:bg-slate-900 border border-slate-800 rounded-2xl rounded-tl-none px-4 py-3 shadow-sm flex items-center gap-2">
              <span className="text-xs text-purple-400 italic font-medium">{currentAI?.name || 'AI'} 思考描写中...</span>
              <div className="flex gap-1">
                <div className="w-1.5 h-1.5 bg-purple-400 rounded-full animate-bounce" />
                <div className="w-1.5 h-1.5 bg-purple-400 rounded-full animate-bounce delay-100" />
                <div className="w-1.5 h-1.5 bg-purple-400 rounded-full animate-bounce delay-200" />
              </div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* 🎭 对戏专属快捷辅助工具栏 */}
      <div className="px-4 py-2 bg-slate-100/80 dark:bg-slate-900/80 border-t border-slate-200/50 dark:border-slate-800 flex items-center gap-2 overflow-x-auto scrollbar-none text-xs">
        <span className="text-slate-400 shrink-0 font-medium">🎭 对戏工具:</span>
        <button
          onClick={() => handleRoleplayAction('regenerate')}
          disabled={loading || cooldownTime > 0}
          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-purple-950/40 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/60 flex items-center gap-1 shrink-0 transition"
        >
          <RotateCw className="w-3.5 h-3.5 text-purple-400" />
          重生成
        </button>
        <button
          onClick={() => handleRoleplayAction('continue')}
          disabled={loading || cooldownTime > 0}
          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-purple-950/40 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/60 flex items-center gap-1 shrink-0 transition"
        >
          <Play className="w-3.5 h-3.5 text-indigo-400" />
          继续描写
        </button>
        <button
          onClick={() => setActionInputModal({ open: true, type: 'action_insert' })}
          disabled={loading || cooldownTime > 0}
          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-purple-950/40 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/60 flex items-center gap-1 shrink-0 transition"
        >
          <Drama className="w-3.5 h-3.5 text-pink-400" />
          插入剧本/心理
        </button>
        <button
          onClick={() => setActionInputModal({ open: true, type: 'change_scene' })}
          disabled={loading || cooldownTime > 0}
          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-purple-950/40 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/60 flex items-center gap-1 shrink-0 transition"
        >
          <Clapperboard className="w-3.5 h-3.5 text-amber-400" />
          切换场景
        </button>
        <button
          onClick={() => setShowLyricsModal(true)}
          className="px-2.5 py-1 rounded-lg bg-purple-600/10 hover:bg-purple-600/20 text-purple-600 dark:text-purple-300 border border-purple-500/30 flex items-center gap-1 shrink-0 transition"
        >
          <Music className="w-3.5 h-3.5 text-purple-400" />
          🎵 搜歌词
        </button>
      </div>

      {/* 输入框 */}
      <div className="p-4 bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl flex-shrink-0 border-t border-slate-200/50 dark:border-slate-800">
        <div className="flex items-end gap-2">
          <div className="flex-1 min-w-0">
            <input
              ref={input => input?.focus()}
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleSend(); }}
              placeholder={cooldownTime > 0 ? `防超频冷却中 (${cooldownTime}s)...` : `与 ${currentAI?.name || 'AI'} 对戏 (用 *动作* 增加细节)...`}
              className="w-full rounded-2xl px-4 py-2.5 text-sm bg-gray-100 dark:bg-slate-800 border border-transparent focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-400 transition"
              disabled={loading || cooldownTime > 0}
            />
          </div>
          <button
            onClick={handleSend}
            disabled={!inputValue.trim() || loading || cooldownTime > 0}
            className={`px-5 py-2.5 rounded-2xl text-sm font-medium transition flex items-center gap-1.5 ${
              inputValue.trim() && !loading && cooldownTime === 0
                ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-md hover:shadow-lg'
                : 'bg-gray-200 dark:bg-slate-800 text-gray-400 dark:text-slate-500 cursor-not-allowed'
            }`}
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">
              {cooldownTime > 0 ? `${cooldownTime}s` : '发送'}
            </span>
          </button>
        </div>
      </div>

      {/* 剧本/心理/场景 插入弹窗 */}
      {actionInputModal.open && (
        <div 
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md"
          onClick={() => setActionInputModal({ open: false, type: null })}
        >
          <div 
            className="w-full max-w-md bg-white/90 backdrop-blur-2xl border border-sky-100 rounded-3xl p-6 shadow-2xl shadow-sky-900/10 space-y-4 text-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              {actionInputModal.type === 'action_insert' ? '🎭 插入剧本 / 心理活动描写' : '🎬 切换剧情场景'}
            </h3>
            <p className="text-xs text-slate-500">
              {actionInputModal.type === 'action_insert'
                ? '输入角色当下的内心独白或神情动作，引导 AI 产生特定情绪反应。'
                : '描述新的场景环境（例如：深夜雨后的咖啡馆、静谧的露台）。'}
            </p>
            <textarea
              value={actionPromptText}
              onChange={(e) => setActionPromptText(e.target.value)}
              placeholder={actionInputModal.type === 'action_insert' ? '例如：心里感到一阵莫名的酸楚，表面却强装镇定...' : '例如：海边黄昏，夕阳将沙滩染成金色...'}
              className="w-full h-24 p-3 rounded-2xl bg-slate-50 border border-slate-200 text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 transition resize-none placeholder-slate-400"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setActionInputModal({ open: false, type: null })}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold hover:bg-slate-200 transition cursor-pointer"
              >
                取消
              </button>
              <button
                onClick={submitActionPrompt}
                disabled={!actionPromptText.trim()}
                className="px-4 py-2 rounded-xl bg-sky-500 text-white text-xs font-bold hover:bg-sky-600 transition disabled:opacity-50 cursor-pointer shadow-md shadow-sky-500/20"
              >
                确定提交
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🎵 歌词库与对戏引用弹窗 */}
      <LyricsSearchModal
        isOpen={showLyricsModal}
        onClose={() => setShowLyricsModal(false)}
        onSelectLyric={(lyricText, mode) => {
          if (mode === 'quote') {
            setInputValue(prev => prev ? `${prev}\n${lyricText}` : lyricText);
          } else {
            setInputValue(lyricText);
            setTimeout(() => {
              handleSend();
            }, 100);
          }
        }}
      />

      {/* 设置弹窗 */}
      {showAISettings && (
        <AISettings
          aiPersona={currentAI}
          onClose={() => setShowAISettings(false)}
          onUpdate={(updated: AIPersona) => {
            setCurrentAI(updated);
            loadData(); // 刷新列表
          }}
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
