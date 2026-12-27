// client/src/components/persona/PendingPersonaReviewPanel.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  Wand2,
  X,
  XCircle,
  BookOpen,
} from 'lucide-react';
import toast from 'react-hot-toast';
import type { Persona } from '../../services/api';
import {
  personaApi,
  type AiPersonaReviewResult,
  type DuplicatePersonaCheckResult,
  type UniqueCharacterDirectoryItem,
} from '../../services/personaApi';
import AvatarFrame from '../common/AvatarFrame';
import { useByokPrompt } from '../../contexts/byokPromptContextShared';
import { ByokRequiredError } from '../../utils/aiProxyClient';
import {
  extractSupabaseErrorInfo,
  resolvePersonaReviewerDisplay,
} from '../../utils/adminErrorHelpers';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';

interface PendingPersonaReviewPanelProps {
  pendingPersonas: Persona[];
  loading?: boolean;
  onReviewed: () => Promise<void> | void;
}

type ReviewStatusTab = 'pending' | 'approved' | 'rejected' | 'all';

function getCategoryMeta(persona: {
  category?: 'public' | 'original' | 'ai';
  roleMode?: 'normal' | 'oc';
  aiOrigin?: 'public' | 'original' | null;
}) {
  if (persona.category === 'ai') {
    if (persona.aiOrigin === 'public') {
      return {
        label: '公开衍生 AI',
        isOriginal: false,
        textClass: 'text-sky-600 dark:text-sky-400',
      };
    }
    return {
      label: '原创 AI 角色',
      isOriginal: true,
      textClass: 'text-amber-600 dark:text-amber-400',
    };
  }
  if (persona.category === 'original' || persona.roleMode === 'oc') {
    return {
      label: '原创角色',
      isOriginal: true,
      textClass: 'text-amber-600 dark:text-amber-400',
    };
  }
  return {
    label: '普通角色',
    isOriginal: false,
    textClass: 'text-sky-600 dark:text-sky-400',
  };
}

function getReviewStatusBadge(status?: string) {
  if (status === 'approved') {
    return {
      label: '已通过',
      className:
        'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70',
    };
  }
  if (status === 'rejected') {
    return {
      label: '已拒绝',
      className:
        'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70',
    };
  }
  return {
    label: '待审核',
    className:
      'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70',
  };
}

export const PendingPersonaReviewPanel: React.FC<PendingPersonaReviewPanelProps> = ({
  pendingPersonas,
  loading = false,
  onReviewed,
}) => {
  const { openQuickByok } = useByokPrompt();

  const [applicationStatus, setApplicationStatus] = useState<ReviewStatusTab>('pending');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'public' | 'original' | 'ai'>('all');
  const [reviewComments, setReviewComments] = useState<Record<string, string>>({});
  const [reviewLoadingId, setReviewLoadingId] = useState<string | null>(null);
  const [aiLoadingId, setAiLoadingId] = useState<string | null>(null);
  const [aiResults, setAiResults] = useState<Record<string, AiPersonaReviewResult>>({});

  // 已审核 / 全部记录列表（按 statusFilter 实时查询并关联审核人信息）
  const [historyPersonas, setHistoryPersonas] = useState<Persona[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // 卡片内查重核对状态（点击“查重核对”立即在当前卡片展开结果）
  const [dupLoadingId, setDupLoadingId] = useState<string | null>(null);
  const [dupResults, setDupResults] = useState<Record<string, DuplicatePersonaCheckResult>>({});
  const [dupErrors, setDupErrors] = useState<Record<string, string>>({});
  const [openDupIds, setOpenDupIds] = useState<Record<string, boolean>>({});
  const [directoryHighlight, setDirectoryHighlight] = useState(false);
  const highlightTimerRef = useRef<number | null>(null);
  const skipNextDebounceRef = useRef(false);

  // 右侧：已存在角色名录（多编号仅计入一次）
  const [directorySearch, setDirectorySearch] = useState('');
  const [directoryItems, setDirectoryItems] = useState<UniqueCharacterDirectoryItem[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [showMobileDirectory, setShowMobileDirectory] = useState(false);

  const loadHistoryList = useCallback(async (tab: Exclude<ReviewStatusTab, 'pending'>) => {
    setHistoryLoading(true);
    try {
      const list = await personaApi.getPersonasForReview(tab);
      setHistoryPersonas(list);
    } catch (err: unknown) {
      const info = extractSupabaseErrorInfo(err, '加载角色审核记录失败');
      console.error('[PendingPersonaReviewPanel.loadHistoryList] failed:', info);
      toast.error(info.code && !info.message.includes(info.code) ? `${info.message} (${info.code})` : info.message);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (applicationStatus === 'pending') return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void loadHistoryList(applicationStatus);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [applicationStatus, loadHistoryList]);

  const loadDirectory = useCallback(async (q: string) => {
    setDirectoryLoading(true);
    try {
      const list = await personaApi.getUniqueExistingCharacters(q);
      setDirectoryItems(list);
    } catch (err: unknown) {
      const info = extractSupabaseErrorInfo(err, '加载已存在角色名单失败');
      console.error('[PendingPersonaReviewPanel.loadDirectory] failed:', info);
      toast.error(info.message);
    } finally {
      setDirectoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (skipNextDebounceRef.current) {
      skipNextDebounceRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void loadDirectory(directorySearch);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [directorySearch, loadDirectory]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const activeSourceList = applicationStatus === 'pending' ? pendingPersonas : historyPersonas;
  const isActiveLoading = applicationStatus === 'pending' ? loading : historyLoading;

  const filteredList = useMemo(() => {
    if (categoryFilter === 'all') return activeSourceList;
    return activeSourceList.filter((p) => (p.category || 'public') === categoryFilter);
  }, [activeSourceList, categoryFilter]);

  const handleRefresh = () => {
    void onReviewed();
    if (applicationStatus !== 'pending') {
      void loadHistoryList(applicationStatus);
    }
    void loadDirectory(directorySearch);
  };

  const handleReviewAction = async (persona: Persona, status: 'approved' | 'rejected') => {
    const comment = (reviewComments[persona._id] || '').trim();
    setReviewLoadingId(persona._id);
    try {
      await personaApi.reviewPersona(
        persona._id,
        status,
        comment || (status === 'rejected' ? '暂不符合社区角色设定规范，请补充后重新提交' : '')
      );
      toast.success(status === 'approved' ? '已审核通过该角色' : '已驳回该角色申请');
      await onReviewed();
      if (applicationStatus !== 'pending') {
        await loadHistoryList(applicationStatus);
      }
      await loadDirectory(directorySearch);
    } catch (err: unknown) {
      const info = extractSupabaseErrorInfo(err, '审核提交失败');
      console.error('[PendingPersonaReviewPanel.handleReviewAction] failed:', info);
      toast.error(info.code && !info.message.includes(info.code) ? `${info.message} (${info.code})` : info.message);
    } finally {
      setReviewLoadingId(null);
    }
  };

  const handleCheckDuplicate = async (persona: Persona, forceRefresh = false) => {
    const targetName = (persona.displayName || persona.name || '').trim();
    if (!targetName) {
      toast.error('当前角色名称为空，无法执行查重');
      return;
    }

    // 已展开且非强制刷新时，再次点击收起，便于来回对照
    if (!forceRefresh && openDupIds[persona._id] && !dupErrors[persona._id]) {
      setOpenDupIds((prev) => ({ ...prev, [persona._id]: false }));
      return;
    }

    setOpenDupIds((prev) => ({ ...prev, [persona._id]: true }));
    setDupLoadingId(persona._id);
    setDupErrors((prev) => {
      if (!(persona._id in prev)) return prev;
      const next = { ...prev };
      delete next[persona._id];
      return next;
    });

    // 同步立即检索右侧已存在角色名单并短暂高亮
    skipNextDebounceRef.current = true;
    setDirectorySearch(targetName);
    void loadDirectory(targetName);
    setDirectoryHighlight(true);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setDirectoryHighlight(false);
    }, 1400);

    try {
      const result = await personaApi.checkDuplicatePersonas(targetName, persona._id);
      setDupResults((prev) => ({ ...prev, [persona._id]: result }));
      if (result.exactExists) {
        toast(`发现同名角色（${result.matches.filter((m) => m.exactMatch).length} 组）`, {
          icon: '⚠️',
        });
      } else if (result.exists) {
        toast(`发现 ${result.matches.length} 组相似角色可供核对`);
      } else {
        toast.success('未发现同名或相似的已存在角色');
      }
    } catch (err: unknown) {
      const info = extractSupabaseErrorInfo(err, '查重核对失败');
      console.error('[PendingPersonaReviewPanel.handleCheckDuplicate] failed:', info);
      const msg =
        info.code && !info.message.includes(info.code)
          ? `${info.message} (${info.code})`
          : info.message;
      setDupErrors((prev) => ({ ...prev, [persona._id]: msg }));
      toast.error(msg);
    } finally {
      setDupLoadingId(null);
    }
  };

  const handleRunAiReview = async (persona: Persona) => {
    setAiLoadingId(persona._id);
    try {
      const res = await personaApi.aiAssistReviewPersona(persona);
      setAiResults((prev) => ({ ...prev, [persona._id]: res }));
      toast.success('AI 辅助审核分析完成');
    } catch (err: unknown) {
      if (err instanceof ByokRequiredError) {
        openQuickByok({
          reason: '使用 AI 辅助审核需要先配置 AI API Key（优先使用个人 BYOK 或系统池配置）',
          onSuccess: () => void handleRunAiReview(persona),
        });
        return;
      }
      const info = extractSupabaseErrorInfo(err, 'AI 辅助审核失败');
      console.error('[PendingPersonaReviewPanel.handleRunAiReview] failed:', info);
      toast.error(info.message);
    } finally {
      setAiLoadingId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* 左侧主区：角色申请与审核记录列表 */}
      <div className="xl:col-span-8 space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 space-y-3">
          {/* 审核状态切换：待审核 / 已通过 / 已拒绝 / 全部记录 */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'pending', label: `待审核 (${pendingPersonas.length})` },
                  { id: 'approved', label: '已通过' },
                  { id: 'rejected', label: '已拒绝' },
                  { id: 'all', label: '全部记录' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setApplicationStatus(tab.id)}
                  className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    applicationStatus === tab.id
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowMobileDirectory((v) => !v)}
                className="xl:hidden min-h-[38px] px-3 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>{showMobileDirectory ? '收起已存在名单' : `已存在名单 (${directoryItems.length})`}</span>
              </button>
              <button
                type="button"
                onClick={handleRefresh}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isActiveLoading ? 'animate-spin' : ''}`} />
                <span>刷新</span>
              </button>
            </div>
          </div>

          {/* 角色类型筛选 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `全部分类 (${activeSourceList.length})` },
                  { id: 'public', label: '普通角色' },
                  { id: 'original', label: '原创角色' },
                  { id: 'ai', label: 'AI 角色' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id)}
                  className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    categoryFilter === tab.id
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {applicationStatus !== 'pending' && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                展示最近 80 条记录及对应审核人追踪信息
              </span>
            )}
          </div>
        </div>

        {/* 移动端可展开的已存在角色名单 */}
        {showMobileDirectory && (
          <div className="xl:hidden bg-white dark:bg-slate-900 border border-sky-200/80 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <DirectorySection
              search={directorySearch}
              onSearchChange={setDirectorySearch}
              items={directoryItems}
              loading={directoryLoading}
            />
          </div>
        )}

        {isActiveLoading && activeSourceList.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 text-center text-xs text-slate-400">
            正在加载角色申请列表...
          </div>
        ) : filteredList.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              {applicationStatus === 'pending'
                ? '当前没有待审核的角色申请'
                : '当前筛选条件下暂无角色申请记录'}
            </p>
            <p className="text-xs text-slate-400">
              {applicationStatus === 'pending'
                ? '新提交的普通角色、原创角色与 AI 角色都会自动进入此队列'
                : '可切换上方审核状态或角色分类查看历史处理与审核人记录'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredList.map((persona) => {
              const meta = getCategoryMeta(persona);
              const cfg = persona.speechStyleConfig || {};
              const aiRes = aiResults[persona._id];
              const isAiLoading = aiLoadingId === persona._id;
              const isReviewing = reviewLoadingId === persona._id;
              const isDupLoading = dupLoadingId === persona._id;
              const isDupOpen = Boolean(openDupIds[persona._id]);
              const dupRes = dupResults[persona._id];
              const dupErr = dupErrors[persona._id];
              const isPending = persona.status === 'pending';
              const statusBadge = getReviewStatusBadge(persona.status);
              const reviewerInfo = !isPending ? resolvePersonaReviewerDisplay(persona) : null;

              return (
                <div
                  key={persona._id}
                  className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm"
                >
                  <div className="p-5 space-y-4">
                    {/* 头部：头像、角色名、分类与操作快捷按钮 */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="flex items-start gap-3.5 min-w-0">
                        <AvatarFrame avatarUrl={persona.avatar || ''} frameName={null} size="md" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                              {persona.displayName || persona.name}
                            </h3>
                            <span className={`text-xs font-semibold ${meta.textClass}`}>
                              {meta.label}
                            </span>
                            {(applicationStatus !== 'pending' || !isPending) && (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${statusBadge.className}`}
                              >
                                {statusBadge.label}
                              </span>
                            )}
                            {persona.category === 'ai' && (
                              <Bot className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                            )}
                            {meta.isOriginal && (
                              <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            )}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>申请人：{persona.createdBy?.username || '社区用户'}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              提交于 {new Date(persona.createdAt).toLocaleString()}
                            </span>
                            {cfg.occupation && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>身份：{cfg.occupation}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCheckDuplicate(persona)}
                          disabled={isDupLoading}
                          aria-expanded={isDupOpen}
                          className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60 ${
                            isDupOpen
                              ? 'bg-sky-600 text-white shadow-sm'
                              : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {isDupLoading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Search className="w-3.5 h-3.5" />
                          )}
                          <span>{isDupLoading ? '查重中...' : isDupOpen ? '收起查重' : '查重核对'}</span>
                        </button>
                        {isPending && (
                          <button
                            type="button"
                            onClick={() => void handleRunAiReview(persona)}
                            disabled={isAiLoading}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {isAiLoading ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Wand2 className="w-3.5 h-3.5" />
                            )}
                            <span>{isAiLoading ? 'AI 分析中...' : 'AI 辅助审核'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 卡片内查重核对结果（免跳转，桌面端与移动端均可即时看到） */}
                    {isDupOpen && (
                      <div className="rounded-xl border border-sky-200/80 dark:border-sky-800/70 bg-sky-50/60 dark:bg-sky-950/25 p-3.5 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-100">
                            {isDupLoading ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600 dark:text-sky-400" />
                                <span>正在核对「{persona.displayName || persona.name}」的同名与相似角色...</span>
                              </>
                            ) : dupErr ? (
                              <>
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                                <span className="text-rose-600 dark:text-rose-400">查重失败：{dupErr}</span>
                              </>
                            ) : dupRes?.exactExists ? (
                              <>
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                <span className="text-amber-700 dark:text-amber-300">
                                  发现同名角色（共匹配 {dupRes.matches.length} 组）
                                </span>
                              </>
                            ) : dupRes?.exists ? (
                              <>
                                <Search className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                                <span className="text-sky-700 dark:text-sky-300">
                                  未发现完全同名角色，但找到 {dupRes.matches.length} 组相似角色
                                </span>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                <span className="text-emerald-700 dark:text-emerald-300">
                                  未发现同名或相似的已存在/待审角色
                                </span>
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleCheckDuplicate(persona, true)}
                              disabled={isDupLoading}
                              className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer disabled:opacity-50"
                            >
                              重新核对
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setOpenDupIds((prev) => ({ ...prev, [persona._id]: false }))
                              }
                              aria-label="收起查重结果"
                              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800/60 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {!isDupLoading && !dupErr && dupRes && dupRes.matches.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                            {dupRes.matches.map((match) => {
                              const matchMeta = getCategoryMeta(match);
                              return (
                                <div
                                  key={match.key}
                                  className="p-2.5 rounded-lg bg-white/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-700/70 flex items-start gap-2.5"
                                >
                                  <img
                                    src={match.avatar || DEFAULT_AVATAR_URL}
                                    alt={match.name}
                                    className="w-9 h-9 rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                                  />
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="flex items-center justify-between gap-1.5">
                                      <span className="font-bold text-slate-900 dark:text-white truncate">
                                        {match.name}
                                      </span>
                                      <span
                                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                                          match.exactMatch
                                            ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300'
                                            : 'bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300'
                                        }`}
                                      >
                                        {match.exactMatch ? '完全同名' : '相似'}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5">
                                      <span className={matchMeta.textClass}>{matchMeta.label}</span>
                                      <span>·</span>
                                      <span>已通过 {match.approvedCount}</span>
                                      {match.pendingCount > 0 && <span>· 待审 {match.pendingCount}</span>}
                                    </div>
                                    {match.description && (
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                                        {match.description}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* 审核人追踪栏（已通过 / 已拒绝记录展示谁审核、何时审核、审核备注） */}
                    {reviewerInfo && (
                      <div
                        className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          persona.status === 'approved'
                            ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-800/60'
                            : 'bg-rose-50/60 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-800/60'
                        }`}
                      >
                        <div className="flex items-start sm:items-center gap-3 min-w-0">
                          <img
                            src={reviewerInfo.reviewerAvatar || DEFAULT_AVATAR_URL}
                            alt={reviewerInfo.reviewerName}
                            className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                          />
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap text-xs">
                              <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-100">
                                <ShieldCheck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                                <span>
                                  {persona.status === 'approved' ? '通过审核人：' : '驳回审核人：'}
                                  {reviewerInfo.reviewerName}
                                </span>
                              </span>
                              {reviewerInfo.reviewerHandle && (
                                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                  {reviewerInfo.reviewerHandle}
                                </span>
                              )}
                              {reviewerInfo.isFallbackRecord && (
                                <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                  历史兜底展示
                                </span>
                              )}
                            </div>
                            {persona.reviewComment && (
                              <p className="text-xs text-slate-600 dark:text-slate-300 break-words">
                                <span className="font-semibold">审核备注：</span>
                                {persona.reviewComment}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums shrink-0">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{reviewerInfo.reviewedTimeLabel}</span>
                        </div>
                      </div>
                    )}

                    {/* 设定详情 */}
                    <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 rounded-xl p-3.5">
                      <div>
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          背景设定：
                        </span>
                        <span className="whitespace-pre-wrap leading-relaxed">
                          {persona.description || '未填写'}
                        </span>
                      </div>
                      {cfg.personality && (
                        <div>
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            性格特征：
                          </span>
                          <span>{cfg.personality}</span>
                        </div>
                      )}
                      {(cfg.speakingTone || cfg.pacing || cfg.sampleLine) && (
                        <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 border-t border-slate-200/60 dark:border-slate-700/60 text-[11px] text-slate-500 dark:text-slate-400">
                          {cfg.speakingTone && <span>说话语气：{cfg.speakingTone}</span>}
                          {cfg.pacing && <span>节奏习惯：{cfg.pacing}</span>}
                          {cfg.sampleLine && <span>口吻参考：「{cfg.sampleLine}」</span>}
                        </div>
                      )}
                      {persona.tags && persona.tags.length > 0 && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          标签：{persona.tags.map((tag) => `#${tag}`).join('  ')}
                        </div>
                      )}
                    </div>

                    {/* AI 辅助审核结果卡片（仅待审核状态） */}
                    {isPending && aiRes && (
                      <div className="p-4 rounded-xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/70 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 font-bold text-sky-800 dark:text-sky-200">
                            <Wand2 className="w-3.5 h-3.5" />
                            <span>AI 审核报告</span>
                            <span className="font-mono tabular-nums text-sky-600 dark:text-sky-300">
                              完整度 {aiRes.completenessScore}/100
                            </span>
                          </div>
                          <span
                            className={`font-semibold ${
                              aiRes.recommendation === 'approve'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : aiRes.recommendation === 'reject'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {aiRes.recommendation === 'approve'
                              ? '建议通过'
                              : aiRes.recommendation === 'reject'
                              ? '建议驳回'
                              : '建议补充修改'}
                          </span>
                        </div>

                        <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                          <span className="font-semibold">设定完整性：</span>
                          {aiRes.completenessSummary}
                        </p>

                        <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                          <span className="font-semibold">
                            {aiRes.canonChecked ? '原作定位评估：' : '定位说明：'}
                          </span>
                          {aiRes.canonMatchSummary}
                        </p>

                        {aiRes.complianceIssues.length > 0 && (
                          <div className="text-rose-600 dark:text-rose-400">
                            <span className="font-semibold">合规提示：</span>
                            {aiRes.complianceIssues.join('；')}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-sky-200/70 dark:border-sky-800/50 flex-wrap">
                          <span className="text-[11px] text-slate-600 dark:text-slate-300">
                            建议评语：{aiRes.suggestedComment}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setReviewComments((prev) => ({
                                ...prev,
                                [persona._id]: aiRes.suggestedComment,
                              }))
                            }
                            className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:underline shrink-0 cursor-pointer"
                          >
                            填入审核意见
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 审核意见与提交按钮（仅待审核状态显示） */}
                    {isPending && (
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
                        <input
                          type="text"
                          value={reviewComments[persona._id] || ''}
                          onChange={(e) =>
                            setReviewComments((prev) => ({
                              ...prev,
                              [persona._id]: e.target.value,
                            }))
                          }
                          placeholder="填写审核备注或驳回原因（可选）..."
                          className="flex-1 min-h-[42px] px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500"
                        />
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleReviewAction(persona, 'approved')}
                            disabled={isReviewing}
                            className="flex-1 sm:flex-initial min-h-[42px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition disabled:opacity-50 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{isReviewing ? '处理中...' : '通过'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleReviewAction(persona, 'rejected')}
                            disabled={isReviewing}
                            className="flex-1 sm:flex-initial min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition disabled:opacity-50 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>驳回</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 右侧桌面端固定名录栏：已存在角色名单（去重不计编号） */}
      <aside
        className={`hidden xl:block xl:col-span-4 bg-white dark:bg-slate-900 border rounded-2xl p-4 space-y-3 sticky top-20 transition-all duration-300 ${
          directoryHighlight
            ? 'border-sky-400 ring-2 ring-sky-400/50 shadow-md'
            : 'border-slate-200/80 dark:border-slate-800'
        }`}
      >
        <DirectorySection
          search={directorySearch}
          onSearchChange={setDirectorySearch}
          items={directoryItems}
          loading={directoryLoading}
        />
      </aside>
    </div>
  );
};

interface DirectorySectionProps {
  search: string;
  onSearchChange: (val: string) => void;
  items: UniqueCharacterDirectoryItem[];
  loading: boolean;
}

const DirectorySection: React.FC<DirectorySectionProps> = ({
  search,
  onSearchChange,
  items,
  loading,
}) => {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            已存在角色名单
          </h3>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {items.length} 位
        </span>
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
        同角色多个编号仅在名单中出现 1 次（不计入具体编号），便于确认是否重复提交。
      </p>

      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="搜索已存在角色名称或简介..."
          className="w-full min-h-[38px] pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500"
        />
      </div>

      <div className="max-h-[480px] overflow-y-auto space-y-2 pr-1">
        {loading ? (
          <div className="py-8 text-center text-xs text-slate-400">正在检索名单...</div>
        ) : items.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">暂无匹配的已存在角色</div>
        ) : (
          items.map((item) => {
            const meta = getCategoryMeta(item);
            return (
              <div
                key={item.key}
                className="p-2.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 flex items-start gap-2.5"
              >
                <img
                  src={item.avatar}
                  alt={item.name}
                  className="w-9 h-9 rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {item.name}
                    </span>
                    <span className={`text-[11px] font-medium shrink-0 ${meta.textClass}`}>
                      {meta.label}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                    {item.description || '暂无简介'}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default PendingPersonaReviewPanel;
