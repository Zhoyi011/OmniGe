// client/src/components/common/NotificationSettings.tsx
import React, { useEffect, useState } from 'react';
import { notificationService } from '../../services/Notification';
import { isCapacitorNative } from '../../lib/supabase';
import toast from 'react-hot-toast';

const NotificationSettings: React.FC = () => {
  const [config, setConfig] = useState(notificationService.getConfig());
  const [permissionStatus, setPermissionStatus] = useState(() => notificationService.getPermissionStatus());
  const isNativeApk = isCapacitorNative();

  useEffect(() => {
    notificationService.initNotification();
    const syncNativePerm = () => {
      void notificationService.checkPermissionAsync().then((status) => {
        if (status) setPermissionStatus(status);
      });
    };
    const syncConfig = () => {
      setConfig(notificationService.getConfig());
    };
    syncNativePerm();
    syncConfig();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncNativePerm();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', syncNativePerm);
    window.addEventListener('omnige:notification-config-changed', syncConfig);
    const unsub = notificationService.subscribePermissionChange((nextStatus) => {
      setPermissionStatus(nextStatus);
    });
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', syncNativePerm);
      window.removeEventListener('omnige:notification-config-changed', syncConfig);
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
    if (permissionStatus !== 'granted') {
      const granted = await notificationService.requestPermission();
      setPermissionStatus(notificationService.getPermissionStatus());
      if (!granted) {
        toast('已测试声音/振动；如需弹出系统通知栏请先开启通知权限', { icon: '🔔' });
        return;
      }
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

  const requestPermission = async () => {
    const status = notificationService.getPermissionStatus();
    if (status === 'denied' && !isNativeApk) {
      toast.error('通知权限已被拒绝，请在浏览器或系统设置中允许通知');
      return;
    }
    const granted = await notificationService.requestPermission();
    const nextStatus = notificationService.getPermissionStatus();
    setPermissionStatus(nextStatus);
    if (granted) {
      toast.success('系统通知权限已开启');
    } else if (nextStatus === 'denied') {
      toast.error('通知权限已被系统拦截，请在系统应用设置中开启「万物阁」通知权限');
    } else {
      toast.error('通知权限未开启');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <span className="text-gray-700 dark:text-gray-300">系统原生通知（桌面 / APK / PWA）</span>
          <p className="text-xs text-gray-400">后台或切换群聊时弹出系统通知栏提醒</p>
        </div>
        <button
          type="button"
          onClick={() => updateConfig('desktopEnabled', !config.desktopEnabled)}
          className={`w-12 h-6 rounded-full transition ${config.desktopEnabled ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
        >
          <div className={`w-5 h-5 rounded-full bg-white transition-transform ${config.desktopEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>

      <div className="flex justify-between items-center">
        <div>
          <span className="text-gray-700 dark:text-gray-300">提示音</span>
          <p className="text-xs text-gray-400">新消息时播放声音</p>
        </div>
        <button
          type="button"
          onClick={() => updateConfig('soundEnabled', !config.soundEnabled)}
          className={`w-12 h-6 rounded-full transition ${config.soundEnabled ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
        >
          <div className={`w-5 h-5 rounded-full bg-white transition-transform ${config.soundEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>

      <div className="flex justify-between items-center">
        <div>
          <span className="text-gray-700 dark:text-gray-300">标题闪烁</span>
          <p className="text-xs text-gray-400">页面后台时闪烁标题</p>
        </div>
        <button
          type="button"
          onClick={() => updateConfig('flashTitleEnabled', !config.flashTitleEnabled)}
          className={`w-12 h-6 rounded-full transition ${config.flashTitleEnabled ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
        >
          <div className={`w-5 h-5 rounded-full bg-white transition-transform ${config.flashTitleEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>

      <div className="flex justify-between items-center">
        <div>
          <span className="text-gray-700 dark:text-gray-300">振动</span>
          <p className="text-xs text-gray-400">手机端新消息振动</p>
        </div>
        <button
          type="button"
          onClick={() => updateConfig('vibrationEnabled', !config.vibrationEnabled)}
          className={`w-12 h-6 rounded-full transition ${config.vibrationEnabled ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
        >
          <div className={`w-5 h-5 rounded-full bg-white transition-transform ${config.vibrationEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>

      <div className="pt-3 flex gap-3">
        <button
          type="button"
          onClick={() => void testNotification()}
          className="flex-1 min-h-[42px] py-2 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg text-sm font-medium"
        >
          测试通知
        </button>
        <button
          type="button"
          onClick={() => void requestPermission()}
          disabled={permissionStatus === 'unsupported' || permissionStatus === 'granted'}
          className="flex-1 min-h-[42px] py-2 bg-blue-500 text-white rounded-lg text-sm font-medium disabled:opacity-50"
        >
          {permissionStatus === 'granted' ? '已授权通知' : '开启通知权限'}
        </button>
      </div>

      <div className="text-xs text-gray-400 text-center pt-2">
        {permissionStatus === 'granted'
          ? isNativeApk
            ? '✅ 系统原生通知权限已开启（支持 Android 状态栏横幅与点击直达群聊）'
            : '✅ 系统通知权限已开启（支持桌面弹窗与安卓 PWA 通知栏）'
          : permissionStatus === 'denied'
          ? '🚫 通知权限已被系统或浏览器拦截，请在系统应用设置中允许通知'
          : permissionStatus === 'unsupported'
          ? 'ℹ️ 当前环境不支持系统弹窗通知'
          : '⚠️ 尚未授予通知权限，点击上方「开启通知权限」即可启用'}
      </div>
    </div>
  );
};

export default NotificationSettings;