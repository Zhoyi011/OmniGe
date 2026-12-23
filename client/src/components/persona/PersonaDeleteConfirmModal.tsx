// client/src/components/persona/PersonaDeleteConfirmModal.tsx
// 角色删除二次确认弹窗：明示编号制邮箱通知范围、群聊安全提示与痕迹彻底清理影响

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Persona } from '../../services/api';
import {
  personaManagementApi,
  type PersonaDeleteCascadeResult,
} from '../../services/personaManagementApi';
import {
  buildPersonaDeleteImpactSummary,
  formatPersonaLabelWithNumber,
  isNumberedPersona,
} from '../../utils/personaManagementHelpers';

interface PersonaDeleteConfirmModalProps {
  isOpen: boolean;
  persona: Persona | null;
  onClose: () => void;
  onDeleted: (result: PersonaDeleteCascadeResult) => void;
}

export const PersonaDeleteConfirmModal: React.FC<PersonaDeleteConfirmModalProps> = ({
  isOpen,
  persona,
  onClose,
  onDeleted,
}) => {
  return (
    <AnimatePresence>
      {isOpen && persona && (
        <PersonaDeleteConfirmModalInner
          key={persona._id}
          persona={persona}
          onClose={onClose}
          onDeleted={onDeleted}
        />
      )}
    </AnimatePresence>
  );
};

interface PersonaDeleteConfirmModalInnerProps {
  persona: Persona;
  onClose: () => void;
  onDeleted: (result: PersonaDeleteCascadeResult) => void;
}

const PersonaDeleteConfirmModalInner: React.FC<PersonaDeleteConfirmModalInnerProps> = ({
  persona,
  onClose,
  onDeleted,
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [reason, setReason] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleConfirmDelete = async () => {
    if (!persona || deleting || !acknowledged) return;
    setDeleting(true);
    try {
      const result = await personaManagementApi.deletePersonaCascade(persona._id, reason);
      const summaryParts = [`已删除「${result.deletedLabel}」`];
      if (result.notifiedUsersCount > 0) {
        summaryParts.push(`已向 ${result.notifiedUsersCount} 位用户发送邮箱通知`);
      }
      if (result.cleanedRoomCount > 0) {
        summaryParts.push(
          `已清理 ${result.cleanedRoomCount} 个群聊（${result.deletedMessagesCount} 条消息）并发送安全提示`
        );
      }
      toast.success(summaryParts.join('，'));
      onDeleted(result);
      onClose();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '删除角色失败');
    } finally {
      setDeleting(false);
    }
  };

  const label = formatPersonaLabelWithNumber(persona);
  const numbered = isNumberedPersona(persona);
  const impacts = buildPersonaDeleteImpactSummary(persona);

  return (
    <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[10020] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onClick={() => {
            if (!deleting) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 rounded-2xl shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 py-4 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-100 dark:border-rose-900/50 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-rose-900 dark:text-rose-100 truncate">
                    {step === 1 ? '确认删除角色（第 1 / 2 步）' : '最终确认不可逆删除（第 2 / 2 步）'}
                  </h3>
                  <p className="text-xs text-rose-700/80 dark:text-rose-300/80 truncate">
                    目标角色：{label}
                    {numbered ? ' · 编号制角色' : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={deleting}
                className="min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center text-rose-400 hover:text-rose-700 dark:hover:text-rose-200 hover:bg-rose-100/60 dark:hover:bg-rose-900/40 transition shrink-0"
                aria-label="关闭"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              {step === 1 ? (
                <>
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      本次删除将产生以下联动影响：
                    </div>
                    <ul className="space-y-2">
                      {impacts.map((line, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-700/60 rounded-xl px-3.5 py-2.5 leading-relaxed"
                        >
                          <span className="w-5 h-5 rounded-full bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                            {idx + 1}
                          </span>
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      删除原因（可选，将随邮箱通知发送给受影响用户）
                    </label>
                    <textarea
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      rows={2}
                      maxLength={300}
                      placeholder="例如：角色信息存在严重错误 / 拥有者主动申请移除..."
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500 resize-none"
                    />
                  </div>
                </>
              ) : (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200/80 dark:border-rose-800/60 text-sm text-rose-900 dark:text-rose-100 leading-relaxed">
                    即将永久删除角色 <strong>「{label}」</strong>。操作执行后：
                    <div className="mt-2 text-xs text-rose-800 dark:text-rose-200 space-y-1">
                      <div>• 关联群聊会先发布系统安全提示，再彻底清除该角色的成员记录、历史消息与置顶引用。</div>
                      {numbered && <div>• 受影响用户（拥有者及历史互动/同群用户）将收到邮箱系统通知。</div>}
                      <div>• 任何旧链接打开该主页均会显示「当前角色已被删除」。</div>
                      {reason.trim() && (
                        <div className="pt-1 font-medium">• 通知原因：{reason.trim()}</div>
                      )}
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={acknowledged}
                      onChange={(e) => setAcknowledged(e.target.checked)}
                      className="w-4 h-4 mt-0.5 accent-rose-600 shrink-0"
                    />
                    <span className="text-sm text-slate-700 dark:text-slate-200">
                      我已确认删除范围及群聊/邮箱联动影响，且知晓此操作不可恢复。
                    </span>
                  </label>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-end gap-2.5">
              {step === 2 && (
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  disabled={deleting}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition disabled:opacity-50"
                >
                  返回上一步
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                disabled={deleting}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition disabled:opacity-50"
              >
                取消
              </button>
              {step === 1 ? (
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  data-testid="persona-delete-next-step-btn"
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition"
                >
                  已知晓影响，下一步
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleConfirmDelete()}
                  disabled={!acknowledged || deleting}
                  data-testid="persona-delete-confirm-btn"
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {deleting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                  <span>{deleting ? '正在删除与清理...' : '永久删除并通知'}</span>
                </button>
              )}
            </div>
      </motion.div>
    </motion.div>
  );
};

export default PersonaDeleteConfirmModal;
