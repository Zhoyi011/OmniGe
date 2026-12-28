// client/src/components/chat/TranslatableMessage.tsx
import React, { useState, useEffect, useRef } from 'react';
import { useI18n } from '../../i18n/i18nContextShared';
import {
  LANG_OPTIONS,
  computeSafePopoverPlacement,
  useMessageTranslation,
  type PopoverPlacement,
  type TranslationController,
} from '../../hooks/useMessageTranslation';
import AudioPlayer from './AudioPlayer';
import MusicCard from './MusicCard';
import MentionText from './MentionText';
import type { MentionPersonaCandidate, MentionSegment } from '../../utils/mentionHelper';
import {
  Languages,
  Globe,
  Check,
  Loader2,
  RotateCcw,
  MoreHorizontal,
  CornerUpLeft,
} from 'lucide-react';

export interface TranslatableMessageProps {
  content: string;
  isOwn?: boolean;
  className?: string;
  isAudio?: boolean;
  audioUrl?: string;
  audioDuration?: number;
  controller?: TranslationController;
  mentions?: unknown[];
  mentionCandidates?: MentionPersonaCandidate[];
  onMentionClick?: (segment: Extract<MentionSegment, { type: 'mention' }>) => void;
  shouldSuppressMentionClick?: () => boolean;
}

interface MentionRenderOptions {
  mentions?: unknown[];
  mentionCandidates?: MentionPersonaCandidate[];
  onMentionClick?: (segment: Extract<MentionSegment, { type: 'mention' }>) => void;
  shouldSuppressMentionClick?: () => boolean;
}

// 🎭 沉浸式对戏动作、心理活动与清洁富文本渲染（消除 ** / ### 等原始 Markdown 噪点，同时支持 @提及 跳转与 AI/OC 上标）
const renderRoleplayText = (
  text: string,
  isOwn: boolean,
  mentionOpts?: MentionRenderOptions
) => {
  if (!text) return null;

  // 清除行首 Markdown 标题井号（保留角色编号如 #12），并将行内反引号转为干净文本
  const cleaned = text
    .replace(/(^|\n)\s{0,3}#{1,6}\s+/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1');

  const renderInline = (chunk: string) => {
    if (!chunk.includes('@')) return chunk;
    return (
      <MentionText
        text={chunk}
        isOwn={isOwn}
        mentions={mentionOpts?.mentions}
        mentionCandidates={mentionOpts?.mentionCandidates}
        onMentionClick={mentionOpts?.onMentionClick}
        shouldSuppressClick={mentionOpts?.shouldSuppressMentionClick}
      />
    );
  };

  // 匹配 **加粗**、*动作*、【动作】或（心理活动）
  const parts = cleaned.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|【[^】]+】|（[^）]+）)/g);

  if (parts.length <= 1) {
    return renderInline(cleaned);
  }

  return parts.map((part, index) => {
    if (!part) return null;

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={index} className="font-semibold">
          {renderInline(part.slice(2, -2))}
        </strong>
      );
    }

    const isStarAction = part.startsWith('*') && part.endsWith('*') && part.length > 2;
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
          {renderInline(part)}
        </span>
      );
    }

    return <span key={index}>{renderInline(part)}</span>;
  });
};

export interface BubbleOuterActionsProps {
  isOwn: boolean;
  translation?: TranslationController;
  onReply?: () => void;
  extraActions?: React.ReactNode;
  className?: string;
}

export const BubbleOuterActions: React.FC<BubbleOuterActionsProps> = ({
  isOwn,
  translation,
  onReply,
  extraActions,
  className = '',
}) => {
  const { t } = useI18n();
  const slotRef = useRef<HTMLDivElement | null>(null);
  const [isTouchBarOpen, setIsTouchBarOpen] = useState(false);
  const [touchPlacement, setTouchPlacement] = useState<PopoverPlacement>({
    vertical: 'top',
    horizontal: isOwn ? 'right' : 'left',
  });

  const canTranslate = Boolean(translation?.isTranslatable);
  const hasAnyAction = canTranslate || Boolean(onReply) || Boolean(extraActions);

  useEffect(() => {
    if (!isTouchBarOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (slotRef.current && !slotRef.current.contains(e.target as Node)) {
        setIsTouchBarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [isTouchBarOpen]);

  if (!hasAnyAction) return null;

  const isLoading = Boolean(translation?.isLoading);
  const isTranslated = Boolean(translation?.isTranslated);
  const showLangPicker = Boolean(translation?.showLangPicker);
  const activeLangName = translation?.activeLangMeta.name || '简体中文';

  const translateBtnTitle = isTranslated
    ? t('translate.restore', '还原原文')
    : `${t('translate.action', '智能翻译')} → ${activeLangName}`;

  const desktopBtnClass =
    'w-7 h-7 rounded-full flex items-center justify-center shadow-sm bg-white/95 dark:bg-slate-800/95 text-slate-600 dark:text-slate-200 hover:bg-sky-500 hover:text-white border border-slate-200/80 dark:border-slate-700 transition cursor-pointer disabled:opacity-60';

  const touchBtnClass =
    'w-8 h-8 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-100 hover:bg-sky-500 hover:text-white active:scale-95 transition cursor-pointer disabled:opacity-60';

  const handleToggleTouchBar = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (showLangPicker && translation) {
      translation.setShowLangPicker(false);
    }
    setIsTouchBarOpen((prev) => {
      const next = !prev;
      if (next) {
        setTouchPlacement(computeSafePopoverPlacement(slotRef.current, isOwn, 168, 120));
      }
      return next;
    });
  };

  const handleTriggerTranslate = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsTouchBarOpen(false);
    void translation?.handleTranslate();
  };

  const handleTriggerLangPicker = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsTouchBarOpen(false);
    translation?.toggleLangPicker(slotRef.current);
  };

  const handleTriggerReply = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsTouchBarOpen(false);
    onReply?.();
  };

  const renderActionButtons = (btnClass: string, includeReplyStyle: 'pill' | 'circle') => (
    <>
      {canTranslate && (
        <button
          type="button"
          onClick={handleTriggerTranslate}
          disabled={isLoading}
          className={`${btnClass} ${
            isTranslated ? '!bg-sky-500 !text-white !border-sky-500' : ''
          }`}
          title={translateBtnTitle}
          aria-label={translateBtnTitle}
        >
          {isLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : isTranslated ? (
            <RotateCcw className="w-3.5 h-3.5" />
          ) : (
            <Globe className="w-3.5 h-3.5" />
          )}
        </button>
      )}

      {canTranslate && (
        <button
          type="button"
          onClick={handleTriggerLangPicker}
          className={`${btnClass} ${
            showLangPicker ? '!bg-sky-500 !text-white !border-sky-500' : ''
          }`}
          title={t('translate.switchLang', '切换翻译语言')}
          aria-label={t('translate.switchLang', '切换翻译语言')}
        >
          <Languages className="w-3.5 h-3.5" />
        </button>
      )}

      {onReply && (
        <button
          type="button"
          onClick={handleTriggerReply}
          className={
            includeReplyStyle === 'circle'
              ? 'w-7 h-7 rounded-full flex items-center justify-center shadow-sm bg-blue-500 text-white hover:bg-blue-600 transition cursor-pointer'
              : btnClass
          }
          title={t('chat.reply', '回复')}
          aria-label={t('chat.reply', '回复')}
        >
          <CornerUpLeft className="w-3.5 h-3.5" />
        </button>
      )}

      {extraActions}
    </>
  );

  const pickerPlacement = translation?.pickerPlacement || {
    vertical: 'top',
    horizontal: isOwn ? 'right' : 'left',
  };

  return (
    <div
      ref={slotRef}
      data-translate-control="true"
      className={`relative shrink-0 self-start mt-1 [@media(hover:hover)_and_(pointer:fine)]:sm:self-center [@media(hover:hover)_and_(pointer:fine)]:sm:mt-0 [@media(hover:hover)_and_(pointer:fine)]:sm:w-0 ${className}`}
    >
      {/* 桌面端（支持 hover 且宽度 >= sm）：紧贴气泡外侧边缘悬浮展开，绝不覆盖气泡正文 */}
      <div
        className={`hidden [@media(hover:hover)_and_(pointer:fine)]:sm:flex items-center gap-1 absolute top-1/2 -translate-y-1/2 z-20 transition-all duration-150 ${
          isOwn ? 'right-0 pr-1.5 flex-row-reverse' : 'left-0 pl-1.5 flex-row'
        } ${
          showLangPicker || isLoading
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none group-hover/bubble:opacity-100 group-hover/bubble:pointer-events-auto group-focus-within/bubble:opacity-100 group-focus-within/bubble:pointer-events-auto'
        }`}
      >
        {renderActionButtons(desktopBtnClass, 'circle')}
      </div>

      {/* 手机/平板触控端及窄屏：气泡外侧常驻轻量化操作位按钮，点击在气泡外侧/上方唤起操作栏 */}
      <div className="flex [@media(hover:hover)_and_(pointer:fine)]:sm:hidden items-center">
        <button
          type="button"
          onClick={handleToggleTouchBar}
          className={`w-7 h-7 rounded-full flex items-center justify-center border transition shadow-xs cursor-pointer ${
            isTouchBarOpen || showLangPicker || isLoading
              ? 'bg-sky-500 text-white border-sky-500 shadow-sm'
              : 'bg-white/75 dark:bg-slate-800/75 text-slate-400 dark:text-slate-400 border-slate-200/70 dark:border-slate-700/70 hover:text-sky-500 hover:border-sky-300'
          }`}
          title={t('common.more', '快捷操作')}
          aria-label={t('common.more', '快捷操作')}
          aria-expanded={isTouchBarOpen}
        >
          {isLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <MoreHorizontal className="w-3.5 h-3.5" />
          )}
        </button>

        {isTouchBarOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`absolute z-30 flex items-center gap-1 px-1.5 py-1 rounded-full bg-white/95 dark:bg-slate-900/95 border border-slate-200/80 dark:border-slate-700/80 shadow-xl backdrop-blur-xl ${
              touchPlacement.vertical === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
            } ${touchPlacement.horizontal === 'right' ? 'right-0' : 'left-0'}`}
          >
            {renderActionButtons(touchBtnClass, 'pill')}
          </div>
        )}
      </div>

      {/* 语言选择下拉浮层：挂载在气泡外侧操作位上，不遮挡气泡内容与"已转换/还原原文"标签 */}
      {showLangPicker && canTranslate && translation && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute z-40 bg-white/95 dark:bg-slate-900/95 border border-sky-100 dark:border-slate-800 rounded-2xl shadow-xl p-1.5 min-w-[148px] max-w-[calc(100vw-2rem)] space-y-1 backdrop-blur-xl ${
            pickerPlacement.vertical === 'top' ? 'bottom-full mb-2' : 'top-full mt-2'
          } ${pickerPlacement.horizontal === 'right' ? 'right-0' : 'left-0'}`}
        >
          {LANG_OPTIONS.map((opt) => (
            <button
              key={opt.code}
              type="button"
              onClick={() => void translation.handleTranslate(opt.code)}
              className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-medium transition flex items-center justify-between cursor-pointer ${
                translation.targetLang === opt.code
                  ? 'bg-sky-50 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 font-bold'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <span>{opt.name}</span>
              {translation.targetLang === opt.code && (
                <Check className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const TranslatableMessage: React.FC<TranslatableMessageProps> = ({
  content,
  isOwn = false,
  className = '',
  isAudio = false,
  audioUrl,
  audioDuration,
  controller,
  mentions,
  mentionCandidates,
  onMentionClick,
  shouldSuppressMentionClick,
}) => {
  const { t } = useI18n();
  const { controller: internalController } = useMessageTranslation({
    content,
    isAudio,
    disabled: Boolean(controller),
    isOwn,
  });
  const ctrl = controller || internalController;
  const { musicData } = ctrl;

  // 🎵 如果是音乐消息，直接返回紧凑卡片
  if (musicData) {
    return (
      <div className={className}>
        <MusicCard
          id={musicData.id as string | undefined}
          title={String(musicData.title || '')}
          artist={musicData.artist as string | undefined}
          channelName={musicData.channelName as string | undefined}
          publishDate={musicData.publishDate as string | undefined}
          coverUrl={String(musicData.coverUrl || '')}
          videoUrl={String(musicData.videoUrl || '')}
          platform={(musicData.platform as 'youtube' | 'bilibili') || 'youtube'}
          duration={musicData.duration as string | undefined}
          durationSeconds={musicData.durationSeconds as number | undefined}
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

  const {
    isTranslated,
    translatedContent,
    translationEngine,
    errorMsg,
    activeLangMeta,
    toggleLangPicker,
    restoreOriginal,
  } = ctrl;

  return (
    <div className={`max-w-full transition-all duration-200 ${className}`}>
      {isTranslated && translatedContent ? (
        <div>
          <span>
            {renderRoleplayText(translatedContent, isOwn, {
              mentions,
              mentionCandidates,
              onMentionClick,
              shouldSuppressMentionClick,
            })}
          </span>
          <div className="text-[10px] text-sky-600 dark:text-sky-300 mt-1.5 flex flex-wrap items-center gap-1.5 select-none font-medium">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleLangPicker(e.currentTarget);
              }}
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
              className={`inline-flex items-center gap-0.5 opacity-85 hover:opacity-100 hover:underline cursor-pointer ${
                isOwn ? 'text-white/95' : 'text-slate-600 dark:text-slate-300'
              }`}
              onClick={(e) => {
                e.stopPropagation();
                restoreOriginal();
              }}
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>{t('translate.restore', '还原原文')}</span>
            </button>
          </div>
        </div>
      ) : (
        renderRoleplayText(content, isOwn, {
          mentions,
          mentionCandidates,
          onMentionClick,
          shouldSuppressMentionClick,
        })
      )}

      {errorMsg && (
        <div className="text-[10px] text-rose-400 mt-1 font-medium">{errorMsg}</div>
      )}
    </div>
  );
};

export default TranslatableMessage;
