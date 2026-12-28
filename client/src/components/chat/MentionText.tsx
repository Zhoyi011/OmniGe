// client/src/components/chat/MentionText.tsx
// 渲染带 @提及 交互与全设备稳定 ASCII 上标（AI / OC）的聊天文本片段

import React from 'react';
import toast from 'react-hot-toast';
import { useI18n } from '../../i18n/i18nContextShared';
import {
  parseMessageMentions,
  type MentionPersonaCandidate,
  type MentionSegment,
} from '../../utils/mentionHelper';

export interface MentionTextProps {
  text: string;
  isOwn?: boolean;
  mentions?: unknown[];
  mentionCandidates?: MentionPersonaCandidate[];
  onMentionClick?: (segment: MentionSegment & { type: 'mention' }) => void;
  shouldSuppressClick?: () => boolean;
}

const MentionText: React.FC<MentionTextProps> = ({
  text,
  isOwn = false,
  mentions,
  mentionCandidates,
  onMentionClick,
  shouldSuppressClick,
}) => {
  const { t } = useI18n();

  if (!text) return null;
  if (!text.includes('@')) {
    return <>{text}</>;
  }

  const segments = parseMessageMentions(text, {
    messageMentions: mentions,
    candidates: mentionCandidates,
  });

  if (segments.length === 1 && segments[0].type === 'text') {
    return <>{text}</>;
  }

  const handleActivate = (
    seg: Extract<MentionSegment, { type: 'mention' }>,
    e: React.MouseEvent | React.KeyboardEvent
  ) => {
    if (shouldSuppressClick?.()) {
      return;
    }

    // 拖拽划选复制文本时不触发跳转
    if (typeof window !== 'undefined') {
      const selectionText = window.getSelection()?.toString().trim() || '';
      if (selectionText.length > 0 && 'clientX' in e) {
        return;
      }
    }

    if (seg.status === 'broadcast') {
      return;
    }

    e.stopPropagation();

    if (seg.status === 'resolved' && seg.targetPersonaId) {
      onMentionClick?.(seg);
      return;
    }

    if (seg.status === 'ai_no_profile') {
      toast(t('mention.aiNoProfile', '该 AI 角色暂无独立主页'), { icon: 'ℹ️' });
      return;
    }

    if (seg.status === 'ambiguous') {
      toast(t('mention.ambiguous', '存在同名角色，请点击头像或带编号的 @提及 查看主页'), {
        icon: 'ℹ️',
      });
      return;
    }

    toast(t('mention.notFound', '未找到对应角色主页，可能已改名或离群'), { icon: 'ℹ️' });
  };

  return (
    <>
      {segments.map((seg, idx) => {
        if (seg.type === 'text') {
          return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
        }

        const isBroadcast = seg.status === 'broadcast';
        const isInteractive = Boolean(onMentionClick && !isBroadcast);
        const isUnresolved = seg.status === 'unresolved';

        const pillClasses = isOwn
          ? isBroadcast
            ? 'inline rounded-md px-0.5 font-semibold text-yellow-100 bg-white/15'
            : isUnresolved
              ? 'inline rounded-md px-0.5 font-medium text-white/95 bg-white/10 hover:bg-white/20 active:bg-white/25'
              : 'inline rounded-md px-0.5 font-semibold text-white bg-white/15 hover:bg-white/25 active:bg-white/30 underline decoration-white/45 underline-offset-2'
          : isBroadcast
            ? 'inline rounded-md px-0.5 font-semibold text-sky-700 dark:text-sky-300 bg-sky-500/10 dark:bg-sky-400/15'
            : isUnresolved
              ? 'inline rounded-md px-0.5 font-medium text-sky-600/85 dark:text-sky-300/85 hover:bg-sky-500/10 active:bg-sky-500/20'
              : 'inline rounded-md px-0.5 font-semibold text-sky-600 dark:text-sky-300 bg-sky-500/10 dark:bg-sky-400/15 hover:bg-sky-500/20 dark:hover:bg-sky-400/25 active:bg-sky-500/30';

        const superscriptClasses = isOwn
          ? 'select-none text-[0.65em] align-super leading-none ml-0.5 font-semibold tracking-tight opacity-85'
          : seg.badge === 'AI'
            ? 'select-none text-[0.65em] align-super leading-none ml-0.5 font-bold tracking-tight text-cyan-600 dark:text-cyan-300'
            : 'select-none text-[0.65em] align-super leading-none ml-0.5 font-bold tracking-tight text-amber-600 dark:text-amber-300';

        const ariaTitle =
          seg.status === 'resolved'
            ? t('mention.jumpToPersona', '点击查看角色主页')
            : seg.status === 'ai_no_profile'
              ? t('mention.aiNoProfile', '该 AI 角色暂无独立主页')
              : seg.status === 'ambiguous'
                ? t('mention.ambiguous', '存在同名角色，请点击头像或带编号的 @提及 查看主页')
                : seg.status === 'unresolved'
                  ? t('mention.notFound', '未找到对应角色主页，可能已改名或离群')
                  : undefined;

        if (!isInteractive) {
          return (
            <span key={idx} className={pillClasses}>
              <span>{seg.raw}</span>
              {seg.badge && (
                <sup aria-hidden="true" className={superscriptClasses}>
                  {seg.badge}
                </sup>
              )}
            </span>
          );
        }

        return (
          <span
            key={idx}
            role="link"
            tabIndex={0}
            title={ariaTitle}
            aria-label={ariaTitle ? `${seg.raw}，${ariaTitle}` : seg.raw}
            onClick={(e) => handleActivate(seg, e)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleActivate(seg, e);
              }
            }}
            className={`${pillClasses} select-text cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 ${
              isOwn ? 'focus-visible:ring-white/80' : 'focus-visible:ring-sky-500/70'
            }`}
          >
            <span>{seg.raw}</span>
            {seg.badge && (
              <sup aria-hidden="true" className={superscriptClasses}>
                {seg.badge}
              </sup>
            )}
          </span>
        );
      })}
    </>
  );
};

export default MentionText;
