// client/src/components/settings/Settings.tsx
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { PlayCircle, ChevronDown, ExternalLink, AlertCircle, Camera, Loader2, FileText, Database, Trash2 } from 'lucide-react';
import { authApi, type User, type UserSettings } from '../../services/api';
import { userApi } from '../../services/userApi';
import { notificationService } from '../../services/Notification';
import { uploadAvatarToCloudinary } from '../../services/cloudinaryUpload';
import { mediaCacheService, type MediaCacheStats } from '../../services/mediaCacheService';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import toast from 'react-hot-toast';
import { usePermissions } from '../../hooks/usePermissions';
import { useTheme } from '../../contexts/themeContextShared';
import { useAFK } from '../../contexts/afkContextShared';
import { useLogout } from '../../contexts/logoutContextShared';
import { useAppData } from '../../contexts/appDataContextShared';
import { useCropDraft } from '../../contexts/cropDraftContextShared';
import AvatarUpload from '../common/AvatarUpload';
import NotificationSettings from '../common/NotificationSettings';
import BirthdayPicker from '../common/BirthdayPicker';
import { LanguageSelector } from '../common/LanguageSelector';
import SmartBackButton from '../common/SmartBackButton';
import AccountSecurityPanel from './AccountSecurityPanel';
import AppLogsModal from './AppLogsModal';
import { PWAInstallButton } from '../common/PWAStatusPrompt';
import { DiscordCommunityLink } from '../common/DiscordCommunityLink';
import {
  checkForAppUpdate,
  checkPWAUpdate,
  clearSkippedUpdateVersions,
  dispatchAppUpdatePrompt,
  getCurrentAppVersion,
  getRuntimeAppVersionInfo,
  getSkippedUpdateVersions,
  pickRecommendedDownload,
  type UpdateCheckResult,
} from '../../services/appUpdateService';
import { getOS, getRuntimePlatform } from '../../utils/platform';
import { openLink } from '../../utils/openLink';
import { openSmartLink } from '../../utils/openSmartLink';
import { BYOK_TUTORIAL_VIDEO_URL, updateByokTutorialCacheState } from '../../utils/cloudinaryMedia';
import { checkUsernameAvailability } from '../../lib/supabase';
import {
  filterUsernameInput,
  normalizeUsername,
  validateUsername,
} from '../../utils/usernameHelpers';
import { useI18n } from '../../i18n/i18nContextShared';
import {
  formatLocalDateISO,
  parseLocalDateISO,
  getZodiacByDate,
  findZodiacMeta,
  getLocalizedZodiacLabel,
  formatLocalizedDate,
} from '../../utils/zodiacHelpers';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type WindowWithInstallPrompt = Window & {
  deferredPrompt?: BeforeInstallPromptEvent | null;
};

type NavigatorWithStandalone = Navigator & {
  standalone?: boolean;
};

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

const ACCOUNT_AVATAR_CROP_SCOPE = 'user_settings_avatar';

const Settings: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { language, t } = useI18n();
  const { logoutWithTransition } = useLogout();
  const { userInfo, refreshUserInfo } = useAppData();
  const { peekCropResult, clearCropResult } = useCropDraft();
  const { isAdmin, isOwner } = usePermissions();
  const { theme: currentTheme, setTheme: setCurrentTheme } = useTheme();
  const {
    setCustomTimeout,
    isAFK,
    afkDuration,
    setAFKPassword,
    afkPassword,
    afkPasswordEnabled,
    setAFKPasswordEnabled,
  } = useAFK();

  // 使用 ref 来跟踪是否已经加载过 AFK 设置，防止重复加载
  const afkSettingsLoadedRef = useRef(false);
  const byokSectionRef = useRef<HTMLDivElement | null>(null);
  const isMountedRef = useRef(true);
  const processedCropJobIdRef = useRef<string | null>(null);
  const usernameCheckTimerRef = useRef<number | null>(null);
  const usernameCheckSeqRef = useRef(0);

  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'account' | 'preferences'>(() =>
    searchParams.get('tab') === 'preferences' ? 'preferences' : 'account'
  );

  const [username, setUsername] = useState('');
  const [usernameError, setUsernameError] = useState('');
  const [usernameCheckStatus, setUsernameCheckStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'unchanged'
  >('idle');
  const [usernameCheckMsg, setUsernameCheckMsg] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [birthday, setBirthday] = useState<Date | null>(null);
  const [zodiac, setZodiac] = useState('');
  const [editing, setEditing] = useState(false);
  const [showAccountAvatarUpload, setShowAccountAvatarUpload] = useState(false);
  const [uploadingAccountAvatar, setUploadingAccountAvatar] = useState(false);
  const [accountAvatarError, setAccountAvatarError] = useState(false);

  const [settings, setSettings] = useState<UserSettings>({
    theme: 'light',
    notifications: true,
    soundEnabled: true,
    defaultTranslate: 'off',
  });
  const [saving, setSaving] = useState(false);

  // AFK 设置
  const [afkTimeout, setAfkTimeout] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('afkTimeout');
      if (saved) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed > 0) {
          const minutes = parsed > 120 ? Math.round(parsed / 60) : Math.round(parsed);
          return Math.max(1, Math.min(120, minutes));
        }
      }
    } catch {
      // ignore storage read error
    }
    return 5;
  });
  const [localAfkPassword, setLocalAfkPassword] = useState(afkPassword);
  const [prevAfkPassword, setPrevAfkPassword] = useState(afkPassword);
  const [localAfkPasswordEnabled, setLocalAfkPasswordEnabled] = useState(afkPasswordEnabled);
  const [prevAfkPasswordEnabled, setPrevAfkPasswordEnabled] = useState(afkPasswordEnabled);

  if (afkPassword !== prevAfkPassword) {
    setPrevAfkPassword(afkPassword);
    setLocalAfkPassword(afkPassword);
  }
  if (afkPasswordEnabled !== prevAfkPasswordEnabled) {
    setPrevAfkPasswordEnabled(afkPasswordEnabled);
    setLocalAfkPasswordEnabled(afkPasswordEnabled);
  }

  // 🔑 个人 BYOK AI 密钥与接口配置（优先使用本地脱敏状态缓存首屏渲染）
  const initialCachedByok = userApi.getCachedByokConfig();
  const [geminiKeyStatus, setGeminiKeyStatus] = useState<{
    hasKey: boolean;
    maskedKey: string;
    baseUrl: string;
    model: string;
  }>({
    hasKey: initialCachedByok?.hasKey ?? false,
    maskedKey: initialCachedByok?.maskedKey ?? '',
    baseUrl: initialCachedByok?.baseUrl ?? '',
    model: initialCachedByok?.model ?? '',
  });
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [byokBaseUrlInput, setByokBaseUrlInput] = useState(initialCachedByok?.baseUrl ?? '');
  const [byokModelInput, setByokModelInput] = useState(initialCachedByok?.model ?? '');
  const [savingGeminiKey, setSavingGeminiKey] = useState(false);
  const [showByokTutorial, setShowByokTutorial] = useState(
    () => searchParams.get('byokTutorial') === '1' || location.hash === '#byok-settings'
  );
  const [tutorialVideoError, setTutorialVideoError] = useState(false);

  // 🚀 PWA & 跨平台版本更新检测 States & Effects
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' ? (window as WindowWithInstallPrompt).deferredPrompt || null : null
  );
  const [isStandalone, setIsStandalone] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [showAppLogs, setShowAppLogs] = useState(false);
  const [mediaCacheStats, setMediaCacheStats] = useState<MediaCacheStats>({
    entryCount: 0,
    compressedCount: 0,
    mediaCount: 0,
    totalBytes: 0,
    storageEngine: 'indexeddb',
  });
  const [clearingMediaCache, setClearingMediaCache] = useState(false);
  const [currentVersion, setCurrentVersion] = useState(() => getCurrentAppVersion());
  const [currentVersionCode, setCurrentVersionCode] = useState<number | undefined>(undefined);
  const [skippedVersions, setSkippedVersions] = useState<string[]>(() => getSkippedUpdateVersions());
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
        (navigator as NavigatorWithStandalone).standalone ||
        runtimePlatform === 'tauri' ||
        runtimePlatform === 'capacitor';
      setIsStandalone(!!isStandaloneMode);
    };

    checkStandalone();

    const handleInstallable = () => {
      const win = window as WindowWithInstallPrompt;
      if (win.deferredPrompt) {
        setDeferredPrompt(win.deferredPrompt);
      }
    };

    window.addEventListener('pwa-installable', handleInstallable);
    return () => {
      window.removeEventListener('pwa-installable', handleInstallable);
    };
  }, [runtimePlatform]);

  useEffect(() => {
    let active = true;
    const refreshCacheStats = () => {
      void mediaCacheService
        .getStats()
        .then((stats) => {
          if (active) setMediaCacheStats(stats);
        })
        .catch(() => {});
    };
    refreshCacheStats();
    window.addEventListener('omnige:media-cache-updated', refreshCacheStats);
    return () => {
      active = false;
      window.removeEventListener('omnige:media-cache-updated', refreshCacheStats);
    };
  }, []);

  const handleClearMediaCache = async () => {
    if (clearingMediaCache) return;
    setClearingMediaCache(true);
    try {
      await mediaCacheService.clearAll();
      const next = await mediaCacheService.getStats();
      if (isMountedRef.current) {
        setMediaCacheStats(next);
      }
      toast.success(t('settings.mediaCacheCleared', '已清理本地图片缓存'));
    } catch {
      toast.error(t('common.error', '操作失败'));
    } finally {
      if (isMountedRef.current) {
        setClearingMediaCache(false);
      }
    }
  };

  useEffect(() => {
    let active = true;
    void getRuntimeAppVersionInfo().then((info) => {
      if (!active) return;
      setCurrentVersion(info.version);
      setCurrentVersionCode(info.versionCode);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleCheckAppUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const [hasPwaUpdate, releaseRes] = await Promise.all([
        checkPWAUpdate(),
        checkForAppUpdate(),
      ]);
      setUpdateResult(releaseRes);
      setCurrentVersion(releaseRes.currentVersion);
      setCurrentVersionCode(releaseRes.currentVersionCode);
      setSkippedVersions(getSkippedUpdateVersions());
      if (releaseRes.status === 'update-available') {
        dispatchAppUpdatePrompt(releaseRes, { isManual: true });
        toast.success(`发现新版本 v${releaseRes.latestVersion}`);
      } else if (hasPwaUpdate) {
        toast.success('发现新版网页离线资源，可点击右下角提示立即刷新！');
      } else if (releaseRes.status === 'up-to-date') {
        toast.success(`当前已是最新版本 v${releaseRes.currentVersion}`);
      } else if (releaseRes.status === 'unconfigured') {
        toast('已完成本地 PWA 缓存核验；绑定 GitHub 仓库或 version.json 后可启用云端更新检测', { icon: 'ℹ️' });
      } else if (releaseRes.status === 'error') {
        toast.error(releaseRes.errorMessage || '检查更新失败');
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleResetSkippedVersions = () => {
    clearSkippedUpdateVersions();
    setSkippedVersions([]);
    toast.success('已恢复已跳过版本的更新提醒');
  };

  useEffect(() => {
    if (searchParams.get('tab') === 'admin' && (isAdmin || isOwner)) {
      navigate('/admin/dashboard', { replace: true });
    }
  }, [isAdmin, isOwner, navigate, searchParams]);

  useEffect(() => {
    const wantsTutorial =
      searchParams.get('byokTutorial') === '1' || location.hash === '#byok-settings';
    const requestedTab = searchParams.get('tab');

    const timer = window.setTimeout(() => {
      if (requestedTab === 'preferences' && !wantsTutorial) {
        setActiveTab('preferences');
      } else if (requestedTab === 'account' || wantsTutorial) {
        setActiveTab('account');
      }

      if (wantsTutorial) {
        setShowByokTutorial(true);
        setTutorialVideoError(false);
        if (!loading) {
          window.setTimeout(() => {
            byokSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 120);
        }
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, [loading, location.hash, searchParams]);

  useEffect(() => {
    const cropped = peekCropResult(ACCOUNT_AVATAR_CROP_SCOPE);
    if (!cropped) return;
    if (processedCropJobIdRef.current === cropped.jobId) return;
    processedCropJobIdRef.current = cropped.jobId;

    const applyCroppedAccountAvatar = async () => {
      setUploadingAccountAvatar(true);
      try {
        const uploaded = await uploadAvatarToCloudinary(
          cropped.blob || cropped.dataUrl,
          'user'
        );
        const res = await userApi.updateProfile({ avatar: uploaded.url });
        clearCropResult(ACCOUNT_AVATAR_CROP_SCOPE, cropped.jobId);
        if (isMountedRef.current) {
          setUser(res.user);
          setAccountAvatarError(false);
        }
        await refreshUserInfo();
        toast.success('账号头像已更新');
      } catch (err) {
        clearCropResult(ACCOUNT_AVATAR_CROP_SCOPE, cropped.jobId);
        const msg = err instanceof Error ? err.message : '账号头像更新失败';
        toast.error(msg);
      } finally {
        if (isMountedRef.current) {
          setUploadingAccountAvatar(false);
        }
      }
    };

    void applyCroppedAccountAvatar();
  }, [peekCropResult, clearCropResult, refreshUserInfo]);

  // 🔥 仅在挂载时把本地缓存的 AFK 超时同步到全局 AFKContext
  useEffect(() => {
    if (afkSettingsLoadedRef.current) return;
    afkSettingsLoadedRef.current = true;
    const savedAFKTimeout = localStorage.getItem('afkTimeout');
    if (savedAFKTimeout) {
      const parsed = Number(savedAFKTimeout);
      if (Number.isFinite(parsed) && parsed > 0) {
        const minutes = parsed > 120 ? Math.round(parsed / 60) : Math.round(parsed);
        const clamped = Math.max(1, Math.min(120, minutes));
        setCustomTimeout(clamped * 60);
      }
    }
  }, [setCustomTimeout]);

  const loadUserData = async () => {
    try {
      setLoading(true);
      const [userData, keyStatus] = await Promise.all([
        authApi.getCurrentUser(),
        userApi.getByokConfig({ forceRefresh: true }).catch(() => ({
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
      setUsername(userData.username || '');
      setUsernameError('');
      setUsernameCheckStatus('unchanged');
      setUsernameCheckMsg('');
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

  useEffect(() => {
    isMountedRef.current = true;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadUserData();
      }
    });
    const syncNotificationConfig = () => {
      const cfg = notificationService.getConfig();
      setSettings((prev) => ({
        ...prev,
        notifications: cfg.desktopEnabled,
        soundEnabled: cfg.soundEnabled,
      }));
    };
    window.addEventListener('omnige:notification-config-changed', syncNotificationConfig);
    return () => {
      active = false;
      isMountedRef.current = false;
      window.removeEventListener('omnige:notification-config-changed', syncNotificationConfig);
    };
  }, []);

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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '保存密钥失败');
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '清除密钥失败');
    } finally {
      setSavingGeminiKey(false);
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

  const handleAccountAvatarUploaded = async (url: string) => {
    setUploadingAccountAvatar(true);
    try {
      const res = await userApi.updateProfile({ avatar: url });
      if (isMountedRef.current) {
        setUser(res.user);
        setAccountAvatarError(false);
      }
      await refreshUserInfo();
      toast.success('账号头像已更新');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '账号头像更新失败';
      toast.error(msg);
    } finally {
      if (isMountedRef.current) {
        setUploadingAccountAvatar(false);
      }
    }
  };

  useEffect(() => {
    return () => {
      if (usernameCheckTimerRef.current !== null) {
        window.clearTimeout(usernameCheckTimerRef.current);
      }
    };
  }, []);

  const handleUsernameInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const filtered = filterUsernameInput(e.target.value);
    const nextValue = filtered.sanitized;
    setUsername(nextValue);

    if (usernameCheckTimerRef.current !== null) {
      window.clearTimeout(usernameCheckTimerRef.current);
      usernameCheckTimerRef.current = null;
    }
    usernameCheckSeqRef.current += 1;
    const reqSeq = usernameCheckSeqRef.current;

    if (filtered.hasInvalid) {
      setUsernameError(filtered.reason || '仅允许英文字母、数字及 . _ - 符号');
      setUsernameCheckStatus('idle');
      setUsernameCheckMsg('');
      return;
    }
    const validation = validateUsername(nextValue);
    if (!validation.valid) {
      setUsernameError(nextValue ? validation.error || '' : '');
      setUsernameCheckStatus('idle');
      setUsernameCheckMsg('');
      return;
    }

    const originalNorm = normalizeUsername(user?.username || '');
    if (originalNorm && normalizeUsername(nextValue) === originalNorm) {
      setUsernameError('');
      setUsernameCheckStatus('unchanged');
      setUsernameCheckMsg('');
      return;
    }

    setUsernameError('');
    setUsernameCheckStatus('checking');
    setUsernameCheckMsg('正在检查用户名是否可用...');
    usernameCheckTimerRef.current = window.setTimeout(() => {
      void checkUsernameAvailability(nextValue).then((res) => {
        if (usernameCheckSeqRef.current !== reqSeq || !isMountedRef.current) return;
        if (res.checkSkipped) {
          setUsernameCheckStatus('idle');
          setUsernameCheckMsg('');
          return;
        }
        if (!res.valid || !res.available) {
          setUsernameCheckStatus('taken');
          setUsernameCheckMsg(res.error || '该用户名已被占用，请更换其他用户名');
          return;
        }
        setUsernameCheckStatus('available');
        setUsernameCheckMsg('该用户名可以使用');
      });
    }, 350);
  };

  const handleSaveAccount = async () => {
    const trimmedUsername = username.trim();
    const originalUsername = (user?.username || '').trim();
    const usernameChanged = trimmedUsername !== originalUsername;

    if (usernameChanged) {
      const check = validateUsername(trimmedUsername);
      if (!check.valid) {
        setUsernameError(check.error || '用户名格式不正确');
        toast.error(check.error || '用户名格式不正确');
        return;
      }
      if (usernameCheckStatus === 'taken') {
        toast.error(usernameCheckMsg || '该用户名已被占用，请更换其他用户名');
        return;
      }
    }

    setSaving(true);
    try {
      const birthdayStr = birthday ? formatLocalDateISO(birthday) : null;
      const res = await userApi.updateProfile({
        ...(usernameChanged ? { username: trimmedUsername } : {}),
        displayName,
        birthday: birthdayStr,
        zodiac,
      });
      setUser(res.user);
      setUsername(res.user.username || '');
      setUsernameError('');
      setUsernameCheckStatus('unchanged');
      setUsernameCheckMsg('');
      await refreshUserInfo();
      toast.success('个人资料已保存至云端');
      setEditing(false);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '保存资料失败';
      if (msg.includes('用户名')) {
        setUsernameError(msg);
      }
      toast.error(msg);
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
      notificationService.saveConfig({
        desktopEnabled: settings.notifications,
        soundEnabled: settings.soundEnabled,
      });
      toast.success('设置已保存');
    } catch {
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

  const getZodiacIcon = (zodiacName: string) => {
    return findZodiacMeta(zodiacName)?.icon || '✨';
  };

  const getZodiacColor = (zodiacName: string) => {
    return findZodiacMeta(zodiacName)?.color || 'from-gray-400 to-gray-500';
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
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 whitespace-nowrap shrink-0 ${
                activeTab === 'preferences'
                  ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {t('settings.tabPreferences')}
            </button>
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
                          setUsername(user?.username || '');
                          setUsernameError('');
                          setUsernameCheckStatus('unchanged');
                          setUsernameCheckMsg('');
                          setDisplayName(user?.displayName || '');
                          setBirthday(user?.birthday ? parseLocalDateISO(user.birthday) : null);
                        }}
                        className="text-sm text-gray-500 hover:text-gray-600 transition"
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        onClick={handleSaveAccount}
                        disabled={
                          saving ||
                          (username.trim() !== (user?.username || '').trim() &&
                            (Boolean(usernameError) ||
                              usernameCheckStatus === 'checking' ||
                              usernameCheckStatus === 'taken'))
                        }
                        className="text-sm text-blue-500 hover:text-blue-600 transition disabled:opacity-50"
                      >
                        {saving ? t('common.saving') : t('common.save')}
                      </button>
                    </div>
                  )}
                </div>
                
                <div className="space-y-4">
                  {/* 账号头像（独立于角色形象的个人账户头像） */}
                  <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-gray-100 dark:border-gray-700">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="relative w-16 h-16 rounded-2xl overflow-hidden bg-sky-50 dark:bg-gray-700 border border-sky-200/80 dark:border-gray-600 shrink-0 shadow-sm">
                        <img
                          src={
                            !accountAvatarError && (user?.avatar || userInfo?.avatar)
                              ? (user?.avatar || userInfo?.avatar)
                              : DEFAULT_AVATAR_URL
                          }
                          alt={user?.displayName || user?.username || '账号头像'}
                          onError={() => setAccountAvatarError(true)}
                          className="w-full h-full object-cover"
                        />
                        {uploadingAccountAvatar && (
                          <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center">
                            <Loader2 className="w-5 h-5 text-white animate-spin" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                          {t('settings.accountAvatar', '账号头像')}
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                          {t('settings.accountAvatarDesc', '用于个人账号名片与系统展示，与角色皮套头像相互独立')}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={uploadingAccountAvatar}
                      onClick={() => setShowAccountAvatarUpload(true)}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-sky-50 dark:bg-sky-900/30 border border-sky-200 dark:border-sky-800 text-sky-600 dark:text-sky-300 text-xs font-semibold hover:bg-sky-100 dark:hover:bg-sky-900/50 transition inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{uploadingAccountAvatar ? t('common.saving', '保存中...') : t('settings.changeAccountAvatar', '更换头像')}</span>
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2 py-2 border-b border-gray-100 dark:border-gray-700">
                    <div className="shrink-0">
                      <span className="text-gray-500 dark:text-gray-400">{t('settings.username')}</span>
                      <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">
                        可用于账号登录，3-20 位字母/数字或 . _ -
                      </p>
                    </div>
                    {editing ? (
                      <div className="w-full sm:w-72">
                        <input
                          type="text"
                          value={username}
                          onChange={handleUsernameInputChange}
                          maxLength={20}
                          autoComplete="username"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          className={`w-full px-2.5 py-1.5 border rounded-lg text-sm focus:outline-none focus:ring-2 dark:bg-gray-700 dark:text-white ${
                            usernameError || usernameCheckStatus === 'taken'
                              ? 'border-red-400 focus:ring-red-400/50 dark:border-red-500'
                              : usernameCheckStatus === 'available'
                              ? 'border-emerald-400 focus:ring-emerald-400/50 dark:border-emerald-500'
                              : 'border-gray-300 focus:ring-blue-500 dark:border-gray-600'
                          }`}
                          placeholder="例如：star_rider.01"
                        />
                        {usernameError ? (
                          <p className="text-[11px] text-red-500 dark:text-red-400 mt-1">{usernameError}</p>
                        ) : usernameCheckStatus === 'taken' ? (
                          <p className="text-[11px] text-red-500 dark:text-red-400 mt-1">{usernameCheckMsg}</p>
                        ) : usernameCheckStatus === 'checking' ? (
                          <p className="text-[11px] text-sky-500 mt-1">{usernameCheckMsg}</p>
                        ) : usernameCheckStatus === 'available' ? (
                          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1">{usernameCheckMsg}</p>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-gray-800 dark:text-gray-200 font-mono text-sm">
                        {user?.username}
                      </span>
                    )}
                  </div>
                  
                  <div className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-700">
                    <span className="text-gray-500 dark:text-gray-400">{t('settings.email')}</span>
                    <span className="text-gray-800 dark:text-gray-200">{user?.email || t('settings.unbound')}</span>
                  </div>
                  
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 py-2 border-b border-gray-100 dark:border-gray-700">
                    <div className="shrink-0">
                      <span className="text-gray-500 dark:text-gray-400">{t('settings.nickname')}</span>
                      <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">
                        展示用名称，支持中文与个性符号
                      </p>
                    </div>
                    {editing ? (
                      <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="w-full sm:w-72 px-2.5 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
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
                      user?.role === 'super_admin' ? 'bg-gradient-to-r from-indigo-500 to-sky-500 text-white' :
                      user?.role === 'admin' ? 'bg-gradient-to-r from-purple-400 to-pink-500 text-white' :
                      'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400'
                    }`}>
                      {user?.role === 'owner' && t('settings.roleOwner')}
                      {user?.role === 'super_admin' && t('settings.roleSuperAdmin', '超级管理员')}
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
                    <div className="pt-3 border-t border-dashed border-gray-100 dark:border-gray-700 space-y-2">
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        用户权限、落地页配置、邀请码配额与系统维护已统一归入全屏管理控制台。
                      </p>
                      <button
                        onClick={() => navigate('/admin/dashboard')}
                        className="w-full min-h-[42px] py-2.5 px-4 bg-gradient-to-r from-sky-500 to-indigo-600 text-white rounded-xl text-sm font-semibold shadow-sm hover:opacity-95 transition flex items-center justify-center gap-2"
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
              <motion.div
                id="byok-settings"
                ref={byokSectionRef}
                variants={itemVariants}
                className="scroll-mt-20 bg-white dark:bg-gray-800 rounded-2xl shadow p-6 space-y-4"
              >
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

                {/* 🎬 可折叠 BYOK 视频教程模块（默认折叠，展开时才加载原始 MP4，避免闲置流量与 Cloudinary 变换） */}
                <div className="rounded-xl border border-sky-100 dark:border-slate-700/80 bg-sky-50/60 dark:bg-slate-900/50 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setShowByokTutorial((prev) => !prev);
                      setTutorialVideoError(false);
                    }}
                    aria-expanded={showByokTutorial}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-sky-100/50 dark:hover:bg-slate-800/70 transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PlayCircle className="w-4 h-4 text-sky-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-sky-800 dark:text-sky-200">
                          {showByokTutorial
                            ? t('settings.byokTutorialBtnHide', '收起教程视频')
                            : t('settings.byokTutorialBtnShow', '查看配置教程视频')}
                        </div>
                        <p className="text-[11px] text-sky-700/75 dark:text-slate-400 truncate">
                          {t(
                            'settings.byokTutorialDesc',
                            '点击展开后按步骤获取并绑定个人 API Key（默认折叠，展开后按需加载视频）'
                          )}
                        </p>
                      </div>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 transition-transform duration-200 ${
                        showByokTutorial ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {showByokTutorial && (
                    <div className="px-3.5 pb-3.5 pt-1 border-t border-sky-100 dark:border-slate-800 space-y-2.5">
                      {!tutorialVideoError ? (
                        <div className="w-full overflow-hidden rounded-xl bg-black border border-slate-200/60 dark:border-slate-700">
                          <video
                            src={BYOK_TUTORIAL_VIDEO_URL}
                            controls
                            playsInline
                            preload="metadata"
                            className="w-full max-h-[360px] object-contain mx-auto block"
                            onLoadedMetadata={() => {
                              setTutorialVideoError(false);
                              updateByokTutorialCacheState({ metadataLoaded: true });
                            }}
                            onPlay={() => {
                              updateByokTutorialCacheState({ lastViewedAt: Date.now() });
                            }}
                            onError={() => {
                              setTutorialVideoError(true);
                            }}
                          />
                        </div>
                      ) : (
                        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                          <p className="leading-relaxed">
                            {t(
                              'settings.byokTutorialError',
                              '教程视频加载失败或当前网络受限，可点击下方按钮在外部浏览器查看。'
                            )}
                          </p>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            void openSmartLink(BYOK_TUTORIAL_VIDEO_URL);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-sky-200 dark:border-slate-700 text-sky-700 dark:text-sky-300 font-medium hover:bg-sky-50 dark:hover:bg-slate-700 transition"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>
                            {t('settings.byokTutorialOpenExternal', '外部浏览器打开教程视频')}
                          </span>
                        </button>

                        <a
                          href={BYOK_TUTORIAL_VIDEO_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-sky-600 dark:text-sky-400 hover:underline truncate max-w-full"
                        >
                          MP4 直链备用入口 ↗
                        </a>
                      </div>
                    </div>
                  )}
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
                    <button
                      onClick={() => {
                        const next = !settings.notifications;
                        setSettings({ ...settings, notifications: next });
                        notificationService.saveConfig({ desktopEnabled: next });
                      }}
                      className={`w-12 h-6 rounded-full transition-all duration-200 ${settings.notifications ? 'bg-gradient-to-r from-blue-500 to-cyan-500' : 'bg-gray-300 dark:bg-gray-600'}`}
                    >
                      <div className={`w-5 h-5 rounded-full bg-white shadow-md transition-all duration-200 ${settings.notifications ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </div>
                  
                  {/* 音效 */}
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700 dark:text-gray-300">🎵 {t('settings.sound')}</span>
                    <button
                      onClick={() => {
                        const next = !settings.soundEnabled;
                        setSettings({ ...settings, soundEnabled: next });
                        notificationService.saveConfig({ soundEnabled: next });
                      }}
                      className={`w-12 h-6 rounded-full transition-all duration-200 ${settings.soundEnabled ? 'bg-gradient-to-r from-blue-500 to-cyan-500' : 'bg-gray-300 dark:bg-gray-600'}`}
                    >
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
                          await userApi.updateProfile({
                            onboarded: false,
                            onboardingStep: 1,
                            isTourCompleted: false,
                          });
                          const uid = userInfo?._id;
                          localStorage.removeItem('hasSeenLobbyTour');
                          localStorage.removeItem('hasSeenRoomTour');
                          localStorage.removeItem('hasSeenChatTour');
                          localStorage.removeItem('has_seen_guide_v1');
                          localStorage.removeItem('hasCompletedDesktopTour_v1');
                          localStorage.removeItem('omnige_form_draft_v1:onboarding_modal');
                          if (uid) {
                            localStorage.removeItem(`hasSeenLobbyTour_${uid}`);
                            localStorage.removeItem(`hasSeenRoomTour_${uid}`);
                            localStorage.removeItem(`omnige_form_draft_v1:onboarding_modal:${uid}`);
                          }
                          await refreshUserInfo();
                          toast.success(t('common.success'));
                          navigate('/onboarding');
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

                  {/* 🔄 真实版本检查（直连 GitHub Release 最新 version.json 与 PWA Service Worker） */}
                  <div className="pt-3 border-t border-gray-100 dark:border-gray-700 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-sm font-medium text-gray-800 dark:text-gray-200">
                          🔄 版本更新检测
                        </h3>
                        <p className="text-xs text-gray-400 mt-0.5 tabular-nums">
                          当前版本 v{currentVersion}
                          {currentVersionCode ? ` (build ${currentVersionCode})` : ''} · 检测同源构建 /version.json 与最新 Release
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

                    {skippedVersions.length > 0 && (
                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="truncate">
                          已跳过提醒：{skippedVersions.map((v) => `v${v}`).join('、')}
                        </span>
                        <button
                          type="button"
                          onClick={handleResetSkippedVersions}
                          className="text-sky-600 dark:text-sky-400 hover:underline font-medium shrink-0 whitespace-nowrap"
                        >
                          恢复提醒
                        </button>
                      </div>
                    )}

                    {updateResult && (
                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/70 text-xs space-y-2">
                        {updateResult.status === 'unconfigured' && (
                          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                            ℹ️ 当前构建尚未绑定 GitHub 发布仓库（`VITE_GITHUB_REPO`），已完成本地 PWA 缓存核验；绑定仓库或 `VITE_VERSION_JSON_URL` 后可自动拉取多端更新。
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
                              {updateResult.forceUpdate ? ' · 重要更新' : ''}
                            </p>
                            {updateResult.releaseNotes && (
                              <p className="text-slate-500 dark:text-slate-400 line-clamp-3 whitespace-pre-line">
                                {updateResult.releaseNotes}
                              </p>
                            )}
                            <div className="flex flex-wrap gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => dispatchAppUpdatePrompt(updateResult, { isManual: true })}
                                className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-600 text-white font-semibold transition"
                              >
                                查看更新弹窗
                              </button>
                              {(() => {
                                const rec = pickRecommendedDownload(updateResult.assets, updateResult.os);
                                const targetUrl = rec.url || updateResult.releaseUrl;
                                return targetUrl ? (
                                  <button
                                    type="button"
                                    onClick={() => openLink(targetUrl)}
                                    className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium transition"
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

              {/* 🗄️ 本地图片与媒体强化缓存 */}
              <motion.div variants={itemVariants} className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-cyan-50 dark:bg-cyan-900/30 border border-cyan-200/70 dark:border-cyan-800/50 flex items-center justify-center shrink-0">
                      <Database className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-gray-800 dark:text-gray-200">
                          {t('settings.mediaCacheTitle', '本地图片与媒体缓存')}
                        </h2>
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 tabular-nums">
                          {mediaCacheStats.entryCount} 项 ·{' '}
                          {mediaCacheStats.totalBytes >= 1024 * 1024
                            ? `${(mediaCacheStats.totalBytes / (1024 * 1024)).toFixed(2)} MB`
                            : `${Math.max(0, Math.round(mediaCacheStats.totalBytes / 1024))} KB`}
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">
                        {t(
                          'settings.mediaCacheDesc',
                          '加速历史与遮罩图片加载（上限 50MB / 14 天 LRU 自动淘汰），严格遵循群聊策略与撤回实时同步。'
                        )}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearMediaCache}
                    disabled={clearingMediaCache}
                    aria-label={t('settings.mediaCacheClearBtn', '清理图片缓存')}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:border-rose-300 dark:hover:border-rose-700 text-slate-700 dark:text-slate-200 hover:text-rose-600 dark:hover:text-rose-400 text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {clearingMediaCache ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                    <span>{t('settings.mediaCacheClearBtn', '清理图片缓存')}</span>
                  </button>
                </div>
              </motion.div>

              {/* 📋 应用运行日志与诊断上报 */}
              <motion.div variants={itemVariants} className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-900/30 border border-sky-200/70 dark:border-sky-800/50 flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5 text-sky-600 dark:text-sky-400" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold text-gray-800 dark:text-gray-200">
                        应用日志
                      </h2>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 leading-relaxed">
                        查看本地脱敏运行日志与异常堆栈，支持按级别搜索、复制或上传至管理员排查
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAppLogs(true)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shadow-sm transition whitespace-nowrap shrink-0"
                  >
                    查看应用日志
                  </button>
                </div>
              </motion.div>

              {/* 关于与官方社群 */}
              <motion.div variants={itemVariants} className="bg-white dark:bg-gray-800 rounded-2xl shadow p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-gray-800 dark:text-gray-200">
                      关于 / 官方社群
                    </h2>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      查看最新功能动态或加入官方 Discord 社群交流反馈
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/changelog')}
                    className="min-h-[38px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition whitespace-nowrap shrink-0"
                  >
                    查看更新日志
                  </button>
                </div>
                <DiscordCommunityLink variant="card" />
              </motion.div>
            </motion.div>
          )}

        </AnimatePresence>
      </div>

      <AppLogsModal open={showAppLogs} onClose={() => setShowAppLogs(false)} />

      <AnimatePresence>
        {showAccountAvatarUpload && (
          <AvatarUpload
            type="user"
            draftScope={ACCOUNT_AVATAR_CROP_SCOPE}
            currentAvatar={user?.avatar || userInfo?.avatar || DEFAULT_AVATAR_URL}
            title={t('settings.changeAccountAvatar', '更换账号头像')}
            onUpload={handleAccountAvatarUploaded}
            onClose={() => setShowAccountAvatarUpload(false)}
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
};

export default Settings;