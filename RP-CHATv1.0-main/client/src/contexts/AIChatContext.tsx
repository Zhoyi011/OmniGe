// client/src/contexts/AIChatContext.tsx

import React, { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { type AIPersona, type UserPersonaForAI, type AIMessage } from '../types/ai';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

interface AIChatContextType {
  currentAI: AIPersona | null;
  messages: AIMessage[];
  inputValue: string;
  loading: boolean;
  myPersona: UserPersonaForAI | null;
  showAISettings: boolean;
  showMySettings: boolean;
  aiList: AIPersona[];
  showAISelector: boolean;
  cooldownTime: number;
  setInputValue: (val: string) => void;
  setMessages: (messages: AIMessage[]) => void;
  setCurrentAI: (ai: AIPersona | null) => void;
  setMyPersona: (myP: UserPersonaForAI | null) => void;
  setShowAISelector: (show: boolean) => void;
  setShowAISettings: (show: boolean) => void;
  setShowMySettings: (show: boolean) => void;
  setCooldownTime: (time: number) => void;
  handleSwitchAI: (ai: AIPersona) => Promise<void>;
  loadData: () => Promise<void>;
  handleSend: () => Promise<void>;
  handleRoleplayAction: (actionType: 'regenerate' | 'continue' | 'action_insert' | 'change_scene', payloadText?: string) => Promise<void>;
  handleClearHistory: () => void;
}

const AIChatContext = createContext<AIChatContextType | undefined>(undefined);

export const useAIChat = () => {
  const context = useContext(AIChatContext);
  if (!context) {
    throw new Error('useAIChat must be used within an AIChatProvider');
  }
  return context;
};

interface AIChatProviderProps {
  children: ReactNode;
}

export const AIChatProvider: React.FC<AIChatProviderProps> = ({ children }) => {
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [loading, setLoading] = useState(false);
  const [currentAI, setCurrentAI] = useState<AIPersona | null>(null);
  const [myPersona, setMyPersona] = useState<UserPersonaForAI | null>(null);
  const [showAISettings, setShowAISettings] = useState(false);
  const [showMySettings, setShowMySettings] = useState(false);
  const [aiList, setAiList] = useState<AIPersona[]>([]);
  const [showAISelector, setShowAISelector] = useState(false);
  const [cooldownTime, setCooldownTime] = useState<number>(0);

  // 冷却倒计时机制
  useEffect(() => {
    if (cooldownTime <= 0) return;
    const timer = setInterval(() => {
      setCooldownTime(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownTime]);

  // 动态加载剧情开场白（角色扮演上下文问候）
  const loadInitialGreeting = async (ai: AIPersona, userP: UserPersonaForAI | null) => {
    setLoading(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/ai/init-chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          aiPersonaId: ai._id,
          userPersona: userP
        })
      });
      const data = await res.json();
      const initMsg: AIMessage = {
        role: 'ai',
        content: data.reply || `*微笑着看着你* 你好！我是 ${ai.name}。`,
        timestamp: new Date()
      };
      setMessages([initMsg]);
      localStorage.setItem(`ai_chat_${ai._id}`, JSON.stringify([initMsg]));
    } catch (e) {
      console.error('加载开场白失败:', e);
      const fallbackMsg: AIMessage = {
        role: 'ai',
        content: `*微笑着看着你* 你好！我是 ${ai.name}。`,
        timestamp: new Date()
      };
      setMessages([fallbackMsg]);
    } finally {
      setLoading(false);
    }
  };

  // 全局加载 AI 数据与用户扮演角色
  const loadData = useCallback(async () => {
    const token = localStorage.getItem('token');
    if (!token) return;
    try {
      // 1. 加载所有 AI 列表
      const listRes = await fetch(`${API_BASE}/ai-persona/list`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const list = await listRes.json();
      setAiList(list);

      // 2. 加载用户自己的 AI 聊天身份（用户扮演角色）
      const myRes = await fetch(`${API_BASE}/ai-persona/my-persona`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const myData = await myRes.json();
      setMyPersona(myData);

      // 3. 加载当前活跃/默认 AI
      const defaultRes = await fetch(`${API_BASE}/ai-persona/default`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const defaultAI = await defaultRes.json();
      
      // 如果没有选中的 AI，或者选中的 AI 不在列表中，默认使用默认 AI
      setCurrentAI((prev) => {
        const activeAI = prev || defaultAI;
        // 加载对应对话记录
        const savedMessages = localStorage.getItem(`ai_chat_${activeAI._id}`);
        if (savedMessages) {
          setMessages(JSON.parse(savedMessages));
        } else {
          loadInitialGreeting(activeAI, myData);
        }
        return activeAI;
      });

    } catch (error) {
      console.error('全局加载 AI 数据失败:', error);
    }
  }, []);

  // 彻底清理旧对话上下文并彻底无缝切换角色
  const handleSwitchAI = async (ai: AIPersona) => {
    // 立即重置所有与旧 AI 相关的临时状态，确保页面无缝更新且不卡顿
    setLoading(true);
    setCurrentAI(ai);
    setShowAISelector(false);
    setInputValue(''); // 同步清理/重置输入框缓存

    // 彻底清理对话状态，然后再根据新角色的本地缓存加载或初始化
    setMessages([]);

    const savedMessages = localStorage.getItem(`ai_chat_${ai._id}`);
    if (savedMessages) {
      setMessages(JSON.parse(savedMessages));
      setLoading(false);
    } else {
      await loadInitialGreeting(ai, myPersona);
    }
  };

  // 保存消息到本地缓存
  const saveMessages = useCallback((aiId: string, newMessages: AIMessage[]) => {
    localStorage.setItem(`ai_chat_${aiId}`, JSON.stringify(newMessages));
  }, []);

  // 发送消息，并在界面上支持倒计时冷却状态
  const handleSend = async () => {
    if (!inputValue.trim() || loading || cooldownTime > 0 || !currentAI) return;

    const currentMsgText = inputValue;
    const userMsg: AIMessage = { role: 'user', content: currentMsgText, timestamp: new Date() };
    const newMessages = [...messages, userMsg];
    
    // 同步更新消息流并重置输入框
    setMessages(newMessages);
    saveMessages(currentAI._id, newMessages);
    setInputValue('');
    setLoading(true);

    try {
      const token = localStorage.getItem('token');
      const history = messages.slice(-10).map(m => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.content
      }));

      const res = await fetch(`${API_BASE}/ai/chat-with-persona`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          aiPersonaId: currentAI._id,
          message: currentMsgText,
          history,
          userPersona: myPersona
        })
      });

      const data = await res.json();
      
      const aiMsg: AIMessage = {
        role: 'ai',
        content: data.reply || `*${currentAI.name} 微微低下头，思索了片刻，并没有回答*`,
        timestamp: new Date()
      };
      
      const finalMessages = [...newMessages, aiMsg];
      setMessages(finalMessages);
      saveMessages(currentAI._id, finalMessages);
    } catch (error) {
      console.error('发送 AI 消息失败:', error);
      const errorMsg: AIMessage = {
        role: 'ai',
        content: `*网络似乎有些波动，${currentAI.name} 的声音在风中变得模糊不清... (请检查网络并稍后再试)*`,
        timestamp: new Date()
      };
      const finalMessages = [...newMessages, errorMsg];
      setMessages(finalMessages);
      saveMessages(currentAI._id, finalMessages);
    } finally {
      setLoading(false);
      setCooldownTime(8); // 请求发送成功或失败后，强制进入 8 秒的全局 Token 防超频冷却，并在界面上实时倒计时
    }
  };

  // 🎭 对戏专属辅助动作 (重生成、继续描述、剧本插入、场景切换)
  const handleRoleplayAction = async (actionType: 'regenerate' | 'continue' | 'action_insert' | 'change_scene', payloadText?: string) => {
    if (loading || cooldownTime > 0 || !currentAI) return;

    let targetMessage = payloadText || '';
    let updatedMessages = [...messages];

    if (actionType === 'regenerate') {
      // 移除上一条 AI 回复
      if (updatedMessages.length > 0 && updatedMessages[updatedMessages.length - 1].role === 'ai') {
        updatedMessages.pop();
      }
      // 找到最近的一条 user 消息
      const lastUserMsg = [...updatedMessages].reverse().find(m => m.role === 'user');
      targetMessage = lastUserMsg ? lastUserMsg.content : '继续';
    } else if (actionType === 'action_insert') {
      if (!targetMessage.trim()) return;
      const userMsg: AIMessage = { role: 'user', content: `【剧本动作】 ${targetMessage}`, timestamp: new Date() };
      updatedMessages.push(userMsg);
    } else if (actionType === 'change_scene') {
      if (!targetMessage.trim()) return;
      const userMsg: AIMessage = { role: 'user', content: `🎬 [场景切换提示] ${targetMessage}`, timestamp: new Date() };
      updatedMessages.push(userMsg);
    }

    setMessages(updatedMessages);
    saveMessages(currentAI._id, updatedMessages);
    setLoading(true);

    try {
      const token = localStorage.getItem('token');
      const history = updatedMessages.slice(-10).map(m => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.content
      }));

      const res = await fetch(`${API_BASE}/ai/chat-with-persona`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          aiPersonaId: currentAI._id,
          message: targetMessage,
          history,
          userPersona: myPersona,
          action: actionType
        })
      });

      const data = await res.json();
      
      const aiMsg: AIMessage = {
        role: 'ai',
        content: data.reply || `*${currentAI.name} 微微思考，未作反应*`,
        timestamp: new Date()
      };
      
      const finalMessages = [...updatedMessages, aiMsg];
      setMessages(finalMessages);
      saveMessages(currentAI._id, finalMessages);
    } catch (error) {
      console.error('对戏动作处理失败:', error);
    } finally {
      setLoading(false);
      setCooldownTime(5);
    }
  };

  // 清空聊天记录并清理对应的本地缓存
  const handleClearHistory = () => {
    if (!currentAI) return;
    if (confirm(`确定要清空与 ${currentAI.name} 的所有对话记录吗？`)) {
      setMessages([]);
      localStorage.removeItem(`ai_chat_${currentAI._id}`);
      // 重新生成一个开场白
      loadInitialGreeting(currentAI, myPersona);
    }
  };

  return (
    <AIChatContext.Provider
      value={{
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
        setMessages,
        setCurrentAI,
        setMyPersona,
        setShowAISelector,
        setShowAISettings,
        setShowMySettings,
        setCooldownTime,
        handleSwitchAI,
        loadData,
        handleSend,
        handleRoleplayAction,
        handleClearHistory
      }}
    >
      {children}
    </AIChatContext.Provider>
  );
};
