// client/src/components/chat/TranslatableMessage.tsx
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { translateApi } from '../../services/translateApi';
import { ByokRequiredError } from '../../utils/aiProxyClient';
import { useByokPrompt } from '../../contexts/ByokPromptContext';
import { useI18n } from '../../i18n/I18nContext';
import AudioPlayer from './AudioPlayer';
import MusicCard from './MusicCard';
import { Languages, Globe, Check, Loader2, RotateCcw } from 'lucide-react';
import toast from 'react-hot-toast';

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
  { code: 'zh-CN', name: '简体中文', badge: '简' },
  { code: 'zh-TW', name: '繁體中文', badge: '繁' },
  { code: 'en', name: 'English', badge: 'EN' },
  { code: 'ja', name: '日本語', badge: 'JA' },
  { code: 'ko', name: '한국어', badge: 'KO' },
];

function normalizeStoredTargetLang(saved: string | null): string {
  if (!saved) return 'zh-CN';
  if (saved === 'zh') return 'zh-CN';
  return saved;
}

const TranslatableMessage: React.FC<TranslatableMessageProps> = ({
  content,
  isOwn = false,
  className = '',
  isAudio = false,
  audioUrl,
  audioDuration,
}) => {
  const { t } = useI18n();
  const { openQuickByok } = useByokPrompt();

  const [isTranslated, setIsTranslated] = useState(false);
  const [translatedContent, setTranslatedContent] = useState('');
  const [translationEngine, setTranslationEngine] = useState<'opencc' | 'byok-ai' | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [targetLang, setTargetLang] = useState<string>(() =>
    normalizeStoredTargetLang(
      typeof window !== 'undefined' ? localStorage.getItem('translateTargetLang') : null
    )
  );
  const [showLangPicker, setShowLangPicker] = useState(false);

  const isMountedRef = useRef(true);
  const pickerRef = useRef<HTMLDivElement>(null);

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
    if (!showLangPicker) return;
    const handleOutside = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setShowLangPicker(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showLangPicker]);

  const handleTranslateRef = useRef<(langCode?: string) => Promise<void>>(async () => {});

  const handleTranslate = useCallback(
    async (langCode?: string) => {
      const selectedLang = normalizeStoredTargetLang(langCode || targetLang);

      if (isTranslated && (!langCode || selectedLang === targetLang)) {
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
          setTranslationEngine(res.engine);
          setIsTranslated(true);
          setTargetLang(selectedLang);
          localStorage.setItem('translateTargetLang', selectedLang);
        } else {
          setErrorMsg(t('translate.emptyResult', '未能获取翻译结果'));
        }
      } catch (error) {
        if (!isMountedRef.current) return;
        if (error instanceof ByokRequiredError) {
          openQuickByok({
            reason: t(
              'translate.byokReason',
              '跨语种智能翻译（英/日/韩等）需要绑定您自己的个人 AI 密钥，简繁中文转换无需密钥。'
            ),
            onSuccess: () => {
              void handleTranslateRef.current(selectedLang);
            },
          });
          return;
        }
        const message =
          error instanceof Error && error.message
            ? error.message
            : t('translate.failed', '翻译请求失败');
        setErrorMsg(message);
        toast.error(message);
      } finally {
        if (isMountedRef.current) {
          setIsLoading(false);
        }
      }
    },
    [content, isTranslated, openQuickByok, t, targetLang]
  );

  useEffect(() => {
    handleTranslateRef.current = handleTranslate;
  }, [handleTranslate]);

  // 🎵 如果是音乐消息，直接返回紧凑卡片
  if (musicData) {
    return (
      <div className={className}>
        <MusicCard
          id={musicData.id}
          title={musicData.title}
          artist={musicData.artist}
          channelName={musicData.channelName}
          publishDate={musicData.publishDate}
          coverUrl={musicData.coverUrl || ''}
          videoUrl={musicData.videoUrl}
          platform={musicData.platform || 'youtube'}
          duration={musicData.duration}
          durationSeconds={musicData.durationSeconds}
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

  const activeLangMeta =
    LANG_OPTIONS.find((opt) => opt.code === targetLang) || LANG_OPTIONS[0];

  return (
    <div className="relative group inline-block max-w-full" ref={pickerRef}>
      <div className={`transition-all duration-200 ${className}`}>
        {isTranslated && translatedContent ? (
          <div>
            <span>{renderRoleplayText(translatedContent, isOwn)}</span>
            <div className="text-[10px] text-sky-600 dark:text-sky-300 mt-1.5 flex flex-wrap items-center gap-1.5 select-none font-medium">
              <button
                type="button"
                onClick={() => setShowLangPicker((v) => !v)}
                className={`px-1.5 py-0.5 rounded font-bold border transition cursor-pointer ${
                  isOwn
                    ? 'bg-white/20 text-white border-white/30 hover:bg-white/30'
                    : 'bg-sky-500/15 dark:bg-sky-400/20 text-sky-700 dark:text-sky-300 border-sky-500/25 hover:bg-sky-500/25'
                }`}
                title={t('translate.switchLang', '切换翻译语言')}
              >
                {translationEngine === 'opencc'
                  ? `${t('translate.convertedLabel', '已转换')} (${activeLangMeta.badge})`
                  : `${t('translate.translatedLabel', '已翻译')} (${activeLangMeta.badge})`}
              </button>
              <button
                type="button"
                className={`inline-flex items-center gap-0.5 opacity-80 hover:opacity-100 hover:underline cursor-pointer ${
                  isOwn ? 'text-white/90' : 'text-slate-600 dark:text-slate-300'
                }`}
                onClick={() => setIsTranslated(false)}
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>{t('translate.restore', '还原原文')}</span>
              </button>
            </div>
          </div>
        ) : (
          renderRoleplayText(content, isOwn)
        )}

        {errorMsg && (
          <div className="text-[10px] text-rose-400 mt-1 font-medium">{errorMsg}</div>
        )}
      </div>

      {/* 翻译触发按钮与语言切换浮标：桌面悬浮展示，聚焦/选择语言时常驻 */}
      <div
        className={`absolute -top-3 right-0 transition-all duration-200 flex items-center gap-1 z-20 ${
          showLangPicker || isLoading
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
        }`}
      >
        <button
          type="button"
          onClick={() => handleTranslate()}
          disabled={isLoading}
          className={`p-1.5 rounded-full shadow-md text-xs transition cursor-pointer ${
            isOwn
              ? 'bg-slate-900/65 text-white hover:bg-slate-900/85 backdrop-blur-md border border-white/25'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-sky-500 hover:text-white border border-slate-200 dark:border-slate-700'
          }`}
          title={
            isTranslated
              ? t('translate.restore', '还原原文')
              : `${t('translate.action', '智能翻译')} → ${activeLangMeta.name}`
          }
        >
          {isLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Globe className="w-3.5 h-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setShowLangPicker((v) => !v)}
          className={`p-1.5 rounded-full shadow-md text-xs transition cursor-pointer ${
            isOwn
              ? 'bg-slate-900/65 text-white hover:bg-slate-900/85 backdrop-blur-md border border-white/25'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
          }`}
          title={t('translate.switchLang', '切换翻译语言')}
        >
          <Languages className="w-3.5 h-3.5" />
        </button>

        {/* 语言选择下拉浮层 */}
        {showLangPicker && (
          <div className="absolute top-8 right-0 bg-white/95 dark:bg-slate-900/95 border border-sky-100 dark:border-slate-800 rounded-2xl shadow-xl p-1.5 min-w-[146px] max-w-[calc(100vw-2rem)] space-y-1 z-30 backdrop-blur-xl">
            {LANG_OPTIONS.map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => handleTranslate(opt.code)}
                className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-medium transition flex items-center justify-between cursor-pointer ${
                  targetLang === opt.code
                    ? 'bg-sky-50 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 font-bold'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>{opt.name}</span>
                {targetLang === opt.code && (
                  <Check className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default TranslatableMessage;
