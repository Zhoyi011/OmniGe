// client/src/components/common/NotificationSettings.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { Bell, ExternalLink, RefreshCw } from 'lucide-react';
import { notificationService } from '../../services/Notification';
import {
  checkPermission,
  ensurePermission,
  getNotificationNeverRemind,
  openAppSystemSettings,
  setNotificationNeverRemind,
} from '../../services/permissionService';
import { isCapacitorNative } from '../../lib/supabase';
import toast from 'react-hot-toast';

const NotificationSettings: React.FC = () => {
  const [config, setConfig] = useState(notificationService.getConfig());
  const [permissionStatus, setPermissionStatus] = useState(() => notificationService.getPermissionStatus());
  const [neverRemind, setNeverRemind] = useState(() => getNotificationNeverRemind());
  const [checkingPerm, setCheckingPerm] = useState(false);
  const isNativeApk = isCapacitorNative();

  const syncRealPermission = useCallback(async (showToast = false) => {
    if (showToast) setCheckingPerm(true);
    try {
      const checked = await checkPermission('notifications');
      const nativeSynced = await notificationService.checkPermissionAsync();
      const finalStatus = checked.state === 'unsupported' ? 'unsupported' : nativeSynced || checked.state;
      const normalizedStatus = finalStatus === 'prompt' ? 'default' : finalStatus;
      setPermissionStatus(normalizedStatus);
      if (showToast) {
        if (finalStatus === 'granted') {
          toast.success('检测完成：系统通知权限已开启');
        } else if (finalStatus === 'denied') {
          toast.error('检测完成：通知权限当前被拦截');
        } else if (finalStatus === 'unsupported') {
          toast('当前环境不支持系统弹窗通知', { icon: 'ℹ️' });
        } else {
          toast('检测完成：尚未授予通知权限', { icon: '🔔' });
        }
      }
    } finally {
      if (showToast) setCheckingPerm(false);
    }
  }, []);

  useEffect(() => {
    notificationService.initNotification();
    let cancelled = false;
    const pollPermission = () => {
      void Promise.all([
        checkPermission('notifications'),
        notificationService.checkPermissionAsync(),
      ]).then(([checked, nativeSynced]) => {
        if (cancelled) return;
        const finalStatus = checked.state === 'unsupported' ? 'unsupported' : nativeSynced || checked.state;
        const normalizedStatus = finalStatus === 'prompt' ? 'default' : finalStatus;
        setPermissionStatus(normalizedStatus);
      });
    };
    const syncConfig = () => {
      setConfig(notificationService.getConfig());
    };
    const syncReminderPref = () => {
      setNeverRemind(getNotificationNeverRemind());
    };
    pollPermission();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        pollPermission();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', pollPermission);
    window.addEventListener('omnige:notification-config-changed', syncConfig);
    window.addEventListener('omnige:notification-reminder-pref-changed', syncReminderPref);
    const unsub = notificationService.subscribePermissionChange((nextStatus) => {
      setPermissionStatus(nextStatus);
    });
    return () => {
      cancelled = true;
      unsub();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', pollPermission);
      window.removeEventListener('omnige:notification-config-changed', syncConfig);
      window.removeEventListener('omnige:notification-reminder-pref-changed', syncReminderPref);
    };
  }, []);

  const updateConfig = (key: keyof typeof config, value: boolean | number) => {
    const newConfig = { ...config, [key]: value };
    setConfig(newConfig);
    notificationService.saveConfig(newConfig);
    toast.success('通知设置已保存');
  };

  const testNotification = async () => {
    notificationService.testSound();
    notificationService.testVibration();
    if (!config.desktopEnabled) {
      toast('已测试声音/振动；如需弹出系统横幅请先开启上方「系统原生通知」开关', { icon: '🔔' });
      return;
    }
    const ensured = await ensurePermission('notifications', {
      showGuideOnDenied: true,
      onRetry: () => {
        void syncRealPermission(false);
      },
    });
    await syncRealPermission(false);
    if (!ensured.granted) {
      toast('已测试声音/振动；如需弹出系统通知栏请先开启通知权限', { icon: '🔔' });
      return;
    }
    const shown = await notificationService.showSystemNotification('万物阁测试通知', {
      body: '溫迪: 提示音与系统原生通知工作正常！点击可快速回到聊天大厅。',
      url: '/chat',
      silentAlert: true,
    });
    if (shown) {
      toast.success('系统通知已发送，请查看桌面或手机通知栏');
    } else {
      toast.error('系统通知未能弹出，请检查系统应用通知权限与勿扰设置');
    }
  };

  const handleEnablePermission = async () => {
    const ensured = await ensurePermission('notifications', {
      showGuideOnDenied: true,
      onRetry: () => {
        void syncRealPermission(false);
      },
    });
    await syncRealPermission(false);
    if (ensured.granted) {
      toast.success('系统通知权限已开启');
    }
  };

  const handleOpenNativeSettings = async () => {
    const res = await openAppSystemSettings('notifications');
    if (res.opened) {
      toast('请在系统设置中开启「万物阁」通知后返回本页，系统会自动刷新状态', { icon: '⚙️' });
    } else {
      toast.error('未能直接打开系统通知设置页，请前往系统设置手动开启');
    }
  };

  const handleRestoreReminder = () => {
    setNotificationNeverRemind(false);
    setNeverRemind(false);
    toast.success('已恢复启动通知提醒，下次启动若未授权将重新提示');
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center gap-3">
        <div>
          <span className="text-gray-700 dark:text-gray-300">系统原生通知（桌面 / APK / PWA）</span>
          <p className="text-xs text-gray-400">后台或切换群聊时弹出系统通知栏提醒</p>
        </div>
        <button
          type="button"
          onClick={() => updateConfig('desktopEnabled', !config.desktopEnabled)}
          className={`w-12 h-6 shrink-0 rounded-full transition ${config.desktopEnabled ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
          aria-label="切换系统原生通知"
        >
          <div className={`w-5 h-5 rounded-full bg-white transition-transform ${config.desktopEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>

      <div className="flex justify-between items-center gap-3">
        <div>
          <span className="text-gray-700 dark:text-gray-300">提示音</span>
          <p className="text-xs text-gray-400">新消息时播放声音</p>
        </div>
        <button
          type="button"
          onClick={() => updateConfig('soundEnabled', !config.soundEnabled)}
          className={`w-12 h-6 shrink-0 rounded-full transition ${config.soundEnabled ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
          aria-label="切换提示音"
        >
          <div className={`w-5 h-5 rounded-full bg-white transition-transform ${config.soundEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>

      <div className="flex justify-between items-center gap-3">
        <div>
          <span className="text-gray-700 dark:text-gray-300">标题闪烁</span>
          <p className="text-xs text-gray-400">页面后台时闪烁标题</p>
        </div>
        <button
          type="button"
          onClick={() => updateConfig('flashTitleEnabled', !config.flashTitleEnabled)}
          className={`w-12 h-6 shrink-0 rounded-full transition ${config.flashTitleEnabled ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
          aria-label="切换标题闪烁"
        >
          <div className={`w-5 h-5 rounded-full bg-white transition-transform ${config.flashTitleEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>

      <div className="flex justify-between items-center gap-3">
        <div>
          <span className="text-gray-700 dark:text-gray-300">振动</span>
          <p className="text-xs text-gray-400">手机端新消息振动</p>
        </div>
        <button
          type="button"
          onClick={() => updateConfig('vibrationEnabled', !config.vibrationEnabled)}
          className={`w-12 h-6 shrink-0 rounded-full transition ${config.vibrationEnabled ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
          aria-label="切换振动"
        >
          <div className={`w-5 h-5 rounded-full bg-white transition-transform ${config.vibrationEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>

      <div className="pt-3 flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={() => void testNotification()}
          className="flex-1 min-w-[110px] min-h-[42px] px-3 py-2 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded-xl text-sm font-medium transition"
        >
          测试通知
        </button>

        <button
          type="button"
          onClick={() => void syncRealPermission(true)}
          disabled={checkingPerm}
          className="min-h-[42px] px-3.5 py-2 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded-xl text-sm font-medium flex items-center justify-center gap-1.5 transition disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${checkingPerm ? 'animate-spin' : ''}`} />
          <span>重新检测</span>
        </button>

        {isNativeApk && permissionStatus === 'denied' ? (
          <button
            type="button"
            onClick={() => void handleOpenNativeSettings()}
            className="flex-1 min-w-[140px] min-h-[42px] px-3 py-2 bg-blue-500 hover:bg-blue-600 text-white rounded-xl text-sm font-medium flex items-center justify-center gap-1.5 transition"
          >
            <ExternalLink className="w-4 h-4" />
            <span>去系统设置开启</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleEnablePermission()}
            disabled={permissionStatus === 'unsupported' || permissionStatus === 'granted'}
            className="flex-1 min-w-[130px] min-h-[42px] px-3 py-2 bg-blue-500 hover:bg-blue-600 text-white rounded-xl text-sm font-medium disabled:opacity-50 transition"
          >
            {permissionStatus === 'granted' ? '已授权通知' : '开启通知权限'}
          </button>
        )}
      </div>

      {/* 启动期通知提醒偏好（与「不再提醒」联动） */}
      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 px-3.5 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Bell className="w-4 h-4 text-sky-500 shrink-0" />
          <span className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
            {neverRemind
              ? '启动通知提醒：已设为「不再提醒」'
              : '启动通知提醒：未授权时将在下次启动检查提示'}
          </span>
        </div>
        {neverRemind && (
          <button
            type="button"
            onClick={handleRestoreReminder}
            className="shrink-0 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-600 text-white text-xs font-medium transition"
          >
            恢复启动提醒
          </button>
        )}
      </div>

      <div className="text-xs text-gray-400 text-center pt-1">
        {permissionStatus === 'granted'
          ? isNativeApk
            ? '✅ 系统原生通知权限已开启（支持 Android 状态栏横幅与点击直达群聊）'
            : '✅ 系统通知权限已开启（支持桌面弹窗与安卓 PWA 通知栏）'
          : permissionStatus === 'denied'
          ? isNativeApk
            ? '🚫 通知权限已被系统拦截，请点击「去系统设置开启」在万物阁应用通知页放行'
            : '🚫 通知权限已被浏览器拦截，请点击地址栏站点设置允许通知后点「重新检测」'
          : permissionStatus === 'unsupported'
          ? 'ℹ️ 当前环境不支持系统弹窗通知'
          : '⚠️ 尚未授予通知权限，点击上方「开启通知权限」即可启用'}
      </div>
    </div>
  );
};

export default NotificationSettings;