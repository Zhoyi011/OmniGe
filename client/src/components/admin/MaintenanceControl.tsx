// client/src/components/admin/MaintenanceControl.tsx
// 后台维护模式控制面板：总开关、允许 Admin 在维护期间访问开关、提示消息、预计恢复时间（24h）、24h 通行密码（RPC 哈希写入）及一键清房同步

import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { KeyRound, ShieldCheck, Wrench } from 'lucide-react';
import GlassDatePicker from '../common/GlassDatePicker';
import {
  destroyAllActiveRoomsForMaintenance,
  fetchMaintenanceConfig,
  saveMaintenanceConfig,
  setMaintenancePasscode,
} from '../../services/maintenanceService';
import { useMaintenance } from '../../contexts/MaintenanceContext';
import { DEFAULT_MAINTENANCE_MESSAGE } from '../../utils/maintenanceHelpers';

interface MaintenanceControlProps {
  isSuperAdmin: boolean;
}

const MaintenanceControl: React.FC<MaintenanceControlProps> = ({ isSuperAdmin }) => {
  const { applyLocalConfig } = useMaintenance();
  const [maintenanceEnabled, setMaintenanceEnabled] = useState(false);
  const [allowAdminDuringMaintenance, setAllowAdminDuringMaintenance] = useState(true);
  const [maintenanceMessage, setMaintenanceMessage] = useState(DEFAULT_MAINTENANCE_MESSAGE);
  const [maintenanceEndTime, setMaintenanceEndTime] = useState<Date | null>(null);
  const [togglingMaintenance, setTogglingMaintenance] = useState(false);
  const [togglingAllowAdmin, setTogglingAllowAdmin] = useState(false);
  const [newPasscode, setNewPasscode] = useState('');
  const [savingPasscode, setSavingPasscode] = useState(false);

  useEffect(() => {
    if (!isSuperAdmin) return;
    let active = true;
    void fetchMaintenanceConfig().then((cfg) => {
      if (!active) return;
      setMaintenanceEnabled(cfg.enabled);
      setAllowAdminDuringMaintenance(cfg.allow_admin_during_maintenance);
      setMaintenanceMessage(cfg.message || DEFAULT_MAINTENANCE_MESSAGE);
      setMaintenanceEndTime(cfg.estimatedEnd ? new Date(cfg.estimatedEnd) : null);
    });
    return () => {
      active = false;
    };
  }, [isSuperAdmin]);

  const handleSavePasscode = async () => {
    const trimmed = newPasscode.trim();
    if (trimmed.length < 4 || trimmed.length > 64) {
      toast.error('通行密码长度需在 4 至 64 位之间');
      return;
    }
    setSavingPasscode(true);
    try {
      const res = await setMaintenancePasscode(trimmed);
      if (!res.ok) throw new Error(res.errorMessage);
      toast.success('24h 维护通行密码已安全更新');
      setNewPasscode('');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '更新通行密码失败');
    } finally {
      setSavingPasscode(false);
    }
  };

  const handleToggleAllowAdmin = async () => {
    setTogglingAllowAdmin(true);
    try {
      const nextAllow = !allowAdminDuringMaintenance;
      const res = await saveMaintenanceConfig({
        allow_admin_during_maintenance: nextAllow,
      });
      if (!res.ok || !res.config) throw new Error(res.errorMessage || '保存配置失败');
      setAllowAdminDuringMaintenance(nextAllow);
      applyLocalConfig(res.config);
      toast.success(
        nextAllow
          ? '已允许 Admin 在维护期间访问（实时生效）'
          : '已禁止 Admin 在维护期间访问（在线 Admin 将实时拦截）'
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '更新 Admin 放行策略失败');
    } finally {
      setTogglingAllowAdmin(false);
    }
  };

  const handleToggleMaintenance = async () => {
    setTogglingMaintenance(true);
    try {
      const next = !maintenanceEnabled;
      const res = await saveMaintenanceConfig({
        enabled: next,
        message: maintenanceMessage.trim() || DEFAULT_MAINTENANCE_MESSAGE,
        estimatedEnd: maintenanceEndTime ? maintenanceEndTime.toISOString() : null,
        allow_admin_during_maintenance: allowAdminDuringMaintenance,
      });
      if (!res.ok || !res.config) throw new Error(res.errorMessage || '切换维护模式失败');

      setMaintenanceEnabled(next);
      applyLocalConfig(res.config);

      if (next) {
        const cleanup = await destroyAllActiveRoomsForMaintenance();
        if (cleanup.ok) {
          const total = cleanup.destroyedVoiceRooms + cleanup.destroyedMusicRooms;
          if (total > 0) {
            toast.success(
              `已开启维护模式，并已清理 ${cleanup.destroyedVoiceRooms} 个语音房、${cleanup.destroyedMusicRooms} 个乐音房`
            );
          } else {
            toast.success('已开启维护模式，全站实时拦截已生效');
          }
        } else {
          toast.success('已开启维护模式，全站实时拦截已生效');
          if (cleanup.errorMessage) {
            toast(cleanup.errorMessage, { icon: '⚠️', duration: 6000 });
          }
        }
      } else {
        toast.success('已关闭维护模式，在线用户将实时自动恢复');
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '切换维护模式失败');
    } finally {
      setTogglingMaintenance(false);
    }
  };

  const handleSaveSettings = async () => {
    setTogglingMaintenance(true);
    try {
      const res = await saveMaintenanceConfig({
        enabled: maintenanceEnabled,
        message: maintenanceMessage.trim() || DEFAULT_MAINTENANCE_MESSAGE,
        estimatedEnd: maintenanceEndTime ? maintenanceEndTime.toISOString() : null,
        allow_admin_during_maintenance: allowAdminDuringMaintenance,
      });
      if (!res.ok || !res.config) throw new Error(res.errorMessage || '保存设置失败');
      applyLocalConfig(res.config);
      toast.success('维护模式设置已保存并实时同步');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '保存设置失败');
    } finally {
      setTogglingMaintenance(false);
    }
  };

  if (!isSuperAdmin) return null;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Wrench className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
          <span>维护模式</span>
        </h2>
        <span
          className={`px-2.5 py-0.5 text-xs font-semibold rounded-full ${
            maintenanceEnabled
              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
          }`}
        >
          {maintenanceEnabled ? '维护中' : '运行中'}
        </span>
      </div>

      {/* 维护模式总开关 */}
      <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900 dark:text-white">维护模式总开关</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
            开启后除首页（Landing Page）、owner 与 super_admin 外实时拦截，并自动关闭销毁所有语音房与乐音房。
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleToggleMaintenance()}
          disabled={togglingMaintenance}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
            maintenanceEnabled ? 'bg-rose-500' : 'bg-slate-300 dark:bg-slate-600'
          }`}
          aria-label="切换维护模式开关"
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
              maintenanceEnabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {/* 允许 Admin 在维护期间访问 */}
      <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-sky-50/70 dark:bg-sky-950/25 border border-sky-200/70 dark:border-sky-900/50">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <span>允许 Admin 在维护期间访问</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
            关闭后，普通管理员（admin）在维护期间同样会被实时拦截至维护页面；owner 与 super_admin 始终放行。
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleToggleAllowAdmin()}
          disabled={togglingAllowAdmin}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
            allowAdminDuringMaintenance ? 'bg-sky-600' : 'bg-slate-300 dark:bg-slate-600'
          }`}
          aria-label="允许 Admin 在维护期间访问"
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
              allowAdminDuringMaintenance ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {/* 提示消息 */}
      <div>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
          提示消息
        </label>
        <textarea
          value={maintenanceMessage}
          onChange={(e) => setMaintenanceMessage(e.target.value)}
          className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none transition"
          rows={3}
          placeholder="请输入维护提示信息"
          disabled={togglingMaintenance}
        />
      </div>

      {/* 预计恢复时间 */}
      <div>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
          预计恢复时间 <span className="text-xs text-slate-400">（可选，24 小时制）</span>
        </label>
        <GlassDatePicker
          selected={maintenanceEndTime}
          onChange={setMaintenanceEndTime}
          showTimeSelect
          placeholderText="选择预计恢复时间"
          className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm focus:ring-2 focus:ring-sky-500 outline-none transition"
          disabled={togglingMaintenance}
        />
        <p className="text-xs text-slate-400 mt-1">设置后维护页将展示 24 小时制时间与实时倒计时。</p>
      </div>

      {/* 24h 维护通行密码 */}
      <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
          <KeyRound className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
          <span>24h 维护通行密码</span>
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="password"
            value={newPasscode}
            onChange={(e) => setNewPasscode(e.target.value)}
            placeholder="设置新通行密码（4-64 位）"
            className="flex-1 min-w-0 px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm focus:ring-2 focus:ring-sky-500 outline-none transition"
          />
          <button
            type="button"
            onClick={() => void handleSavePasscode()}
            disabled={savingPasscode}
            className="min-h-[42px] px-4 py-2 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold rounded-xl text-xs hover:opacity-90 transition disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
          >
            {savingPasscode ? '更新中...' : '更新通行密码'}
          </button>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">
          密码仅以加盐哈希存储在私密表中，不会出现在公开配置接口；验证通过后可获 24 小时白名单通行权限。
        </p>
      </div>

      {/* 操作按钮 */}
      <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => void handleSaveSettings()}
          disabled={togglingMaintenance}
          className="flex-1 min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition disabled:opacity-50 cursor-pointer"
        >
          {togglingMaintenance ? '保存中...' : '保存文案与时间'}
        </button>
        <button
          type="button"
          onClick={() => void handleToggleMaintenance()}
          disabled={togglingMaintenance}
          className={`flex-1 min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold transition disabled:opacity-50 cursor-pointer ${
            maintenanceEnabled
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
              : 'bg-rose-600 hover:bg-rose-700 text-white'
          }`}
        >
          {togglingMaintenance
            ? '处理中...'
            : maintenanceEnabled
              ? '关闭维护模式'
              : '立即开启维护模式'}
        </button>
      </div>
    </div>
  );
};

export default MaintenanceControl;