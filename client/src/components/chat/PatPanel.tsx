// client/src/components/chat/PatPanel.tsx
// 真实可用的拍一拍动作选择与自订管理面板（预设 + 自订上限 50 条、增删改排序、云端+本地持久化）

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Plus,
  Pencil,
  Trash2,
  ArrowUp,
  ArrowDown,
  Send,
  Sparkles,
  Check,
  AlertCircle,
  Bot,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  DEFAULT_PAT_ACTIONS,
  MAX_CUSTOM_PAT_ACTIONS,
  MAX_PAT_NAME_LENGTH,
  MAX_PAT_TEMPLATE_LENGTH,
  PAT_EMOJI_OPTIONS,
  addCustomPatAction,
  deleteCustomPatAction,
  moveCustomPatAction,
  renderPatText,
  resolveSafePatActorName,
  updateCustomPatAction,
  type PatActionItem,
} from '../../utils/patActions';
import {
  patActionService,
  readCachedCustomPatActions,
  subscribeCustomPatActions,
} from '../../services/patActionService';
import { useAppData } from '../../contexts/appDataContextShared';
import { RoleIdentityBadges, type RoleCategory } from '../common/RoleBadge';
import { formatPersonaNameWithNumber, resolvePersonaNumber } from '../../utils/personaNumber';

export interface PatSendPayload {
  action: PatActionItem;
  renderedText: string;
  actorName: string;
  targetPersonaId: string;
  targetPersonaName: string;
  targetUserId?: string;
  targetIsAi?: boolean;
  targetCategory?: string;
  targetRoleMode?: string;
  targetAiOrigin?: string | null;
  targetInstanceNumber?: number | null;
  targetSameNameNumber?: number | null;
  roomId: string;
}

interface PatPanelProps {
  isOpen: boolean;
  onClose: () => void;
  targetPersonaId: string;
  targetPersonaName: string;
  targetUserId?: string;
  targetIsAi?: boolean;
  targetCategory?: string;
  targetRoleMode?: string;
  targetAiOrigin?: string | null;
  targetInstanceNumber?: number | null;
  targetSameNameNumber?: number | null;
  actorName?: string;
  roomId: string;
  onSendPat?: (payload: PatSendPayload) => Promise<void> | void;
  onSuccess?: () => void;
}

type PanelTab = 'preset' | 'custom';

export const PatPanel: React.FC<PatPanelProps> = ({
  isOpen,
  onClose,
  targetPersonaId,
  targetPersonaName,
  targetUserId,
  targetIsAi = false,
  targetCategory,
  targetRoleMode,
  targetAiOrigin,
  targetInstanceNumber,
  targetSameNameNumber,
  actorName,
  roomId,
  onSendPat,
  onSuccess,
}) => {
  const { authSession, userInfo, currentPersona } = useAppData();
  const userId = authSession?.user?.id || userInfo?._id || null;

  const resolvedActorName = useMemo(
    () =>
      resolveSafePatActorName({
        explicitActorName: actorName,
        personaName: currentPersona ? formatPersonaNameWithNumber(currentPersona, '') : undefined,
        blockedAccountNames: [userInfo?.username, userInfo?.email],
        fallback: '群成员',
      }),
    [actorName, currentPersona, userInfo?.username, userInfo?.email]
  );

  const targetIdentity = useMemo(
    () => ({
      name: (targetPersonaName || '').trim() || '对方',
      category: targetIsAi ? 'ai' : targetCategory,
      roleMode: targetRoleMode,
      aiOrigin: targetAiOrigin,
      isAi: targetIsAi,
      instanceNumber: targetInstanceNumber,
      sameNameNumber: targetSameNameNumber,
    }),
    [
      targetPersonaName,
      targetCategory,
      targetRoleMode,
      targetAiOrigin,
      targetIsAi,
      targetInstanceNumber,
      targetSameNameNumber,
    ]
  );

  const resolvedTargetName = useMemo(
    () => formatPersonaNameWithNumber(targetIdentity, '对方'),
    [targetIdentity]
  );
  const resolvedTargetNumber = useMemo(
    () => resolvePersonaNumber(targetIdentity),
    [targetIdentity]
  );

  const [activeTab, setActiveTab] = useState<PanelTab>('preset');
  const [customActions, setCustomActions] = useState<PatActionItem[]>(() =>
    readCachedCustomPatActions(userId)
  );
  const [isSending, setIsSending] = useState(false);
  const [isSavingCustom, setIsSavingCustom] = useState(false);
  const [syncedToCloud, setSyncedToCloud] = useState<boolean | null>(null);

  // 自订编辑态
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftIcon, setDraftIcon] = useState('✨');
  const [draftName, setDraftName] = useState('');
  const [draftPattern, setDraftPattern] = useState('{actor} 轻轻拍了拍 {target}');
  const [editorError, setEditorError] = useState<string | null>(null);

  const openUserKey = isOpen ? userId || '__anon__' : null;
  const [prevOpenUserKey, setPrevOpenUserKey] = useState<string | null>(openUserKey);
  if (openUserKey !== prevOpenUserKey) {
    setPrevOpenUserKey(openUserKey);
    if (isOpen) {
      setCustomActions(readCachedCustomPatActions(userId));
    }
  }

  // 打开面板时拉取最新自订动作并订阅跨组件/跨标签同步
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    patActionService.loadCustomActions(userId).then((res) => {
      if (!active) return;
      setCustomActions(res.items);
      setSyncedToCloud(res.syncedToCloud);
    });
    const unsubscribe = subscribeCustomPatActions(userId, (nextItems) => {
      if (active) setCustomActions(nextItems);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [isOpen, userId]);

  // ESC 关闭
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showEditor) {
          setShowEditor(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, showEditor, onClose]);

  const isAtLimit = customActions.length >= MAX_CUSTOM_PAT_ACTIONS;

  const persistCustom = useCallback(
    async (next: PatActionItem[]) => {
      setCustomActions(next);
      setIsSavingCustom(true);
      try {
        const res = await patActionService.saveCustomActions(userId, next);
        setSyncedToCloud(res.syncedToCloud);
      } finally {
        setIsSavingCustom(false);
      }
    },
    [userId]
  );

  const openCreateEditor = () => {
    if (isAtLimit) {
      toast.error(`自订动作已达上限（${MAX_CUSTOM_PAT_ACTIONS} 条），请先删除旧词条`);
      return;
    }
    setEditingId(null);
    setDraftIcon('✨');
    setDraftName('');
    setDraftPattern('{actor} 轻轻拍了拍 {target}');
    setEditorError(null);
    setShowEditor(true);
  };

  const openEditEditor = (item: PatActionItem) => {
    setEditingId(item.id);
    setDraftIcon(item.icon || '✨');
    setDraftName(item.name);
    setDraftPattern(item.pattern);
    setEditorError(null);
    setShowEditor(true);
  };

  const handleSaveDraft = async () => {
    setEditorError(null);
    if (editingId) {
      const res = updateCustomPatAction(customActions, editingId, {
        icon: draftIcon,
        name: draftName,
        pattern: draftPattern,
      });
      if ('error' in res) {
        setEditorError(res.error);
        return;
      }
      await persistCustom(res.items);
      toast.success('已更新自订动作');
    } else {
      const res = addCustomPatAction(customActions, {
        icon: draftIcon,
        name: draftName,
        pattern: draftPattern,
      });
      if ('error' in res) {
        setEditorError(res.error);
        toast.error(res.error);
        return;
      }
      await persistCustom(res.items);
      toast.success('已新增自订动作');
    }
    setShowEditor(false);
    setEditingId(null);
  };

  const handleDeleteCustom = async (id: string) => {
    const next = deleteCustomPatAction(customActions, id);
    await persistCustom(next);
    toast.success('已删除自订动作');
  };

  const handleMoveCustom = async (id: string, direction: 'up' | 'down') => {
    const next = moveCustomPatAction(customActions, id, direction);
    await persistCustom(next);
  };

  const handleSendAction = async (action: PatActionItem) => {
    if (isSending || !roomId) return;
    const renderedText = renderPatText(
      action.pattern,
      resolvedActorName,
      resolvedTargetName
    );
    const payload: PatSendPayload = {
      action,
      renderedText,
      actorName: resolvedActorName,
      targetPersonaId,
      targetPersonaName: resolvedTargetName,
      targetUserId,
      targetIsAi,
      targetCategory,
      targetRoleMode,
      targetAiOrigin,
      targetInstanceNumber: resolvedTargetNumber,
      targetSameNameNumber: resolvedTargetNumber,
      roomId,
    };

    if (!onSendPat) {
      toast.error('当前界面未绑定拍一拍发送处理器');
      return;
    }

    setIsSending(true);
    try {
      await onSendPat(payload);
      onSuccess?.();
      onClose();
    } catch (err: unknown) {
      console.error('发送拍一拍失败:', err);
      toast.error(err instanceof Error ? err.message : '拍一拍发送失败，请稍后重试');
    } finally {
      setIsSending(false);
    }
  };

  const insertPlaceholder = (token: '{actor}' | '{target}') => {
    setDraftPattern((prev) => {
      const sep = prev && !prev.endsWith(' ') ? ' ' : '';
      return `${prev}${sep}${token}`.slice(0, MAX_PAT_TEMPLATE_LENGTH);
    });
  };

  const draftPreview = useMemo(
    () => renderPatText(draftPattern, resolvedActorName, resolvedTargetName),
    [draftPattern, resolvedActorName, resolvedTargetName]
  );

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`拍一拍 ${resolvedTargetName}`}
        >
          {/* 遮罩 */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
          />

          {/* 面板主体：手机底部抽屉 / 平板桌面居中卡片 */}
          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 32, scale: 0.98 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="relative w-full sm:max-w-lg max-h-[85dvh] flex flex-col bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 rounded-t-3xl sm:rounded-2xl shadow-2xl border border-gray-200/80 dark:border-gray-800 overflow-hidden"
            style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
          >
            {/* 头部 */}
            <div className="flex items-center justify-between px-4 sm:px-5 pt-4 pb-3 border-b border-gray-100 dark:border-gray-800 flex-shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-300 shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </span>
                  <h3 className="text-base font-semibold truncate">
                    拍一拍 {resolvedTargetName}
                  </h3>
                  {(targetCategory || targetRoleMode || targetIsAi) && (
                    <RoleIdentityBadges
                      category={targetIsAi ? 'ai' : (targetCategory as RoleCategory | null | undefined)}
                      roleMode={targetRoleMode as 'normal' | 'oc' | null | undefined}
                      aiOrigin={targetAiOrigin as 'public' | 'original' | null | undefined}
                      instanceNumber={targetInstanceNumber ?? undefined}
                      sameNameNumber={targetSameNameNumber ?? undefined}
                    />
                  )}
                  {targetIsAi && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 flex-shrink-0">
                      <Bot className="w-3 h-3" />
                      会回应
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 truncate">
                  发起方：{resolvedActorName} → 目标：{resolvedTargetName}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-full flex items-center justify-center text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 transition flex-shrink-0"
                aria-label="关闭"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Tab 切换 */}
            <div className="flex items-center gap-2 px-4 sm:px-5 py-2.5 bg-gray-50/70 dark:bg-gray-900/60 border-b border-gray-100 dark:border-gray-800 flex-shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('preset');
                  setShowEditor(false);
                }}
                className={`flex-1 py-2 px-3 rounded-xl text-sm font-medium transition ${
                  activeTab === 'preset'
                    ? 'bg-gradient-to-r from-blue-500 to-cyan-500 text-white shadow-sm'
                    : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                }`}
              >
                预设动作 ({DEFAULT_PAT_ACTIONS.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('custom')}
                className={`flex-1 py-2 px-3 rounded-xl text-sm font-medium transition ${
                  activeTab === 'custom'
                    ? 'bg-gradient-to-r from-purple-500 to-pink-500 text-white shadow-sm'
                    : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                }`}
              >
                自订 ({customActions.length}/{MAX_CUSTOM_PAT_ACTIONS})
              </button>
            </div>

            {/* 内容区 */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-3">
              {activeTab === 'preset' ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {DEFAULT_PAT_ACTIONS.map((action) => {
                    const preview = renderPatText(
                      action.pattern,
                      resolvedActorName,
                      resolvedTargetName
                    );
                    return (
                      <button
                        key={action.id}
                        type="button"
                        disabled={isSending}
                        onClick={() => void handleSendAction(action)}
                        className="group text-left p-3 rounded-xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-800/70 hover:border-purple-300 dark:hover:border-purple-600 hover:bg-purple-50/50 dark:hover:bg-purple-900/20 active:scale-[0.98] transition disabled:opacity-60 min-h-[72px] flex flex-col justify-between"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="text-lg leading-none">{action.icon}</span>
                          <span className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">
                            {action.name}
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400 line-clamp-2 mt-1 leading-snug">
                          {preview}
                        </p>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-3">
                  {/* 自订顶部操作栏 */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1.5 min-w-0">
                      <span>
                        已保存 {customActions.length}/{MAX_CUSTOM_PAT_ACTIONS} 条
                      </span>
                      {syncedToCloud === false && (
                        <span className="text-amber-600 dark:text-amber-400">
                          · 本地存储
                        </span>
                      )}
                      {isSavingCustom && <span>· 同步中…</span>}
                    </div>
                    <button
                      type="button"
                      onClick={openCreateEditor}
                      disabled={isAtLimit}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium transition flex-shrink-0 ${
                        isAtLimit
                          ? 'bg-gray-100 dark:bg-gray-800 text-gray-400 cursor-not-allowed'
                          : 'bg-purple-600 hover:bg-purple-700 text-white shadow-sm'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      新增动作
                    </button>
                  </div>

                  {isAtLimit && (
                    <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-700 dark:text-amber-300">
                      <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                      <span>
                        已达到自订上限（{MAX_CUSTOM_PAT_ACTIONS} 条），删除任意旧词条后即可继续新增。
                      </span>
                    </div>
                  )}

                  {/* 新增/编辑表单 */}
                  {showEditor && (
                    <div className="p-3.5 rounded-2xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/60 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-purple-800 dark:text-purple-200">
                          {editingId ? '编辑自订动作' : '新增自订动作'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowEditor(false)}
                          className="text-xs text-gray-500 hover:text-gray-700 dark:hover:text-gray-200"
                        >
                          取消
                        </button>
                      </div>

                      {/* 图标选择 */}
                      <div className="flex flex-wrap gap-1.5">
                        {PAT_EMOJI_OPTIONS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => setDraftIcon(emoji)}
                            className={`w-8 h-8 rounded-lg flex items-center justify-center text-base transition ${
                              draftIcon === emoji
                                ? 'bg-purple-600 text-white shadow-sm scale-105'
                                : 'bg-white dark:bg-gray-800 hover:bg-purple-100 dark:hover:bg-purple-900/40'
                            }`}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>

                      {/* 名称 */}
                      <div>
                        <label className="block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1">
                          动作名称（最多 {MAX_PAT_NAME_LENGTH} 字）
                        </label>
                        <input
                          type="text"
                          value={draftName}
                          maxLength={MAX_PAT_NAME_LENGTH}
                          onChange={(e) => setDraftName(e.target.value)}
                          placeholder="例如：递杯热茶"
                          className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 focus:outline-none focus:ring-2 focus:ring-purple-500"
                        />
                      </div>

                      {/* 模板 */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs font-medium text-gray-600 dark:text-gray-300">
                            句式模板（最多 {MAX_PAT_TEMPLATE_LENGTH} 字）
                          </label>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => insertPlaceholder('{actor}')}
                              className="px-2 py-0.5 rounded-md text-[11px] bg-white dark:bg-gray-800 border border-purple-200 dark:border-purple-700 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-900/40"
                            >
                              + 发起方
                            </button>
                            <button
                              type="button"
                              onClick={() => insertPlaceholder('{target}')}
                              className="px-2 py-0.5 rounded-md text-[11px] bg-white dark:bg-gray-800 border border-purple-200 dark:border-purple-700 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-900/40"
                            >
                              + 对方
                            </button>
                          </div>
                        </div>
                        <textarea
                          value={draftPattern}
                          maxLength={MAX_PAT_TEMPLATE_LENGTH}
                          onChange={(e) => setDraftPattern(e.target.value)}
                          rows={2}
                          placeholder="{actor} 笑着拍了拍 {target} 的肩膀"
                          className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 focus:outline-none focus:ring-2 focus:ring-purple-500 resize-none"
                        />
                      </div>

                      {/* 实时预览 */}
                      <div className="px-3 py-2 rounded-xl bg-white/80 dark:bg-gray-900/80 border border-dashed border-purple-200 dark:border-purple-800 text-center">
                        <span className="text-[11px] text-gray-400 mr-1.5">预览：</span>
                        <span className="text-xs text-purple-700 dark:text-purple-300">
                          {draftIcon} {draftPreview}
                        </span>
                      </div>

                      {editorError && (
                        <p className="text-xs text-red-500">{editorError}</p>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleSaveDraft()}
                        className="w-full py-2 rounded-xl text-sm font-medium bg-gradient-to-r from-purple-600 to-pink-500 text-white hover:opacity-95 active:scale-[0.99] transition flex items-center justify-center gap-1.5"
                      >
                        <Check className="w-4 h-4" />
                        {editingId ? '保存修改' : '保存自订动作'}
                      </button>
                    </div>
                  )}

                  {/* 列表 */}
                  {customActions.length === 0 ? (
                    <div className="py-10 text-center text-sm text-gray-400 dark:text-gray-500">
                      还没有自订拍一拍动作，点击上方「新增动作」创建专属互动（最多 {MAX_CUSTOM_PAT_ACTIONS} 条）
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {customActions.map((item, idx) => {
                        const preview = renderPatText(
                          item.pattern,
                          resolvedActorName,
                          resolvedTargetName
                        );
                        return (
                          <div
                            key={item.id}
                            className="flex items-center gap-2 p-2.5 rounded-xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-800/60"
                          >
                            <button
                              type="button"
                              disabled={isSending}
                              onClick={() => void handleSendAction(item)}
                              className="flex-1 min-w-0 text-left hover:bg-purple-50/50 dark:hover:bg-purple-900/20 rounded-lg px-1.5 py-1 transition disabled:opacity-60"
                              title="点击直接发送"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="text-base leading-none">{item.icon}</span>
                                <span className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">
                                  {item.name}
                                </span>
                                <Send className="w-3 h-3 text-purple-400 ml-auto flex-shrink-0" />
                              </div>
                              <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate mt-0.5">
                                {preview}
                              </p>
                            </button>

                            <div className="flex items-center gap-0.5 flex-shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => void handleMoveCustom(item.id, 'up')}
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-30 transition"
                                aria-label="上移"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === customActions.length - 1}
                                onClick={() => void handleMoveCustom(item.id, 'down')}
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-30 transition"
                                aria-label="下移"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditEditor(item)}
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/30 transition"
                                aria-label="编辑"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteCustom(item.id)}
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 transition"
                                aria-label="删除"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};

export default PatPanel;