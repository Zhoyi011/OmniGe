// client/src/components/chat/ReplyPreviewBar.tsx
// 回复消息预览条（独立展示组件）

import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Coins, Gift, Mic, Music2, Smile } from 'lucide-react';
import type { ReplyToInfo } from '../../services/api';
import { parseReplyPreview } from '../../utils/replyPreview';

export interface ReplyPreviewBarProps {
  replyTo: ReplyToInfo;
  onCancel: () => void;
}

const ReplyPreviewBarBase: React.FC<ReplyPreviewBarProps> = ({ replyTo, onCancel }) => {
  const preview = useMemo(() => parseReplyPreview(replyTo), [replyTo]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 6 }}
      className="flex items-center gap-2.5 px-3 py-2 bg-white/90 dark:bg-slate-800/90 backdrop-blur-md rounded-xl border border-slate-200/80 dark:border-slate-700/80 border-l-[3px] border-l-sky-500 shadow-sm mb-1.5"
    >
      {preview.thumbUrl ? (
        <img
          src={preview.thumbUrl}
          alt={preview.badge || '回复缩略图'}
          className="w-8 h-8 rounded-lg object-cover shrink-0 border border-black/5 dark:border-white/10"
        />
      ) : preview.kind === 'music' ? (
        <div className="w-8 h-8 rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
          <Music2 className="w-4 h-4" />
        </div>
      ) : preview.kind === 'gift' ? (
        <div className="w-8 h-8 rounded-lg bg-pink-500/10 text-pink-600 dark:text-pink-400 flex items-center justify-center shrink-0">
          <Gift className="w-4 h-4" />
        </div>
      ) : preview.kind === 'redpacket' ? (
        <div className="w-8 h-8 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
          <Coins className="w-4 h-4" />
        </div>
      ) : preview.kind === 'audio' ? (
        <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
          <Mic className="w-4 h-4" />
        </div>
      ) : preview.kind === 'emoji' ? (
        <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
          <Smile className="w-4 h-4" />
        </div>
      ) : (
        <svg className="w-4 h-4 text-sky-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
        </svg>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 truncate">
            {replyTo.senderName ? `回复 ${replyTo.senderName}` : '回复消息'}
          </span>
          {preview.badge && (
            <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 shrink-0">
              · {preview.badge}
            </span>
          )}
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 truncate leading-snug">
          {preview.text}
        </p>
      </div>
      <button
        type="button"
        onClick={onCancel}
        className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-700/60 transition shrink-0"
        title="取消回复"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </motion.div>
  );
};

export const ReplyPreviewBar = React.memo(ReplyPreviewBarBase);
