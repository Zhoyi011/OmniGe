// client/src/components/chat/TranslatableMessage.tsx
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { translateApi } from '../../services/translateApi';
import AudioPlayer from './AudioPlayer';
import MusicCard from './MusicCard';

interface TranslatableMessageProps {
  content: string;
  isOwn?: boolean;
  className?: string;
  // 语音消息相关属性
  isAudio?: boolean;
  audioUrl?: string;
  audioDuration?: number;
}

// 🎭 沉浸式对戏动作与心理活动高亮渲染
const renderRoleplayText = (text: string, isOwn: boolean) => {
  if (!text) return null;

  // 匹配 *动作* 或 【动作】 或 （心理活动）
  const parts = text.split(/(\*[^*]+\*|【[^】]+】|（[^）]+）)/g);
  
  if (parts.length <= 1) {
    return text;
  }

  return parts.map((part, index) => {
    if (!part) return null;

    const isStarAction = part.startsWith('*') && part.endsWith('*');
    const isBracketAction = part.startsWith('【') && part.endsWith('】');
    const isParenThought = part.startsWith('（') && part.endsWith('）');

    if (isStarAction || isBracketAction || isParenThought) {
      return (
        <span 
          key={index}
          className={`inline-block my-0.5 px-1.5 py-0.5 rounded text-xs font-normal italic tracking-wide transition-all ${
            isOwn 
              ? 'bg-purple-900/40 text-purple-200 border border-purple-400/30 shadow-sm' 
              : 'bg-purple-500/15 dark:bg-purple-900/40 text-purple-600 dark:text-purple-300 border border-purple-500/30'
          }`}
        >
          {part}
        </span>
      );
    }

    return <span key={index}>{part}</span>;
  });
};

const TranslatableMessage: React.FC<TranslatableMessageProps> = ({ 
  content, 
  isOwn = false,
  className = '',
  isAudio = false,
  audioUrl,
  audioDuration,
}) => {
  const [isTranslated, setIsTranslated] = useState(false);
  const [translatedContent, setTranslatedContent] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [targetLang, setTargetLang] = useState<string>('zh');

  const isMountedRef = useRef(true);

  // 1. 尝试解析音乐 JSON 消息
  const musicData = useMemo(() => {
    if (!content) return null;
    try {
      const parsed = JSON.parse(content);
      if (parsed && parsed.type === 'music') {
        return parsed;
      }
    } catch {
      return null;
    }
    return null;
  }, [content]);

  // 组件生命周期：内存泄露防护
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // 重置翻译状态（当 content 或 targetLang 变更时）
  useEffect(() => {
    setIsTranslated(false);
    setTranslatedContent('');
    setErrorMsg(null);
  }, [content, targetLang]);

  // 获取用户设置的翻译目标语言
  useEffect(() => {
    const savedLang = localStorage.getItem('translateTargetLang');
    if (savedLang) {
      setTargetLang(savedLang);
    }
  }, []);

  // 🎵 如果是音乐消息，直接返回卡片
  if (musicData) {
    return (
      <div className={className}>
        <MusicCard
          title={musicData.title}
          artist={musicData.artist}
          coverUrl={musicData.coverUrl}
          videoUrl={musicData.videoUrl}
          platform={musicData.platform || 'youtube'}
          isOwn={isOwn}
        />
      </div>
    );
  }

  // 🎙️ 如果是语音消息，直接渲染音频播放器
  if (isAudio && audioUrl && audioDuration) {
    return (
      <div className={className}>
        <AudioPlayer audioUrl={audioUrl} duration={audioDuration} isOwn={isOwn} />
      </div>
    );
  }

  const handleTranslate = async (e: React.MouseEvent) => {
    e.stopPropagation();

    if (isTranslated) {
      setIsTranslated(false);
      return;
    }

    if (translatedContent) {
      setIsTranslated(true);
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);

    try {
      const res = await translateApi.lang(content, targetLang);
      
      if (!isMountedRef.current) return;

      if (res && res.result && res.result !== content) {
        setTranslatedContent(res.result);
        setIsTranslated(true);
      } else if (res && res.result === content) {
        // 已经与原文相同
        setTranslatedContent(res.result);
        setIsTranslated(true);
      } else {
        setErrorMsg('未能获取翻译结果');
      }
    } catch (error) {
      console.error('翻译失败:', error);
      if (isMountedRef.current) {
        setErrorMsg('翻译请求失败');
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  };

  // 普通文本消息：判断是否需要显示翻译按钮
  const needsTranslation = () => {
    if (isOwn || !content || !content.trim()) return false;
    
    if (targetLang === 'zh' || targetLang === 'zh-CN' || targetLang === 'zh-TW') {
      const hasChinese = /[\u4e00-\u9fa5]/.test(content);
      if (hasChinese) {
        const hasJapaneseKana = /[\u3040-\u309F\u30A0-\u30FF]/.test(content);
        if (!hasJapaneseKana) return false;
      }
    }
    
    if (targetLang === 'en') {
      const isEnglish = /^[a-zA-Z0-9\s\.,!?;:'"()-]+$/.test(content);
      if (isEnglish) return false;
    }
    
    return true;
  };

  if (!needsTranslation()) {
    return <div className={className}>{renderRoleplayText(content, isOwn)}</div>;
  }

  return (
    <div className="relative group inline-block max-w-full">
      <div className={`transition-all duration-200 ${className}`}>
        {isTranslated && translatedContent ? (
          <div>
            <span>{renderRoleplayText(translatedContent, isOwn)}</span>
            <div className="text-[10px] text-blue-500/80 mt-1 flex items-center gap-1 select-none">
              <span className="px-1 py-0.5 rounded bg-blue-500/10 font-medium">已翻译</span>
              <span className="opacity-60 cursor-pointer hover:underline" onClick={handleTranslate}>
                (查看原文)
              </span>
            </div>
          </div>
        ) : (
          renderRoleplayText(content, isOwn)
        )}

        {errorMsg && (
          <div className="text-[10px] text-red-400 mt-1">{errorMsg}</div>
        )}
      </div>
      
      <button
        onClick={handleTranslate}
        disabled={isLoading}
        className={`absolute -top-2 -right-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200 p-1.5 rounded-full shadow-sm text-xs ${
          isOwn 
            ? 'bg-white/20 text-white hover:bg-white/30' 
            : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-blue-500 hover:text-white'
        }`}
        title={isTranslated ? '还原原文' : '智能翻译'}
      >
        {isLoading ? (
          <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
          </svg>
        ) : (
          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129" />
          </svg>
        )}
      </button>
    </div>
  );
};

export default TranslatableMessage;
