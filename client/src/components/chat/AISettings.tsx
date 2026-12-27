// client/src/components/chat/AISettings.tsx
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Camera, Sparkles, Trash2, CopyPlus, X, Wand2, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { type AIPersona, type SpeechStyleConfig } from '../../types/ai';
import { useAIChat } from '../../contexts/aiChatContextShared';
import { useCropDraft } from '../../contexts/cropDraftContextShared';
import { useByokPrompt } from '../../contexts/byokPromptContextShared';
import { personaApi } from '../../services/personaApi';
import { ByokRequiredError } from '../../utils/aiProxyClient';
import { uploadAvatarToCloudinary } from '../../services/cloudinaryUpload';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import { RoleIdentityBadges } from '../common/RoleBadge';

export const AI_SETTINGS_DRAFT_KEY = 'ai_settings_modal';
export const AI_SETTINGS_CROP_SCOPE = 'ai_settings_avatar';

export interface AISettingsDraft {
  isOpen: boolean;
  mode: 'create' | 'edit';
  aiPersonaId: string | null;
  name: string;
  avatar: string;
  aiOrigin: 'public' | 'original';
  occupation: string;
  description: string;
  personality: string;
  speakingTone: string;
  pacing: string;
  replyStyle: 'short' | 'medium' | 'detailed';
  exampleDialogue: string;
  isPublic: boolean;
}

type AiAssistField = 'background' | 'personality' | 'speechStyle';

interface AssistMiniBtnProps {
  field: AiAssistField;
  aiAssisting: AiAssistField | null;
  onAssist: (field: AiAssistField) => void;
}

const AssistMiniBtn: React.FC<AssistMiniBtnProps> = ({ field, aiAssisting, onAssist }) => (
  <button
    type="button"
    onClick={() => onAssist(field)}
    disabled={aiAssisting !== null}
    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-sky-50 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-700/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 transition disabled:opacity-50"
  >
    {aiAssisting === field ? (
      <Loader2 className="w-3 h-3 animate-spin" />
    ) : (
      <Wand2 className="w-3 h-3" />
    )}
    <span>{aiAssisting === field ? '生成中' : 'AI 辅助'}</span>
  </button>
);

interface Props {
  aiPersona: AIPersona | null;
  mode?: 'create' | 'edit';
  onClose: () => void;
  onSaved?: (saved: AIPersona) => void;
}

const AISettings: React.FC<Props> = ({ aiPersona, mode = 'edit', onClose, onSaved }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { currentUserId, createCustomAI, updateCustomAI, deleteCustomAI } = useAIChat();
  const {
    saveDraft,
    getDraft,
    clearDraft,
    startCropJob,
    peekCropResult,
    clearCropResult,
  } = useCropDraft();
  const { openQuickByok } = useByokPrompt();

  const savedDraft = getDraft<AISettingsDraft>(AI_SETTINGS_DRAFT_KEY);
  const isCreateMode = mode === 'create' || !aiPersona;
  const isOwnedByMe = Boolean(aiPersona && aiPersona.userId && aiPersona.userId === currentUserId);
  const isReadOnlyPreset = !isCreateMode && !isOwnedByMe;

  const [name, setName] = useState(
    savedDraft ? savedDraft.name : isCreateMode ? '' : aiPersona?.name || ''
  );
  const [avatar, setAvatar] = useState(savedDraft?.avatar || aiPersona?.avatar || DEFAULT_AVATAR_URL);
  const [aiOrigin, setAiOrigin] = useState<'public' | 'original'>(
    savedDraft?.aiOrigin || aiPersona?.aiOrigin || 'original'
  );
  const [occupation, setOccupation] = useState(
    savedDraft ? savedDraft.occupation : aiPersona?.occupation || aiPersona?.speechStyleConfig?.occupation || ''
  );
  const [description, setDescription] = useState(savedDraft ? savedDraft.description : aiPersona?.description || '');
  const [personality, setPersonality] = useState(savedDraft ? savedDraft.personality : aiPersona?.personality || '');
  const [speakingTone, setSpeakingTone] = useState(savedDraft ? savedDraft.speakingTone : aiPersona?.speakingTone || '');
  const [pacing, setPacing] = useState(
    savedDraft ? savedDraft.pacing : aiPersona?.speechStyleConfig?.pacing || ''
  );
  const [replyStyle, setReplyStyle] = useState<'short' | 'medium' | 'detailed'>(
    savedDraft?.replyStyle || aiPersona?.replyStyle || 'medium'
  );
  const [exampleDialogue, setExampleDialogue] = useState(
    savedDraft ? savedDraft.exampleDialogue : aiPersona?.exampleDialogue || ''
  );
  const [isPublic, setIsPublic] = useState(
    savedDraft ? savedDraft.isPublic : aiPersona?.isPublic !== false
  );
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [aiAssisting, setAiAssisting] = useState<'background' | 'personality' | 'speechStyle' | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isMountedRef = useRef(true);
  const processedCropJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    saveDraft<AISettingsDraft>(AI_SETTINGS_DRAFT_KEY, {
      isOpen: true,
      mode,
      aiPersonaId: aiPersona?._id || null,
      name,
      avatar,
      aiOrigin,
      occupation,
      description,
      personality,
      speakingTone,
      pacing,
      replyStyle,
      exampleDialogue,
      isPublic,
    });
  }, [
    mode,
    aiPersona?._id,
    name,
    avatar,
    aiOrigin,
    occupation,
    description,
    personality,
    speakingTone,
    pacing,
    replyStyle,
    exampleDialogue,
    isPublic,
    saveDraft,
  ]);

  useEffect(() => {
    const cropped = peekCropResult(AI_SETTINGS_CROP_SCOPE);
    if (!cropped) return;
    if (processedCropJobIdRef.current === cropped.jobId) return;
    processedCropJobIdRef.current = cropped.jobId;

    const uploadCropped = async () => {
      if (isMountedRef.current) setUploadingAvatar(true);
      try {
        const result = await uploadAvatarToCloudinary(cropped.blob || cropped.dataUrl, 'persona');
        clearCropResult(AI_SETTINGS_CROP_SCOPE, cropped.jobId);
        if (isMountedRef.current) {
          setAvatar(result.url);
        }
        toast.success('AI 角色头像已上传');
      } catch {
        clearCropResult(AI_SETTINGS_CROP_SCOPE, cropped.jobId);
        if (isMountedRef.current) {
          setAvatar(cropped.dataUrl);
        }
        toast.success('头像已更新预览');
      } finally {
        if (isMountedRef.current) setUploadingAvatar(false);
      }
    };
    void uploadCropped();
  }, [peekCropResult, clearCropResult]);

  const handleClose = () => {
    clearDraft(AI_SETTINGS_DRAFT_KEY);
    onClose();
  };

  const handleAvatarFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片文件');
      return;
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
    const reader = new FileReader();
    reader.onloadend = () => {
      const imageSrc = reader.result as string;
      saveDraft<AISettingsDraft>(AI_SETTINGS_DRAFT_KEY, {
        isOpen: true,
        mode,
        aiPersonaId: aiPersona?._id || null,
        name,
        avatar,
        aiOrigin,
        occupation,
        description,
        personality,
        speakingTone,
        pacing,
        replyStyle,
        exampleDialogue,
        isPublic,
      });
      startCropJob({
        scope: AI_SETTINGS_CROP_SCOPE,
        imageSrc,
        returnTo: `${location.pathname}${location.search}`,
        title: '裁剪 AI 角色头像',
        defaultPreset: 'avatar',
        aspect: 1,
        cropShape: 'round',
      });
      navigate('/crop');
    };
    reader.readAsDataURL(file);
  };

  const runAiAssistRef = useRef<(field: AiAssistField) => Promise<void>>(async () => {});

  const runAiAssist = useCallback(
    async (field: AiAssistField) => {
      if (!name.trim()) {
        toast.error('请先填写 AI 角色名称');
        return;
      }
      setAiAssisting(field);
      try {
        const currentStyle: SpeechStyleConfig = {
          personality,
          occupation,
          speakingTone,
          pacing,
          replyLength: replyStyle,
          sampleLine: exampleDialogue,
        };
        const res = await personaApi.generateAiFieldDraft({
          field,
          name,
          category: 'ai',
          aiOrigin,
          occupation,
          background: description,
          personality,
          speechStyle: currentStyle,
        });
        if (field === 'background' && res.text) {
          setDescription(res.text);
          toast.success('已生成背景设定');
        } else if (field === 'personality' && res.text) {
          setPersonality(res.text);
          toast.success('已生成性格特征');
        } else if (field === 'speechStyle' && res.speechStyle) {
          if (res.speechStyle.speakingTone) setSpeakingTone(res.speechStyle.speakingTone);
          if (res.speechStyle.pacing) setPacing(res.speechStyle.pacing);
          if (res.speechStyle.replyLength) setReplyStyle(res.speechStyle.replyLength);
          if (res.speechStyle.sampleLine) setExampleDialogue(res.speechStyle.sampleLine);
          toast.success('已生成说话风格配置');
        }
      } catch (err: unknown) {
        if (err instanceof ByokRequiredError) {
          openQuickByok({
            reason: '使用 AI 辅助创作需要先配置您自己的 AI API Key（仅消耗个人额度）',
            onSuccess: () => runAiAssistRef.current(field),
          });
          return;
        }
        toast.error(err instanceof Error ? err.message : 'AI 辅助生成失败');
      } finally {
        setAiAssisting(null);
      }
    },
    [name, aiOrigin, occupation, description, personality, speakingTone, pacing, replyStyle, exampleDialogue, openQuickByok]
  );

  useEffect(() => {
    runAiAssistRef.current = runAiAssist;
  }, [runAiAssist]);

  const handleSave = async (asClone = false) => {
    if (!name.trim()) {
      toast.error('请输入 AI 角色名称');
      return;
    }
    setSaving(true);
    try {
      const speechStyleConfig: SpeechStyleConfig = {
        personality: personality.trim(),
        occupation: occupation.trim(),
        speakingTone: speakingTone.trim(),
        pacing: pacing.trim(),
        replyLength: replyStyle,
        sampleLine: exampleDialogue.trim(),
      };
      const payload = {
        name: asClone && name.trim() === aiPersona?.name ? `${name.trim()}·衍生` : name.trim(),
        avatar,
        aiOrigin: asClone ? ('public' as const) : aiOrigin,
        occupation: occupation.trim(),
        description: description.trim(),
        personality: personality.trim(),
        speakingTone: speakingTone.trim(),
        pacing: pacing.trim(),
        replyStyle,
        exampleDialogue: exampleDialogue.trim(),
        speechStyleConfig,
        isPublic,
      };

      let saved: AIPersona;
      if (isCreateMode || asClone || !aiPersona) {
        saved = await createCustomAI(payload);
        toast.success(`已创建 AI 角色「${saved.name}」`);
      } else {
        saved = await updateCustomAI(aiPersona._id, payload);
        toast.success(`已更新「${saved.name}」设定`);
      }
      clearDraft(AI_SETTINGS_DRAFT_KEY);
      onSaved?.(saved);
      onClose();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '保存 AI 角色失败');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!aiPersona || !isOwnedByMe) return;
    setDeleting(true);
    try {
      await deleteCustomAI(aiPersona._id);
      clearDraft(AI_SETTINGS_DRAFT_KEY);
      toast.success(`已删除 AI 角色「${aiPersona.name}」`);
      onClose();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    } finally {
      setDeleting(false);
    }
  };

  const replyStyleOptions = [
    { value: 'short' as const, label: '简短明快', desc: '1-2 句轻快回应' },
    { value: 'medium' as const, label: '自然均衡', desc: '2-3 句动作与对话' },
    { value: 'detailed' as const, label: '细腻详尽', desc: '多句沉浸式描绘' },
  ];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/65 backdrop-blur-md"
      onClick={handleClose}
    >
      <motion.div
        initial={{ scale: 0.96, opacity: 0, y: 14 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.96, opacity: 0, y: 14 }}
        className="bg-white/95 dark:bg-slate-900/95 border border-sky-200/70 dark:border-slate-700/70 rounded-t-3xl sm:rounded-3xl w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-sky-500 via-cyan-500 to-sky-600 px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-white flex items-center gap-2 truncate">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>
                {isCreateMode
                  ? '新建 AI 角色'
                  : isReadOnlyPreset
                  ? '查看官方 AI 角色（可另存衍生）'
                  : '编辑 AI 角色档案'}
              </span>
            </h2>
            <p className="text-sky-100 text-xs truncate">
              支持 1v1 私聊与受批进群 @共演，发言消耗调用者个人 BYOK
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-white/80 hover:text-white hover:bg-white/15 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {isReadOnlyPreset && (
            <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-xs text-amber-800 dark:text-amber-200">
              当前为官方 AI 角色模板，不可直接覆盖。修改下方设定后可点击「另存为我的 AI」生成新角色。
            </div>
          )}

          {/* 头像 + 名称 + 标识 */}
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              <img
                src={avatar || DEFAULT_AVATAR_URL}
                alt="AI 头像"
                className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingAvatar}
                className="absolute -bottom-1.5 -right-1.5 w-8 h-8 rounded-full bg-sky-500 hover:bg-sky-600 text-white flex items-center justify-center shadow-md transition"
                title="裁剪上传 AI 头像"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleAvatarFileSelect}
              />
            </div>

            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  AI 角色名称 *
                </label>
                <RoleIdentityBadges
                  category="ai"
                  aiOrigin={aiOrigin}
                  instanceNumber={aiOrigin === 'public' ? aiPersona?.instanceNumber ?? 1 : null}
                />
              </div>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                placeholder="输入 AI 角色名称"
                maxLength={24}
              />
            </div>
          </div>

          {isCreateMode && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAiOrigin('original')}
                className={`p-2.5 rounded-xl border text-left transition ${
                  aiOrigin === 'original'
                    ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-400'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                }`}
              >
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100">原创 AI（无编号）</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">独立原创角色卡</div>
              </button>
              <button
                type="button"
                onClick={() => setAiOrigin('public')}
                className={`p-2.5 rounded-xl border text-left transition ${
                  aiOrigin === 'public'
                    ? 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-500'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                }`}
              >
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100">衍生 AI（#编号）</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">共享全局序列池</div>
              </button>
            </div>
          )}

          {/* 职业 + 性格 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                职业 / 身份定位
              </label>
              <input
                type="text"
                value={occupation}
                onChange={(e) => setOccupation(e.target.value)}
                className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                placeholder="填写职业或身份"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  性格特征
                </label>
                <AssistMiniBtn
                  field="personality"
                  aiAssisting={aiAssisting}
                  onAssist={(field) => void runAiAssist(field)}
                />
              </div>
              <input
                type="text"
                value={personality}
                onChange={(e) => setPersonality(e.target.value)}
                className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                placeholder="概括性格底色与特点"
              />
            </div>
          </div>

          {/* 背景设定 */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                背景设定
              </label>
              <AssistMiniBtn
                field="background"
                aiAssisting={aiAssisting}
                onAssist={(field) => void runAiAssist(field)}
              />
            </div>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500 resize-none"
              placeholder="填写角色背景故事、能力或目标..."
            />
          </div>

          {/* 说话风格配置 */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                说话风格设置
              </span>
              <AssistMiniBtn
                field="speechStyle"
                aiAssisting={aiAssisting}
                onAssist={(field) => void runAiAssist(field)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={speakingTone}
                onChange={(e) => setSpeakingTone(e.target.value)}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                placeholder="说话语气与称谓习惯"
              />
              <input
                type="text"
                value={pacing}
                onChange={(e) => setPacing(e.target.value)}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                placeholder="断句节奏或动作描写偏好"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              {replyStyleOptions.map((style) => (
                <button
                  key={style.value}
                  type="button"
                  onClick={() => setReplyStyle(style.value)}
                  className={`px-2.5 py-2 rounded-xl text-xs font-medium transition border ${
                    replyStyle === style.value
                      ? 'bg-sky-500 text-white border-sky-500 shadow-sm'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <div>{style.label}</div>
                  <div className="text-[10px] opacity-80 mt-0.5">{style.desc}</div>
                </button>
              ))}
            </div>

            <input
              type="text"
              value={exampleDialogue}
              onChange={(e) => setExampleDialogue(e.target.value)}
              className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              placeholder="习惯用语或口吻备注（可选）"
            />
          </div>

          <label className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                允许搜索好友与申请进群共演
              </div>
              <div className="text-[11px] text-slate-400">
                进群仍需群管理审批，且 AI 绝不可授予管理权限
              </div>
            </div>
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="w-4 h-4 accent-sky-500 rounded"
            />
          </label>
        </div>

        <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/95 flex items-center justify-between gap-2 shrink-0">
          {isOwnedByMe && !isCreateMode ? (
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting || saving}
              className="px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition flex items-center gap-1.5 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{deleting ? '删除中...' : '删除 AI'}</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition whitespace-nowrap"
            >
              取消
            </button>

            {isReadOnlyPreset ? (
              <button
                type="button"
                onClick={() => handleSave(true)}
                disabled={saving || uploadingAvatar}
                className="px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-bold text-white bg-gradient-to-r from-sky-500 to-cyan-600 hover:opacity-95 transition flex items-center gap-1.5 shadow-md whitespace-nowrap"
              >
                <CopyPlus className="w-3.5 h-3.5" />
                <span>{saving ? '创建中...' : '另存为我的 AI'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleSave(false)}
                disabled={saving || uploadingAvatar}
                className="px-5 py-2.5 min-h-[44px] rounded-xl text-xs font-bold text-white bg-gradient-to-r from-sky-500 to-cyan-600 hover:opacity-95 transition shadow-md whitespace-nowrap"
              >
                {saving ? '保存中...' : isCreateMode ? '立即创建' : '保存修改'}
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};

export default AISettings;
