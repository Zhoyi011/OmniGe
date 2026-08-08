// client/src/components/settings/Settings.tsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { auth } from '../../firebase/config';
import { authApi, type User, type UserSettings, adminApi, type ReferralRecord } from '../../services/api';
import toast from 'react-hot-toast';
import { usePermissions } from '../../hooks/usePermissions';
import { useTheme } from '../../contexts/ThemeContext';
import { useAFK } from '../../contexts/AFKContext';
import { useLogout } from '../../contexts/LogoutContext';
import NotificationSettings from '../common/NotificationSettings';
import CreateRedeemCode from '../admin/CreateRedeemCode';
import MaintenanceScheduler from '../admin/MaintenanceScheduler';
import { ActivityAdmin } from '../admin/ActivityAdmin';
import GlassDatePicker from '../common/GlassDatePicker';
import { LanguageSelector } from '../common/LanguageSelector';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

// 星座列表
const zodiacSigns = [
  { name: '白羊座', dates: '3.21-4.19', icon: '♈', color: 'from-red-400 to-orange-500' },
  { name: '金牛座', dates: '4.20-5.20', icon: '♉', color: 'from-amber-500 to-yellow-600' },
  { name: '双子座', dates: '5.21-6.21', icon: '♊', color: 'from-green-400 to-teal-500' },
  { name: '巨蟹座', dates: '6.22-7.22', icon: '♋', color: 'from-slate-400 to-gray-500' },
  { name: '狮子座', dates: '7.23-8.22', icon: '♌', color: 'from-orange-400 to-red-500' },
  { name: '处女座', dates: '8.23-9.22', icon: '♍', color: 'from-emerald-400 to-green-500' },
  { name: '天秤座', dates: '9.23-10.23', icon: '♎', color: 'from-pink-400 to-rose-500' },
  { name: '天蝎座', dates: '10.24-11.22', icon: '♏', color: 'from-purple-600 to-indigo-700' },
  { name: '射手座', dates: '11.23-12.21', icon: '♐', color: 'from-indigo-400 to-purple-500' },
  { name: '摩羯座', dates: '12.22-1.19', icon: '♑', color: 'from-gray-600 to-slate-700' },
  { name: '水瓶座', dates: '1.20-2.18', icon: '♒', color: 'from-cyan-400 to-blue-500' },
  { name: '双鱼座', dates: '2.19-3.20', icon: '♓', color: 'from-blue-300 to-purple-400' },
];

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
  const { logoutWithTransition } = useLogout();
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
  const [referralRecords, setReferralRecords] = useState<ReferralRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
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

  // 🚀 PWA States & Effects
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isStandalone, setIsStandalone] = useState(false);

  useEffect(() => {
    const checkStandalone = () => {
      const isStandaloneMode = window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone;
      setIsStandalone(!!isStandaloneMode);
    };

    checkStandalone();

    // Check if prompt is already stashed globally on window
    if ((window as any).deferredPrompt) {
      setDeferredPrompt((window as any).deferredPrompt);
    }

    // Listen to our custom event dispatched by main.tsx
    const handleInstallable = () => {
      if ((window as any).deferredPrompt) {
        setDeferredPrompt((window as any).deferredPrompt);
      }
    };

    window.addEventListener('pwa-installable', handleInstallable);
    return () => {
      window.removeEventListener('pwa-installable', handleInstallable);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!deferredPrompt) {
      toast.error('当前浏览器环境无法触发安装引导，请使用浏览器自带的「安装/添加到主屏幕」菜单，或确认已完成安装。');
      return;
    }
    try {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      console.log(`User response to install: ${outcome}`);
      if (outcome === 'accepted') {
        toast.success('🎉 感谢安装「万物阁」！我们将为您带来更完美的沉浸式聊天体验！');
        (window as any).deferredPrompt = null;
        setDeferredPrompt(null);
      } else {
        toast.error('已取消安装');
      }
    } catch (err) {
      console.error('PWA installation error:', err);
      toast.error('安装过程中出现错误');
    }
  };

  const canCreateAdmin = user?.role === 'owner' || user?.role === 'super_admin';
  const canCreateSuperAdmin = user?.role === 'owner';
  const isSuperAdmin = user?.role === 'owner' || user?.role === 'super_admin';

  const adminNavItems: NavItem[] = [
    { id: 'maintenance', label: '维护模式', icon: '🔧', color: 'from-blue-500 to-cyan-500' },
    { id: 'schedule', label: '定时维护', icon: '📅', color: 'from-purple-500 to-pink-500' },
    { id: 'activity', label: '活动与小游戏', icon: '🎮', color: 'from-indigo-500 to-purple-500' },
    { id: 'redeem', label: '充值码管理', icon: '💎', color: 'from-amber-500 to-orange-500' },
    { id: 'invite', label: '创建邀请码', icon: '📨', color: 'from-emerald-500 to-teal-500' },
    { id: 'inviteList', label: '邀请码列表', icon: '📋', color: 'from-indigo-500 to-purple-500' },
  ];

  const scrollToSection = (sectionId: string) => {
    setActiveSection(sectionId);
    const element = document.getElementById(`admin-section-${sectionId}`);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const loadExemptSetting = async () => {
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/maintenance/exempt-admin`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      setExemptAdmin(data.exemptAdmin);
    } catch (error) {
      console.error('加载豁免设置失败:', error);
    }
  };

  const toggleExemptAdmin = async () => {
    setTogglingExempt(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/admin/maintenance/exempt-admin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ exemptAdmin: !exemptAdmin })
      });
      const data = await res.json();
      if (data.success) {
        setExemptAdmin(!exemptAdmin);
        toast.success(exemptAdmin ? '管理员将受维护模式影响' : '管理员将不受维护模式影响');
      }
    } catch (error) {
      toast.error('操作失败');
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

  const handleCopyReferral = () => {
    if (user?.myReferralCode) {
      navigator.clipboard.writeText(user.myReferralCode);
      toast.success('推荐码已复制到剪贴板！');
    } else {
      toast.error('未获取到推荐码');
    }
  };

  const handleCopyReferralLink = () => {
    if (user?.myReferralCode) {
      const inviteLink = `${window.location.origin}/register?code=${user.myReferralCode}`;
      navigator.clipboard.writeText(inviteLink);
      toast.success('邀请链接已复制，快去分享给好友吧！🎁');
    } else {
      toast.error('未获取到推荐码，生成链接失败');
    }
  };

  const fetchReferralRecords = async () => {
    try {
      setLoadingRecords(true);
      const res = await authApi.getReferrals();
      if (res && res.success) {
        setReferralRecords(res.referrals);
      }
    } catch (error) {
      console.error('加载推荐记录失败:', error);
    } finally {
      setLoadingRecords(false);
    }
  };

  const loadUserData = async () => {
    try {
      setLoading(true);
      const [userData, settingsData] = await Promise.all([
        authApi.getCurrentUser(),
        authApi.getSettings()
      ]);
      setUser(userData);
      setDisplayName(userData.displayName || '');
      if (userData.birthday) {
        setBirthday(new Date(userData.birthday));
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

      // 获取邀请记录
      fetchReferralRecords();
    } catch (error) {
      console.error('加载用户数据失败:', error);
      toast.error('加载失败');
    } finally {
      setLoading(false);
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
    try {
      const res = await fetch(`${API_BASE}/admin/maintenance/status`);
      const data = await res.json();
      setMaintenanceEnabled(data.maintenanceMode);
      setMaintenanceMessage(data.message || '服务器正在维护中，请稍后再试。');
      setMaintenanceTriggerType(data.triggerType || 'manual');
      if (data.endTime) {
        setMaintenanceEndTime(new Date(data.endTime));
      } else {
        setMaintenanceEndTime(null);
      }
    } catch (error) {
      console.error('加载维护状态失败:', error);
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

  const calculateZodiacFromDate = (date: Date | null) => {
    if (!date) return '';
    const month = date.getMonth() + 1;
    const day = date.getDate();
    
    if ((month === 3 && day >= 21) || (month === 4 && day <= 19)) return '白羊座';
    if ((month === 4 && day >= 20) || (month === 5 && day <= 20)) return '金牛座';
    if ((month === 5 && day >= 21) || (month === 6 && day <= 21)) return '双子座';
    if ((month === 6 && day >= 22) || (month === 7 && day <= 22)) return '巨蟹座';
    if ((month === 7 && day >= 23) || (month === 8 && day <= 22)) return '狮子座';
    if ((month === 8 && day >= 23) || (month === 9 && day <= 22)) return '处女座';
    if ((month === 9 && day >= 23) || (month === 10 && day <= 23)) return '天秤座';
    if ((month === 10 && day >= 24) || (month === 11 && day <= 22)) return '天蝎座';
    if ((month === 11 && day >= 23) || (month === 12 && day <= 21)) return '射手座';
    if ((month === 12 && day >= 22) || (month === 1 && day <= 19)) return '摩羯座';
    if ((month === 1 && day >= 20) || (month === 2 && day <= 18)) return '水瓶座';
    if ((month === 2 && day >= 19) || (month === 3 && day <= 20)) return '双鱼座';
    return '';
  };

  const handleBirthdayChange = (date: Date | null) => {
    setBirthday(date);
    const newZodiac = calculateZodiacFromDate(date);
    setZodiac(newZodiac);
  };

  const handleSaveAccount = async () => {
    setSaving(true);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/user/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ 
          displayName, 
          birthday: birthday ? birthday.toISOString().split('T')[0] : null, 
          zodiac 
        })
      });
      
      if (response.ok) {
        toast.success('保存成功');
        setEditing(false);
        loadUserData();
      } else {
        toast.error('保存失败');
      }
    } catch (error) {
      toast.error('保存失败');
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
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/auth/admin/create-invite`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          type: inviteType,
          maxUses,
          expiresInDays,
          customCode: customCode || undefined
        })
      });
      
      const data = await response.json();
      if (response.ok) {
        toast.success(`邀请码创建成功: ${data.code}`);
        setCustomCode('');
        loadInviteCodes();
      } else {
        toast.error(data.error || '创建失败');
      }
    } catch (error: any) {
      toast.error(error.message || '创建失败');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleDeleteInviteCode = async (codeId: string) => {
    if (!confirm('确定要删除这个邀请码吗？')) return;
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_BASE}/auth/admin/invite-codes/${codeId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      
      if (response.ok) {
        toast.success('删除成功');
        loadInviteCodes();
      } else {
        const data = await response.json();
        toast.error(data.error || '删除失败');
      }
    } catch (error: any) {
      toast.error(error.message || '删除失败');
    }
  };

  const getZodiacIcon = (zodiacName: string) => {
    const zodiac = zodiacSigns.find(z => z.name === zodiacName);
    return zodiac?.icon || '✨';
  };

  const getZodiacColor = (zodiacName: string) => {
    const zodiac = zodiacSigns.find(z => z.name === zodiacName);
    return zodiac?.color || 'from-gray-400 to-gray-500';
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
      <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800 flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 border-2 border-purple-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-gray-400 dark:text-gray-500">加载中...</p>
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
      className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800"
    >
      {/* 头部 */}
      <div className="bg-white/90 dark:bg-gray-900/90 backdrop-blur-md border-b border-gray-100 dark:border-gray-800 sticky top-0 z-30 transition-all">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => navigate(-1)} 
              className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl text-gray-600 dark:text-gray-300 transition-all active:scale-95"
              title="返回"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <h1 className="text-lg font-bold text-gray-900 dark:text-white">设置</h1>
          </div>
          
          <div className="flex gap-1 bg-gray-100/80 dark:bg-gray-800/80 p-1 rounded-xl">
            <button
              onClick={() => setActiveTab('account')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 ${
                activeTab === 'account' 
                  ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm' 
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              账号设置
            </button>
            <button
              onClick={() => setActiveTab('preferences')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 ${
                activeTab === 'preferences' 
                  ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm' 
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              偏好设置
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
                👑 管理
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
                  <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200">账号信息</h2>
                  {!editing ? (
                    <button onClick={() => setEditing(true)} className="text-sm text-blue-500 hover:text-blue-600 transition">
                      编辑
                    </button>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          setEditing(false);
                          setDisplayName(user?.displayName || '');
                          setBirthday(user?.birthday ? new Date(user.birthday) : null);
                        }}
                        className="text-sm text-gray-500 hover:text-gray-600 transition"
                      >
                        取消
                      </button>
                      <button onClick={handleSaveAccount} disabled={saving} className="text-sm text-blue-500 hover:text-blue-600 transition disabled:opacity-50">
                        {saving ? '保存中...' : '保存'}
                      </button>
                    </div>
                  )}
                </div>
                
                <div className="space-y-4">
                  <div className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-700">
                    <span className="text-gray-500 dark:text-gray-400">用户名</span>
                    <span className="text-gray-800 dark:text-gray-200">{user?.username}</span>
                  </div>
                  
                  <div className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-700">
                    <span className="text-gray-500 dark:text-gray-400">邮箱</span>
                    <span className="text-gray-800 dark:text-gray-200">{user?.email || '未绑定'}</span>
                  </div>
                  
                  <div className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-700">
                    <span className="text-gray-500 dark:text-gray-400">昵称</span>
                    {editing ? (
                      <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="px-2 py-1 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                        placeholder="输入昵称"
                      />
                    ) : (
                      <span className="text-gray-800 dark:text-gray-200">{displayName || '未设置'}</span>
                    )}
                  </div>
                  
                  <div className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-700">
                    <span className="text-gray-500 dark:text-gray-400">生日</span>
                    {editing ? (
                      <GlassDatePicker
                        selected={birthday}
                        onChange={handleBirthdayChange}
                        placeholderText="选择生日"
                        className="px-2 py-1 border rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
                      />
                    ) : (
                      <span className="text-gray-800 dark:text-gray-200">
                        {birthday ? birthday.toLocaleDateString('zh-CN') : '未设置'}
                      </span>
                    )}
                  </div>
                  
                  <div className="flex justify-between items-center py-2">
                    <span className="text-gray-500 dark:text-gray-400">星座</span>
                    {zodiac ? (
                      <div className="flex items-center gap-2">
                        <div className={`w-8 h-8 rounded-full bg-gradient-to-r ${getZodiacColor(zodiac)} flex items-center justify-center text-white text-sm shadow-md`}>
                          {getZodiacIcon(zodiac)}
                        </div>
                        <span className="text-gray-800 dark:text-gray-200 font-medium">{zodiac}</span>
                      </div>
                    ) : (
                      <span className="text-gray-400">未设置</span>
                    )}
                  </div>
                </div>
              </motion.div>

              {/* 资产卡片 */}
              <motion.div variants={itemVariants} className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6">
                <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4">资产</h2>
                <div className="flex gap-6">
                  <div className="flex items-center gap-3 p-3 rounded-xl bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-900/20 dark:to-indigo-900/20">
                    <span className="text-3xl">💎</span>
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400">钻石</p>
                      <p className="text-2xl font-bold text-blue-600 dark:text-blue-400">{user?.diamonds || 0}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 p-3 rounded-xl bg-gradient-to-r from-amber-50 to-yellow-50 dark:from-amber-900/20 dark:to-yellow-900/20">
                    <span className="text-3xl">🪙</span>
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400">金币</p>
                      <p className="text-2xl font-bold text-amber-600 dark:text-amber-400">{user?.coins || 0}</p>
                    </div>
                  </div>
                </div>
              </motion.div>

              {/* 推荐好友与返利卡片 */}
              <motion.div variants={itemVariants} className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6 border border-emerald-500/10">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <span className="text-xl">🎁</span>
                    <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200">推荐返利</h2>
                  </div>
                  <span className="text-xs bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-medium px-2.5 py-1 rounded-full border border-emerald-500/20">
                    邀请新用户得钻石奖励
                  </span>
                </div>
                
                <div className="space-y-4">
                  {/* 推荐码展示与一键复制 */}
                  <div className="p-4 rounded-xl bg-gradient-to-r from-emerald-50 to-teal-50 dark:from-emerald-950/20 dark:to-teal-950/20 border border-emerald-100 dark:border-emerald-900/30">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs text-emerald-800 dark:text-emerald-400 font-medium mb-1">我的专属推荐码</p>
                        <p className="text-2xl font-mono font-bold tracking-wider text-emerald-900 dark:text-emerald-300">
                          {user?.myReferralCode || '------'}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={handleCopyReferral}
                          className="px-3.5 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-semibold text-xs rounded-xl transition duration-200 border border-emerald-500/20"
                        >
                          仅复制推荐码
                        </button>
                        <button
                          onClick={handleCopyReferralLink}
                          className="px-4 py-2 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-semibold text-xs rounded-xl transition duration-200 shadow-sm"
                        >
                          一键复制专属链接
                        </button>
                      </div>
                    </div>
                  </div>
                  
                  {/* 推荐统计详情 */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-3 bg-gray-50 dark:bg-gray-700/50 rounded-xl">
                      <p className="text-xs text-gray-500 dark:text-gray-400">成功推荐人数</p>
                      <p className="text-xl font-extrabold text-gray-800 dark:text-gray-200 mt-1">
                        {user?.referralCount || 0} <span className="text-xs font-normal text-gray-400">人</span>
                      </p>
                    </div>
                    <div className="p-3 bg-gray-50 dark:bg-gray-700/50 rounded-xl">
                      <p className="text-xs text-gray-500 dark:text-gray-400">累计赚取钻石</p>
                      <p className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">
                        +{user?.referralEarnings || 0} <span className="text-xs font-normal text-gray-400">💎</span>
                      </p>
                    </div>
                  </div>

                  {/* 我的邀请记录看板 */}
                  <div className="pt-4 border-t border-dashed border-gray-100 dark:border-gray-700">
                    <h3 className="text-xs font-bold text-gray-700 dark:text-gray-300 mb-3 flex items-center gap-1.5">
                      <span>📋 我的邀请记录</span>
                      <span className="text-[10px] font-normal text-gray-400">({referralRecords.length} 人已加入)</span>
                    </h3>
                    
                    {loadingRecords ? (
                      <div className="py-6 text-center text-xs text-gray-400 dark:text-gray-500">
                        <div className="w-4 h-4 border border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                        正在同步推荐记录...
                      </div>
                    ) : referralRecords.length === 0 ? (
                      <div className="py-8 text-center rounded-xl bg-gray-50/50 dark:bg-gray-900/10 border border-dashed border-gray-200 dark:border-gray-800 text-xs text-gray-400 dark:text-gray-500 space-y-1">
                        <p>暂无成功推荐记录 🥺</p>
                        <p className="text-[10px] text-gray-400/85">复制专属链接邀请好友注册，立享钻石好礼！</p>
                      </div>
                    ) : (
                      <div className="overflow-hidden rounded-xl border border-gray-100 dark:border-gray-800 bg-gray-50/30 dark:bg-gray-900/10 divide-y divide-gray-100 dark:divide-gray-800/60 max-h-56 overflow-y-auto">
                        {referralRecords.map((rec) => (
                          <div key={rec._id} className="p-3 flex items-center justify-between text-xs hover:bg-gray-100/30 dark:hover:bg-gray-800/10 transition">
                            <div className="space-y-0.5 text-left">
                              <p className="font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                {rec.username}
                              </p>
                              <p className="text-[10.5px] text-gray-400 font-mono pl-3">{rec.email || '未绑定密保'}</p>
                            </div>
                            <div className="text-right space-y-0.5">
                              <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded font-mono">
                                +50 💎
                              </span>
                              <p className="text-[9.5px] text-gray-400 dark:text-gray-500 font-mono">
                                {new Date(rec.createdAt).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  
                  {/* 返利规则说明 */}
                  <div className="text-xs text-gray-400 dark:text-gray-500 bg-gray-50/50 dark:bg-gray-900/20 p-3 rounded-lg border border-gray-100 dark:border-gray-800">
                    <p className="font-medium text-gray-600 dark:text-gray-400 mb-1">💎 返利规则说明：</p>
                    <ul className="list-disc pl-4 space-y-1">
                      <li>推荐新用户注册时填写您的推荐码，即可达成绑定关系；</li>
                      <li>推荐成功 1-4 人：每成功邀请一人，您将获得 <strong className="text-emerald-500">50</strong> 充值钻石；</li>
                      <li>推荐成功 5-14 人：每成功邀请一人，您将获得 <strong className="text-emerald-500">75</strong> 充值钻石；</li>
                      <li>推荐成功 15 人及以上：每成功邀请一人，您将获得 <strong className="text-emerald-500">100</strong> 充值钻石；</li>
                    </ul>
                  </div>
                </div>
              </motion.div>

              {/* 账户信息卡片 */}
              <motion.div variants={itemVariants} className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6">
                <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4">账户信息</h2>
                <div className="space-y-3">
                  <div className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-700">
                    <span className="text-gray-500 dark:text-gray-400">角色权限</span>
                    <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                      user?.role === 'owner' ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-white' :
                      user?.role === 'super_admin' ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-white' :
                      user?.role === 'admin' ? 'bg-gradient-to-r from-purple-400 to-pink-500 text-white' :
                      'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400'
                    }`}>
                      {user?.role === 'owner' && '👑 超级管理员'}
                      {user?.role === 'super_admin' && '👑 超级管理员'}
                      {user?.role === 'admin' && '⚙️ 管理员'}
                      {user?.role === 'user' && '👤 普通用户'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center py-2">
                    <span className="text-gray-500 dark:text-gray-400">注册时间</span>
                    <span className="text-gray-800 dark:text-gray-200">
                      {user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : '未知'}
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
                        进入管理员面板
                      </button>
                    </div>
                  )}
                </div>
              </motion.div>

              {/* 退出登录按钮 */}
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => {
                  if (confirm('确定要退出登录吗？')) {
                    logoutWithTransition();
                  }
                }}
                className="w-full bg-gradient-to-r from-red-500 to-rose-600 text-white py-3 rounded-xl font-medium hover:from-red-600 hover:to-rose-700 transition shadow-md"
              >
                退出登录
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
                <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4">偏好设置</h2>
                <div className="space-y-4">
                  {/* 界面语言 */}
                  <div className="flex justify-between items-center pb-2 border-b border-gray-100 dark:border-gray-700">
                    <div>
                      <span className="text-gray-700 dark:text-gray-300 font-medium flex items-center gap-1.5">
                        🌐 界面语言 (System Language)
                      </span>
                      <p className="text-xs text-gray-400">切换全站界面语言（简/繁/英）</p>
                    </div>
                    <div className="w-40">
                      <LanguageSelector variant="inline" />
                    </div>
                  </div>

                  {/* 深色模式 */}
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700 dark:text-gray-300">🌙 深色模式</span>
                    <button onClick={handleThemeToggle} className={`w-12 h-6 rounded-full transition-all duration-200 ${currentTheme === 'dark' ? 'bg-gradient-to-r from-blue-500 to-cyan-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                      <div className={`w-5 h-5 rounded-full bg-white shadow-md transition-all duration-200 ${currentTheme === 'dark' ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </div>
                  
                  {/* 消息通知 */}
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700 dark:text-gray-300">🔔 消息通知</span>
                    <button onClick={() => setSettings({ ...settings, notifications: !settings.notifications })} className={`w-12 h-6 rounded-full transition-all duration-200 ${settings.notifications ? 'bg-gradient-to-r from-blue-500 to-cyan-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                      <div className={`w-5 h-5 rounded-full bg-white shadow-md transition-all duration-200 ${settings.notifications ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </div>
                  
                  {/* 音效 */}
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700 dark:text-gray-300">🎵 音效</span>
                    <button onClick={() => setSettings({ ...settings, soundEnabled: !settings.soundEnabled })} className={`w-12 h-6 rounded-full transition-all duration-200 ${settings.soundEnabled ? 'bg-gradient-to-r from-blue-500 to-cyan-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                      <div className={`w-5 h-5 rounded-full bg-white shadow-md transition-all duration-200 ${settings.soundEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </div>
                  
                  {/* 简繁转换默认 */}
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700 dark:text-gray-300">🌐 默认翻译</span>
                    <select
                      value={settings.defaultTranslate}
                      onChange={(e) => setSettings({ ...settings, defaultTranslate: e.target.value as 'off' | 'simplified' | 'traditional' })}
                      className="px-3 py-1 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                    >
                      <option value="off">不翻译</option>
                      <option value="simplified">转为简体</option>
                      <option value="traditional">转为繁体</option>
                    </select>
                  </div>

                  {/* 翻译目标语言 */}
                  <div className="flex justify-between items-center pt-2 border-t border-gray-100 dark:border-gray-700">
                    <div>
                      <span className="text-gray-700 dark:text-gray-300">🌍 消息翻译</span>
                      <p className="text-xs text-gray-400">将外文消息翻译成此语言</p>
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
                        toast.success(`翻译语言已切换为 ${langNames[lang] || lang}`);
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
                      <span className="text-gray-700 dark:text-gray-300">😴 离开状态 (AFK)</span>
                      <p className="text-xs text-gray-400">无操作后自动进入挂机模式</p>
                    </div>
                    <select
                      value={afkTimeout}
                      onChange={(e) => handleAFKTimeoutChange(Number(e.target.value))}
                      className="px-3 py-1 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                    >
                      <option value={1}>1 分钟</option>
                      <option value={3}>3 分钟</option>
                      <option value={5}>5 分钟</option>
                      <option value={10}>10 分钟</option>
                      <option value={15}>15 分钟</option>
                      <option value={30}>30 分钟</option>
                      <option value={60}>60 分钟</option>
                    </select>
                  </div>

                  {/* 🔐 AFK 密码保护开关 */}
                  <div className="flex justify-between items-center pt-2 border-t border-gray-100 dark:border-gray-700">
                    <div>
                      <span className="text-gray-700 dark:text-gray-300">🔐 AFK 密码保护</span>
                      <p className="text-xs text-gray-400">开启后需要输入密码才能退出挂机模式</p>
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
                        <span className="text-gray-700 dark:text-gray-300">🔑 解锁密码</span>
                        <p className="text-xs text-gray-400">设置解锁密码，默认 1234</p>
                      </div>
                      <input
                        type="password"
                        value={localAfkPassword}
                        onChange={(e) => handleAFKPasswordChange(e.target.value)}
                        placeholder="默认: 1234"
                        className="px-3 py-1 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white w-32"
                      />
                    </div>
                  )}

                  {/* ✨ 新手引导设置 */}
                  <div className="flex justify-between items-center pt-2 border-t border-gray-100 dark:border-gray-700">
                    <div>
                      <span className="text-gray-700 dark:text-gray-300">✨ 新手引导 (Onboarding)</span>
                      <p className="text-xs text-gray-400">重置新手状态，可重新配置您的用户名与选择初始角色</p>
                    </div>
                    <button
                      onClick={async () => {
                        if (confirm('确定要重置新手引导吗？这将会使您重新进入初始引导页面，重新配置基础信息与角色。')) {
                          try {
                            const token = localStorage.getItem('token');
                            const response = await fetch(`${API_BASE}/user/profile`, {
                              method: 'PUT',
                              headers: {
                                'Content-Type': 'application/json',
                                'Authorization': `Bearer ${token}`
                              },
                              body: JSON.stringify({ onboarded: false })
                            });
                            if (response.ok) {
                              toast.success('重置成功！即将为您跳转到新手引导...');
                              setTimeout(() => {
                                navigate('/onboarding');
                              }, 1500);
                            } else {
                              toast.error('重置失败');
                            }
                          } catch (error) {
                            toast.error('请求错误');
                          }
                        }
                      }}
                      className="px-3 py-1.5 text-xs bg-gradient-to-r from-purple-500 to-pink-500 text-white font-medium rounded-xl hover:opacity-90 active:scale-95 transition-all shadow"
                    >
                      🔄 重置引导
                    </button>
                  </div>

                  {/* 当前 AFK 状态显示 */}
                  {isAFK && (
                    <div className="mt-2 p-2 bg-orange-50 dark:bg-orange-900/20 rounded-lg">
                      <p className="text-sm text-orange-600 dark:text-orange-400 flex items-center gap-2">
                        <span>🔴</span>
                        当前处于挂机模式 (已持续 {Math.floor(afkDuration / 60)} 分钟 {afkDuration % 60} 秒)
                      </p>
                    </div>
                  )}
                </div>
                
                <button onClick={handleSaveSettings} disabled={saving} className="mt-4 w-full bg-gradient-to-r from-blue-500 to-cyan-600 text-white py-2 rounded-xl font-medium hover:from-blue-600 hover:to-cyan-700 transition disabled:opacity-50 shadow-md">
                  {saving ? '保存中...' : '保存设置'}
                </button>
              </motion.div>

              <motion.div variants={itemVariants} className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6">
                <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-4">🔔 通知设置</h2>
                <NotificationSettings />
              </motion.div>

              {/* 📥 PWA 客户端安装与离线应用配置 */}
              <motion.div variants={itemVariants} className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-2">
                    <span>📲</span> 客户端与应用安装 (PWA)
                  </h2>
                  <span className="text-xs font-mono bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300 px-2.5 py-0.5 rounded-full font-medium">
                    v1.1.0-PWA
                  </span>
                </div>
                
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-gray-50 dark:bg-gray-900/40 border border-gray-100 dark:border-gray-700/50">
                    <div className="flex items-start gap-3">
                      <div className="text-2xl mt-0.5">
                        {isStandalone ? '✨' : deferredPrompt ? '💡' : 'ℹ️'}
                      </div>
                      <div>
                        <h3 className="text-sm font-medium text-gray-800 dark:text-gray-200">
                          {isStandalone ? '运行状态：已成功安装客户端' : '运行状态：网页浏览器模式'}
                        </h3>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">
                          {isStandalone 
                            ? '您当前正在使用万物阁独立 PWA 客户端，享受沉浸式无边框界面、完美流畅度与系统级推送，体验堪比原生 App！'
                            : '将万物阁添加到手机主屏幕或电脑桌面，即可获得全屏沉浸、无感刷新、桌面图标快速进入、更好的多任务管理等多重优质体验。'
                          }
                        </p>
                      </div>
                    </div>
                  </div>

                  {!isStandalone && (
                    <div className="space-y-3">
                      {deferredPrompt ? (
                        <button
                          onClick={handleInstallApp}
                          className="w-full py-3 px-4 bg-gradient-to-r from-cyan-500 via-blue-500 to-indigo-600 text-white font-medium rounded-xl hover:opacity-95 active:scale-95 transition-all shadow-md flex items-center justify-center gap-2"
                        >
                          <span>📥</span> 立即安装「万物阁」客户端
                        </button>
                      ) : (
                        <div className="border border-dashed border-gray-200 dark:border-gray-700 rounded-xl p-4">
                          <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 flex items-center gap-1.5">
                            <span>🍏</span> iOS (iPhone/iPad) 安装指南：
                          </h4>
                          <ol className="text-xs text-gray-500 dark:text-gray-400 space-y-1.5 list-decimal list-inside leading-relaxed pl-1">
                            <li>点击 Safari 浏览器底部的分享按钮 <strong className="text-gray-700 dark:text-gray-300">「 📤 」</strong></li>
                            <li>在菜单中向下滚动，选择 <strong className="text-gray-700 dark:text-gray-300">「 添加到主屏幕 ➕ 」</strong></li>
                            <li>点击右上角的 <strong className="text-gray-700 dark:text-gray-300">「 添加 」</strong> 即可直接启动！</li>
                          </ol>
                          
                          <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-800">
                            <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1 flex items-center gap-1.5">
                              <span>🤖</span> Android / PC (Chrome/Edge/Firefox)：
                            </h4>
                            <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                              如果未能触发一键安装，请点击浏览器右上角菜单 <strong className="text-gray-700 dark:text-gray-300">「 ┇ 」</strong>，选择 <strong className="text-gray-700 dark:text-gray-300">「 安装应用 」</strong> 或 <strong className="text-gray-700 dark:text-gray-300">「 添加到主屏幕 」</strong>。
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
                        PWA 客户端运行正常，已启用离线缓存和推送通知接收。
                      </p>
                    </div>
                  )}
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
                    <h3 className="text-sm font-semibold text-gray-600 dark:text-gray-400">快速导航</h3>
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

                {/* 活动与小游戏管理 */}
                {isSuperAdmin && (
                  <div id="admin-section-activity" className="scroll-mt-20">
                    <div className="bg-slate-900 rounded-2xl shadow-lg overflow-hidden border border-slate-800">
                      <div className="p-2 sm:p-4">
                        <ActivityAdmin />
                      </div>
                    </div>
                  </div>
                )}
                
                {/* 充值码管理 */}
                {isSuperAdmin && (
                  <div id="admin-section-redeem" className="scroll-mt-20">
                    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg overflow-hidden">
                      <div className="bg-gradient-to-r from-amber-500 to-orange-500 px-6 py-4">
                        <div className="flex items-center gap-2">
                          <span className="text-2xl">💎</span>
                          <h2 className="text-lg font-semibold text-white">充值码管理</h2>
                        </div>
                        <p className="text-white/80 text-sm mt-1">创建用于外部销售的充值码，用户可在钱包页面兑换钻石</p>
                      </div>
                      <div className="p-6">
                        <CreateRedeemCode />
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
                    • 超级管理员 (owner/super_admin)：可以创建所有类型的邀请码，管理充值码<br />
                    • 管理员 (admin)：只能创建普通用户邀请码，每天1个<br />
                    • 邀请码支持多次使用（可设置最大使用次数）<br />
                    • 支持自定义邀请码（注意不要重复）<br />
                    • 充值码格式：RP-XXXX-XXXX，有效期14天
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