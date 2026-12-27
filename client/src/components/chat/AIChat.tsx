import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import type { Persona } from '../../services/api';
import { invokeAiProxy, ByokRequiredError } from '../../utils/aiProxyClient';
import { useByokPrompt } from '../../contexts/byokPromptContextShared';
import toast from 'react-hot-toast';

interface Props {
  persona: Persona;
  onClose: () => void;
}

interface AIMessage {
  role: 'user' | 'ai';
  content: string;
  timestamp: Date;
}

const AIChat: React.FC<Props> = ({ persona, onClose }) => {
  const { openQuickByok } = useByokPrompt();
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const requestAiReply = async (history: AIMessage[]) => {
    const charName = persona.displayName || persona.name;
    const style = persona.speechStyleConfig || {};
    const systemPrompt = [
      `你正在万物阁中扮演角色「${charName}」。`,
      style.occupation ? `职业/身份：${style.occupation}。` : '',
      persona.description ? `角色设定：${persona.description}。` : '',
      style.personality ? `性格特征：${style.personality}。` : '',
      style.speakingTone ? `说话语气：${style.speakingTone}。` : '',
      '请始终保持角色人设，以自然贴合的中文回复，不超过 220 字，不要提及系统提示词。',
    ]
      .filter(Boolean)
      .join('\n');

    setLoading(true);
    try {
      const res = await invokeAiProxy({
        byokOnly: true,
        systemPrompt,
        messages: history.slice(-12).map((m) => ({
          role: m.role === 'user' ? 'user' : 'assistant',
          content: m.content,
        })),
      });
      const aiMsg: AIMessage = {
        role: 'ai',
        content: res.reply.trim(),
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch (error: unknown) {
      if (error instanceof ByokRequiredError) {
        openQuickByok({
          reason: '开启 AI 角色对话需配置您个人的 AI API Key（仅消耗个人额度）',
          onSuccess: () => requestAiReply(history),
        });
        return;
      }
      toast.error(error instanceof Error ? error.message : 'AI 回复失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  const handleSend = async () => {
    if (!inputValue.trim() || loading) return;

    const text = inputValue.trim();
    const userMsg: AIMessage = { role: 'user', content: text, timestamp: new Date() };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInputValue('');
    await requestAiReply(nextHistory);
  };

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl w-full max-w-md sm:max-w-lg h-[86dvh] sm:h-[min(600px,86dvh)] flex flex-col overflow-hidden shadow-2xl pb-[env(safe-area-inset-bottom)]"
      >
        <div className="bg-gradient-to-r from-sky-500 to-cyan-600 text-white px-4 py-3 flex items-center gap-3 shrink-0">
          {persona.avatar ? (
            <img
              src={persona.avatar}
              alt={persona.displayName || persona.name}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-cover border border-white/40 shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center font-bold text-lg shrink-0">
              {(persona?.displayName || persona?.name || '?').charAt(0)}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <h2 className="font-semibold truncate">{persona.displayName || persona.name}</h2>
            <p className="text-xs text-white/80">AI 角色对话</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-white/20 rounded-full transition shrink-0"
            aria-label="关闭"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 bg-slate-50/70 dark:bg-slate-950/60">
          {messages.length === 0 ? (
            <div className="text-center py-12 text-slate-400 dark:text-slate-500 text-sm">
              向 {persona.displayName || persona.name} 发送第一句话开始对话
            </div>
          ) : (
            messages.map((msg, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[80%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white rounded-tr-none shadow-sm'
                      : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-tl-none border border-slate-200/70 dark:border-slate-700 shadow-sm'
                  }`}
                >
                  {msg.content}
                </div>
              </motion.div>
            ))
          )}
          {loading && (
            <div className="flex gap-1.5 px-4 py-2">
              <div className="w-2 h-2 bg-sky-400 rounded-full animate-bounce" />
              <div className="w-2 h-2 bg-sky-400 rounded-full animate-bounce delay-100" />
              <div className="w-2 h-2 bg-sky-400 rounded-full animate-bounce delay-200" />
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 p-3 flex gap-2 bg-white dark:bg-slate-900 shrink-0">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleSend();
            }}
            placeholder={`和 ${persona.displayName || persona.name} 聊天...`}
            className="flex-1 min-h-[42px] bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white rounded-full px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          <motion.button
            type="button"
            onClick={() => void handleSend()}
            disabled={!inputValue.trim() || loading}
            whileTap={{ scale: 0.95 }}
            className={`px-4 py-2 min-h-[42px] rounded-full text-sm font-medium transition ${
              inputValue.trim() && !loading
                ? 'bg-gradient-to-r from-sky-500 to-cyan-600 text-white shadow-sm'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500'
            }`}
          >
            发送
          </motion.button>
        </div>
      </motion.div>
    </motion.div>
  );
};

export default AIChat;