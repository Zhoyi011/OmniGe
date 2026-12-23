// client/src/components/persona/PersonaAppealModal.tsx
// 用户角色申诉提交弹窗：填写错误说明与建议修正字段（严禁且锁定 signature 个性签名）

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FileEdit, Loader2, Lock, X } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Persona, SpeechStyleConfig } from '../../services/api';
import { personaManagementApi } from '../../services/personaManagementApi';
import {
  formatPersonaLabelWithNumber,
  type PersonaAiOrigin,
  type PersonaCategory,
} from '../../utils/personaManagementHelpers';

interface PersonaAppealModalProps {
  isOpen: boolean;
  persona: Persona | null;
  onClose: () => void;
  onSubmitted?: () => void;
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

export const PersonaAppealModal: React.FC<PersonaAppealModalProps> = ({
  isOpen,
  persona,
  onClose,
  onSubmitted,
}) => {
  return (
    <AnimatePresence>
      {isOpen && persona && (
        <PersonaAppealModalInner
          key={persona._id}
          persona={persona}
          onClose={onClose}
          onSubmitted={onSubmitted}
        />
      )}
    </AnimatePresence>
  );
};

interface PersonaAppealModalInnerProps {
  persona: Persona;
  onClose: () => void;
  onSubmitted?: () => void;
}

const PersonaAppealModalInner: React.FC<PersonaAppealModalInnerProps> = ({
  persona,
  onClose,
  onSubmitted,
}) => {
  const initialCat: PersonaCategory =
    persona.category === 'original' || persona.category === 'ai' ? persona.category : 'public';
  const initialSc = persona.speechStyleConfig || {};

  const [reason, setReason] = useState('');
  const [name, setName] = useState(persona.name || '');
  const [displayName, setDisplayName] = useState(persona.displayName || persona.name || '');
  const [category, setCategory] = useState<PersonaCategory>(initialCat);
  const [aiOrigin, setAiOrigin] = useState<PersonaAiOrigin>(
    initialCat === 'ai' ? (persona.aiOrigin === 'public' ? 'public' : 'original') : null
  );
  const [title, setTitle] = useState(persona.title || '');
  const [avatar, setAvatar] = useState(persona.avatar || '');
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
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!persona || submitting) return;

    const cleanReason = reason.trim();
    if (!cleanReason) {
      toast.error('请填写申诉原因或描述错误说明');
      return;
    }

    const cleanAvatar = avatar.trim();
    if (cleanAvatar && !isSafeImageUrl(cleanAvatar)) {
      toast.error('建议头像地址仅支持 http(s):// 或站内路径 /...');
      return;
    }

    const proposed: Record<string, unknown> = {};
    if (name.trim() && name.trim() !== persona.name) {
      proposed.name = name.trim();
    }
    if (displayName.trim() && displayName.trim() !== (persona.displayName || persona.name)) {
      proposed.display_name = displayName.trim();
    }
    const origCategory: PersonaCategory =
      persona.category === 'original' || persona.category === 'ai' ? persona.category : 'public';
    if (category !== origCategory) {
      proposed.category = category;
    }
    const origAiOrigin: PersonaAiOrigin =
      origCategory === 'ai' ? (persona.aiOrigin === 'public' ? 'public' : 'original') : null;
    if (category === 'ai' && (aiOrigin || 'original') !== origAiOrigin) {
      proposed.ai_origin = aiOrigin || 'original';
    }
    if (title.trim() !== (persona.title || '').trim()) {
      proposed.title = title.trim();
    }
    if (cleanAvatar !== (persona.avatar || '').trim()) {
      proposed.avatar_url = cleanAvatar;
    }
    if (description !== (persona.description || '')) {
      proposed.description = description;
    }
    if (bio !== (persona.bio || '')) {
      proposed.bio = bio;
    }
    const parsedTags = tagsText
      .split(/[,，、\s]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 12);
    const origTags = Array.isArray(persona.tags) ? persona.tags : [];
    if (JSON.stringify(parsedTags) !== JSON.stringify(origTags)) {
      proposed.tags = parsedTags;
    }
    if (isPublic !== (persona.isPublic !== false)) {
      proposed.is_public = isPublic;
    }

    const origStyle = persona.speechStyleConfig || {};
    const styleDiff: Record<string, unknown> = {};
    if ((speechStyle.occupation || '').trim() !== (origStyle.occupation || '').trim()) {
      styleDiff.occupation = (speechStyle.occupation || '').trim();
    }
    if ((speechStyle.personality || '').trim() !== (origStyle.personality || '').trim()) {
      styleDiff.personality = (speechStyle.personality || '').trim();
    }
    if ((speechStyle.speakingTone || '').trim() !== (origStyle.speakingTone || '').trim()) {
      styleDiff.speakingTone = (speechStyle.speakingTone || '').trim();
    }
    if ((speechStyle.pacing || '').trim() !== (origStyle.pacing || '').trim()) {
      styleDiff.pacing = (speechStyle.pacing || '').trim();
    }
    if ((speechStyle.replyLength || 'medium') !== (origStyle.replyLength || 'medium')) {
      styleDiff.replyLength = speechStyle.replyLength || 'medium';
    }
    if ((speechStyle.sampleLine || '').trim() !== (origStyle.sampleLine || '').trim()) {
      styleDiff.sampleLine = (speechStyle.sampleLine || '').trim();
    }
    if (Object.keys(styleDiff).length > 0) {
      proposed.speech_style_config = styleDiff;
    }

    setSubmitting(true);
    try {
      await personaManagementApi.submitPersonaAppeal(persona._id, cleanReason, proposed);
      toast.success('申诉已提交，等待超级管理员审核（不会修改原个性签名）');
      onSubmitted?.();
      onClose();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '提交角色申诉失败');
    } finally {
      setSubmitting(false);
    }
  };

  const label = formatPersonaLabelWithNumber(persona);

  return (
    <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[10010] flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm"
          onClick={() => {
            if (!submitting) onClose();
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
                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2 truncate">
                  <FileEdit className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span className="truncate">角色申诉 · {label}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  发现角色资料、分类或设定有误？提交申诉后由超级管理员审核并同步更新
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
                aria-label="关闭"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* 申诉原因（必填） */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  申诉原因 / 错误描述说明 <span className="text-rose-500">*</span>
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  required
                  rows={3}
                  maxLength={800}
                  placeholder="请具体说明当前角色信息哪里有误，以及为什么需要修改..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500 resize-y"
                />
              </div>

              {/* 锁定保护提示：个性签名 */}
              <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-200">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>个性签名（signature）受保护，申诉不会修改该字段</span>
                </div>
                <div className="px-3 py-2 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-amber-200/60 dark:border-amber-800/40 text-xs text-slate-600 dark:text-slate-300 select-text">
                  当前原签名：{persona.signature ? `“ ${persona.signature} ”` : '（未设置）'}
                </div>
              </div>

              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                以下为建议修改内容（仅改动需要纠正的字段，未改动项将自动保持原状）：
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    建议基准名
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={60}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    建议展示昵称
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={60}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    建议角色类别
                  </label>
                  <select
                    value={category}
                    onChange={(e) => {
                      const next = e.target.value as PersonaCategory;
                      setCategory(next);
                      setAiOrigin(next === 'ai' ? aiOrigin || 'original' : null);
                    }}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white"
                  >
                    <option value="public">公开角色（编号制）</option>
                    <option value="original">原创角色（OC）</option>
                    <option value="ai">AI 共演角色</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    建议 AI 来源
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
                    disabled={category !== 'ai'}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white disabled:opacity-50"
                  >
                    {category !== 'ai' ? (
                      <option value="">非 AI 角色</option>
                    ) : (
                      <>
                        <option value="public">公开衍生 AI</option>
                        <option value="original">原创衍生 AI</option>
                      </>
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    建议头衔
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={60}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div className="flex items-end">
                  <label className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                      建议广场公开可见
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

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  建议头像 URL
                </label>
                <input
                  type="text"
                  value={avatar}
                  onChange={(e) => setAvatar(e.target.value)}
                  placeholder="https://..."
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  建议背景设定（description）
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  maxLength={2000}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white resize-y"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  建议个人简介（bio）
                </label>
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  rows={2}
                  maxLength={1000}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white resize-y"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  建议标签（空格、逗号或顿号分隔）
                </label>
                <input
                  type="text"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60 space-y-2.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  建议说话风格（可选）
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={speechStyle.occupation || ''}
                    onChange={(e) =>
                      setSpeechStyle((p) => ({ ...p, occupation: e.target.value }))
                    }
                    placeholder="职业定位"
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={speechStyle.personality || ''}
                    onChange={(e) =>
                      setSpeechStyle((p) => ({ ...p, personality: e.target.value }))
                    }
                    placeholder="性格特征"
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={speechStyle.speakingTone || ''}
                    onChange={(e) =>
                      setSpeechStyle((p) => ({ ...p, speakingTone: e.target.value }))
                    }
                    placeholder="说话语气"
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={speechStyle.pacing || ''}
                    onChange={(e) =>
                      setSpeechStyle((p) => ({ ...p, pacing: e.target.value }))
                    }
                    placeholder="句式节奏"
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="min-h-[42px] px-5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting || !reason.trim()}
                data-testid="persona-appeal-submit-btn"
                className="min-h-[42px] px-6 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-600 text-white text-sm font-semibold shadow-sm hover:opacity-95 transition flex items-center gap-2 disabled:opacity-50"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{submitting ? '提交中...' : '提交申诉'}</span>
              </button>
            </div>
      </motion.form>
    </motion.div>
  );
};

export default PersonaAppealModal;
