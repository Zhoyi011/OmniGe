// client/src/components/persona/PersonaCreate.tsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { Bot, Drama, Sparkles, Wand2, Loader2, Search, AlertCircle, CheckCircle2 } from 'lucide-react';
import { personaApi, type SpeechStyleConfig } from '../../services/api';
import {
  personaApi as personaServiceApi,
  type DuplicatePersonaCheckResult,
} from '../../services/personaApi';
import { useResponsive } from '../../hooks/useResponsive';
import AvatarUpload from '../common/AvatarUpload';
import AvatarFrame from '../common/AvatarFrame';
import SmartBackButton from '../common/SmartBackButton';
import { useSmartBack } from '../../hooks/useSmartBack';
import { useCropDraft } from '../../contexts/cropDraftContextShared';
import { useByokPrompt } from '../../contexts/byokPromptContextShared';
import { ByokRequiredError } from '../../utils/aiProxyClient';
import { uploadAvatarToCloudinary } from '../../services/cloudinaryUpload';
import { RoleIdentityBadges } from '../common/RoleBadge';
import toast from 'react-hot-toast';

const PERSONA_CREATE_DRAFT_KEY = 'persona_create';
const PERSONA_CREATE_CROP_SCOPE = 'persona_create_avatar';

type PersonaAiAssistField = 'background' | 'personality' | 'speechStyle';

interface AssistBtnProps {
  field: PersonaAiAssistField;
  label?: string;
  aiAssisting: PersonaAiAssistField | null;
  onAssist: (field: PersonaAiAssistField) => void;
}

const AssistBtn: React.FC<AssistBtnProps> = ({
  field,
  label = 'AI 辅助生成 / 润色',
  aiAssisting,
  onAssist,
}) => (
  <button
    type="button"
    onClick={() => onAssist(field)}
    disabled={aiAssisting !== null}
    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold bg-sky-50 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-700/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 transition disabled:opacity-50"
  >
    {aiAssisting === field ? (
      <Loader2 className="w-3.5 h-3.5 animate-spin" />
    ) : (
      <Wand2 className="w-3.5 h-3.5" />
    )}
    <span>{aiAssisting === field ? '生成中...' : label}</span>
  </button>
);

interface PersonaCreateDraft {
  name: string;
  description: string;
  tags: string;
  avatar: string;
  category: 'public' | 'original' | 'ai';
  aiOrigin: 'public' | 'original';
  occupation: string;
  personality: string;
  speakingTone: string;
  pacing: string;
  replyLength: 'short' | 'medium' | 'detailed';
  sampleLine: string;
  isPublic: boolean;
}

const DEFAULT_FORM: PersonaCreateDraft = {
  name: '',
  description: '',
  tags: '',
  avatar: '',
  category: 'public',
  aiOrigin: 'original',
  occupation: '',
  personality: '',
  speakingTone: '',
  pacing: '',
  replyLength: 'medium',
  sampleLine: '',
  isPublic: true,
};

const PersonaCreate = () => {
  const { saveDraft, getDraft, clearDraft, peekCropResult, clearCropResult } = useCropDraft();
  const { openQuickByok } = useByokPrompt();
  const initialDraft = getDraft<PersonaCreateDraft>(PERSONA_CREATE_DRAFT_KEY);

  const [formData, setFormData] = useState<PersonaCreateDraft>({
    ...DEFAULT_FORM,
    ...(initialDraft || {}),
  });
  const [loading, setLoading] = useState(false);
  const [aiAssisting, setAiAssisting] = useState<'background' | 'personality' | 'speechStyle' | null>(null);
  const [checkingDuplicate, setCheckingDuplicate] = useState(false);
  const [duplicateResult, setDuplicateResult] = useState<DuplicatePersonaCheckResult | null>(null);
  const [error, setError] = useState('');
  const [showAvatarUpload, setShowAvatarUpload] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const navigate = useNavigate();
  const { goBack } = useSmartBack('/persona');
  const { isMobile } = useResponsive();

  const isMountedRef = useRef(true);
  const processedCropJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    saveDraft<PersonaCreateDraft>(PERSONA_CREATE_DRAFT_KEY, formData);
  }, [formData, saveDraft]);

  useEffect(() => {
    const cropped = peekCropResult(PERSONA_CREATE_CROP_SCOPE);
    if (!cropped) return;
    if (processedCropJobIdRef.current === cropped.jobId) return;
    processedCropJobIdRef.current = cropped.jobId;

    const uploadCropped = async () => {
      try {
        const res = await uploadAvatarToCloudinary(cropped.blob || cropped.dataUrl, 'persona');
        clearCropResult(PERSONA_CREATE_CROP_SCOPE, cropped.jobId);
        if (isMountedRef.current) {
          setFormData((prev) => ({ ...prev, avatar: res.url }));
          setAvatarError(false);
        }
        toast.success('头像已裁剪并上传');
      } catch {
        clearCropResult(PERSONA_CREATE_CROP_SCOPE, cropped.jobId);
        if (isMountedRef.current) {
          setFormData((prev) => ({ ...prev, avatar: cropped.dataUrl }));
        }
        toast.success('头像已裁剪预览');
      }
    };
    void uploadCropped();
  }, [peekCropResult, clearCropResult]);

  const validateTags = (tagsString: string): { valid: boolean; tags: string[]; error?: string } => {
    if (!tagsString.trim()) {
      return { valid: true, tags: [] };
    }
    const tags = tagsString
      .split(/[,，]/)
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);

    if (tags.length > 5) {
      return { valid: false, tags: [], error: '标签最多 5 个' };
    }

    for (const tag of tags) {
      if (tag.length > 15) {
        return { valid: false, tags: [], error: '单个标签不能超过 15 个字符' };
      }
      if (!/^[\u4e00-\u9fa5a-zA-Z0-9_\u3000-\u303F-]+$/.test(tag)) {
        return { valid: false, tags: [], error: '标签仅支持中英文、数字、下划线或短横线' };
      }
    }

    return { valid: true, tags };
  };

  const supportsDuplicateCheck =
    formData.category === 'public' ||
    (formData.category === 'ai' && formData.aiOrigin === 'public');

  const handleCheckDuplicate = useCallback(async () => {
    const trimmed = formData.name.trim();
    if (!trimmed) {
      toast.error('请先输入角色名称');
      return;
    }
    setCheckingDuplicate(true);
    try {
      const res = await personaServiceApi.checkDuplicatePersonas(trimmed);
      setDuplicateResult(res);
      if (res.exists) {
        toast('检测到同名或相近角色，请核对下方信息（仍可按需提交）', { icon: 'ℹ️' });
      } else {
        toast.success('未发现重名角色，可继续完善资料提交审核');
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '查重失败，请稍后重试');
    } finally {
      setCheckingDuplicate(false);
    }
  }, [formData.name]);

  const runAiAssistRef = useRef<
    (field: PersonaAiAssistField, current: PersonaCreateDraft) => Promise<void>
  >(async () => {});

  const runAiAssist = useCallback(
    async (field: PersonaAiAssistField, current: PersonaCreateDraft) => {
      if (!current.name.trim()) {
        toast.error('请先填写角色名称，再使用 AI 辅助');
        return;
      }
      setAiAssisting(field);
      try {
        const currentStyle: SpeechStyleConfig = {
          personality: current.personality,
          occupation: current.occupation,
          speakingTone: current.speakingTone,
          pacing: current.pacing,
          replyLength: current.replyLength,
          sampleLine: current.sampleLine,
        };
        const result = await personaApi.generateAiFieldDraft({
          field,
          name: current.name,
          category: current.category,
          aiOrigin: current.category === 'ai' ? current.aiOrigin : undefined,
          occupation: current.occupation,
          background: current.description,
          personality: current.personality,
          speechStyle: currentStyle,
        });

        if (field === 'background' && result.text) {
          setFormData((prev) => ({ ...prev, description: result.text || prev.description }));
          toast.success('已生成角色背景设定');
        } else if (field === 'personality' && result.text) {
          setFormData((prev) => ({ ...prev, personality: result.text || prev.personality }));
          toast.success('已生成性格特征描述');
        } else if (field === 'speechStyle' && result.speechStyle) {
          const s = result.speechStyle;
          setFormData((prev) => ({
            ...prev,
            speakingTone: s.speakingTone ?? prev.speakingTone,
            pacing: s.pacing ?? prev.pacing,
            replyLength: s.replyLength ?? prev.replyLength,
            sampleLine: s.sampleLine ?? prev.sampleLine,
          }));
          toast.success('已生成说话风格配置');
        }
      } catch (err: unknown) {
        if (err instanceof ByokRequiredError) {
          openQuickByok({
            reason: '使用 AI 角色设定辅助需要先配置您自己的 AI API Key（仅消耗个人额度）',
            onSuccess: () => runAiAssistRef.current(field, current),
          });
          return;
        }
        toast.error(err instanceof Error ? err.message : 'AI 辅助生成失败');
      } finally {
        setAiAssisting(null);
      }
    },
    [openQuickByok]
  );

  useEffect(() => {
    runAiAssistRef.current = runAiAssist;
  }, [runAiAssist]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setAvatarError(false);

    if (!formData.avatar) {
      setAvatarError(true);
      toast.error('请上传角色头像');
      return;
    }
    if (!formData.name.trim() || formData.name.trim().length < 2) {
      toast.error('角色名称至少需要 2 个字符');
      return;
    }
    if (!formData.description.trim() || formData.description.trim().length < 10) {
      toast.error('角色背景设定至少需要 10 个字符');
      return;
    }

    const tagValidation = validateTags(formData.tags);
    if (!tagValidation.valid) {
      toast.error(tagValidation.error || '标签格式不正确');
      return;
    }

    setLoading(true);
    try {
      const roleMode =
        formData.category === 'original' ||
        (formData.category === 'ai' && formData.aiOrigin === 'original')
          ? 'oc'
          : 'normal';

      const speechStyleConfig: SpeechStyleConfig = {
        personality: formData.personality.trim(),
        occupation: formData.occupation.trim(),
        speakingTone: formData.speakingTone.trim(),
        pacing: formData.pacing.trim(),
        replyLength: formData.replyLength,
        sampleLine: formData.sampleLine.trim(),
      };

      const result = await personaApi.createRequest({
        name: formData.name.trim(),
        description: formData.description.trim(),
        tags: tagValidation.tags,
        avatar: formData.avatar,
        roleMode,
        category: formData.category,
        aiOrigin: formData.category === 'ai' ? formData.aiOrigin : undefined,
        occupation: formData.occupation.trim(),
        personality: formData.personality.trim(),
        speakingTone: formData.speakingTone.trim(),
        pacing: formData.pacing.trim(),
        replyStyle: formData.replyLength,
        exampleDialogue: formData.sampleLine.trim(),
        speechStyleConfig,
        isPublic: formData.isPublic,
      });

      clearDraft(PERSONA_CREATE_DRAFT_KEY);
      toast.success(result.message || '角色申请已提交，等待管理员审核');
      navigate('/persona');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '创建失败，请稍后重试';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleAvatarUpload = (url: string) => {
    setFormData((prev) => ({ ...prev, avatar: url }));
    setAvatarError(false);
    toast.success('头像上传成功');
  };

  const categoryCards: Array<{
    value: 'public' | 'original' | 'ai';
    title: string;
    desc: string;
    icon: React.ReactNode;
    activeClass: string;
  }> = [
    {
      value: 'public',
      title: '普通角色',
      desc: '公开/衍生设定，提交后需管理员审核，通过后分配全局 #序号',
      icon: <Drama className="w-4 h-4 text-sky-500" />,
      activeClass: 'bg-sky-50/90 dark:bg-sky-900/30 border-sky-500 ring-2 ring-sky-500/25',
    },
    {
      value: 'original',
      title: '原创角色',
      desc: '自主原创设定，提交后需管理员审核，不分配编号，独有橙金原创标识',
      icon: <Sparkles className="w-4 h-4 text-amber-500" />,
      activeClass: 'bg-amber-50/90 dark:bg-amber-900/30 border-amber-500 ring-2 ring-amber-500/25',
    },
    {
      value: 'ai',
      title: 'AI 角色',
      desc: '支持 1v1 私聊与受批进群 @共演，提交后需管理员审核（个人 BYOK）',
      icon: <Bot className="w-4 h-4 text-cyan-500" />,
      activeClass: 'bg-cyan-50/90 dark:bg-cyan-900/30 border-cyan-500 ring-2 ring-cyan-500/25',
    },
  ];

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-slate-50 via-sky-50/40 to-cyan-50/30 dark:from-slate-950 dark:via-slate-900 dark:to-slate-900 py-6 sm:py-8">
      <div className="max-w-2xl mx-auto px-4">
        <div className="mb-6">
          <SmartBackButton
            fallback="/persona"
            variant="ghost"
            showLabel
            label="返回角色管理"
            className="mb-3 -ml-2"
          />
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h1
                className={`font-bold bg-gradient-to-r from-sky-600 to-cyan-600 dark:from-sky-400 dark:to-cyan-400 bg-clip-text text-transparent ${
                  isMobile ? 'text-2xl' : 'text-3xl'
                }`}
              >
                创建角色档案
              </h1>
              <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">
                支持普通角色、原创角色与可共戏 AI 角色，完整配置说话风格与背景设定
              </p>
            </div>
            <RoleIdentityBadges
              category={formData.category}
              aiOrigin={formData.category === 'ai' ? formData.aiOrigin : null}
              instanceNumber={
                formData.category === 'public' ||
                (formData.category === 'ai' && formData.aiOrigin === 'public')
                  ? 1
                  : null
              }
              size="sm"
            />
          </div>
        </div>

        <div className="bg-white/90 dark:bg-slate-800/90 backdrop-blur-xl border border-sky-100/80 dark:border-slate-700/70 rounded-2xl shadow-xl overflow-hidden">
          <div className="h-1.5 bg-gradient-to-r from-sky-500 via-cyan-500 to-sky-600" />

          <div className="p-5 sm:p-6">
            {error && (
              <div className="mb-4 p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 rounded-xl text-sm">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-6">
              {/* 头像选择 */}
              <div>
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-2">
                  角色头像 <span className="text-rose-500">*</span>
                </label>
                <div className="flex items-center gap-4">
                  <div className="relative">
                    <AvatarFrame avatarUrl={formData.avatar || ''} frameName={null} size="lg" />
                    {!formData.avatar && (
                      <div className="absolute inset-0 flex items-center justify-center bg-slate-900/50 rounded-full">
                        <span className="text-white text-xs">待上传</span>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAvatarUpload(true)}
                    className="min-h-[44px] px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-600 transition font-medium text-sm"
                  >
                    {formData.avatar ? '更换 / 裁剪头像' : '上传并裁剪头像'}
                  </button>
                </div>
                {avatarError && <p className="text-xs text-rose-500 mt-1">请上传角色头像</p>}
              </div>

              {/* 角色分类三选一 */}
              <div>
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-2">
                  角色分类 <span className="text-rose-500">*</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {categoryCards.map((card) => {
                    const selected = formData.category === card.value;
                    return (
                      <button
                        key={card.value}
                        type="button"
                        onClick={() => {
                          setDuplicateResult(null);
                          setFormData((prev) => ({ ...prev, category: card.value }));
                        }}
                        className={`text-left p-3.5 rounded-2xl border transition-all flex flex-col justify-between min-h-[88px] ${
                          selected
                            ? card.activeClass
                            : 'bg-slate-50/70 dark:bg-slate-700/40 border-slate-200 dark:border-slate-600 hover:border-sky-400'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-bold text-sm text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                            {card.icon}
                            {card.title}
                          </span>
                          {selected && (
                            <span className="text-[10px] bg-sky-500 text-white px-2 py-0.5 rounded-md font-bold">
                              当前
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                          {card.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* AI 衍生来源选项 */}
                {formData.category === 'ai' && (
                  <div className="mt-3 p-3.5 rounded-2xl bg-cyan-50/60 dark:bg-cyan-950/25 border border-cyan-200/70 dark:border-cyan-800/60 space-y-3">
                    <div className="text-xs font-semibold text-cyan-800 dark:text-cyan-300">
                      AI 角色归属与编号规则
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setDuplicateResult(null);
                          setFormData((prev) => ({ ...prev, aiOrigin: 'original' }));
                        }}
                        className={`p-3 rounded-xl border text-left transition min-h-[44px] ${
                          formData.aiOrigin === 'original'
                            ? 'bg-white dark:bg-slate-800 border-amber-400 ring-2 ring-amber-400/25'
                            : 'bg-white/60 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          原创 AI 角色（无编号）
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          展示 AI 与原创徽标，不分配同名 #序号
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setDuplicateResult(null);
                          setFormData((prev) => ({ ...prev, aiOrigin: 'public' }));
                        }}
                        className={`p-3 rounded-xl border text-left transition min-h-[44px] ${
                          formData.aiOrigin === 'public'
                            ? 'bg-white dark:bg-slate-800 border-sky-500 ring-2 ring-sky-500/25'
                            : 'bg-white/60 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          公开衍生 AI（自动分配 #编号）
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          共享角色序列池并分配全局递增 #序号
                        </div>
                      </button>
                    </div>

                    <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer">
                      <div>
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          允许其他成员搜索加好友及邀请进群
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          受邀进群后仍需群主或管理员审批，且触发对话均仅消耗发起人个人 BYOK 额度
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={formData.isPublic}
                        onChange={(e) => setFormData((prev) => ({ ...prev, isPublic: e.target.checked }))}
                        className="w-4 h-4 accent-sky-500 rounded shrink-0"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* 角色名称与职业 */}
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className={supportsDuplicateCheck ? 'sm:col-span-2' : ''}>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-2">
                      角色名称 <span className="text-rose-500">*</span>
                    </label>
                    <div className="flex flex-col sm:flex-row items-stretch gap-2">
                      <input
                        type="text"
                        value={formData.name}
                        onChange={(e) => {
                          setDuplicateResult(null);
                          setFormData((prev) => ({ ...prev, name: e.target.value }));
                        }}
                        className="flex-1 min-w-0 min-h-[44px] px-4 py-2.5 bg-slate-50 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-600 rounded-xl focus:ring-2 focus:ring-sky-500 outline-none transition dark:text-white text-sm"
                        placeholder="输入角色名称"
                        maxLength={50}
                        required
                      />
                      {supportsDuplicateCheck && (
                        <button
                          type="button"
                          onClick={() => void handleCheckDuplicate()}
                          disabled={checkingDuplicate || !formData.name.trim()}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-sky-50 dark:bg-sky-900/40 border border-sky-200 dark:border-sky-700/60 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition disabled:opacity-50"
                        >
                          {checkingDuplicate ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Search className="w-3.5 h-3.5" />
                          )}
                          <span>{checkingDuplicate ? '检索中...' : '检查是否已存在'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <div className={supportsDuplicateCheck ? 'sm:col-span-2' : ''}>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-2">
                      职业 / 身份定位
                    </label>
                    <input
                      type="text"
                      value={formData.occupation}
                      onChange={(e) => setFormData((prev) => ({ ...prev, occupation: e.target.value }))}
                      className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-600 rounded-xl focus:ring-2 focus:ring-sky-500 outline-none transition dark:text-white text-sm"
                      placeholder="填写职业、身份或所属阵营"
                      maxLength={60}
                    />
                  </div>
                </div>

                {supportsDuplicateCheck && duplicateResult && (
                  <div
                    className={`p-3.5 rounded-2xl border text-xs space-y-2.5 ${
                      duplicateResult.exists
                        ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
                        : 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {duplicateResult.exists ? (
                        <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold">
                          {duplicateResult.exists
                            ? '检测到同名或相近角色已存在，为避免重复请核对信息；如确需创建仍可提交审核。'
                            : '未检测到同名角色，可继续完善设定并提交审核。'}
                        </div>
                      </div>
                    </div>

                    {duplicateResult.matches.length > 0 && (
                      <div className="space-y-2 pt-1 border-t border-amber-200/70 dark:border-amber-800/50">
                        {duplicateResult.matches.slice(0, 5).map((m) => (
                          <div
                            key={m.key}
                            className="flex items-start gap-2.5 p-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-amber-200/50 dark:border-slate-700"
                          >
                            <img
                              src={m.avatar}
                              alt={m.name}
                              className="w-9 h-9 rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-slate-900 dark:text-white">
                                  {m.name}
                                </span>
                                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                  已收录 {m.approvedCount} 份{m.pendingCount > 0 ? ` · 待审 ${m.pendingCount} 份` : ''}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5">
                                {m.description || '暂无简介描述'}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 背景设定 + AI 辅助 */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                  <label className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    背景设定 <span className="text-rose-500">*</span>
                  </label>
                  <AssistBtn
                    field="background"
                    aiAssisting={aiAssisting}
                    onAssist={(field) => void runAiAssist(field, formData)}
                  />
                </div>
                <textarea
                  value={formData.description}
                  onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
                  className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-600 rounded-xl focus:ring-2 focus:ring-sky-500 outline-none transition resize-none dark:text-white text-sm"
                  placeholder="描述角色的成长背景、世界观处境与当前目标（至少 10 个字）..."
                  rows={4}
                  maxLength={600}
                  required
                />
                <div className="flex justify-between text-xs text-slate-400 mt-1">
                  <span>支持先写几句灵感，再点击右侧按钮由 AI 辅助润色补全</span>
                  <span>{formData.description.length}/600</span>
                </div>
              </div>

              {/* 性格特征 + AI 辅助 */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                  <label className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    性格特征
                  </label>
                  <AssistBtn
                    field="personality"
                    aiAssisting={aiAssisting}
                    onAssist={(field) => void runAiAssist(field, formData)}
                  />
                </div>
                <textarea
                  value={formData.personality}
                  onChange={(e) => setFormData((prev) => ({ ...prev, personality: e.target.value }))}
                  className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-600 rounded-xl focus:ring-2 focus:ring-sky-500 outline-none transition resize-none dark:text-white text-sm"
                  placeholder="描述角色的外在气场、处事性格与内在反差..."
                  rows={2}
                  maxLength={240}
                />
              </div>

              {/* 说话风格配置区 + AI 辅助 */}
              <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-900/40 border border-slate-200/80 dark:border-slate-700/70 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      说话风格与表达规范
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      用于规范角色语态；若为 AI 角色，该配置将直接驱动聊天回复习惯
                    </p>
                  </div>
                  <AssistBtn
                    field="speechStyle"
                    label="AI 辅助生成风格"
                    aiAssisting={aiAssisting}
                    onAssist={(field) => void runAiAssist(field, formData)}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      说话语气 / 称呼习惯
                    </label>
                    <input
                      type="text"
                      value={formData.speakingTone}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, speakingTone: e.target.value }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs dark:text-white focus:ring-2 focus:ring-sky-500 outline-none"
                      placeholder="描述语气温度、口癖或称谓偏好"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      句式节奏与标点偏好
                    </label>
                    <input
                      type="text"
                      value={formData.pacing}
                      onChange={(e) => setFormData((prev) => ({ ...prev, pacing: e.target.value }))}
                      className="w-full min-h-[40px] px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs dark:text-white focus:ring-2 focus:ring-sky-500 outline-none"
                      placeholder="描述长短句偏好、停顿习惯或行动描写比例"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    回复篇幅倾向
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { value: 'short' as const, label: '简短明快' },
                      { value: 'medium' as const, label: '自然均衡' },
                      { value: 'detailed' as const, label: '细腻详尽' },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setFormData((prev) => ({ ...prev, replyLength: opt.value }))}
                        className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                          formData.replyLength === opt.value
                            ? 'bg-sky-500 text-white border-sky-500 shadow-sm'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-sky-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    口吻参考备注（可选）
                  </label>
                  <input
                    type="text"
                    value={formData.sampleLine}
                    onChange={(e) => setFormData((prev) => ({ ...prev, sampleLine: e.target.value }))}
                    className="w-full min-h-[40px] px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs dark:text-white focus:ring-2 focus:ring-sky-500 outline-none"
                    placeholder="填写贴合本角色人设的习惯表达方式"
                    maxLength={120}
                  />
                </div>
              </div>

              {/* 标签 */}
              <div>
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-2">
                  角色标签
                </label>
                <input
                  type="text"
                  value={formData.tags}
                  onChange={(e) => setFormData((prev) => ({ ...prev, tags: e.target.value }))}
                  className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-600 rounded-xl focus:ring-2 focus:ring-sky-500 outline-none transition dark:text-white text-sm"
                  placeholder="多个标签请用逗号分隔，最多 5 个"
                />
              </div>

              {/* 提交按钮 */}
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => goBack()}
                  className="flex-1 min-h-[44px] px-4 py-3 border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300 rounded-xl font-medium hover:bg-slate-50 dark:hover:bg-slate-700 transition"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 min-h-[44px] bg-gradient-to-r from-sky-500 to-cyan-600 text-white px-4 py-3 rounded-xl font-semibold hover:from-sky-600 hover:to-cyan-700 transition disabled:opacity-50 shadow-md"
                >
                  {loading ? '提交中...' : '提交审核'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {showAvatarUpload && (
          <AvatarUpload
            currentAvatar={formData.avatar}
            onUpload={handleAvatarUpload}
            onClose={() => setShowAvatarUpload(false)}
            title={`上传 ${formData.name || '角色'} 的头像`}
            type="persona"
            draftScope={PERSONA_CREATE_CROP_SCOPE}
            onBeforeNavigateCrop={() => saveDraft<PersonaCreateDraft>(PERSONA_CREATE_DRAFT_KEY, formData)}
          />
        )}
      </AnimatePresence>
    </div>
  );
};

export default PersonaCreate;
