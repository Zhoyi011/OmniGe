// client/src/components/common/AppUpdateModal.tsx
// 跨平台更新提示弹窗与静默启动自动检测管理器（Web / PWA / Capacitor Android / Tauri 桌面端）

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  AUTO_UPDATE_CHECK_DELAY_MS,
  UPDATE_PROMPT_EVENT,
  canAutoShowUpdate,
  checkForAppUpdate,
  consumePendingWebReloadOnBoot,
  getCurrentAppVersion,
  getPwaRegistrationUpdateState,
  markPendingWebReload,
  markWhatsNewVersionSeen,
  resolvePlatformUpdateAction,
  resolveWhatsNewForCurrentVersion,
  skipUpdateVersion,
  snoozeUpdateVersion,
  type UpdateCheckResult,
  type WhatsNewPayload,
} from '../../services/appUpdateService';
import { openLink } from '../../utils/openLink';
import { copyTextWithPermission } from '../../utils/clipboard';
import { WhatsNewModal } from './WhatsNewModal';

interface AppUpdateModalProps {
  isOpen: boolean;
  updateInfo: UpdateCheckResult | null;
  onClose: () => void;
  onSkipVersion: (version: string) => void;
  onSnoozeVersion: (version: string) => void;
}

const AUTH_CALLBACK_PATHS = ['/auth/callback', '/auth/reset-password'];

function isAuthCallbackRoute(pathname: string): boolean {
  return AUTH_CALLBACK_PATHS.some((prefix) => pathname.startsWith(prefix));
}

function getPlatformBadgeLabel(result: UpdateCheckResult): string {
  if (result.platform === 'capacitor') return 'Android 客户端';
  if (result.platform === 'tauri') {
    if (result.os === 'windows') return 'Windows 桌面端';
    if (result.os === 'linux') return 'Linux 桌面端';
    if (result.os === 'macos') return 'macOS 桌面端';
    return '桌面客户端';
  }
  if (result.platform === 'pwa') return 'PWA 独立应用';
  return 'Web 在线版';
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  isOpen,
  updateInfo,
  onClose,
  onSkipVersion,
  onSnoozeVersion,
}) => {
  const [copied, setCopied] = useState(false);
  const [reloading, setReloading] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);

  const isForce = Boolean(updateInfo?.forceUpdate);
  const action = useMemo(
    () => (updateInfo ? resolvePlatformUpdateAction(updateInfo) : null),
    [updateInfo]
  );

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen || isForce) return undefined;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isForce, onClose]);

  const handlePrimaryAction = useCallback(async () => {
    if (!action || !updateInfo) return;

    if (action.kind === 'web-reload') {
      setReloading(true);
      markPendingWebReload({
        version: updateInfo.latestVersion,
        buildId: updateInfo.latestBuildId,
      });
      try {
        // 仅当 Service Worker 已处于 waiting 状态时交由 PWAUpdateManager 执行 skipWaiting 激活，
        // 避免仅有 installing 时派发事件后页面无限卡住。
        const pwaState = await getPwaRegistrationUpdateState();
        if (pwaState.hasWaiting) {
          window.dispatchEvent(new CustomEvent('pwa-apply-update'));
          return;
        }
      } catch {
        // fall through to reload
      }
      window.location.reload();
      return;
    }

    if (action.primaryUrl) {
      await openLink(action.primaryUrl);
      if (!isForce && updateInfo.latestVersion) {
        onSnoozeVersion(updateInfo.latestVersion);
        onClose();
      }
      return;
    }

    toast.error('暂无可用的更新下载链接，请稍后再试');
  }, [action, updateInfo, isForce, onSnoozeVersion, onClose]);

  const handleSecondaryAction = useCallback(async () => {
    if (!action?.secondaryUrl) return;
    await openLink(action.secondaryUrl);
  }, [action]);

  const handleCopyUrl = useCallback(async () => {
    if (!action?.copyUrl) return;
    const ok = await copyTextWithPermission(action.copyUrl);
    if (ok) {
      setCopied(true);
      toast.success('已复制更新链接');
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } else {
      toast.error('复制失败，请检查剪贴板权限或手动复制');
    }
  }, [action]);

  const handleLater = useCallback(() => {
    if (isForce || !updateInfo?.latestVersion) return;
    onSnoozeVersion(updateInfo.latestVersion);
    onClose();
  }, [isForce, updateInfo, onSnoozeVersion, onClose]);

  const handleSkip = useCallback(() => {
    if (isForce || !updateInfo?.latestVersion) return;
    onSkipVersion(updateInfo.latestVersion);
    toast('已跳过此版本提醒，可在「设置 → 检查更新」中手动查看', { icon: 'ℹ️' });
    onClose();
  }, [isForce, updateInfo, onSkipVersion, onClose]);

  const latestVersion = updateInfo?.latestVersion || '';
  const currentVersion = updateInfo?.currentVersion || getCurrentAppVersion();
  const notesList = updateInfo?.releaseNotesList || [];
  const rawNotes = updateInfo?.releaseNotes?.trim() || '';
  const showAndroidCodes =
    Boolean(updateInfo?.platform === 'capacitor' || updateInfo?.os === 'android') &&
    (Boolean(updateInfo?.currentVersionCode) || Boolean(updateInfo?.latestVersionCode));

  return (
    <AnimatePresence>
      {isOpen && updateInfo && action && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="app-update-modal-title"
          data-unified-ui="true"
          onClick={() => {
            if (!isForce) handleLater();
          }}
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
                  <div
                    className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-sm ${
                      isForce
                        ? 'bg-gradient-to-br from-rose-500 to-amber-500 text-white'
                        : 'bg-gradient-to-br from-sky-500 to-indigo-600 text-white'
                    }`}
                  >
                    {isForce ? (
                      <ShieldAlert className="w-5 h-5" />
                    ) : (
                      <Sparkles className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h2
                      id="app-update-modal-title"
                      className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug"
                    >
                      {isForce ? `需要更新至 v${latestVersion}` : `发现新版本 v${latestVersion}`}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      万物阁 · {getPlatformBadgeLabel(updateInfo)}
                    </p>
                  </div>
                </div>

                {!isForce && (
                  <button
                    type="button"
                    onClick={handleLater}
                    aria-label="关闭更新提示"
                    className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Version Comparison Row */}
              <div className="mt-4 flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-white/90 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 text-xs tabular-nums">
                <div className="min-w-0">
                  <span className="text-slate-400 dark:text-slate-500 block text-[11px]">当前版本</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    v{currentVersion}
                    {showAndroidCodes && updateInfo.currentVersionCode
                      ? ` (${updateInfo.currentVersionCode})`
                      : ''}
                  </span>
                </div>
                <ArrowRight className="w-4 h-4 text-sky-500 shrink-0" />
                <div className="min-w-0 text-right">
                  <span className="text-sky-600 dark:text-sky-400 block text-[11px] font-medium">
                    最新版本
                  </span>
                  <span className="font-bold text-sky-600 dark:text-sky-400">
                    v{latestVersion}
                    {showAndroidCodes && updateInfo.latestVersionCode
                      ? ` (${updateInfo.latestVersionCode})`
                      : ''}
                  </span>
                </div>
              </div>
            </div>

            {/* Body */}
            <div className="px-6 py-4 space-y-4 overflow-y-auto flex-1 min-h-0">
              {isForce && (
                <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-800/70 text-xs text-rose-700 dark:text-rose-300 leading-relaxed font-medium">
                  此版本包含关键更新或兼容性修复，需完成更新后方可继续正常使用。
                </div>
              )}

              <div className="space-y-2">
                <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 tracking-wide">
                  更新内容
                </h3>
                {notesList.length > 0 ? (
                  <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed list-disc list-inside bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 rounded-2xl p-3.5 max-h-[30dvh] overflow-y-auto">
                    {notesList.map((line, idx) => (
                      <li key={`${idx}-${line.slice(0, 12)}`}>{line}</li>
                    ))}
                  </ul>
                ) : rawNotes ? (
                  <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 rounded-2xl p-3.5 max-h-[30dvh] overflow-y-auto">
                    {rawNotes}
                  </div>
                ) : (
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 rounded-2xl p-3.5">
                    包含稳定性优化、问题修复与体验改进。
                  </p>
                )}
              </div>

              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {action.guideText}
              </p>
            </div>

            {/* Footer */}
            <div className="px-6 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] border-t border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 space-y-2.5">
              <button
                type="button"
                onClick={() => void handlePrimaryAction()}
                disabled={reloading}
                className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-bold text-white shadow-md transition flex items-center justify-center gap-2 disabled:opacity-60 ${
                  isForce
                    ? 'bg-gradient-to-r from-rose-500 to-amber-500 hover:opacity-95 shadow-rose-500/20'
                    : 'bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 hover:opacity-95 shadow-sky-500/20'
                }`}
              >
                {action.kind === 'web-reload' ? (
                  <RefreshCw className={`w-4 h-4 shrink-0 ${reloading ? 'animate-spin' : ''}`} />
                ) : (
                  <Download className="w-4 h-4 shrink-0" />
                )}
                <span>{reloading ? '正在刷新获取最新版本...' : action.primaryLabel}</span>
              </button>

              {(action.secondaryUrl || action.copyUrl) && (
                <div className="flex items-center gap-2">
                  {action.secondaryUrl && (
                    <button
                      type="button"
                      onClick={() => void handleSecondaryAction()}
                      className="flex-1 min-h-[38px] px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-700 transition flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      <span>{action.secondaryLabel || '查看发布页'}</span>
                    </button>
                  )}
                  {action.copyUrl && (
                    <button
                      type="button"
                      onClick={() => void handleCopyUrl()}
                      className="flex-1 min-h-[38px] px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-700 transition flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      {copied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{copied ? '已复制' : '复制链接'}</span>
                    </button>
                  )}
                </div>
              )}

              {!isForce && (
                <div className="flex items-center justify-between pt-1 text-xs">
                  <button
                    type="button"
                    onClick={handleSkip}
                    className="px-2 py-1 text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300 transition font-medium"
                  >
                    跳过此版本
                  </button>
                  <button
                    type="button"
                    onClick={handleLater}
                    className="px-3 py-1 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white transition font-semibold"
                  >
                    稍后再说
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

/**
 * 全局静默更新检测调度器：
 * - 首屏挂载后延迟 2.5s 静默检测，不阻塞启动、登录或深链恢复
 * - 统一响应手动检查事件 UPDATE_PROMPT_EVENT
 */
export const AppUpdateManager: React.FC = () => {
  const location = useLocation();
  const [modalOpen, setModalOpen] = useState(false);
  const [activeUpdate, setActiveUpdate] = useState<UpdateCheckResult | null>(null);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [activeWhatsNew, setActiveWhatsNew] = useState<WhatsNewPayload | null>(null);
  const hasAutoCheckedRef = useRef(false);
  const pathnameRef = useRef(location.pathname);

  useEffect(() => {
    pathnameRef.current = location.pathname;
  }, [location.pathname]);

  useEffect(() => {
    const handleManualOrExternalPrompt = (event: Event) => {
      const detail = (
        event as CustomEvent<{ result?: UpdateCheckResult; isManual?: boolean }>
      ).detail;
      const result = detail?.result;
      if (!result || result.status !== 'update-available') return;
      if (canAutoShowUpdate(result, Boolean(detail?.isManual))) {
        setWhatsNewOpen(false);
        setActiveUpdate(result);
        setModalOpen(true);
      }
    };

    window.addEventListener(UPDATE_PROMPT_EVENT, handleManualOrExternalPrompt);
    return () => {
      window.removeEventListener(UPDATE_PROMPT_EVENT, handleManualOrExternalPrompt);
    };
  }, []);

  useEffect(() => {
    if (hasAutoCheckedRef.current) return undefined;
    hasAutoCheckedRef.current = true;

    consumePendingWebReloadOnBoot();

    const controller = new AbortController();
    const timerId = window.setTimeout(() => {
      if (isAuthCallbackRoute(pathnameRef.current)) return;

      const maybeShowWhatsNew = (remoteResult?: UpdateCheckResult | null) => {
        void resolveWhatsNewForCurrentVersion({
          signal: controller.signal,
          remoteResult,
        })
          .then((payload) => {
            if (controller.signal.aborted || !payload) return;
            if (isAuthCallbackRoute(pathnameRef.current)) return;
            setActiveWhatsNew(payload);
            setWhatsNewOpen(true);
          })
          .catch(() => {
            // 静默失败，不影响启动流程
          });
      };

      void checkForAppUpdate(controller.signal, { silent: true })
        .then((res) => {
          if (controller.signal.aborted) return;
          if (isAuthCallbackRoute(pathnameRef.current)) return;
          if (canAutoShowUpdate(res, false)) {
            setActiveUpdate(res);
            setModalOpen(true);
            return;
          }
          maybeShowWhatsNew(res);
        })
        .catch(() => {
          // 远端检查失败时仍尝试读取本地构建/打包内的 version.json 说明
          if (!controller.signal.aborted && !isAuthCallbackRoute(pathnameRef.current)) {
            maybeShowWhatsNew(null);
          }
        });
    }, AUTO_UPDATE_CHECK_DELAY_MS);

    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, []);

  const handleAcknowledgeWhatsNew = useCallback((version: string) => {
    markWhatsNewVersionSeen(version);
    setWhatsNewOpen(false);
  }, []);

  return (
    <>
      <AppUpdateModal
        isOpen={modalOpen}
        updateInfo={activeUpdate}
        onClose={() => setModalOpen(false)}
        onSkipVersion={(ver) => skipUpdateVersion(ver)}
        onSnoozeVersion={(ver) => snoozeUpdateVersion(ver)}
      />
      <WhatsNewModal
        isOpen={whatsNewOpen && !modalOpen}
        payload={activeWhatsNew}
        onAcknowledge={handleAcknowledgeWhatsNew}
      />
    </>
  );
};

export default AppUpdateModal;
