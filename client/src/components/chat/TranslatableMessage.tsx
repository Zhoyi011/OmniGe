// client/src/components/chat/TranslatableMessage.tsx
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { translateApi } from '../../services/translateApi';
import AudioPlayer from './AudioPlayer';
import MusicCard from './MusicCard';
import { Languages, Globe, Check, Loader2 } from 'lucide-react';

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

const LANG_OPTIONS = [
  { code: 'zh', name: '中文 (zh)' },
  { code: 'en', name: 'English (en)' },
  { code: 'ja', name: '日本語 (ja)' },
  { code: 'ko', name: '한국어 (ko)' },
];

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
  const [showLangPicker, setShowLangPicker] = useState(false);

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

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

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

  const handleTranslate = async (langCode?: string) => {
    const selectedLang = langCode || targetLang;

    if (isTranslated && (!langCode || langCode === targetLang)) {
      setIsTranslated(false);
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    setShowLangPicker(false);

    try {
      const res = await translateApi.lang(content, selectedLang);
      if (!isMountedRef.current) return;

      if (res && res.result) {
        setTranslatedContent(res.result);
        setIsTranslated(true);
        setTargetLang(selectedLang);
        localStorage.setItem('translateTargetLang', selectedLang);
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

  return (
    <div className="relative group inline-block max-w-full">
      <div className={`transition-all duration-200 ${className}`}>
        {isTranslated && translatedContent ? (
          <div>
            <span>{renderRoleplayText(translatedContent, isOwn)}</span>
            <div className="text-[10px] text-blue-500/90 dark:text-blue-300 mt-1 flex items-center gap-1.5 select-none font-medium">
              <span className="px-1.5 py-0.5 rounded bg-blue-500/15 dark:bg-blue-400/20 font-bold border border-blue-500/20">
                已翻译 ({targetLang.toUpperCase()})
              </span>
              <button 
                type="button"
                className="opacity-75 hover:opacity-100 hover:underline cursor-pointer" 
                onClick={() => setIsTranslated(false)}
              >
                (还原原文)
              </button>
            </div>
          </div>
        ) : (
          renderRoleplayText(content, isOwn)
        )}

        {errorMsg && (
          <div className="text-[10px] text-rose-400 mt-1 font-mono">{errorMsg}</div>
        )}
      </div>

      {/* 翻译触发按钮与语言切换点阵 */}
      <div className="absolute -top-3 -right-3 opacity-0 group-hover:opacity-100 transition-all duration-200 flex items-center gap-1 z-10">
        <button
          type="button"
          onClick={() => handleTranslate()}
          disabled={isLoading}
          className={`p-1.5 rounded-full shadow-md text-xs transition cursor-pointer ${
            isOwn 
              ? 'bg-white/20 text-white hover:bg-white/30 backdrop-blur-md' 
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-purple-600 hover:text-white border border-slate-200 dark:border-slate-700'
          }`}
          title={isTranslated ? '还原原文' : '智能翻译'}
        >
          {isLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Globe className="w-3.5 h-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setShowLangPicker(!showLangPicker)}
          className={`p-1.5 rounded-full shadow-md text-xs transition cursor-pointer ${
            isOwn 
              ? 'bg-white/20 text-white hover:bg-white/30' 
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
          }`}
          title="切换翻译语言"
        >
          <Languages className="w-3.5 h-3.5" />
        </button>

        {/* 语言选择下拉点阵 */}
        {showLangPicker && (
          <div className="absolute top-8 right-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-1.5 min-w-[120px] space-y-1 z-30 backdrop-blur-xl">
            {LANG_OPTIONS.map(opt => (
              <button
                key={opt.code}
                onClick={() => handleTranslate(opt.code)}
                className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-medium transition flex items-center justify-between cursor-pointer ${
                  targetLang === opt.code
                    ? 'bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 font-bold'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>{opt.name}</span>
                {targetLang === opt.code && <Check className="w-3 h-3 text-purple-600 dark:text-purple-400" />}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default TranslatableMessage;
