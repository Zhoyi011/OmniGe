// client/src/components/onboarding/OnboardingModal.tsx
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Sparkles,
  Search,
  PlusCircle,
  Check,
  ArrowRight,
  ArrowLeft,
  Gift,
  Camera,
  X,
  UserCheck,
  Clock,
  Loader2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppData } from '../../contexts/appDataContextShared';
import { useCropDraft } from '../../contexts/cropDraftContextShared';
import { personaApi } from '../../services/personaApi';
import { userApi } from '../../services/userApi';
import { inviteApi } from '../../services/inviteApi';
import { roomApi, type Persona } from '../../services/api';
import { uploadAvatarToCloudinary } from '../../services/cloudinaryUpload';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import BirthdayPicker from '../common/BirthdayPicker';
import { RoleIdentityBadges } from '../common/RoleBadge';
import { getZodiacByDate } from '../../utils/zodiacHelpers';
import { useI18n } from '../../i18n/i18nContextShared';

export const ONBOARDING_DRAFT_KEY = 'onboarding_modal';
export const ONBOARDING_CROP_SCOPE = 'onboarding_persona';

interface AppliedPersonaDraft {
  _id: string;
  name: string;
  status: string;
}

interface OnboardingDraft {
  isOpen: boolean;
  currentStep: 1 | 2 | 3;
  username: string;
  displayName: string;
  birthday: string;
  personaTab: 'public' | 'create';
  searchQuery?: string;
  selectedPersonaId: string | null;
  newPersonaName: string;
  newPersonaDesc: string;
  newPersonaAvatar: string;
  newPersonaTags: string;
  appliedPersona?: AppliedPersonaDraft | null;
  inviteCode: string;
}

interface OnboardingModalProps {
  isOpen: boolean;
  onClose?: () => void;
  onComplete?: () => void;
  allowSkip?: boolean;
}

function clampStep(step: unknown): 1 | 2 | 3 {
  const num = Number(step);
  if (num === 3) return 3;
  if (num === 2) return 2;
  return 1;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  onClose,
  onComplete,
  allowSkip = false,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { userInfo, personas, switchPersona, refreshUserInfo, refreshPersonas } = useAppData();
  const {
    saveDraft,
    getDraft,
    clearDraft,
    startCropJob,
    peekCropResult,
    clearCropResult,
  } = useCropDraft();
  const { t } = useI18n();

  const scopedDraftKey = useMemo(
    () => (userInfo?._id ? `${ONBOARDING_DRAFT_KEY}:${userInfo._id}` : ONBOARDING_DRAFT_KEY),
    [userInfo?._id]
  );

  const initialDraft =
    getDraft<OnboardingDraft>(scopedDraftKey) || getDraft<OnboardingDraft>(ONBOARDING_DRAFT_KEY);

  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(
    clampStep(initialDraft?.currentStep || userInfo?.onboardingStep || 1)
  );

  // Step 1: 基本信息
  const [username, setUsername] = useState(initialDraft?.username || '');
  const [displayName, setDisplayName] = useState(initialDraft?.displayName || '');
  const [birthday, setBirthday] = useState(initialDraft?.birthday || '');
  const [usernameError, setUsernameError] = useState('');
  const [savingStep, setSavingStep] = useState(false);

  // Step 2: 角色选择 / 原创申请
  const [personaTab, setPersonaTab] = useState<'public' | 'create'>(
    initialDraft?.personaTab || 'public'
  );
  const [publicPersonas, setPublicPersonas] = useState<Persona[]>([]);
  const [searchQuery, setSearchQuery] = useState(initialDraft?.searchQuery || '');
  const [selectedPersonaId, setSelectedPersonaId] = useState<string | null>(
    initialDraft?.selectedPersonaId || null
  );
  const [loadingPersonas, setLoadingPersonas] = useState(false);

  // 原创角色申请表单 + 头像裁剪
  const [newPersonaName, setNewPersonaName] = useState(initialDraft?.newPersonaName || '');
  const [newPersonaDesc, setNewPersonaDesc] = useState(initialDraft?.newPersonaDesc || '');
  const [newPersonaAvatar, setNewPersonaAvatar] = useState(initialDraft?.newPersonaAvatar || '');
  const [newPersonaTags, setNewPersonaTags] = useState(initialDraft?.newPersonaTags || '');
  const [creatingPersona, setCreatingPersona] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const avatarFileInputRef = useRef<HTMLInputElement>(null);
  const [appliedPersona, setAppliedPersona] = useState<AppliedPersonaDraft | null>(
    initialDraft?.appliedPersona || null
  );

  // Step 3: 邀请码
  const [inviteCode, setInviteCode] = useState(initialDraft?.inviteCode || '');
  const [submitting, setSubmitting] = useState(false);

  const isMountedRef = useRef(true);
  const processedJobIdRef = useRef<string | null>(null);
  const hydrateKey = isOpen && userInfo?._id ? userInfo._id : null;
  const [prevHydrateKey, setPrevHydrateKey] = useState<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // 仅在打开向导或切换账号时初始化一次状态，避免后台 refreshUserInfo 覆盖用户正在输入的内容
  if (hydrateKey !== prevHydrateKey) {
    setPrevHydrateKey(hydrateKey);
    if (hydrateKey && userInfo) {
      const saved =
        getDraft<OnboardingDraft>(scopedDraftKey) || getDraft<OnboardingDraft>(ONBOARDING_DRAFT_KEY);

      if (saved) {
        setCurrentStep(clampStep(saved.currentStep || userInfo.onboardingStep || 1));
        setUsername(saved.username || userInfo.username || '');
        setDisplayName(saved.displayName || userInfo.displayName || '');
        setBirthday(saved.birthday || (userInfo.birthday ? String(userInfo.birthday).slice(0, 10) : ''));
        setPersonaTab(saved.personaTab || 'public');
        setSearchQuery(saved.searchQuery || '');
        setSelectedPersonaId(saved.selectedPersonaId || userInfo.activePersonaId || null);
        setNewPersonaName(saved.newPersonaName || '');
        setNewPersonaDesc(saved.newPersonaDesc || '');
        setNewPersonaAvatar(saved.newPersonaAvatar || '');
        setNewPersonaTags(saved.newPersonaTags || '');
        setAppliedPersona(saved.appliedPersona || null);
        setInviteCode(saved.inviteCode || '');
      } else {
        setCurrentStep(clampStep(userInfo.onboardingStep || 1));
        setUsername(userInfo.username || '');
        setDisplayName(userInfo.displayName || '');
        setBirthday(userInfo.birthday ? String(userInfo.birthday).slice(0, 10) : '');
        if (userInfo.activePersonaId) {
          setSelectedPersonaId(userInfo.activePersonaId);
        }
      }
    }
  }

  // 实时保存草稿至 localStorage，刷新页面或重启 App 自动续做
  useEffect(() => {
    if (!isOpen || !userInfo?._id) return;
    saveDraft<OnboardingDraft>(scopedDraftKey, {
      isOpen: true,
      currentStep,
      username,
      displayName,
      birthday,
      personaTab,
      searchQuery,
      selectedPersonaId,
      newPersonaName,
      newPersonaDesc,
      newPersonaAvatar,
      newPersonaTags,
      appliedPersona,
      inviteCode,
    });
  }, [
    isOpen,
    userInfo?._id,
    scopedDraftKey,
    currentStep,
    username,
    displayName,
    birthday,
    personaTab,
    searchQuery,
    selectedPersonaId,
    newPersonaName,
    newPersonaDesc,
    newPersonaAvatar,
    newPersonaTags,
    appliedPersona,
    inviteCode,
    saveDraft,
  ]);

  // 监听图片裁剪返回结果
  useEffect(() => {
    if (!isOpen) return;
    const cropped = peekCropResult(ONBOARDING_CROP_SCOPE);
    if (!cropped) return;
    if (processedJobIdRef.current === cropped.jobId) return;
    processedJobIdRef.current = cropped.jobId;

    const uploadCropped = async () => {
      if (isMountedRef.current) setUploadingAvatar(true);
      try {
        const result = await uploadAvatarToCloudinary(cropped.blob || cropped.dataUrl, 'persona');
        clearCropResult(ONBOARDING_CROP_SCOPE, cropped.jobId);
        const existingDraft = getDraft<OnboardingDraft>(scopedDraftKey);
        if (existingDraft) {
          saveDraft<OnboardingDraft>(scopedDraftKey, {
            ...existingDraft,
            newPersonaAvatar: result.url,
          });
        }
        if (isMountedRef.current) {
          setNewPersonaAvatar(result.url);
        }
        toast.success('角色头像已裁剪并上传');
      } catch {
        clearCropResult(ONBOARDING_CROP_SCOPE, cropped.jobId);
        if (isMountedRef.current) {
          setNewPersonaAvatar(cropped.dataUrl);
        }
        toast.success('头像已裁剪预览');
      } finally {
        if (isMountedRef.current) setUploadingAvatar(false);
      }
    };
    void uploadCropped();
  }, [isOpen, scopedDraftKey, peekCropResult, clearCropResult, getDraft, saveDraft]);

  // Step 2 仅搜索公开模板（category = 'public', status = 'approved', is_public = true）
  useEffect(() => {
    if (!isOpen || currentStep !== 2) return;
    let active = true;
    const fetchPersonas = async () => {
      setLoadingPersonas(true);
      try {
        const res = await personaApi.searchPersonas(searchQuery.trim(), 1, 20, undefined, {
          category: 'public',
        });
        if (active) setPublicPersonas(res.personas || []);
      } catch {
        if (active) setPublicPersonas([]);
      } finally {
        if (active) setLoadingPersonas(false);
      }
    };
    void fetchPersonas();
    return () => {
      active = false;
    };
  }, [isOpen, currentStep, searchQuery]);

  const validateUsername = (val: string) => {
    if (!val || val.length < 2) {
      setUsernameError('用户名至少需要 2 个字符');
      return false;
    }
    setUsernameError('');
    return true;
  };

  const ownApprovedPersonas = useMemo(
    () => (personas || []).filter((p) => p.status === 'approved'),
    [personas]
  );

  const handleStep1Next = async () => {
    const cleanUsername = username.trim();
    const cleanDisplayName = displayName.trim();

    if (!validateUsername(cleanUsername)) {
      toast.error('请填写至少 2 个字符的用户名');
      return;
    }
    if (!cleanDisplayName) {
      toast.error('请填写您的昵称');
      return;
    }

    setSavingStep(true);
    try {
      const computedZodiac = birthday ? getZodiacByDate(birthday)?.zhCN || undefined : undefined;
      await userApi.updateProfile({
        username: cleanUsername,
        displayName: cleanDisplayName,
        birthday: birthday || null,
        zodiac: computedZodiac,
        onboardingStep: 2,
      });
      setCurrentStep(2);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '';
      if (message.includes('duplicate') || message.includes('23505') || message.includes('unique')) {
        setUsernameError('该用户名已被占用，请更换一个');
        toast.error('该用户名已被占用，请更换后再试');
      } else {
        toast.error(message || '保存个人资料失败，请重试');
      }
    } finally {
      setSavingStep(false);
    }
  };

  const handleAvatarFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片文件');
      if (avatarFileInputRef.current) avatarFileInputRef.current.value = '';
      return;
    }
    if (avatarFileInputRef.current) avatarFileInputRef.current.value = '';
    const reader = new FileReader();
    reader.onloadend = () => {
      const imageSrc = reader.result as string;
      saveDraft<OnboardingDraft>(scopedDraftKey, {
        isOpen: true,
        currentStep,
        username,
        displayName,
        birthday,
        personaTab,
        searchQuery,
        selectedPersonaId,
        newPersonaName,
        newPersonaDesc,
        newPersonaAvatar,
        newPersonaTags,
        appliedPersona,
        inviteCode,
      });
      startCropJob({
        scope: ONBOARDING_CROP_SCOPE,
        imageSrc,
        returnTo: `${location.pathname}${location.search}`,
        title: '裁剪角色头像',
        defaultPreset: 'avatar',
        aspect: 1,
        cropShape: 'round',
      });
      navigate('/crop');
    };
    reader.readAsDataURL(file);
  };

  // Tab 2: 原创角色申请需管理员审核（status = 'pending'）
  const handleApplyPersona = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPersonaName.trim() || newPersonaName.trim().length < 2) {
      toast.error('请填写至少 2 个字符的角色名称');
      return;
    }
    if (!newPersonaDesc.trim() || newPersonaDesc.trim().length < 5) {
      toast.error('请填写至少 5 个字符的角色描述');
      return;
    }
    setCreatingPersona(true);
    try {
      const tags = newPersonaTags
        .split(/[,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const { persona: created } = await personaApi.requestPersona({
        name: newPersonaName.trim(),
        description: newPersonaDesc.trim(),
        avatar: newPersonaAvatar.trim() || undefined,
        tags,
        category: 'original',
        roleMode: 'oc',
        isPublic: true,
      });

      setAppliedPersona({
        _id: created._id,
        name: created.name,
        status: created.status,
      });
      await refreshPersonas();

      if (created.status === 'approved') {
        setSelectedPersonaId(created._id);
        await switchPersona(created);
        toast.success('角色创建成功 ✨');
      } else {
        toast.success('原创角色申请已提交，等待管理员审核');
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '提交原创角色失败，请重试');
    } finally {
      setCreatingPersona(false);
    }
  };

  // Step 2 -> Step 3: 必须选择已有可用角色或领用公开模板（按同名生成 #序号）
  const handleStep2Next = async () => {
    if (!selectedPersonaId) {
      toast.error('请先选择一个公开角色模板并领号，才可进入下一步');
      return;
    }

    setSavingStep(true);
    try {
      const owned = (personas || []).find((p) => p._id === selectedPersonaId);
      if (owned) {
        if (owned.status !== 'approved') {
          toast.error('所选角色正在审核中，请先在「探索公开角色」中领用一个公开模板');
          setPersonaTab('public');
          return;
        }
        await roomApi.setActivePersona(owned._id).catch(() => {});
        await switchPersona(owned);
      } else {
        // 选中他人公开模板：克隆领号并在数据库原子生成同名 #序号
        const { persona: adopted } = await personaApi.adoptTemplate(selectedPersonaId);
        setSelectedPersonaId(adopted._id);
        await roomApi.setActivePersona(adopted._id).catch(() => {});
        await switchPersona(adopted);
        await refreshPersonas();
        toast.success(
          adopted.instanceNumber
            ? `已领用 ${adopted.displayName || adopted.name} #${adopted.instanceNumber}`
            : `已领用 ${adopted.displayName || adopted.name}`
        );
      }

      await userApi.updateProfile({ onboardingStep: 3 }).catch(() => {});
      setCurrentStep(3);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '领用或激活角色失败，请重试');
    } finally {
      setSavingStep(false);
    }
  };

  const handleFinalSubmit = async (skipInviteCode = false) => {
    const cleanUsername = username.trim();
    const cleanDisplayName = displayName.trim();
    if (!cleanUsername || cleanUsername.length < 2 || !cleanDisplayName) {
      toast.error('请先完善用户名与昵称');
      setCurrentStep(1);
      return;
    }
    if (!selectedPersonaId) {
      toast.error('请先选择或领用一个角色');
      setCurrentStep(2);
      return;
    }

    setSubmitting(true);
    try {
      if (!skipInviteCode && inviteCode.trim()) {
        const res = await inviteApi.bindInviteCode(inviteCode.trim());
        toast.success(res.message || '邀请码激活成功');
      }

      const computedZodiac = birthday ? getZodiacByDate(birthday)?.zhCN || undefined : undefined;
      await userApi.updateProfile({
        username: cleanUsername,
        displayName: cleanDisplayName,
        birthday: birthday || null,
        zodiac: computedZodiac,
        onboarded: true,
        onboardingStep: 3,
      });

      await roomApi.setActivePersona(selectedPersonaId).catch(() => {});
      await refreshUserInfo();
      window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));
      clearDraft(scopedDraftKey);
      clearDraft(ONBOARDING_DRAFT_KEY);
      toast.success('欢迎来到万物阁，引导即将开始');

      if (onComplete) {
        onComplete();
      } else if (onClose) {
        onClose();
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '保存引导信息失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const stepMeta = [
    { num: 1 as const, label: t('onboarding.step1') },
    { num: 2 as const, label: t('onboarding.step2') },
    { num: 3 as const, label: t('onboarding.step3') },
  ];

  const hasValidSelection = Boolean(
    selectedPersonaId &&
      ((personas || []).some((p) => p._id === selectedPersonaId && p.status === 'approved') ||
        publicPersonas.some((p) => p._id === selectedPersonaId))
  );

  return (
    <div className="fixed inset-0 z-[9998] flex items-end sm:items-center justify-center p-0 sm:p-4 lg:p-6 bg-slate-950/65 backdrop-blur-md">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 16 }}
        className="w-full max-w-2xl max-h-[92dvh] sm:max-h-[88dvh] bg-white/95 dark:bg-slate-900/95 border border-sky-200/70 dark:border-slate-700/70 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col text-slate-800 dark:text-slate-100"
      >
        {/* 顶部海盐玻璃标题栏 + 步骤条 */}
        <div className="px-5 py-4 sm:px-6 sm:py-5 border-b border-sky-100 dark:border-slate-800 bg-gradient-to-r from-sky-50 via-white to-indigo-50/70 dark:from-slate-900 dark:via-slate-800/80 dark:to-indigo-950/40 flex flex-col gap-3.5 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-sky-500 to-indigo-600 flex items-center justify-center shadow-md shadow-sky-500/20 shrink-0">
                <Sparkles className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base sm:text-xl font-bold text-slate-900 dark:text-white truncate">
                  {t('onboarding.title')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {t('onboarding.stepProgress', { step: currentStep })}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {currentStep === 3 && (
                <button
                  type="button"
                  onClick={() => handleFinalSubmit(true)}
                  disabled={submitting}
                  className="px-3 py-1.5 min-h-[36px] bg-amber-50 dark:bg-amber-900/30 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-700/60 text-amber-700 dark:text-amber-300 font-semibold text-xs rounded-xl transition flex items-center gap-1 whitespace-nowrap"
                >
                  <span>{t('onboarding.skipInvite')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              {allowSkip && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  className="p-2 min-w-[36px] min-h-[36px] rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition flex items-center justify-center"
                  title={t('common.close')}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {stepMeta.map((s) => {
              const isActive = currentStep === s.num;
              const isDone = currentStep > s.num;
              return (
                <button
                  key={s.num}
                  type="button"
                  disabled={s.num >= currentStep}
                  onClick={() => {
                    if (s.num < currentStep) setCurrentStep(s.num);
                  }}
                  className="flex flex-col gap-1.5 text-left group disabled:cursor-default"
                >
                  <div
                    className={`h-1.5 w-full rounded-full transition-all duration-300 ${
                      isDone
                        ? 'bg-emerald-500'
                        : isActive
                        ? 'bg-gradient-to-r from-sky-500 to-indigo-500'
                        : 'bg-slate-200 dark:bg-slate-700'
                    }`}
                  />
                  <span
                    className={`text-[11px] font-medium truncate ${
                      isActive
                        ? 'text-sky-600 dark:text-sky-400'
                        : isDone
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {s.num}. {s.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 主内容区域（Flexbox 滚动区） */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 sm:px-6 sm:py-6 space-y-5">
          {currentStep === 1 && (
            <motion.div
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              className="flex flex-col gap-4"
            >
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {t('onboarding.step1Desc')}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('onboarding.usernameLabel')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      setUsernameError('');
                    }}
                    onBlur={() => username.trim() && validateUsername(username.trim())}
                    placeholder={t('onboarding.usernamePlaceholder')}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-base sm:text-sm placeholder:text-slate-400 focus:ring-2 focus:ring-sky-500 focus:border-transparent outline-none transition"
                    required
                  />
                  {usernameError && <p className="mt-1 text-xs text-rose-500">{usernameError}</p>}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('onboarding.nicknameLabel')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={t('onboarding.nicknamePlaceholder')}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-base sm:text-sm placeholder:text-slate-400 focus:ring-2 focus:ring-sky-500 focus:border-transparent outline-none transition"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t('onboarding.birthdayHint')}
                </label>
                <div className="max-w-sm">
                  <BirthdayPicker
                    value={birthday}
                    onChange={(iso) => setBirthday(iso)}
                  />
                </div>
              </div>
            </motion.div>
          )}

          {currentStep === 2 && (
            <motion.div
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              className="flex flex-col gap-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPersonaTab('public')}
                    className={`px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-semibold transition whitespace-nowrap ${
                      personaTab === 'public'
                        ? 'bg-sky-500 text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {t('onboarding.explorePublic')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPersonaTab('create')}
                    className={`px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                      personaTab === 'create'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>申请原创角色</span>
                  </button>
                </div>

                {hasValidSelection && (
                  <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5" /> {t('onboarding.selectedActive')}
                  </span>
                )}
              </div>

              {personaTab === 'public' ? (
                <div className="flex flex-col gap-3">
                  {ownApprovedPersonas.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        我已拥有的角色
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {ownApprovedPersonas.map((p) => {
                          const isSelected = selectedPersonaId === p._id;
                          return (
                            <button
                              key={p._id}
                              type="button"
                              onClick={() => setSelectedPersonaId(p._id)}
                              className={`p-3 rounded-2xl border text-left transition flex items-start gap-3 ${
                                isSelected
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 shadow-sm'
                                  : 'bg-slate-50/80 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/70 hover:border-emerald-300'
                              }`}
                            >
                              <img
                                src={p.avatar || DEFAULT_AVATAR_URL}
                                alt={p.name}
                                className="w-11 h-11 rounded-xl object-cover bg-slate-200 dark:bg-slate-700 shrink-0"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <h4 className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                    {p.displayName || p.name}
                                  </h4>
                                  <RoleIdentityBadges
                                    category={p.category}
                                    roleMode={p.roleMode}
                                    aiOrigin={p.aiOrigin}
                                    instanceNumber={p.instanceNumber}
                                    sameNameNumber={p.sameNameNumber}
                                  />
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                                  {p.description}
                                </p>
                              </div>
                              {isSelected && (
                                <span className="w-5 h-5 bg-emerald-500 rounded-full flex items-center justify-center text-white shrink-0">
                                  <Check className="w-3 h-3" />
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="relative">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜索公开角色模板（选定后自动为您领用同名 #序号）..."
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-base sm:text-xs placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-sky-500 transition"
                    />
                  </div>

                  {loadingPersonas ? (
                    <div className="py-10 text-center text-slate-400 text-xs">{t('onboarding.loadingSquare')}</div>
                  ) : publicPersonas.length === 0 ? (
                    <div className="py-10 text-center text-slate-400 text-xs">
                      {t('onboarding.emptySquare')}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-64 overflow-y-auto pr-1">
                      {publicPersonas.map((p) => {
                        const isSelected = selectedPersonaId === p._id;
                        return (
                          <button
                            key={p._id}
                            type="button"
                            onClick={() => setSelectedPersonaId(p._id)}
                            className={`p-3 rounded-2xl border text-left transition flex items-start gap-3 relative ${
                              isSelected
                                ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-500 shadow-sm'
                                : 'bg-slate-50/80 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/70 hover:border-sky-300 dark:hover:border-slate-600'
                            }`}
                          >
                            <img
                              src={p.avatar || DEFAULT_AVATAR_URL}
                              alt={p.name}
                              className="w-12 h-12 rounded-xl object-cover bg-slate-200 dark:bg-slate-700 shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <h4 className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                  {p.displayName || p.name}
                                </h4>
                                <RoleIdentityBadges
                                  category={p.category}
                                  roleMode={p.roleMode}
                                  aiOrigin={p.aiOrigin}
                                  instanceNumber={p.instanceNumber}
                                  sameNameNumber={p.sameNameNumber}
                                />
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5 leading-snug">
                                {p.description}
                              </p>
                            </div>
                            {isSelected && (
                              <span className="w-5 h-5 bg-sky-500 rounded-full flex items-center justify-center text-white shrink-0">
                                <Check className="w-3 h-3" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleApplyPersona} className="flex flex-col gap-3.5">
                  <div className="p-3 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                    原创角色提交后需管理员审核通过方可使用。审核期间，您可切换回「探索公开角色」选择一个公开模板领号继续引导。
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="relative shrink-0">
                      <img
                        src={newPersonaAvatar || DEFAULT_AVATAR_URL}
                        alt="角色头像"
                        className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                      />
                      <button
                        type="button"
                        onClick={() => avatarFileInputRef.current?.click()}
                        disabled={uploadingAvatar}
                        className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-full bg-sky-500 hover:bg-sky-600 text-white flex items-center justify-center shadow-md transition"
                        title="上传并裁剪头像"
                      >
                        <Camera className="w-3.5 h-3.5" />
                      </button>
                      <input
                        ref={avatarFileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleAvatarFileSelect}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <label className="block text-xs text-slate-700 dark:text-slate-300 font-semibold mb-1">
                        {t('persona.name')} <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={newPersonaName}
                        onChange={(e) => setNewPersonaName(e.target.value)}
                        placeholder={t('onboarding.personaNamePlaceholder')}
                        className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-base sm:text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-700 dark:text-slate-300 font-semibold mb-1">
                      {t('onboarding.personaDescLabel')} <span className="text-rose-500">*</span>
                    </label>
                    <textarea
                      value={newPersonaDesc}
                      onChange={(e) => setNewPersonaDesc(e.target.value)}
                      placeholder={t('onboarding.personaDescPlaceholder')}
                      rows={3}
                      className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-base sm:text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-700 dark:text-slate-300 font-semibold mb-1">
                      {t('onboarding.personaTagsLabel')}
                    </label>
                    <input
                      type="text"
                      value={newPersonaTags}
                      onChange={(e) => setNewPersonaTags(e.target.value)}
                      placeholder={t('onboarding.personaTagsPlaceholder')}
                      className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-base sm:text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  {appliedPersona ? (
                    <div
                      className={`p-3 rounded-2xl border flex items-center justify-between gap-2 font-semibold text-xs ${
                        appliedPersona.status === 'pending'
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-700/50 text-amber-700 dark:text-amber-300'
                          : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-700/50 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {appliedPersona.status === 'pending' ? (
                          <Clock className="w-4 h-4 shrink-0" />
                        ) : (
                          <Check className="w-4 h-4 shrink-0" />
                        )}
                        <span className="truncate">
                          {appliedPersona.name}
                          {appliedPersona.status === 'pending' ? '（待管理员审核）' : '（已就绪）'}
                        </span>
                      </div>
                      {appliedPersona.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => setPersonaTab('public')}
                          className="px-2.5 py-1 rounded-lg bg-sky-500 text-white text-[11px] hover:bg-sky-600 transition shrink-0"
                        >
                          去领公开角色
                        </button>
                      )}
                    </div>
                  ) : (
                    <button
                      type="submit"
                      disabled={creatingPersona || uploadingAvatar}
                      className="w-full py-2.5 min-h-[42px] bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-semibold text-xs rounded-xl hover:opacity-95 transition disabled:opacity-60"
                    >
                      {creatingPersona ? '提交审核中...' : '提交原创角色审核申请'}
                    </button>
                  )}
                </form>
              )}
            </motion.div>
          )}

          {currentStep === 3 && (
            <motion.div
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              className="flex flex-col gap-4"
            >
              <div className="p-4 bg-gradient-to-br from-amber-50 via-sky-50 to-indigo-50 dark:from-amber-950/30 dark:via-slate-800 dark:to-indigo-950/30 border border-amber-200/80 dark:border-amber-700/40 rounded-2xl space-y-1.5">
                <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-bold text-xs">
                  <Gift className="w-4 h-4" />
                  <span>{t('onboarding.inviteTitle')}</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {t('onboarding.inviteDesc')}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t('onboarding.inviteLabel')}
                </label>
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="OMNIGE-XXXX"
                  className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-base sm:text-sm placeholder:text-slate-400 tracking-wider uppercase focus:ring-2 focus:ring-amber-500 outline-none transition font-mono"
                />
              </div>
            </motion.div>
          )}
        </div>

        {/* 底部操作栏（固定在 Flexbox 底部） */}
        <div className="px-5 py-4 sm:px-6 border-t border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/95 flex items-center justify-between gap-3 shrink-0">
          {currentStep > 1 ? (
            <button
              type="button"
              disabled={savingStep || submitting}
              onClick={() => setCurrentStep((prev) => (prev === 3 ? 2 : 1))}
              className="px-4 py-2.5 min-h-[42px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t('common.prev')}</span>
            </button>
          ) : (
            <span className="text-xs text-slate-400 dark:text-slate-500">{t('onboarding.cloudSyncNote')}</span>
          )}

          {currentStep === 1 && (
            <button
              type="button"
              onClick={() => void handleStep1Next()}
              disabled={savingStep}
              className="px-5 py-2.5 min-h-[42px] bg-gradient-to-r from-sky-500 to-indigo-600 text-white font-semibold text-xs sm:text-sm rounded-xl hover:opacity-95 transition flex items-center gap-1.5 shadow-md shadow-sky-500/20 whitespace-nowrap disabled:opacity-60"
            >
              {savingStep && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{t('onboarding.nextStep2')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}

          {currentStep === 2 && (
            <button
              type="button"
              onClick={() => void handleStep2Next()}
              disabled={savingStep || !hasValidSelection}
              className="px-5 py-2.5 min-h-[42px] bg-gradient-to-r from-sky-500 to-indigo-600 text-white font-semibold text-xs sm:text-sm rounded-xl hover:opacity-95 transition flex items-center gap-1.5 shadow-md shadow-sky-500/20 whitespace-nowrap disabled:opacity-50"
            >
              {savingStep && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{t('onboarding.nextStep3')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}

          {currentStep === 3 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleFinalSubmit(true)}
                disabled={submitting}
                className="px-4 py-2.5 min-h-[42px] bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition whitespace-nowrap"
              >
                {t('common.skip')}
              </button>
              <button
                type="button"
                onClick={() => void handleFinalSubmit(false)}
                disabled={submitting}
                className="px-5 py-2.5 min-h-[42px] bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold text-xs sm:text-sm rounded-xl hover:opacity-95 transition shadow-md shadow-emerald-500/20 whitespace-nowrap disabled:opacity-60"
              >
                {submitting ? t('onboarding.finishing') : t('onboarding.finishBtn')}
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};

export default OnboardingModal;
