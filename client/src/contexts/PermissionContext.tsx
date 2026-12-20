/* eslint-disable react-refresh/only-export-components */
// client/src/contexts/PermissionContext.tsx
// 全局统一权限引导弹窗 + 启动期通知权限三选一检查（去开启 / 稍后（下一次） / 不再提醒）

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  Camera,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Mic,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  PERMISSION_META,
  checkPermission,
  getNotificationNeverRemind,
  getPermissionGuideCopy,
  openAppSystemSettings,
  requestPermission,
  setNotificationNeverRemind,
  shouldShowStartupNotificationPrompt,
  subscribePermissionGuide,
  type AppPermission,
  type PermissionCheckResult,
} from '../services/permissionService';
import { notificationService } from '../services/Notification';

interface PermissionGuideState {
  permission: AppPermission;
  result: PermissionCheckResult;
  onRetry?: () => void;
}

interface PermissionContextValue {
  openGuide: (permission: AppPermission, result: PermissionCheckResult, onRetry?: () => void) => void;
  triggerStartupNotificationCheck: () => Promise<void>;
}

const PermissionContext = createContext<PermissionContextValue>({
  openGuide: () => {},
  triggerStartupNotificationCheck: async () => {},
});

export const usePermissionContext = () => useContext(PermissionContext);

const PermissionIcon: React.FC<{ permission: AppPermission; className?: string }> = ({
  permission,
  className = 'w-5 h-5',
}) => {
  switch (permission) {
    case 'camera':
      return <Camera className={className} />;
    case 'microphone':
      return <Mic className={className} />;
    case 'notifications':
      return <Bell className={className} />;
    case 'storage':
      return <ImageIcon className={className} />;
    case 'clipboard':
      return <Copy className={className} />;
    default:
      return <ShieldAlert className={className} />;
  }
};

export const PermissionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [guideState, setGuideState] = useState<PermissionGuideState | null>(null);
  const [checkingGuide, setCheckingGuide] = useState(false);

  // 启动期通知权限三选一弹窗状态
  const [notifPromptOpen, setNotifPromptOpen] = useState(false);
  const [notifCheckResult, setNotifCheckResult] = useState<PermissionCheckResult | null>(null);
  const [notifActionBusy, setNotifActionBusy] = useState(false);
  const [notifInlineHint, setNotifInlineHint] = useState<string | null>(null);
  const [notifWaitingSettingsReturn, setNotifWaitingSettingsReturn] = useState(false);

  // 仅保存在内存中的本次会话暂缓标记：下次启动应用（冷启动/刷新）会重新检查并提醒
  const dismissedNotifThisSessionRef = useRef(false);
  const checkedNotifThisStartupRef = useRef(false);
  const guideStateRef = useRef<PermissionGuideState | null>(null);
  const notifPromptOpenRef = useRef(false);

  useEffect(() => {
    guideStateRef.current = guideState;
  }, [guideState]);

  useEffect(() => {
    notifPromptOpenRef.current = notifPromptOpen;
  }, [notifPromptOpen]);

  // 订阅来自 permissionService.ensurePermission 的统一权限引导事件
  useEffect(() => {
    return subscribePermissionGuide(({ permission, result, onRetry }) => {
      setGuideState({ permission, result, onRetry });
    });
  }, []);

  const openGuide = useCallback(
    (permission: AppPermission, result: PermissionCheckResult, onRetry?: () => void) => {
      setGuideState({ permission, result, onRetry });
    },
    []
  );

  const recheckGuidePermission = useCallback(
    async (silentIfStillDenied = false) => {
      const current = guideStateRef.current;
      if (!current) return;
      setCheckingGuide(true);
      try {
        const next = await checkPermission(current.permission);
        if (next.state === 'granted') {
          const retryCb = current.onRetry;
          setGuideState(null);
          if (current.permission === 'notifications') {
            void notificationService.checkPermissionAsync();
          }
          toast.success(`${PERMISSION_META[current.permission].title}已开启`);
          retryCb?.();
          return;
        }
        setGuideState((prev) => (prev ? { ...prev, result: next } : null));
        if (!silentIfStillDenied) {
          if (next.state === 'unsupported') {
            toast.error(`当前设备暂不支持${PERMISSION_META[current.permission].title}`);
          } else {
            toast.error('仍未检测到权限授权，请开启后重试');
          }
        }
      } finally {
        setCheckingGuide(false);
      }
    },
    []
  );

  const recheckStartupNotificationOnReturn = useCallback(async () => {
    if (!notifPromptOpenRef.current) return;
    const next = await checkPermission('notifications');
    setNotifCheckResult(next);
    if (next.state === 'granted') {
      void notificationService.checkPermissionAsync();
      setNotifWaitingSettingsReturn(false);
      setNotifInlineHint(null);
      setNotifPromptOpen(false);
      toast.success('系统通知权限已开启');
    } else if (notifWaitingSettingsReturn) {
      setNotifWaitingSettingsReturn(false);
    }
  }, [notifWaitingSettingsReturn]);

  // 从系统设置页/后台切回前台时自动复检当前引导的权限状态
  useEffect(() => {
    const handleReturn = () => {
      if (document.visibilityState !== 'visible') return;
      if (guideStateRef.current) {
        void recheckGuidePermission(true);
      }
      if (notifPromptOpenRef.current) {
        void recheckStartupNotificationOnReturn();
      }
    };
    document.addEventListener('visibilitychange', handleReturn);
    window.addEventListener('focus', handleReturn);
    return () => {
      document.removeEventListener('visibilitychange', handleReturn);
      window.removeEventListener('focus', handleReturn);
    };
  }, [recheckGuidePermission, recheckStartupNotificationOnReturn]);

  // 启动期通知权限检查入口：已授权或已选「不再提醒」则静默放行
  const triggerStartupNotificationCheck = useCallback(async () => {
    if (checkedNotifThisStartupRef.current) return;
    checkedNotifThisStartupRef.current = true;

    const result = await checkPermission('notifications');
    if (result.state === 'granted') {
      void notificationService.checkPermissionAsync();
      return;
    }

    const shouldShow = shouldShowStartupNotificationPrompt({
      state: result.state,
      neverRemind: getNotificationNeverRemind(),
      dismissedThisSession: dismissedNotifThisSessionRef.current,
    });

    if (!shouldShow) return;

    setNotifCheckResult(result);
    setNotifInlineHint(null);
    setNotifWaitingSettingsReturn(false);
    setNotifPromptOpen(true);
  }, []);

  // 三选一：去开启
  const handleNotifEnable = useCallback(async () => {
    setNotifActionBusy(true);
    setNotifInlineHint(null);
    try {
      const current = notifCheckResult || (await checkPermission('notifications'));
      if (current.state === 'granted') {
        void notificationService.checkPermissionAsync();
        setNotifPromptOpen(false);
        toast.success('系统通知权限已开启');
        return;
      }

      // Capacitor Android 若已永久拒绝，直接跳往「万物阁」系统通知设置页，切回后自动复检
      if (current.platform === 'capacitor' && current.permanentlyDenied) {
        const res = await openAppSystemSettings('notifications');
        if (res.opened) {
          setNotifWaitingSettingsReturn(true);
          setNotifInlineHint('已打开系统通知设置，开启「万物阁」通知后返回本页即可自动生效。');
          return;
        }
        setNotifInlineHint(current.hint);
        return;
      }

      // 优先走原生/浏览器权限申请
      const requested = await requestPermission('notifications');
      setNotifCheckResult(requested);
      void notificationService.checkPermissionAsync();

      if (requested.state === 'granted') {
        setNotifPromptOpen(false);
        toast.success('系统通知权限已开启');
        return;
      }

      if (requested.platform === 'capacitor') {
        if (requested.permanentlyDenied || requested.state === 'denied') {
          const res = await openAppSystemSettings('notifications');
          if (res.opened) {
            setNotifWaitingSettingsReturn(true);
            setNotifInlineHint('系统未直接放行通知权限，已打开「万物阁」通知设置页，请手动开启后返回。');
          } else {
            setNotifInlineHint(requested.hint);
          }
        } else {
          setNotifInlineHint(requested.hint);
        }
      } else {
        // 浏览器 / PWA / Tauri：绝不尝试无效系统跳转，给出克制的站内指引
        const guide = getPermissionGuideCopy('notifications', requested.platform);
        setNotifInlineHint(guide.hint);
      }
    } finally {
      setNotifActionBusy(false);
    }
  }, [notifCheckResult]);

  // 三选一：稍后（下一次）—— 仅本次会话内存忽略，下次启动仍会检查提醒
  const handleNotifLater = useCallback(() => {
    dismissedNotifThisSessionRef.current = true;
    setNotifPromptOpen(false);
    setNotifInlineHint(null);
    setNotifWaitingSettingsReturn(false);
  }, []);

  // 三选一：不再提醒 —— 持久化到 localStorage，设置页保留手动开启与恢复提醒入口
  const handleNotifNeverRemind = useCallback(() => {
    setNotificationNeverRemind(true);
    dismissedNotifThisSessionRef.current = true;
    setNotifPromptOpen(false);
    setNotifInlineHint(null);
    setNotifWaitingSettingsReturn(false);
    toast('已关闭启动通知提醒，后续可随时在「设置 → 通知」中手动开启', { icon: '🔕' });
  }, []);

  const handleOpenSettingsFromGuide = useCallback(async () => {
    if (!guideState) return;
    const section = guideState.permission === 'notifications' ? 'notifications' : 'app';
    const res = await openAppSystemSettings(section);
    if (!res.opened) {
      toast.error('未能自动打开系统设置，请按提示手动前往开启');
    } else {
      toast('请在系统设置中开启权限后返回万物阁，系统会自动检测', { icon: '⚙️' });
    }
  }, [guideState]);

  // Escape 关闭弹层
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (guideStateRef.current) {
        setGuideState(null);
      } else if (notifPromptOpenRef.current) {
        handleNotifLater();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNotifLater]);

  const guideCopy = guideState
    ? getPermissionGuideCopy(guideState.permission, guideState.result.platform)
    : null;

  return (
    <PermissionContext.Provider value={{ openGuide, triggerStartupNotificationCheck }}>
      {children}

      {/* 统一硬件/系统权限引导弹窗 */}
      <AnimatePresence>
        {guideState && guideCopy && (
          <motion.div
            key="permission-guide-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-md p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            onClick={() => setGuideState(null)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={guideCopy.title}
              initial={{ opacity: 0, y: 20, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.97 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-sky-100/90 dark:border-slate-700/80 shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100"
            >
              <div className="px-5 pt-5 pb-4 flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-sky-500/20">
                  <PermissionIcon permission={guideState.permission} className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                    {guideCopy.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    {guideCopy.description}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setGuideState(null)}
                  className="p-2 -mr-1.5 -mt-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
                  aria-label="关闭"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-5 pb-5 space-y-4">
                <div className="rounded-2xl bg-sky-50/80 dark:bg-slate-800/75 border border-sky-100 dark:border-slate-700/80 px-3.5 py-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {guideState.result.state === 'unsupported'
                    ? '当前设备或运行环境暂不支持直接调用此能力，你可以切换其他方式继续使用。'
                    : guideCopy.hint}
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  {guideCopy.canOpenSettings && guideState.result.state !== 'unsupported' && (
                    <button
                      type="button"
                      onClick={() => void handleOpenSettingsFromGuide()}
                      className="flex-1 min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:brightness-105 text-white text-sm font-semibold shadow-md shadow-sky-500/20 flex items-center justify-center gap-1.5 transition"
                    >
                      <ExternalLink className="w-4 h-4 shrink-0" />
                      <span>去系统设置开启</span>
                    </button>
                  )}

                  {guideState.result.state !== 'unsupported' && (
                    <button
                      type="button"
                      disabled={checkingGuide}
                      onClick={() => void recheckGuidePermission(false)}
                      className={`min-h-[44px] px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5 transition disabled:opacity-60 ${
                        guideCopy.canOpenSettings
                          ? 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                          : 'flex-1 bg-gradient-to-r from-sky-500 to-cyan-500 hover:brightness-105 text-white shadow-md shadow-sky-500/20'
                      }`}
                    >
                      <RefreshCw className={`w-4 h-4 shrink-0 ${checkingGuide ? 'animate-spin' : ''}`} />
                      <span>重新检测</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setGuideState(null)}
                    className={`min-h-[44px] px-4 rounded-xl text-sm font-medium transition ${
                      guideState.result.state === 'unsupported'
                        ? 'flex-1 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                        : 'bg-slate-100/80 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    知道了
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 启动期通知权限三选一弹窗 */}
      <AnimatePresence>
        {notifPromptOpen && (
          <motion.div
            key="notif-startup-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[115] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-md p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="开启消息通知提醒"
              initial={{ opacity: 0, y: 20, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.97 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-md rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-sky-100/90 dark:border-slate-700/80 shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100"
            >
              <div className="px-5 pt-5 pb-4 flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-sky-500/25">
                  <Bell className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                    开启万物阁消息通知
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    检测到当前尚未开启通知权限。开启后可在后台及时收到群聊消息、@提及、回复及音乐控制提醒。
                  </p>
                </div>
              </div>

              <div className="px-5 pb-5 space-y-3.5">
                {notifInlineHint && (
                  <div className="rounded-2xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                    {notifInlineHint}
                  </div>
                )}

                <button
                  type="button"
                  disabled={notifActionBusy}
                  onClick={() => void handleNotifEnable()}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:brightness-105 text-white text-sm font-semibold shadow-md shadow-sky-500/25 flex items-center justify-center gap-2 transition disabled:opacity-60"
                >
                  {notifActionBusy ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>正在处理...</span>
                    </>
                  ) : notifCheckResult?.platform === 'capacitor' && notifCheckResult?.permanentlyDenied ? (
                    <>
                      <ExternalLink className="w-4 h-4" />
                      <span>去开启（打开系统通知设置）</span>
                    </>
                  ) : (
                    <span>去开启</span>
                  )}
                </button>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleNotifLater}
                    className="min-h-[42px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-medium transition"
                  >
                    稍后（下一次）
                  </button>
                  <button
                    type="button"
                    onClick={handleNotifNeverRemind}
                    className="min-h-[42px] px-3 rounded-xl bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 text-xs sm:text-sm font-medium transition"
                  >
                    不再提醒
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </PermissionContext.Provider>
  );
};
