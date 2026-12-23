// client/src/components/common/WhatsNewModal.tsx
// 跨平台「更新后一次性弹窗」：仅在用户实际运行新版本且未读时展示本次更新内容与可选的「程序员的话」

import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, MessageSquareQuote, Sparkles, X } from 'lucide-react';
import { getOS, getRuntimePlatform } from '../../utils/platform';
import { formatDisplayVersion, type WhatsNewPayload } from '../../services/appUpdateService';

interface WhatsNewModalProps {
  isOpen: boolean;
  payload: WhatsNewPayload | null;
  onAcknowledge: (version: string) => void;
}

function getCurrentPlatformLabel(): string {
  const platform = getRuntimePlatform();
  const os = getOS();
  if (platform === 'capacitor') return 'Android 客户端';
  if (platform === 'tauri') {
    if (os === 'windows') return 'Windows 桌面端';
    if (os === 'linux') return 'Linux 桌面端';
    if (os === 'macos') return 'macOS 桌面端';
    return '桌面客户端';
  }
  if (platform === 'pwa') return 'PWA 独立应用';
  return 'Web 在线版';
}

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({
  isOpen,
  payload,
  onAcknowledge,
}) => {
  useEffect(() => {
    if (!isOpen || !payload) return undefined;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onAcknowledge(payload.version);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, payload, onAcknowledge]);

  const versionTag = payload ? formatDisplayVersion(payload.version) : '';
  const notesList = payload?.releaseNotesList || [];
  const rawNotes = payload?.releaseNotes?.trim() || '';
  const devNote = payload?.devNote?.trim() || '';
  const hasNotes = notesList.length > 0 || Boolean(rawNotes);

  return (
    <AnimatePresence>
      {isOpen && payload && (
        <div
          className="fixed inset-0 z-[118] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="whats-new-modal-title"
          data-unified-ui="true"
          onClick={() => onAcknowledge(payload.version)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/80 shadow-2xl text-slate-800 dark:text-slate-100"
          >
            {/* Header */}
            <div className="relative px-6 pt-6 pb-4 bg-gradient-to-br from-sky-50 via-white to-indigo-50/70 dark:from-slate-800/90 dark:via-slate-900 dark:to-sky-950/40 border-b border-slate-200/70 dark:border-slate-800">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2
                      id="whats-new-modal-title"
                      className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug tabular-nums"
                    >
                      已更新至 {versionTag}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      万物阁 · {getCurrentPlatformLabel()}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onAcknowledge(payload.version)}
                  aria-label="关闭更新说明"
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="px-6 py-4 space-y-4 overflow-y-auto flex-1 min-h-0">
              {hasNotes && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 tracking-wide">
                    本次更新内容
                  </h3>
                  {notesList.length > 0 ? (
                    <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed list-disc list-inside bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 rounded-2xl p-3.5 max-h-[30dvh] overflow-y-auto">
                      {notesList.map((line, idx) => (
                        <li key={`${idx}-${line.slice(0, 12)}`}>{line}</li>
                      ))}
                    </ul>
                  ) : (
                    <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 rounded-2xl p-3.5 max-h-[30dvh] overflow-y-auto">
                      {rawNotes}
                    </div>
                  )}
                </div>
              )}

              {devNote && (
                <div className="rounded-2xl p-3.5 bg-gradient-to-br from-sky-50/90 to-indigo-50/70 dark:from-sky-950/50 dark:to-indigo-950/40 border border-sky-200/70 dark:border-sky-800/60 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-sky-700 dark:text-sky-300">
                    <MessageSquareQuote className="w-4 h-4 shrink-0" />
                    <span>程序员的话</span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line pl-3 border-l-2 border-sky-400/70 dark:border-sky-500/70">
                    {devNote}
                  </p>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] border-t border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90">
              <button
                type="button"
                onClick={() => onAcknowledge(payload.version)}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 hover:opacity-95 shadow-md shadow-sky-500/20 transition flex items-center justify-center gap-2"
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>知道了，继续体验</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default WhatsNewModal;
