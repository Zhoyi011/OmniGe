// client/src/components/admin/MaintenanceControl.tsx
import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import GlassDatePicker from '../common/GlassDatePicker';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

interface MaintenanceControlProps {
  isSuperAdmin: boolean;
}

const MaintenanceControl: React.FC<MaintenanceControlProps> = ({ isSuperAdmin }) => {
  const [maintenanceEnabled, setMaintenanceEnabled] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [maintenanceEndTime, setMaintenanceEndTime] = useState<Date | null>(null);
  const [togglingMaintenance, setTogglingMaintenance] = useState(false);

  // 加载维护模式状态
  const loadMaintenanceStatus = async () => {
    try {
      const res = await fetch(`${API_BASE}/admin/maintenance/status`);
      const data = await res.json();
      setMaintenanceEnabled(data.maintenanceMode);
      setMaintenanceMessage(data.message || '服务器正在维护中，请稍后再试。');
      if (data.endTime) {
        setMaintenanceEndTime(new Date(data.endTime));
      }
    } catch (error) {
      console.error('加载维护状态失败:', error);
    }
  };

  useEffect(() => {
    if (isSuperAdmin) {
      loadMaintenanceStatus();
    }
  }, [isSuperAdmin]);

  // 切换维护模式
  const [newPasscode, setNewPasscode] = useState('');
  const [savingPasscode, setSavingPasscode] = useState(false);

  const savePasscode = async () => {
    if (!newPasscode.trim() || newPasscode.trim().length < 4) {
      toast.error('通行密码长度至少为 4 位');
      return;
    }
    setSavingPasscode(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/maintenance/passcode`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ passcode: newPasscode.trim() })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || '维护通行密码已更新！');
        setNewPasscode('');
      } else {
        toast.error(data.error || '更新失败');
      }
    } catch (err) {
      toast.error('网络请求失败');
    } finally {
      setSavingPasscode(false);
    }
  };

  const toggleMaintenance = async () => {
    setTogglingMaintenance(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/maintenance/toggle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          enabled: !maintenanceEnabled,
          message: maintenanceMessage,
          endTime: maintenanceEndTime ? maintenanceEndTime.toISOString() : null
        })
      });
      const data = await res.json();
      if (res.ok) {
        setMaintenanceEnabled(!maintenanceEnabled);
        toast.success(data.message);
        window.dispatchEvent(new CustomEvent('maintenanceToggled'));
      } else {
        toast.error(data.error || '操作失败');
      }
    } catch (error) {
      toast.error('操作失败');
    } finally {
      setTogglingMaintenance(false);
    }
  };

  // 保存维护模式设置
  const saveMaintenanceSettings = async () => {
    setTogglingMaintenance(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/maintenance/settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          message: maintenanceMessage,
          endTime: maintenanceEndTime ? maintenanceEndTime.toISOString() : null
        })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success('设置已保存');
      } else {
        toast.error(data.error || '保存失败');
      }
    } catch (error) {
      toast.error('保存失败');
    } finally {
      setTogglingMaintenance(false);
    }
  };

  if (!isSuperAdmin) return null;

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6">
      <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4 flex items-center gap-2">
        <span className="text-2xl">🔧</span> 维护模式
        {maintenanceEnabled && (
          <span className="ml-2 px-2 py-0.5 text-xs bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 rounded-full">
            已开启
          </span>
        )}
      </h2>
      
      <div className="space-y-4">
        {/* 开关 */}
        <div className="flex items-center justify-between">
          <div>
            <span className="text-gray-700 dark:text-gray-300">维护模式开关</span>
            <p className="text-xs text-gray-400">开启后普通用户无法访问，仅超级管理员可登录</p>
          </div>
          <button
            onClick={toggleMaintenance}
            disabled={togglingMaintenance}
            className={`relative inline-flex h-7 w-12 items-center rounded-full transition-all duration-200 ${maintenanceEnabled ? 'bg-red-500' : 'bg-gray-300 dark:bg-gray-600'}`}
          >
            <span className={`inline-block h-5 w-5 transform rounded-full bg-white transition-all duration-200 ${maintenanceEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
          </button>
        </div>
        
        {/* 提示消息 */}
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">提示消息</label>
          <textarea
            value={maintenanceMessage}
            onChange={(e) => setMaintenanceMessage(e.target.value)}
            className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition"
            rows={2}
            placeholder="请输入维护提示信息"
            disabled={togglingMaintenance}
          />
        </div>
        
        {/* 预计恢复时间 - 使用 GlassDatePicker */}
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            预计恢复时间 <span className="text-xs text-gray-400">（可选，24小时制）</span>
          </label>
          <GlassDatePicker
            selected={maintenanceEndTime}
            onChange={setMaintenanceEndTime}
            showTimeSelect
            placeholderText="选择结束时间"
            className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none transition"
            disabled={togglingMaintenance}
          />
          <p className="text-xs text-gray-400 mt-1">设置后用户将看到倒计时</p>
        </div>

        {/* 👑 Owner 专有：维护模式 24h 通行口令设置 */}
        <div className="pt-4 border-t border-gray-100 dark:border-gray-700">
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1 flex items-center gap-1.5">
            <span>🔑</span> 24h 维护通行密码 (Owner 仅限修改)
          </label>
          <div className="flex gap-2">
            <input
              type="password"
              value={newPasscode}
              onChange={(e) => setNewPasscode(e.target.value)}
              placeholder="设置新通行密码 (至少4位)"
              className="flex-1 px-4 py-2.5 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm transition"
            />
            <button
              onClick={savePasscode}
              disabled={savingPasscode}
              className="px-4 py-2.5 bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 font-medium rounded-xl text-xs hover:opacity-90 transition disabled:opacity-50"
            >
              {savingPasscode ? '更新中...' : '修改通行口令'}
            </button>
          </div>
          <p className="text-xs text-gray-400 mt-1">任何拥有此通行口令的用户可在维护界面验证并获得 24 小时免拦截全权限。</p>
        </div>
        
        {/* 按钮 */}
        <div className="flex gap-3">
          {maintenanceEnabled && (
            <button
              onClick={saveMaintenanceSettings}
              disabled={togglingMaintenance}
              className="flex-1 bg-gradient-to-r from-blue-500 to-cyan-500 text-white py-2 rounded-xl font-medium hover:from-blue-600 hover:to-cyan-600 transition disabled:opacity-50"
            >
              {togglingMaintenance ? '保存中...' : '保存设置'}
            </button>
          )}
          <button
            onClick={toggleMaintenance}
            disabled={togglingMaintenance}
            className={`flex-1 py-2 rounded-xl font-medium transition disabled:opacity-50 ${maintenanceEnabled ? 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300' : 'bg-gradient-to-r from-blue-500 to-cyan-500 text-white hover:from-blue-600 hover:to-cyan-600'}`}
          >
            {togglingMaintenance ? '处理中...' : (maintenanceEnabled ? '关闭维护模式' : '开启维护模式')}
          </button>
        </div>
        
        {/* 预览提示 */}
        {maintenanceEnabled && (
          <div className="mt-4 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
            <p className="text-xs text-blue-600 dark:text-blue-400 flex items-center gap-1">
              <span>💡</span>
              维护模式已开启，普通用户访问时会看到维护页面。
              如有设置恢复时间，用户将看到倒计时。
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default MaintenanceControl;