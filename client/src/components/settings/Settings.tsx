// client/src/components/settings/Settings.tsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { authApi, type User, type UserSettings, adminApi } from '../../services/api';
import { userApi } from '../../services/userApi';
import { supabase } from '../../lib/supabase';
import toast from 'react-hot-toast';
import { usePermissions } from '../../hooks/usePermissions';
import { useTheme } from '../../contexts/ThemeContext';
import { useAFK } from '../../contexts/AFKContext';
import { useLogout } from '../../contexts/LogoutContext';
import { useAppData } from '../../contexts/AppDataContext';
import NotificationSettings from '../common/NotificationSettings';
import MaintenanceScheduler from '../admin/MaintenanceScheduler';
import GlassDatePicker from '../common/GlassDatePicker';
import BirthdayPicker from '../common/BirthdayPicker';
import { LanguageSelector } from '../common/LanguageSelector';
import SmartBackButton from '../common/SmartBackButton';
import AccountSecurityPanel from './AccountSecurityPanel';
import { PWAInstallButton } from '../common/PWAStatusPrompt';
import {
  checkForAppUpdate,
  checkPWAUpdate,
  getCurrentAppVersion,
  pickRecommendedDownload,
  type UpdateCheckResult,
} from '../../services/appUpdateService';
import { getOS, getRuntimePlatform } from '../../utils/platform';
import { openLink } from '../../utils/openLink';
import { readSystemSetting, upsertSystemSetting } from '../../utils/systemSettings';
import { useI18n } from '../../i18n/I18nContext';
import {
  formatLocalDateISO,
  parseLocalDateISO,
  getZodiacByDate,
  findZodiacMeta,
  getLocalizedZodiacLabel,
  formatLocalizedDate,
} from '../../utils/zodiacHelpers';

interface InviteCode {
  _id: string;
  code: string;
  type: 'user' | 'admin' | 'super_admin';
  createdBy: { username: string; role: string };
  usedBy?: { username: string; email: string };
  usedAt?: string;
  isActive: boolean;
  expiresAt: string;
  createdAt: string;
  maxUses: number;
  usesCount: number;
}

interface NavItem {
  id: string;
  label: string;
  icon: string;
  color: string;
}

// 动画变体
const pageVariants = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.3 } },
  exit: { opacity: 0, y: -20, transition: { duration: 0.2 } }
};

const cardVariants = {
  hidden: { opacity: 0, y: 30, scale: 0.98 },
  visible: { 
    opacity: 1, 
    y: 0, 
    scale: 1, 
    transition: { duration: 0.4, type: 'spring' as const, stiffness: 100 } 
  },
  exit: { opacity: 0, scale: 0.95, transition: { duration: 0.2 } }
};

const itemVariants = {
  hidden: { opacity: 0, x: -20 },
  visible: { opacity: 1, x: 0, transition: { duration: 0.3 } }
};

const Settings: React.FC = () => {
  const navigate = useNavigate();
  const { language, t } = useI18n();
  const { logoutWithTransition } = useLogout();
  const { userInfo, refreshUserInfo } = useAppData();
  const { isAdmin, isOwner } = usePermissions();
  const { theme: currentTheme, setTheme: setCurrentTheme, toggleTheme } = useTheme();
  const { 
    setCustomTimeout, 
    isAFK, 
    afkDuration, 
    setAFKPassword, 
    afkPassword, 
    afkPasswordEnabled, 
    setAFKPasswordEnabled 
  } = useAFK();
  
  // 🔥 使用 ref 来跟踪是否已经加载过 AFK 设置，防止重复加载
  const afkSettingsLoadedRef = useRef(false);
  
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'account' | 'preferences' | 'admin'>('account');
  const [activeSection, setActiveSection] = useState<string>('maintenance');
  const contentRef = useRef<HTMLDivElement>(null);
  
  const [displayName, setDisplayName] = useState('');
  const [birthday, setBirthday] = useState<Date | null>(null);
  const [zodiac, setZodiac] = useState('');
  const [editing, setEditing] = useState(false);
  
  const [settings, setSettings] = useState<UserSettings>({
    theme: 'light',
    notifications: true,
    soundEnabled: true,
    defaultTranslate: 'off'
  });
  const [saving, setSaving] = useState(false);

  // AFK 设置
  const [afkTimeout, setAfkTimeout] = useState(5);
  const [localAfkPassword, setLocalAfkPassword] = useState('');
  const [localAfkPasswordEnabled, setLocalAfkPasswordEnabled] = useState(false);

  const [inviteCodes, setInviteCodes] = useState<InviteCode[]>([]);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [inviteType, setInviteType] = useState<'user' | 'admin' | 'super_admin'>('user');
  const [maxUses, setMaxUses] = useState(1);
  const [expiresInDays, setExpiresInDays] = useState(7);
  const [customCode, setCustomCode] = useState('');
  const [loadingInvites, setLoadingInvites] = useState(false);

  const [maintenanceEnabled, setMaintenanceEnabled] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [maintenanceEndTime, setMaintenanceEndTime] = useState<Date | null>(null);
  const [maintenanceTriggerType, setMaintenanceTriggerType] = useState<'manual' | 'schedule'>('manual');
  const [togglingMaintenance, setTogglingMaintenance] = useState(false);
  
  const [exemptAdmin, setExemptAdmin] = useState(false);
  const [togglingExempt, setTogglingExempt] = useState(false);

  // 🔑 个人 BYOK AI 密钥与接口配置
  const [geminiKeyStatus, setGeminiKeyStatus] = useState<{
    hasKey: boolean;
    maskedKey: string;
    baseUrl: string;
    model: string;
  }>({
    hasKey: false,
    maskedKey: '',
    baseUrl: '',
    model: '',
  });
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [byokBaseUrlInput, setByokBaseUrlInput] = useState('');
  const [byokModelInput, setByokModelInput] = useState('');
  const [savingGeminiKey, setSavingGeminiKey] = useState(false);

  // 🚀 PWA & 跨平台版本更新检测 States & Effects
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const currentVersion = getCurrentAppVersion();
  const runtimePlatform = getRuntimePlatform();
  const currentOS = getOS();
  const runtimeLabel =
    runtimePlatform === 'tauri'
      ? `桌面版 (${currentOS === 'windows' ? 'Windows' : currentOS === 'linux' ? 'Linux' : 'Desktop'})`
      : runtimePlatform === 'capacitor'
      ? 'Android 原生端'
      : runtimePlatform === 'pwa'
      ? 'PWA 独立应用'
      : 'Web 网页端';

  useEffect(() => {
    const checkStandalone = () => {
      const isStandaloneMode =
        window.matchMedia('(display-mode: standalone)').matches ||
        (navigator as any).standalone ||
        runtimePlatform === 'tauri' ||
        runtimePlatform === 'capacitor';
      setIsStandalone(!!isStandaloneMode);
    };

    checkStandalone();

    if ((window as any).deferredPrompt) {
      setDeferredPrompt((window as any).deferredPrompt);
    }

    const handleInstallable = () => {
      if ((window as any).deferredPrompt) {
        setDeferredPrompt((window as any).deferredPrompt);
      }
    };

    window.addEventListener('pwa-installable', handleInstallable);
    return () => {
      window.removeEventListener('pwa-installable', handleInstallable);
    };
  }, [runtimePlatform]);

  const handleCheckAppUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const [hasPwaUpdate, releaseRes] = await Promise.all([
        checkPWAUpdate(),
        checkForAppUpdate(),
      ]);
      setUpdateResult(releaseRes);
      if (hasPwaUpdate) {
        toast.success('发现新版网页离线资源，可点击右下角提示立即刷新！');
      } else if (releaseRes.status === 'update-available') {
        toast.success(`发现新版本 v${releaseRes.latestVersion}`);
      } else if (releaseRes.status === 'up-to-date') {
        toast.success(`当前已是最新版本 v${releaseRes.currentVersion}`);
      } else if (releaseRes.status === 'unconfigured') {
        toast('已完成本地 PWA 缓存核验；绑定 GitHub 仓库后可启用云端安装包检测', { icon: 'ℹ️' });
      } else if (releaseRes.status === 'error') {
        toast.error(releaseRes.errorMessage || '检查更新失败');
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const canCreateAdmin = user?.role === 'owner' || user?.role === 'super_admin';
  const canCreateSuperAdmin = user?.role === 'owner';
  const isSuperAdmin = user?.role === 'owner' || user?.role === 'super_admin';

  const adminNavItems: NavItem[] = [
    { id: 'maintenance', label: t('settings.adminNavMaint'), icon: '🔧', color: 'from-blue-500 to-cyan-500' },
    { id: 'schedule', label: t('settings.adminNavSchedule'), icon: '📅', color: 'from-purple-500 to-pink-500' },
    { id: 'invite', label: t('settings.adminNavInvite'), icon: '📨', color: 'from-emerald-500 to-teal-500' },
    { id: 'inviteList', label: t('settings.adminNavInviteList'), icon: '📋', color: 'from-indigo-500 to-purple-500' },
  ];

  const scrollToSection = (sectionId: string) => {
    setActiveSection(sectionId);
    const element = document.getElementById(`admin-section-${sectionId}`);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const loadExemptSetting = async () => {
    const { data } = await readSystemSetting<{ exemptAdmin?: boolean }>('maintenance', {});
    setExemptAdmin(data?.exemptAdmin !== false);
  };

  const toggleExemptAdmin = async () => {
    setTogglingExempt(true);
    try {
      const next = !exemptAdmin;
      const { data: prevVal } = await readSystemSetting<Record<string, unknown>>('maintenance', {});
      const res = await upsertSystemSetting('maintenance', {
        ...prevVal,
        exemptAdmin: next,
      });
      if (!res.ok) throw new Error(res.errorMessage);
      setExemptAdmin(next);
      toast.success(next ? '管理员将不受维护模式影响' : '管理员将受维护模式影响');
    } catch (err: any) {
      toast.error(err?.message || '更新白名单配置失败');
    } finally {
      setTogglingExempt(false);
    }
  };

  // 🔥 修复：使用 useRef 确保只执行一次，并移除会导致循环的依赖项
  useEffect(() => {
    loadUserData();
    if (isAdmin || isOwner) {
      loadInviteCodes();
    }
    if (isSuperAdmin) {
      loadMaintenanceStatus();
      loadExemptSetting();
    }
  }, [isAdmin, isOwner, isSuperAdmin]);

  // 🔥 修复 AFK 设置加载 - 使用 ref 防止重复执行，并且只在组件挂载时执行一次
  useEffect(() => {
    // 防止重复加载
    if (afkSettingsLoadedRef.current) return;
    afkSettingsLoadedRef.current = true;
    
    const savedAFKTimeout = localStorage.getItem('afkTimeout');
    if (savedAFKTimeout) {
      const timeout = parseInt(savedAFKTimeout, 10);
      setAfkTimeout(timeout);
      setCustomTimeout(timeout * 60);
    }
    setLocalAfkPassword(afkPassword);
    setLocalAfkPasswordEnabled(afkPasswordEnabled);
  }, []); // 🔥 空依赖数组，只在挂载时执行一次

  // 🔥 当 AFK 设置从外部变化时，同步到本地状态（不会触发循环）
  useEffect(() => {
    setLocalAfkPassword(afkPassword);
  }, [afkPassword]);

  useEffect(() => {
    setLocalAfkPasswordEnabled(afkPasswordEnabled);
  }, [afkPasswordEnabled]);

  const loadUserData = async () => {
    try {
      setLoading(true);
      const [userData, keyStatus] = await Promise.all([
        authApi.getCurrentUser(),
        userApi.getByokConfig().catch(() => ({
          hasKey: false,
          maskedKey: '',
          provider: 'gemini',
          baseUrl: '',
          model: '',
        })),
      ]);
      setUser(userData);
      setGeminiKeyStatus({
        hasKey: keyStatus.hasKey,
        maskedKey: keyStatus.maskedKey,
        baseUrl: keyStatus.baseUrl,
        model: keyStatus.model,
      });
      setByokBaseUrlInput(keyStatus.baseUrl || '');
      setByokModelInput(keyStatus.model || '');
      setDisplayName(userData.displayName || '');
      if (userData.birthday) {
        setBirthday(parseLocalDateISO(userData.birthday));
      }
      setZodiac(userData.zodiac || '');

      let defaultTranslate: 'off' | 'simplified' | 'traditional' = 'off';
      if (userData.defaultTranslate === 'simplified') {
        defaultTranslate = 'simplified';
      } else if (userData.defaultTranslate === 'traditional') {
        defaultTranslate = 'traditional';
      }

      setSettings({
        theme: userData.theme === 'dark' ? 'dark' : 'light',
        notifications: userData.notifications !== false,
        soundEnabled: userData.soundEnabled !== false,
        defaultTranslate
      });
    } catch (error) {
      console.error('加载用户数据失败:', error);
      toast.error('加载失败');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveGeminiKey = async () => {
    if (!geminiKeyInput.trim() && !geminiKeyStatus.hasKey) {
      toast.error('请先输入您的个人 API Key');
      return;
    }
    setSavingGeminiKey(true);
    try {
      const res = await userApi.saveByokConfig({
        apiKey: geminiKeyInput.trim() ? geminiKeyInput.trim() : undefined,
        baseUrl: byokBaseUrlInput.trim(),
        model: byokModelInput.trim(),
      });
      setGeminiKeyStatus({
        hasKey: res.hasKey,
        maskedKey: res.maskedKey,
        baseUrl: res.baseUrl,
        model: res.model,
      });
      setGeminiKeyInput('');
      toast.success('个人 BYOK 接口配置已加密保存至云端');
    } catch (err: any) {
      toast.error(err?.message || '保存密钥失败');
    } finally {
      setSavingGeminiKey(false);
    }
  };

  const handleClearGeminiKey = async () => {
    setSavingGeminiKey(true);
    try {
      await userApi.clearByokConfig();
      setGeminiKeyStatus({ hasKey: false, maskedKey: '', baseUrl: '', model: '' });
      setByokBaseUrlInput('');
      setByokModelInput('');
      toast.success('已清除个人 BYOK 密钥配置');
    } catch (err: any) {
      toast.error(err?.message || '清除密钥失败');
    } finally {
      setSavingGeminiKey(false);
    }
  };

  const loadInviteCodes = async () => {
    try {
      setLoadingInvites(true);
      const codes = await adminApi.getInviteCodes();
      setInviteCodes(codes);
    } catch (error) {
      console.error('加载邀请码失败:', error);
    } finally {
      setLoadingInvites(false);
    }
  };

  const loadMaintenanceStatus = async () => {
    const { data: val } = await readSystemSetting<{
      enabled?: boolean;
      message?: string;
      triggerType?: string;
      estimatedEnd?: string | null;
    }>('maintenance', {});
    setMaintenanceEnabled(Boolean(val?.enabled));
    setMaintenanceMessage(val?.message || '系统正在常规巡检中，请稍后再试。');
    setMaintenanceTriggerType(val?.triggerType === 'schedule' ? 'schedule' : 'manual');
    setMaintenanceEndTime(val?.estimatedEnd ? new Date(val.estimatedEnd) : null);
  };

  const toggleMaintenance = async () => {
    setTogglingMaintenance(true);
    try {
      const next = !maintenanceEnabled;
      const { data: prevVal } = await readSystemSetting<Record<string, unknown>>('maintenance', {});
      const res = await upsertSystemSetting('maintenance', {
        ...prevVal,
        enabled: next,
        message: maintenanceMessage || '系统维护中，请稍后再试。',
        estimatedEnd: maintenanceEndTime ? maintenanceEndTime.toISOString() : null,
        triggerType: 'manual',
        exemptAdmin,
      });
      if (!res.ok) throw new Error(res.errorMessage);
      setMaintenanceEnabled(next);
      toast.success(next ? '已开启系统维护模式' : '已关闭系统维护模式');
    } catch (err: any) {
      toast.error(err?.message || '切换维护模式失败');
    } finally {
      setTogglingMaintenance(false);
    }
  };

  const saveMaintenanceSettings = async () => {
    setTogglingMaintenance(true);
    try {
      const { data: prevVal } = await readSystemSetting<Record<string, unknown>>('maintenance', {});
      const res = await upsertSystemSetting('maintenance', {
        ...prevVal,
        enabled: maintenanceEnabled,
        message: maintenanceMessage || '系统维护中，请稍后再试。',
        estimatedEnd: maintenanceEndTime ? maintenanceEndTime.toISOString() : null,
        triggerType: maintenanceTriggerType,
        exemptAdmin,
      });
      if (!res.ok) throw new Error(res.errorMessage);
      toast.success('维护配置已保存至云端');
    } catch (err: any) {
      toast.error(err?.message || '保存维护配置失败');
    } finally {
      setTogglingMaintenance(false);
    }
  };

  const calculateZodiacFromDate = (date: Date | null) => {
    const meta = getZodiacByDate(date);
    return meta ? meta.zhCN : '';
  };

  const handleBirthdayChange = (date: Date | null) => {
    setBirthday(date);
    const newZodiac = calculateZodiacFromDate(date);
    setZodiac(newZodiac);
  };

  const handleSaveAccount = async () => {
    setSaving(true);
    try {
      const birthdayStr = birthday ? formatLocalDateISO(birthday) : null;
      const res = await userApi.updateProfile({
        displayName,
        birthday: birthdayStr,
        zodiac,
      });
      setUser(res.user);
      toast.success('个人资料已保存至云端');
      setEditing(false);
    } catch (error: any) {
      toast.error(error?.message || '保存资料失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async () => {
    setSaving(true);
    try {
      await authApi.updateSettings({
        theme: settings.theme,
        notifications: settings.notifications,
        soundEnabled: settings.soundEnabled,
        defaultTranslate: settings.defaultTranslate
      });
      toast.success('设置已保存');
    } catch (error) {
      toast.error('保存设置失败');
    } finally {
      setSaving(false);
    }
  };

  const handleThemeToggle = () => {
    const newTheme = currentTheme === 'light' ? 'dark' : 'light';
    setCurrentTheme(newTheme);
    setSettings({ ...settings, theme: newTheme });
  };

  const handleAFKTimeoutChange = (minutes: number) => {
    setAfkTimeout(minutes);
    setCustomTimeout(minutes * 60);
    localStorage.setItem('afkTimeout', minutes.toString());
    toast.success(`AFK 超时已设为 ${minutes} 分钟`);
  };

  const handleAFKPasswordChange = (password: string) => {
    setLocalAfkPassword(password);
    setAFKPassword(password);
    toast.success('AFK 解锁密码已保存');
  };

  const handleAFKPasswordEnabledChange = () => {
    const newValue = !localAfkPasswordEnabled;
    setLocalAfkPasswordEnabled(newValue);
    setAFKPasswordEnabled(newValue);
    toast.success(newValue ? 'AFK 密码保护已开启' : 'AFK 密码保护已关闭');
  };

  const handleCreateInviteCode = async () => {
    setCreatingInvite(true);
    try {
      const res = await adminApi.generateInviteCode(
        customCode.trim() || undefined,
        inviteType,
        expiresInDays,
        maxUses
      );
      toast.success(`邀请码创建成功: ${res.code}`);
      setCustomCode('');
      await loadInviteCodes();
    } catch (err: any) {
      toast.error(err?.message || '创建邀请码失败');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleDeleteInviteCode = async (codeId: string) => {
    try {
      await adminApi.deleteInviteCode(codeId);
      setInviteCodes((prev) => prev.filter((c) => c._id !== codeId));
      toast.success('邀请码已删除');
    } catch (err: any) {
      toast.error(err?.message || '删除失败');
    }
  };

  const getZodiacIcon = (zodiacName: string) => {
    return findZodiacMeta(zodiacName)?.icon || '✨';
  };

  const getZodiacColor = (zodiacName: string) => {
    return findZodiacMeta(zodiacName)?.color || 'from-gray-400 to-gray-500';
  };

  const getInviteTypeDisplay = (type: string) => {
    switch (type) {
      case 'super_admin': return { text: '超级管理员', color: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400', icon: '👑' };
      case 'admin': return { text: '管理员', color: 'bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400', icon: '⚙️' };
      default: return { text: '普通用户', color: 'bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400', icon: '👤' };
    }
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800 flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 border-2 border-purple-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-gray-400 dark:text-gray-500">{t('common.loading')}</p>
        </div>
      </div>
    );
  }

  return (
    <motion.div
      initial="initial"
      animate="animate"
      exit="exit"
      variants={pageVariants}
      className="min-h-[100dvh] overflow-x-hidden bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800"
    >
      {/* 头部 */}
      <div className="bg-white/90 dark:bg-gray-900/90 backdrop-blur-md border-b border-gray-100 dark:border-gray-800 sticky top-0 z-30 transition-all">
        <div className="max-w-4xl mx-auto px-3 sm:px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <SmartBackButton
              fallback="/chat"
              variant="ghost"
              title={t('common.back')}
              ariaLabel={t('common.back')}
            />
            <h1 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white truncate">{t('settings.title')}</h1>
          </div>
          
          <div className="flex gap-1 bg-gray-100/80 dark:bg-gray-800/80 p-1 rounded-xl max-w-full overflow-x-auto">
            <button
              onClick={() => setActiveTab('account')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 ${
                activeTab === 'account' 
                  ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm' 
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {t('settings.tabAccount')}
            </button>
            <button
              onClick={() => setActiveTab('preferences')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 ${
                activeTab === 'preferences' 
                  ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm' 
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {t('settings.tabPreferences')}
            </button>
            {(isAdmin || isOwner) && (
              <button
                onClick={() => setActiveTab('admin')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 ${
                  activeTab === 'admin' 
                    ? 'bg-white dark:bg-gray-700 text-purple-600 dark:text-purple-400 shadow-sm' 
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                👑 {t('settings.tabAdmin')}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-6">
        <AnimatePresence mode="wait">
          {/* 账号设置 */}
          {activeTab === 'account' && (
            <motion.div
              key="account"
              initial="hidden"
              animate="visible"
              exit="exit"
              variants={cardVariants}
              className="space-y-6"
            >
              {/* 账号信息卡片 */}
              <motion.div variants={itemVariants} className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6">
                <div className="flex justify-between items-center mb-4">
                  <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200">{t('settings.accountInfo')}</h2>
                  {!editing ? (
                    <button onClick={() => setEditing(true)} className="text-sm text-blue-500 hover:text-blue-600 transition">
                      {t('common.edit')}
                    </button>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          setEditing(false);
                          setDisplayName(user?.displayName || '');
                          setBirthday(user?.birthday ? parseLocalDateISO(user.birthday) : null);
                        }}
                        className="text-sm text-gray-500 hover:text-gray-600 transition"
                      >
                        {t('common.cancel')}
                      </button>
                      <button onClick={handleSaveAccount} disabled={saving} className="text-sm text-blue-500 hover:text-blue-600 transition disabled:opacity-50">
                        {saving ? t('common.saving') : t('common.save')}
                      </button>
                    </div>
                  )}
                </div>
                
                <div className="space-y-4">
                  <div className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-700">
                    <span className="text-gray-500 dark:text-gray-400">{t('settings.username')}</span>
                    <span className="text-gray-800 dark:text-gray-200">{user?.username}</span>
                  </div>
                  
                  <div className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-700">
                    <span className="text-gray-500 dark:text-gray-400">{t('settings.email')}</span>
                    <span className="text-gray-800 dark:text-gray-200">{user?.email || t('settings.unbound')}</span>
                  </div>
                  
                  <div className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-700">
                    <span className="text-gray-500 dark:text-gray-400">{t('settings.nickname')}</span>
                    {editing ? (
                      <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="px-2 py-1 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                        placeholder={t('settings.nicknamePlaceholder')}
                      />
                    ) : (
                      <span className="text-gray-800 dark:text-gray-200">{displayName || t('settings.notSet')}</span>
                    )}
                  </div>
                  
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 py-2 border-b border-gray-100 dark:border-gray-700">
                    <span className="text-gray-500 dark:text-gray-400 shrink-0">
                      {t('settings.birthday', '生日')}
                    </span>
                    {editing ? (
                      <div className="w-full sm:w-72">
                        <BirthdayPicker
                          value={birthday}
                          onChange={(_iso, d) => handleBirthdayChange(d)}
                          placeholder={t('birthday.placeholder', '选择生日')}
                          showZodiacBadge={false}
                        />
                      </div>
                    ) : (
                      <span className="text-gray-800 dark:text-gray-200">
                        {birthday ? formatLocalizedDate(birthday, language) : t('settings.notSet', '未设置')}
                      </span>
                    )}
                  </div>

                  <div className="flex justify-between items-center py-2">
                    <span className="text-gray-500 dark:text-gray-400">
                      {t('settings.zodiac', '星座')}
                    </span>
                    {zodiac ? (
                      <div className="flex items-center gap-2">
                        <div className={`w-8 h-8 rounded-full bg-gradient-to-r ${getZodiacColor(zodiac)} flex items-center justify-center text-white text-sm shadow-md`}>
                          {getZodiacIcon(zodiac)}
                        </div>
                        <span className="text-gray-800 dark:text-gray-200 font-medium">
                          {getLocalizedZodiacLabel(zodiac, language)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-gray-400">{t('settings.notSet', '未设置')}</span>
                    )}
                  </div>
                </div>
              </motion.div>


              {/* 账户信息卡片 */}
              <motion.div variants={itemVariants} className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6">
                <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4">{t('settings.accountMeta')}</h2>
                <div className="space-y-3">
                  <div className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-700">
                    <span className="text-gray-500 dark:text-gray-400">{t('settings.rolePermission')}</span>
                    <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                      user?.role === 'owner' ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-white' :
                      user?.role === 'super_admin' ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-white' :
                      user?.role === 'admin' ? 'bg-gradient-to-r from-purple-400 to-pink-500 text-white' :
                      'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400'
                    }`}>
                      {user?.role === 'owner' && t('settings.roleOwner')}
                      {user?.role === 'super_admin' && t('settings.roleOwner')}
                      {user?.role === 'admin' && t('settings.roleAdmin')}
                      {user?.role === 'user' && t('settings.roleUser')}
                    </span>
                  </div>
                  <div className="flex justify-between items-center py-2">
                    <span className="text-gray-500 dark:text-gray-400">{t('settings.registerTime')}</span>
                    <span className="text-gray-800 dark:text-gray-200">
                      {user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : t('common.unknown')}
                    </span>
                  </div>
                  {(user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'owner') && (
                    <div className="pt-3 border-t border-dashed border-gray-100 dark:border-gray-700 flex justify-center">
                      <button
                        onClick={() => navigate('/admin/dashboard')}
                        className="w-full py-2.5 px-4 bg-gradient-to-r from-amber-500 to-orange-500 text-white rounded-xl text-sm font-semibold shadow-md hover:opacity-90 transition flex items-center justify-center gap-2"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                        </svg>
                        {t('settings.enterAdmin')}
                      </button>
                    </div>
                  )}
                </div>
              </motion.div>

              {/* 🔑 AI 个人密钥配置 (BYOK) */}
              <motion.div variants={itemVariants} className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-2">
                      <span>✨</span> {t('settings.byokTitle')}
                    </h2>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      {t('settings.byokDesc')}
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold shrink-0 ${
                      geminiKeyStatus.hasKey
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                        : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                    }`}
                  >
                    {geminiKeyStatus.hasKey ? t('settings.byokBound') : t('settings.byokUnbound')}
                  </span>
                </div>

                {geminiKeyStatus.hasKey && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-800/40 flex items-center justify-between gap-2">
                    <div className="text-xs text-emerald-700 dark:text-emerald-300 truncate">
                      {t('settings.byokCurrentKey')}<code className="font-mono font-semibold">{geminiKeyStatus.maskedKey}</code>
                      {geminiKeyStatus.model && (
                        <span className="ml-2 opacity-80">· {t('settings.byokModelPrefix')}: {geminiKeyStatus.model}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleClearGeminiKey}
                      disabled={savingGeminiKey}
                      className="text-xs text-rose-500 hover:text-rose-600 font-medium px-2 py-1 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-900/20 transition disabled:opacity-50 shrink-0"
                    >
                      {t('settings.clearByok')}
                    </button>
                  </div>
                )}

                <div className="space-y-2.5">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="password"
                      value={geminiKeyInput}
                      onChange={(e) => setGeminiKeyInput(e.target.value)}
                      placeholder={
                        geminiKeyStatus.hasKey
                          ? t('settings.byokKeyPlaceholderUpdate')
                          : t('settings.byokKeyPlaceholderNew')
                      }
                      className="flex-1 min-h-[42px] px-3.5 py-2 border border-gray-200 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-900 text-sm text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      onClick={handleSaveGeminiKey}
                      disabled={savingGeminiKey || (!geminiKeyInput.trim() && !geminiKeyStatus.hasKey)}
                      className="min-h-[42px] px-5 py-2 bg-gradient-to-r from-sky-500 to-cyan-500 text-white text-sm font-semibold rounded-xl hover:brightness-105 transition disabled:opacity-50 shrink-0"
                    >
                      {savingGeminiKey ? t('common.saving') : t('settings.saveConfig')}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="url"
                      value={byokBaseUrlInput}
                      onChange={(e) => setByokBaseUrlInput(e.target.value)}
                      placeholder={t('settings.byokBaseUrlPlaceholder')}
                      className="min-h-[40px] px-3.5 py-2 border border-gray-200 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-900 text-xs text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                    <input
                      type="text"
                      value={byokModelInput}
                      onChange={(e) => setByokModelInput(e.target.value)}
                      placeholder={t('settings.byokModelPlaceholder')}
                      className="min-h-[40px] px-3.5 py-2 border border-gray-200 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-900 text-xs text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>
              </motion.div>

              {/* 🔐 账号安全与多身份绑定管理 */}
              <motion.div variants={itemVariants}>
                <AccountSecurityPanel currentEmail={user?.email} />
              </motion.div>

              {/* 退出登录按钮 */}
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => logoutWithTransition()}
                className="w-full bg-gradient-to-r from-red-500 to-rose-600 text-white py-3 rounded-xl font-medium hover:from-red-600 hover:to-rose-700 transition shadow-md"
              >
                {t('nav.logout')}
              </motion.button>
            </motion.div>
          )}

          {/* 偏好设置 */}
          {activeTab === 'preferences' && (
            <motion.div
              key="preferences"
              initial="hidden"
              animate="visible"
              exit="exit"
              variants={cardVariants}
              className="space-y-6"
            >
              <motion.div variants={itemVariants} className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6">
                <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4">{t('settings.tabPreferences')}</h2>
                <div className="space-y-4">
                  {/* 界面语言 */}
                  <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                    <div>
                      <span className="text-gray-700 dark:text-gray-300 font-medium flex items-center gap-1.5">
                        🌐 {t('settings.systemLanguage')}
                      </span>
                      <p className="text-xs text-gray-400">{t('settings.systemLanguageDesc')}</p>
                    </div>
                    <div className="w-40">
                      <LanguageSelector variant="inline" />
                    </div>
                  </div>

                  {/* 深色模式 */}
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700 dark:text-gray-300">🌙 {t('settings.darkMode')}</span>
                    <button onClick={handleThemeToggle} className={`w-12 h-6 rounded-full transition-all duration-200 ${currentTheme === 'dark' ? 'bg-gradient-to-r from-blue-500 to-cyan-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                      <div className={`w-5 h-5 rounded-full bg-white shadow-md transition-all duration-200 ${currentTheme === 'dark' ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </div>
                  
                  {/* 消息通知 */}
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700 dark:text-gray-300">🔔 {t('settings.notifications')}</span>
                    <button onClick={() => setSettings({ ...settings, notifications: !settings.notifications })} className={`w-12 h-6 rounded-full transition-all duration-200 ${settings.notifications ? 'bg-gradient-to-r from-blue-500 to-cyan-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                      <div className={`w-5 h-5 rounded-full bg-white shadow-md transition-all duration-200 ${settings.notifications ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </div>
                  
                  {/* 音效 */}
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700 dark:text-gray-300">🎵 {t('settings.sound')}</span>
                    <button onClick={() => setSettings({ ...settings, soundEnabled: !settings.soundEnabled })} className={`w-12 h-6 rounded-full transition-all duration-200 ${settings.soundEnabled ? 'bg-gradient-to-r from-blue-500 to-cyan-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                      <div className={`w-5 h-5 rounded-full bg-white shadow-md transition-all duration-200 ${settings.soundEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </div>
                  
                  {/* 简繁转换默认 */}
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700 dark:text-gray-300">🌐 {t('settings.defaultTranslate')}</span>
                    <select
                      value={settings.defaultTranslate}
                      onChange={(e) => setSettings({ ...settings, defaultTranslate: e.target.value as 'off' | 'simplified' | 'traditional' })}
                      className="px-3 py-1 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                    >
                      <option value="off">{t('settings.translateOff')}</option>
                      <option value="simplified">{t('settings.translateSimp')}</option>
                      <option value="traditional">{t('settings.translateTrad')}</option>
                    </select>
                  </div>

                  {/* 翻译目标语言 */}
                  <div className="flex justify-between items-center pt-2 border-t border-gray-100 dark:border-gray-700">
                    <div>
                      <span className="text-gray-700 dark:text-gray-300">🌍 {t('settings.messageTranslate')}</span>
                      <p className="text-xs text-gray-400">{t('settings.messageTranslateDesc')}</p>
                    </div>
                    <select
                      value={localStorage.getItem('translateTargetLang') || 'zh'}
                      onChange={(e) => {
                        const lang = e.target.value;
                        localStorage.setItem('translateTargetLang', lang);
                        const langNames: Record<string, string> = {
                          'zh': '简体中文',
                          'zh-TW': '繁體中文',
                          'en': 'English',
                          'ja': '日本語',
                          'ko': '한국어',
                          'fr': 'Français',
                          'de': 'Deutsch',
                          'es': 'Español'
                        };
                        toast.success(`${t('settings.messageTranslate')}: ${langNames[lang] || lang}`);
                      }}
                      className="px-3 py-1 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                    >
                      <option value="zh">简体中文</option>
                      <option value="zh-TW">繁體中文</option>
                      <option value="en">English</option>
                      <option value="ja">日本語</option>
                      <option value="ko">한국어</option>
                      <option value="fr">Français</option>
                      <option value="de">Deutsch</option>
                      <option value="es">Español</option>
                    </select>
                  </div>

                  {/* AFK 超时设置 */}
                  <div className="flex justify-between items-center pt-2 border-t border-gray-100 dark:border-gray-700">
                    <div>
                      <span className="text-gray-700 dark:text-gray-300">😴 {t('settings.afkTitle')}</span>
                      <p className="text-xs text-gray-400">{t('settings.afkDesc')}</p>
                    </div>
                    <select
                      value={afkTimeout}
                      onChange={(e) => handleAFKTimeoutChange(Number(e.target.value))}
                      className="px-3 py-1 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                    >
                      <option value={1}>{t('settings.afkMinutes', { m: 1 })}</option>
                      <option value={3}>{t('settings.afkMinutes', { m: 3 })}</option>
                      <option value={5}>{t('settings.afkMinutes', { m: 5 })}</option>
                      <option value={10}>{t('settings.afkMinutes', { m: 10 })}</option>
                      <option value={15}>{t('settings.afkMinutes', { m: 15 })}</option>
                      <option value={30}>{t('settings.afkMinutes', { m: 30 })}</option>
                      <option value={60}>{t('settings.afkMinutes', { m: 60 })}</option>
                    </select>
                  </div>

                  {/* 🔐 AFK 密码保护开关 */}
                  <div className="flex justify-between items-center pt-2 border-t border-gray-100 dark:border-gray-700">
                    <div>
                      <span className="text-gray-700 dark:text-gray-300">🔐 {t('settings.afkPassword')}</span>
                      <p className="text-xs text-gray-400">{t('settings.afkPasswordDesc')}</p>
                    </div>
                    <button
                      onClick={handleAFKPasswordEnabledChange}
                      className={`w-12 h-6 rounded-full transition-all duration-200 ${localAfkPasswordEnabled ? 'bg-gradient-to-r from-orange-500 to-red-500' : 'bg-gray-300 dark:bg-gray-600'}`}
                    >
                      <div className={`w-5 h-5 rounded-full bg-white shadow-md transition-all duration-200 ${localAfkPasswordEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </div>

                  {/* 🔑 AFK 解锁密码（仅在开启密码保护时显示） */}
                  {localAfkPasswordEnabled && (
                    <div className="flex justify-between items-center">
                      <div>
                        <span className="text-gray-700 dark:text-gray-300">🔑 {t('settings.afkUnlockPass')}</span>
                        <p className="text-xs text-gray-400">{t('settings.afkPassHint')}</p>
                      </div>
                      <input
                        type="password"
                        value={localAfkPassword}
                        onChange={(e) => handleAFKPasswordChange(e.target.value)}
                        placeholder={t('settings.afkPassDefault')}
                        className="px-3 py-1 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white w-32"
                      />
                    </div>
                  )}

                  {/* ✨ 新手引导设置 */}
                  <div className="flex justify-between items-center pt-2 border-t border-gray-100 dark:border-gray-700 gap-3">
                    <div className="min-w-0">
                      <span className="text-gray-700 dark:text-gray-300">✨ {t('settings.onboardingTitle')}</span>
                      <p className="text-xs text-gray-400">{t('settings.onboardingDesc')}</p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await userApi.updateProfile({ onboarded: false, isTourCompleted: false });
                          const uid = userInfo?._id;
                          localStorage.removeItem('hasSeenLobbyTour');
                          localStorage.removeItem('hasSeenRoomTour');
                          localStorage.removeItem('hasSeenChatTour');
                          localStorage.removeItem('has_seen_guide_v1');
                          localStorage.removeItem('hasCompletedDesktopTour_v1');
                          if (uid) {
                            localStorage.removeItem(`hasSeenLobbyTour_${uid}`);
                            localStorage.removeItem(`hasSeenRoomTour_${uid}`);
                          }
                          await refreshUserInfo();
                          toast.success(t('common.success'));
                          navigate('/chat');
                        } catch {
                          toast.error(t('common.error'));
                        }
                      }}
                      className="px-3 py-1.5 min-h-[36px] text-xs bg-gradient-to-r from-purple-500 to-pink-500 text-white font-medium rounded-xl hover:opacity-90 active:scale-95 transition-all shadow whitespace-nowrap shrink-0"
                    >
                      🔄 {t('settings.resetOnboarding')}
                    </button>
                  </div>

                  {/* 当前 AFK 状态显示 */}
                  {isAFK && (
                    <div className="mt-2 p-2 bg-orange-50 dark:bg-orange-900/20 rounded-lg">
                      <p className="text-sm text-orange-600 dark:text-orange-400 flex items-center gap-2">
                        <span>🔴</span>
                        {t('settings.afkActiveBanner', { m: Math.floor(afkDuration / 60), s: afkDuration % 60 })}
                      </p>
                    </div>
                  )}
                </div>
                
                <button onClick={handleSaveSettings} disabled={saving} className="mt-4 w-full bg-gradient-to-r from-blue-500 to-cyan-600 text-white py-2 rounded-xl font-medium hover:from-blue-600 hover:to-cyan-700 transition disabled:opacity-50 shadow-md">
                  {saving ? t('common.saving') : t('settings.saveSettings')}
                </button>
              </motion.div>

              <motion.div variants={itemVariants} className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6">
                <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4">🔔 {t('settings.notificationSettings')}</h2>
                <NotificationSettings />
              </motion.div>

              {/* 📥 跨平台客户端安装、PWA 与真实版本检测 */}
              <motion.div variants={itemVariants} className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6">
                <div className="flex items-center justify-between gap-2 mb-4">
                  <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-2">
                    <span>📲</span> {t('settings.pwaTitle')}
                  </h2>
                  <span className="text-xs font-mono px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                    v{currentVersion} · {runtimeLabel}
                  </span>
                </div>

                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-gray-50 dark:bg-gray-900/40 border border-gray-100 dark:border-gray-700/50">
                    <div className="flex items-start gap-3">
                      <div className="text-2xl mt-0.5">
                        {isStandalone ? '✨' : 'ℹ️'}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-medium text-gray-800 dark:text-gray-200">
                          {isStandalone ? t('settings.pwaInstalled') : t('settings.pwaBrowser')}
                        </h3>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">
                          {isStandalone ? t('settings.pwaInstalledDesc') : t('settings.pwaBrowserDesc')}
                        </p>
                      </div>
                    </div>
                  </div>

                  {!isStandalone && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-2">
                        <PWAInstallButton className="w-full" />
                      </div>
                      {!deferredPrompt && (
                        <div className="border border-dashed border-gray-200 dark:border-gray-700 rounded-xl p-4">
                          <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 flex items-center gap-1.5">
                            <span>🍏</span> iOS (Safari):
                          </h4>
                          <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                            Share (📤) → Add to Home Screen (➕) → Add
                          </p>
                          <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-800">
                            <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1 flex items-center gap-1.5">
                              <span>🤖</span> Android / PC (Chrome / Edge):
                            </h4>
                            <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                              Browser Menu (┇) → Install App / Add to Home Screen
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {isStandalone && (
                    <div className="flex items-center gap-2 p-3 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/30 rounded-xl">
                      <span className="text-emerald-500 text-lg">✓</span>
                      <p className="text-xs text-emerald-700 dark:text-emerald-400">
                        {t('settings.pwaReadyNote')}
                      </p>
                    </div>
                  )}

                  {/* 🔄 真实版本检查（直连 GitHub Release 与 PWA Service Worker） */}
                  <div className="pt-3 border-t border-gray-100 dark:border-gray-700 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-sm font-medium text-gray-800 dark:text-gray-200">
                          🔄 版本更新检测
                        </h3>
                        <p className="text-xs text-gray-400 mt-0.5">
                          检查 GitHub Release 最新客户端或 PWA 离线缓存版本
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleCheckAppUpdate}
                        disabled={checkingUpdate}
                        className="px-3.5 py-2 min-h-[38px] text-xs font-semibold rounded-xl bg-sky-500 hover:bg-sky-600 text-white shadow-sm disabled:opacity-50 whitespace-nowrap shrink-0 transition"
                      >
                        {checkingUpdate ? '检查中...' : '检查更新'}
                      </button>
                    </div>

                    {updateResult && (
                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/70 text-xs space-y-2">
                        {updateResult.status === 'unconfigured' && (
                          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                            ℹ️ 当前构建尚未绑定 GitHub 发布仓库（`VITE_GITHUB_REPO`），已完成本地 PWA 缓存核验；绑定仓库后可自动拉取 APK / 桌面端更新。
                          </p>
                        )}
                        {updateResult.status === 'up-to-date' && (
                          <p className="text-emerald-600 dark:text-emerald-400 font-medium">
                            ✅ 当前已是最新版本（v{updateResult.currentVersion}）。
                          </p>
                        )}
                        {updateResult.status === 'error' && (
                          <p className="text-rose-500">
                            ⚠️ 检查更新失败：{updateResult.errorMessage || '网络异常，请稍后再试'}
                          </p>
                        )}
                        {updateResult.status === 'update-available' && (
                          <div className="space-y-2">
                            <p className="text-sky-600 dark:text-sky-400 font-bold">
                              🚀 发现新版本：v{updateResult.latestVersion}（当前 v{updateResult.currentVersion}）
                            </p>
                            {updateResult.releaseNotes && (
                              <p className="text-slate-500 dark:text-slate-400 line-clamp-3 whitespace-pre-line">
                                {updateResult.releaseNotes}
                              </p>
                            )}
                            <div className="flex flex-wrap gap-2 pt-1">
                              {(() => {
                                const rec = pickRecommendedDownload(updateResult.assets, updateResult.os);
                                const targetUrl = rec.url || updateResult.releaseUrl;
                                return targetUrl ? (
                                  <button
                                    type="button"
                                    onClick={() => openLink(targetUrl)}
                                    className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-600 text-white font-semibold transition"
                                  >
                                    {rec.url ? rec.label : '前往 Release 下载'}
                                  </button>
                                ) : null;
                              })()}
                              {updateResult.releaseUrl && (
                                <button
                                  type="button"
                                  onClick={() => openLink(updateResult.releaseUrl!)}
                                  className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium transition"
                                >
                                  查看更新日志
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}

          {/* 管理面板 */}
          {(isAdmin || isOwner) && activeTab === 'admin' && (
            <motion.div
              key="admin"
              initial="hidden"
              animate="visible"
              exit="exit"
              variants={cardVariants}
              className="flex flex-col lg:flex-row gap-6"
            >
              {/* 移动端/平板端快速导航 */}
              <div className="block lg:hidden w-full overflow-x-auto pb-2 scrollbar-none sticky top-16 bg-gradient-to-b from-gray-50 to-transparent dark:from-gray-900 z-10 py-1">
                <div className="flex gap-2 px-1">
                  {adminNavItems.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => scrollToSection(item.id)}
                      className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shadow-sm transition-all duration-200 ${
                        activeSection === item.id
                          ? `bg-gradient-to-r ${item.color} text-white`
                          : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-100 dark:border-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      <span>{item.icon}</span>
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* 左侧目录导航 */}
              <div className="hidden lg:block w-64 flex-shrink-0 sticky top-24 h-fit">
                <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg p-4 border border-gray-100 dark:border-gray-700">
                  <div className="flex items-center gap-2 mb-4 px-2 pb-2 border-b border-gray-100 dark:border-gray-700">
                    <span className="text-lg">📋</span>
                    <h3 className="text-sm font-semibold text-gray-600 dark:text-gray-400">{t('settings.adminQuickNav')}</h3>
                  </div>
                  <div className="space-y-1.5">
                    {adminNavItems.map((item) => (
                      <button
                        key={item.id}
                        onClick={() => scrollToSection(item.id)}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all duration-200 ${
                          activeSection === item.id
                            ? `bg-gradient-to-r ${item.color} text-white shadow-md`
                            : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                        }`}
                      >
                        <span className="text-lg">{item.icon}</span>
                        <span className="font-medium">{item.label}</span>
                        {activeSection === item.id && <span className="ml-auto text-xs opacity-70">●</span>}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 右侧内容区 */}
              <div ref={contentRef} className="flex-1 space-y-6">
                {/* 维护模式控制 */}
                {isSuperAdmin && (
                  <div id="admin-section-maintenance" className="scroll-mt-20">
                    <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-xl overflow-hidden border border-gray-100 dark:border-gray-700 transition-all">
                      {/* 头部渐变栏 */}
                      <div className="bg-gradient-to-r from-indigo-500 via-blue-500 to-cyan-500 px-6 py-5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <span className="text-3xl filter drop-shadow">🔧</span>
                            <div>
                              <h2 className="text-xl font-bold text-white tracking-wide">服务器维护控制中心</h2>
                              <p className="text-white/80 text-xs mt-0.5">实时配置服务器可访问状态、公告与时间同步</p>
                            </div>
                          </div>
                          {maintenanceEnabled ? (
                            <span className="px-3.5 py-1 text-xs font-bold bg-red-500/90 text-white rounded-full animate-pulse border border-red-400 flex items-center gap-1.5 shadow">
                              <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                              正在维护中
                            </span>
                          ) : (
                            <span className="px-3.5 py-1 text-xs font-bold bg-emerald-500/90 text-white rounded-full border border-emerald-400 flex items-center gap-1.5 shadow">
                              <span className="w-1.5 h-1.5 rounded-full bg-white" />
                              正常运行中
                            </span>
                          )}
                        </div>
                      </div>
                      
                      <div className="p-6 space-y-6">
                        {/* 状态看板 (Bento Style Card) */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-5 bg-gray-50 dark:bg-gray-900/60 rounded-2xl border border-gray-100 dark:border-gray-800">
                          <div className="space-y-1.5">
                            <span className="text-xs text-gray-400 font-medium">当前控制源</span>
                            <div className="flex items-center gap-2">
                              {maintenanceEnabled ? (
                                maintenanceTriggerType === 'schedule' ? (
                                  <span className="px-2.5 py-1 text-xs bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400 font-semibold rounded-lg border border-purple-200 dark:border-purple-800">
                                    ⏰ 定时维护计划
                                  </span>
                                ) : (
                                  <span className="px-2.5 py-1 text-xs bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 font-semibold rounded-lg border border-amber-200 dark:border-amber-800">
                                    👤 管理员手动
                                  </span>
                                )
                              ) : (
                                <span className="text-sm font-semibold text-gray-600 dark:text-gray-300">无活跃限制</span>
                              )}
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <span className="text-xs text-gray-400 font-medium">管理员权限</span>
                            <div>
                              {exemptAdmin ? (
                                <span className="px-2.5 py-1 text-xs bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400 font-semibold rounded-lg border border-purple-200 dark:border-purple-800">
                                  👑 免受维护拦截
                                </span>
                              ) : (
                                <span className="px-2.5 py-1 text-xs bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400 font-semibold rounded-lg border border-gray-200 dark:border-gray-700">
                                  🔒 同样拦截管理员
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <span className="text-xs text-gray-400 font-medium">时间状态同步</span>
                            <div>
                              {maintenanceEnabled && maintenanceEndTime ? (
                                <span className="text-xs font-semibold text-rose-500 flex items-center gap-1">
                                  ⏳ 倒计时进行中...
                                </span>
                              ) : (
                                <span className="text-xs font-medium text-gray-500">
                                  {maintenanceEnabled ? '未设置预计恢复时间' : '服务器处于对外开放状态'}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* 核心开关组 */}
                        <div className="space-y-4">
                          <div className="flex items-center justify-between p-4 bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 hover:shadow-sm transition-all">
                            <div>
                              <span className="text-gray-800 dark:text-gray-200 font-semibold text-sm">紧急维护模式总开关</span>
                              <p className="text-xs text-gray-400 mt-0.5">开启后，系统将拒绝一切普通用户的访问请求</p>
                            </div>
                            <button
                              onClick={toggleMaintenance}
                              disabled={togglingMaintenance}
                              className={`relative inline-flex h-8 w-14 items-center rounded-full transition-all duration-300 outline-none ${maintenanceEnabled ? 'bg-red-500 shadow-md shadow-red-200 dark:shadow-none' : 'bg-gray-300 dark:bg-gray-600'}`}
                            >
                              <span className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-md transition-all duration-300 ${maintenanceEnabled ? 'translate-x-7' : 'translate-x-1'}`} />
                            </button>
                          </div>

                          <div className="flex items-center justify-between p-4 bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 hover:shadow-sm transition-all">
                            <div>
                              <span className="text-gray-800 dark:text-gray-200 font-semibold text-sm">👑 授权管理员白名单豁免</span>
                              <p className="text-xs text-gray-400 mt-0.5">开启后，应用管理员将免受维护提示拦截，可正常登录系统调试</p>
                            </div>
                            <button
                              onClick={toggleExemptAdmin}
                              disabled={togglingExempt}
                              className={`relative inline-flex h-8 w-14 items-center rounded-full transition-all duration-300 outline-none ${exemptAdmin ? 'bg-indigo-500 shadow-md shadow-indigo-200 dark:shadow-none' : 'bg-gray-300 dark:bg-gray-600'}`}
                            >
                              <span className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-md transition-all duration-300 ${exemptAdmin ? 'translate-x-7' : 'translate-x-1'}`} />
                            </button>
                          </div>
                        </div>
                        
                        {/* 提示消息与预计恢复时间设置 */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                          <div className="space-y-2">
                            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider">📝 维护提示公告</label>
                            <textarea
                              value={maintenanceMessage}
                              onChange={(e) => setMaintenanceMessage(e.target.value)}
                              className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl focus:ring-2 focus:ring-blue-500 dark:focus:ring-blue-600 outline-none transition resize-none text-sm leading-relaxed text-gray-700 dark:text-gray-300"
                              rows={3}
                              placeholder="服务器正在维护中，请稍后再试。"
                              disabled={togglingMaintenance}
                            />
                          </div>
                          
                          <div className="space-y-2 flex flex-col justify-between">
                            <div className="space-y-2">
                              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider">⏰ 预计恢复时间 (倒计时同步)</label>
                              <GlassDatePicker
                                selected={maintenanceEndTime}
                                onChange={setMaintenanceEndTime}
                                showTimeSelect
                                placeholderText="选择预计恢复截止时间"
                                className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl focus:ring-2 focus:ring-purple-500 outline-none transition text-sm text-gray-700 dark:text-gray-300"
                                disabled={togglingMaintenance}
                              />
                            </div>
                            <p className="text-xs text-gray-400 leading-relaxed">
                              💡 倒计时设置将自动同步至前端，用户可实时查看剩余维护时间，到期将自动重连或引导用户刷新。
                            </p>
                          </div>
                        </div>
                        
                        {/* 保存设置按钮 */}
                        <div className="flex gap-4 pt-2 border-t border-gray-100 dark:border-gray-700">
                          {maintenanceEnabled && (
                            <button
                              onClick={saveMaintenanceSettings}
                              disabled={togglingMaintenance}
                              className="flex-1 bg-gradient-to-r from-blue-500 to-indigo-600 text-white py-3 rounded-2xl font-semibold hover:from-blue-600 hover:to-indigo-700 transition active:scale-[0.98] disabled:opacity-50 shadow-md shadow-blue-200 dark:shadow-none"
                            >
                              {togglingMaintenance ? '保存中...' : '💾 保存实时配置'}
                            </button>
                          )}
                          <button
                            onClick={toggleMaintenance}
                            disabled={togglingMaintenance}
                            className={`flex-1 py-3 rounded-2xl font-semibold transition active:scale-[0.98] disabled:opacity-50 shadow-md ${
                              maintenanceEnabled 
                                ? 'bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300' 
                                : 'bg-gradient-to-r from-red-500 to-rose-600 text-white hover:from-red-600 hover:to-rose-700 shadow-rose-200 dark:shadow-none'
                            }`}
                          >
                            {togglingMaintenance ? '处理中...' : (maintenanceEnabled ? '🔒 关闭紧急维护' : '🔓 启动紧急维护')}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 定时维护计划 */}
                {isSuperAdmin && (
                  <div id="admin-section-schedule" className="scroll-mt-20">
                    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg overflow-hidden">
                      <div className="bg-gradient-to-r from-purple-500 to-pink-500 px-6 py-4">
                        <div className="flex items-center gap-2">
                          <span className="text-2xl">📅</span>
                          <h2 className="text-lg font-semibold text-white">定时维护计划</h2>
                        </div>
                        <p className="text-white/80 text-sm mt-1">设置定时维护，到时间自动开启，结束后自动关闭</p>
                      </div>
                      <div className="p-6">
                        <MaintenanceScheduler />
                      </div>
                    </div>
                  </div>
                )}

                {/* 创建邀请码 */}
                <div id="admin-section-invite" className="scroll-mt-20">
                  <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg overflow-hidden">
                    <div className="bg-gradient-to-r from-emerald-500 to-teal-500 px-6 py-4">
                      <div className="flex items-center gap-2">
                        <span className="text-2xl">📨</span>
                        <h2 className="text-lg font-semibold text-white">创建邀请码</h2>
                      </div>
                      <p className="text-white/80 text-sm mt-1">生成新用户注册所需的邀请码</p>
                    </div>
                    <div className="p-6">
                      <div className="space-y-4">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">邀请码类型</label>
                          <div className="flex gap-3 flex-wrap">
                            <button
                              onClick={() => setInviteType('user')}
                              className={`px-4 py-2 rounded-xl font-medium transition ${
                                inviteType === 'user'
                                  ? 'bg-gradient-to-r from-blue-500 to-cyan-600 text-white shadow-md'
                                  : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200'
                              }`}
                            >
                              👤 普通用户
                            </button>
                            {canCreateAdmin && (
                              <button
                                onClick={() => setInviteType('admin')}
                                className={`px-4 py-2 rounded-xl font-medium transition ${
                                  inviteType === 'admin'
                                    ? 'bg-gradient-to-r from-purple-500 to-pink-600 text-white shadow-md'
                                    : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200'
                                }`}
                              >
                                ⚙️ 管理员
                              </button>
                            )}
                            {canCreateSuperAdmin && (
                              <button
                                onClick={() => setInviteType('super_admin')}
                                className={`px-4 py-2 rounded-xl font-medium transition ${
                                  inviteType === 'super_admin'
                                    ? 'bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-md'
                                    : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200'
                                }`}
                              >
                                👑 超级管理员
                              </button>
                            )}
                          </div>
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">🎫 自定义邀请码（可选）</label>
                          <input
                            type="text"
                            value={customCode}
                            onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
                            placeholder="留空则自动生成，如: SA-MYCODE001"
                            className="w-full px-4 py-2 border border-gray-200 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-900 focus:ring-2 focus:ring-emerald-500 outline-none"
                            maxLength={30}
                          />
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">📊 最大使用次数: {maxUses}</label>
                          <input
                            type="range"
                            min="1"
                            max="100"
                            value={maxUses}
                            onChange={(e) => setMaxUses(parseInt(e.target.value))}
                            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer dark:bg-gray-700 accent-emerald-500"
                          />
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">⏰ 有效期: {expiresInDays} 天</label>
                          <input
                            type="range"
                            min="1"
                            max="365"
                            value={expiresInDays}
                            onChange={(e) => setExpiresInDays(parseInt(e.target.value))}
                            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer dark:bg-gray-700 accent-emerald-500"
                          />
                        </div>

                        <button
                          onClick={handleCreateInviteCode}
                          disabled={creatingInvite}
                          className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white py-3 rounded-xl font-medium hover:from-emerald-600 hover:to-teal-700 transition disabled:opacity-50 shadow-md"
                        >
                          {creatingInvite ? '✨ 创建中...' : '🎁 生成邀请码'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 邀请码列表 */}
                <div id="admin-section-inviteList" className="scroll-mt-20">
                  <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg overflow-hidden">
                    <div className="bg-gradient-to-r from-indigo-500 to-purple-500 px-6 py-4">
                      <div className="flex justify-between items-center">
                        <div className="flex items-center gap-2">
                          <span className="text-2xl">📋</span>
                          <h2 className="text-lg font-semibold text-white">邀请码列表</h2>
                        </div>
                        <button onClick={loadInviteCodes} className="text-sm bg-white/20 hover:bg-white/30 px-3 py-1 rounded-lg transition text-white">🔄 刷新</button>
                      </div>
                      <p className="text-white/80 text-sm mt-1">管理已生成的邀请码</p>
                    </div>
                    <div className="p-6">
                      {loadingInvites ? (
                        <div className="text-center py-12 text-gray-400">
                          <div className="animate-spin inline-block w-6 h-6 border-2 border-gray-400 border-t-transparent rounded-full"></div>
                          <p className="mt-2">加载中...</p>
                        </div>
                      ) : inviteCodes.length === 0 ? (
                        <div className="text-center py-12 text-gray-400">
                          <span className="text-5xl mb-3 block">📭</span>
                          <p>暂无邀请码</p>
                          <p className="text-xs mt-1">点击上方创建你的第一个邀请码</p>
                        </div>
                      ) : (
                        <div className="space-y-3 max-h-96 overflow-y-auto pr-2">
                          {inviteCodes.map((code) => {
                            const typeInfo = getInviteTypeDisplay(code.type);
                            const isExpired = new Date(code.expiresAt) < new Date() && code.usesCount < code.maxUses;
                            const isFullyUsed = code.usesCount >= code.maxUses;
                            const isUsed = !!code.usedBy;
                            
                            return (
                              <div key={code._id} className={`p-4 rounded-xl border transition-all hover:shadow-md ${
                                isUsed || isFullyUsed
                                  ? 'bg-gray-50 dark:bg-gray-700/50 border-gray-200 dark:border-gray-600 opacity-70'
                                  : isExpired
                                  ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800'
                                  : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-emerald-300'
                              }`}>
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <code className={`text-sm font-mono font-bold px-2 py-1 rounded ${
                                      code.type === 'super_admin' ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400' :
                                      code.type === 'admin' ? 'bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400' : 'bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400'
                                    }`}>{code.code}</code>
                                    <span className={`text-xs px-2 py-0.5 rounded-full ${typeInfo.color}`}>{typeInfo.icon} {typeInfo.text}</span>
                                    {isUsed && <span className="text-xs bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400 px-2 py-0.5 rounded-full">✅ 已使用</span>}
                                    {!isUsed && isFullyUsed && <span className="text-xs bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400 px-2 py-0.5 rounded-full">📊 已达上限</span>}
                                    {!isUsed && !isFullyUsed && isExpired && <span className="text-xs bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 px-2 py-0.5 rounded-full">⏰ 已过期</span>}
                                  </div>
                                  <div className="flex items-center gap-3">
                                    <span className="text-xs text-gray-400">📊 {code.usesCount}/{code.maxUses} 次</span>
                                    {!isUsed && !isFullyUsed && !isExpired && (
                                      <button onClick={() => handleDeleteInviteCode(code._id)} className="text-xs text-red-400 hover:text-red-600 transition px-2 py-1 rounded hover:bg-red-50">🗑️ 删除</button>
                                    )}
                                  </div>
                                </div>
                                <div className="mt-2 text-xs text-gray-500 flex flex-wrap gap-3">
                                  <span>👤 创建者: {code.createdBy?.username}</span>
                                  <span>📅 有效期至: {new Date(code.expiresAt).toLocaleDateString()}</span>
                                </div>
                                {code.usedBy && (
                                  <div className="mt-1 text-xs text-green-600">✅ 使用者: {code.usedBy.username} {code.usedAt && `于 ${new Date(code.usedAt).toLocaleDateString()}`}</div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* 权限说明 */}
                <div className="bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-900/20 dark:to-indigo-900/20 rounded-2xl p-5 border border-blue-100 dark:border-blue-800">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-xl">👑</span>
                    <h3 className="font-semibold text-blue-700 dark:text-blue-300">权限说明</h3>
                  </div>
                  <p className="text-sm text-blue-700 dark:text-blue-300 leading-relaxed">
                    • 超级管理员 (owner/super_admin)：可以创建所有类型的邀请码<br />
                    • 管理员 (admin)：只能创建普通用户邀请码，每天1个<br />
                    • 邀请码支持多次使用（可设置最大使用次数）<br />
                    • 支持自定义邀请码（注意不要重复）
                  </p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
};

export default Settings;