// client/src/components/common/NotificationSettings.tsx
import React, { useEffect, useState } from 'react';
import { notificationService } from '../../services/Notification';
import toast from 'react-hot-toast';

const NotificationSettings: React.FC = () => {
  const [config, setConfig] = useState(notificationService.getConfig());
  const [permissionStatus, setPermissionStatus] = useState(() => notificationService.getPermissionStatus());

  useEffect(() => {
    notificationService.initNotification();
    return notificationService.subscribePermissionChange((nextStatus) => {
      setPermissionStatus(nextStatus);
    });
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
    if (permissionStatus !== 'granted') {
      const granted = await notificationService.requestPermission();
      setPermissionStatus(notificationService.getPermissionStatus());
      if (!granted) {
        toast('已测试声音/振动；如需弹出系统通知栏请先开启通知权限', { icon: '🔔' });
        return;
      }
    }
    const shown = await notificationService.showSystemNotification('万物阁测试通知', {
      body: '提示音与系统原生通知工作正常！点击可快速回到聊天大厅。',
      url: '/chat',
      silentAlert: true,
    });
    if (shown) {
      toast.success('系统通知已发送，请查看桌面或手机通知栏');
    } else {
      toast.success('测试完成，请检查声音和振动');
    }
  };

  const requestPermission = async () => {
    const status = notificationService.getPermissionStatus();
    if (status === 'unsupported') {
      toast.error('当前容器/浏览器不支持 Web 系统通知，仅支持站内提示音与标题闪烁');
      setPermissionStatus('unsupported');
      return;
    }
    if (status === 'denied') {
      toast.error('通知权限已被浏览器拒绝，请在浏览器地址栏设置或手机应用通知管理中重新开启');
      return;
    }
    const granted = await notificationService.requestPermission();
    setPermissionStatus(notificationService.getPermissionStatus());
    if (granted) {
      toast.success('系统通知权限已开启');
    } else {
      toast.error('通知权限未开启');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <span className="text-gray-700 dark:text-gray-300">系统原生通知（桌面 / 安卓 PWA）</span>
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
          ? '✅ 系统通知权限已开启（支持桌面弹窗与安卓 PWA 通知栏）'
          : permissionStatus === 'denied'
          ? '🚫 通知权限已被浏览器拦截，请在浏览器/系统设置中允许通知'
          : permissionStatus === 'unsupported'
          ? 'ℹ️ 当前环境不支持系统弹窗通知'
          : '⚠️ 尚未授予通知权限，点击上方「开启通知权限」即可启用'}
      </div>
    </div>
  );
};

export default NotificationSettings;