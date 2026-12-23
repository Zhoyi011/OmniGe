// client/src/components/persona/PersonaManageModal.tsx
// super_admin / owner 与角色拥有者全字段编辑弹窗（独立标注 signature 个性签名）

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Lock, Loader2, Shield, Sparkles, X } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Persona, SpeechStyleConfig } from '../../services/api';
import {
  personaManagementApi,
  type ManagedPersonaUpdatePayload,
} from '../../services/personaManagementApi';
import {
  formatPersonaLabelWithNumber,
  type PersonaAiOrigin,
  type PersonaCategory,
} from '../../utils/personaManagementHelpers';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';

interface PersonaManageModalProps {
  isOpen: boolean;
  persona: Persona | null;
  isSuperAdminOrOwner: boolean;
  onClose: () => void;
  onSaved: (updated: Persona) => void;
}

function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const CATEGORY_OPTIONS: Array<{ value: PersonaCategory; label: string; desc: string }> = [
  { value: 'public', label: '公开角色（编号制）', desc: '同名自动分配 #序号' },
  { value: 'original', label: '原创角色（OC）', desc: '独立原创设定，不占公开编号' },
  { value: 'ai', label: 'AI 共演角色', desc: '可联动 AI 角色并区分来源' },
];

export const PersonaManageModal: React.FC<PersonaManageModalProps> = ({
  isOpen,
  persona,
  isSuperAdminOrOwner,
  onClose,
  onSaved,
}) => {
  return (
    <AnimatePresence>
      {isOpen && persona && (
        <PersonaManageModalInner
          key={persona._id}
          persona={persona}
          isSuperAdminOrOwner={isSuperAdminOrOwner}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </AnimatePresence>
  );
};

interface PersonaManageModalInnerProps {
  persona: Persona;
  isSuperAdminOrOwner: boolean;
  onClose: () => void;
  onSaved: (updated: Persona) => void;
}

const PersonaManageModalInner: React.FC<PersonaManageModalInnerProps> = ({
  persona,
  isSuperAdminOrOwner,
  onClose,
  onSaved,
}) => {
  const initialCat: PersonaCategory =
    persona.category === 'original' || persona.category === 'ai' ? persona.category : 'public';
  const initialSc = persona.speechStyleConfig || {};

  const [name, setName] = useState(persona.name || '');
  const [displayName, setDisplayName] = useState(persona.displayName || persona.name || '');
  const [category, setCategory] = useState<PersonaCategory>(initialCat);
  const [aiOrigin, setAiOrigin] = useState<PersonaAiOrigin>(
    initialCat === 'ai' ? (persona.aiOrigin === 'public' ? 'public' : 'original') : null
  );
  const [title, setTitle] = useState(persona.title || '');
  const [avatar, setAvatar] = useState(persona.avatar || '');
  const [signature, setSignature] = useState(persona.signature || '');
  const [description, setDescription] = useState(persona.description || '');
  const [bio, setBio] = useState(persona.bio || '');
  const [tagsText, setTagsText] = useState(
    Array.isArray(persona.tags) ? persona.tags.join('、') : ''
  );
  const [isPublic, setIsPublic] = useState(persona.isPublic !== false);
  const [speechStyle, setSpeechStyle] = useState<SpeechStyleConfig>({
    occupation: initialSc.occupation || '',
    personality: initialSc.personality || '',
    speakingTone: initialSc.speakingTone || '',
    pacing: initialSc.pacing || '',
    replyLength: initialSc.replyLength || 'medium',
    sampleLine: initialSc.sampleLine || '',
  });
  const [saving, setSaving] = useState(false);

  const handleCategoryChange = (nextCat: PersonaCategory) => {
    setCategory(nextCat);
    if (nextCat === 'ai') {
      setAiOrigin((prev) => (prev === 'public' || prev === 'original' ? prev : 'original'));
    } else {
      setAiOrigin(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!persona || saving) return;

    const cleanAvatar = avatar.trim();
    if (cleanAvatar && !isSafeImageUrl(cleanAvatar)) {
      toast.error('头像地址仅支持 http(s):// 或站内相对路径 /...');
      return;
    }

    const cleanDisplayName = displayName.trim();
    const cleanName = name.trim();
    if (isSuperAdminOrOwner && !cleanName) {
      toast.error('角色基准名不能为空');
      return;
    }

    const parsedTags = tagsText
      .split(/[,，、\s]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 12);

    const payload: ManagedPersonaUpdatePayload = {
      displayName: cleanDisplayName || persona.displayName || persona.name,
      description,
      bio,
      signature,
      title: title.trim(),
      avatar: cleanAvatar,
      tags: parsedTags,
      isPublic,
      speechStyleConfig: {
        occupation: (speechStyle.occupation || '').trim(),
        personality: (speechStyle.personality || '').trim(),
        speakingTone: (speechStyle.speakingTone || '').trim(),
        pacing: (speechStyle.pacing || '').trim(),
        replyLength: speechStyle.replyLength || 'medium',
        sampleLine: (speechStyle.sampleLine || '').trim(),
      },
    };

    if (isSuperAdminOrOwner) {
      payload.name = cleanName;
      payload.category = category;
      payload.aiOrigin = category === 'ai' ? aiOrigin || 'original' : null;
    }

    setSaving(true);
    try {
      const updated = await personaManagementApi.updatePersonaManaged(persona._id, payload);
      toast.success('角色信息已保存并同步');
      onSaved(updated);
      onClose();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '保存角色信息失败');
    } finally {
      setSaving(false);
    }
  };

  const label = formatPersonaLabelWithNumber(persona);
  const previewAvatar = isSafeImageUrl(avatar) && avatar.trim() ? avatar.trim() : persona?.avatar || DEFAULT_AVATAR_URL;

  return (
    <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[10010] flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm"
          onClick={() => {
            if (!saving) onClose();
          }}
        >
          <motion.form
            onSubmit={handleSubmit}
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                    编辑角色 · {label}
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                      isSuperAdminOrOwner
                        ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200'
                        : 'bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-200'
                    }`}
                  >
                    <Shield className="w-3 h-3" />
                    {isSuperAdminOrOwner ? '超管全字段权限' : '角色拥有者'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isSuperAdminOrOwner
                    ? '修改类别或来源后将由服务端自动重算编号与 AI 联动信息'
                    : '基准名与角色类别仅限超级管理员/站长调整'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
                aria-label="关闭"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
              {/* 头像预览与地址 */}
              <div className="flex items-center gap-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60">
                <img
                  src={previewAvatar}
                  alt={displayName || name}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = DEFAULT_AVATAR_URL;
                  }}
                  className="w-14 h-14 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-200 dark:bg-slate-700"
                />
                <div className="flex-1 min-w-0">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    头像 URL（支持 https:// 或站内路径）
                  </label>
                  <input
                    type="text"
                    value={avatar}
                    onChange={(e) => setAvatar(e.target.value)}
                    placeholder="https://..."
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              {/* 身份与分类 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    <span>角色基准名</span>
                    {!isSuperAdminOrOwner && (
                      <span className="inline-flex items-center gap-0.5 text-[11px] font-normal text-slate-400">
                        <Lock className="w-3 h-3" /> 仅超管可改
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={!isSuperAdminOrOwner}
                    maxLength={60}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-60 disabled:cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    展示昵称（displayName）
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={60}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    <span>角色类别（category）</span>
                    {!isSuperAdminOrOwner && (
                      <span className="inline-flex items-center gap-0.5 text-[11px] font-normal text-slate-400">
                        <Lock className="w-3 h-3" /> 仅超管可改
                      </span>
                    )}
                  </label>
                  <select
                    value={category}
                    onChange={(e) => handleCategoryChange(e.target.value as PersonaCategory)}
                    disabled={!isSuperAdminOrOwner}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    <span>AI 角色来源（aiOrigin）</span>
                    {!isSuperAdminOrOwner && <Lock className="w-3 h-3 text-slate-400" />}
                  </label>
                  <select
                    value={category === 'ai' ? aiOrigin || 'original' : ''}
                    onChange={(e) =>
                      setAiOrigin(
                        e.target.value === 'public' || e.target.value === 'original'
                          ? e.target.value
                          : null
                      )
                    }
                    disabled={!isSuperAdminOrOwner || category !== 'ai'}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {category !== 'ai' ? (
                      <option value="">非 AI 角色（无）</option>
                    ) : (
                      <>
                        <option value="public">公开角色衍生 AI（保留 #编号）</option>
                        <option value="original">原创角色衍生 AI（不编号）</option>
                      </>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    头衔（title）
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={60}
                    placeholder="如：初入星海"
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="flex items-end">
                  <label className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-between gap-3 cursor-pointer">
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      广场公开可见
                    </span>
                    <input
                      type="checkbox"
                      checked={isPublic}
                      onChange={(e) => setIsPublic(e.target.checked)}
                      className="w-4 h-4 accent-sky-600"
                    />
                  </label>
                </div>
              </div>

              {/* 独立保护字段：个性签名（signature） */}
              <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/50 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-200">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>个性签名（signature · 独立字段）</span>
                  </label>
                  <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    受保护：用户申诉通过时绝不会覆盖本字段
                  </span>
                </div>
                <textarea
                  value={signature}
                  onChange={(e) => setSignature(e.target.value)}
                  rows={2}
                  maxLength={200}
                  placeholder="设置该角色的独立个性签名..."
                  className="w-full px-3.5 py-2 rounded-xl border border-amber-200 dark:border-amber-700/60 bg-white dark:bg-slate-900 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500 resize-none"
                />
              </div>

              {/* 背景设定 & 简短 bio */}
              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    背景设定（description）
                  </label>
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={4}
                    maxLength={2000}
                    placeholder="填写角色世界观、背景故事与设定..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500 resize-y"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    个人简介 / 备注（bio，与个性签名独立）
                  </label>
                  <textarea
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    rows={2}
                    maxLength={1000}
                    placeholder="填写简短角色补充说明..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500 resize-y"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    标签（以空格、逗号或顿号分隔，最多 12 个）
                  </label>
                  <input
                    type="text"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="例如：温柔 治愈 奇幻 剑客"
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              {/* 性格与说话风格 */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60 space-y-3">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  性格与说话风格（speechStyleConfig）
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={speechStyle.occupation || ''}
                    onChange={(e) =>
                      setSpeechStyle((p) => ({ ...p, occupation: e.target.value }))
                    }
                    placeholder="职业 / 身份定位"
                    className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={speechStyle.personality || ''}
                    onChange={(e) =>
                      setSpeechStyle((p) => ({ ...p, personality: e.target.value }))
                    }
                    placeholder="性格特征"
                    className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={speechStyle.speakingTone || ''}
                    onChange={(e) =>
                      setSpeechStyle((p) => ({ ...p, speakingTone: e.target.value }))
                    }
                    placeholder="说话语气 / 称谓习惯"
                    className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={speechStyle.pacing || ''}
                    onChange={(e) =>
                      setSpeechStyle((p) => ({ ...p, pacing: e.target.value }))
                    }
                    placeholder="句式节奏 / 表达习惯"
                    className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    value={speechStyle.replyLength || 'medium'}
                    onChange={(e) =>
                      setSpeechStyle((p) => ({
                        ...p,
                        replyLength: e.target.value as SpeechStyleConfig['replyLength'],
                      }))
                    }
                    className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs text-slate-900 dark:text-white"
                  >
                    <option value="short">回复偏好：简短</option>
                    <option value="medium">回复偏好：适中</option>
                    <option value="detailed">回复偏好：细腻</option>
                  </select>
                  <input
                    type="text"
                    value={speechStyle.sampleLine || ''}
                    onChange={(e) =>
                      setSpeechStyle((p) => ({ ...p, sampleLine: e.target.value }))
                    }
                    placeholder="口吻参考示例（可选）"
                    className="sm:col-span-2 min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="min-h-[42px] px-5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                data-testid="persona-manage-save-btn"
                className="min-h-[42px] px-6 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-600 text-white text-sm font-semibold shadow-sm hover:from-sky-600 hover:to-cyan-700 transition flex items-center gap-2 disabled:opacity-60"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{saving ? '保存中...' : '保存修改'}</span>
              </button>
            </div>
      </motion.form>
    </motion.div>
  );
};

export default PersonaManageModal;
