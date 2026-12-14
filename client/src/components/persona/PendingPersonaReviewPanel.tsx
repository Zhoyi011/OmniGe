// client/src/components/persona/PendingPersonaReviewPanel.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Users,
  Wand2,
  XCircle,
  BookOpen,
} from 'lucide-react';
import toast from 'react-hot-toast';
import type { Persona } from '../../services/api';
import {
  personaApi,
  type AiPersonaReviewResult,
  type UniqueCharacterDirectoryItem,
} from '../../services/personaApi';
import AvatarFrame from '../common/AvatarFrame';
import { useByokPrompt } from '../../contexts/ByokPromptContext';
import { ByokRequiredError } from '../../utils/aiProxyClient';

interface PendingPersonaReviewPanelProps {
  pendingPersonas: Persona[];
  loading?: boolean;
  onReviewed: () => Promise<void> | void;
}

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

export const PendingPersonaReviewPanel: React.FC<PendingPersonaReviewPanelProps> = ({
  pendingPersonas,
  loading = false,
  onReviewed,
}) => {
  const { openQuickByok } = useByokPrompt();

  const [categoryFilter, setCategoryFilter] = useState<'all' | 'public' | 'original' | 'ai'>('all');
  const [reviewComments, setReviewComments] = useState<Record<string, string>>({});
  const [reviewLoadingId, setReviewLoadingId] = useState<string | null>(null);
  const [aiLoadingId, setAiLoadingId] = useState<string | null>(null);
  const [aiResults, setAiResults] = useState<Record<string, AiPersonaReviewResult>>({});

  // 右侧：已存在角色名录（多编号仅计入一次）
  const [directorySearch, setDirectorySearch] = useState('');
  const [directoryItems, setDirectoryItems] = useState<UniqueCharacterDirectoryItem[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [showMobileDirectory, setShowMobileDirectory] = useState(false);

  const loadDirectory = useCallback(async (q: string) => {
    setDirectoryLoading(true);
    try {
      const list = await personaApi.getUniqueExistingCharacters(q);
      setDirectoryItems(list);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '加载已存在角色名单失败');
    } finally {
      setDirectoryLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDirectory(directorySearch);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [directorySearch, loadDirectory]);

  const filteredPending = useMemo(() => {
    if (categoryFilter === 'all') return pendingPersonas;
    return pendingPersonas.filter((p) => (p.category || 'public') === categoryFilter);
  }, [categoryFilter, pendingPersonas]);

  const handleReviewAction = async (persona: Persona, status: 'approved' | 'rejected') => {
    const comment = (reviewComments[persona._id] || '').trim();
    if (status === 'rejected' && !comment) {
      // 若无手填原因，使用默认说明
    }
    setReviewLoadingId(persona._id);
    try {
      await personaApi.reviewPersona(
        persona._id,
        status,
        comment || (status === 'rejected' ? '暂不符合社区角色设定规范，请补充后重新提交' : '')
      );
      toast.success(status === 'approved' ? '已审核通过该角色' : '已驳回该角色申请');
      await onReviewed();
      await loadDirectory(directorySearch);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '审核提交失败');
    } finally {
      setReviewLoadingId(null);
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
      toast.error(err instanceof Error ? err.message : 'AI 辅助审核失败');
    } finally {
      setAiLoadingId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* 左侧主区：待审核角色列表 */}
      <div className="xl:col-span-8 space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `全部待审 (${pendingPersonas.length})` },
                { id: 'public', label: '普通角色' },
                { id: 'original', label: '原创角色' },
                { id: 'ai', label: 'AI 角色' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  categoryFilter === tab.id
                    ? 'bg-sky-600 text-white shadow-sm'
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
              onClick={() => {
                void onReviewed();
                void loadDirectory(directorySearch);
              }}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>刷新</span>
            </button>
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

        {loading && pendingPersonas.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 text-center text-xs text-slate-400">
            正在加载待审核角色列表...
          </div>
        ) : filteredPending.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              当前没有待审核的角色申请
            </p>
            <p className="text-xs text-slate-400">
              新提交的普通角色、原创角色与 AI 角色都会自动进入此队列
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredPending.map((persona) => {
              const meta = getCategoryMeta(persona);
              const cfg = persona.speechStyleConfig || {};
              const aiRes = aiResults[persona._id];
              const isAiLoading = aiLoadingId === persona._id;
              const isReviewing = reviewLoadingId === persona._id;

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
                              {new Date(persona.createdAt).toLocaleString()}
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
                          onClick={() => {
                            setDirectorySearch(persona.displayName || persona.name);
                            setShowMobileDirectory(true);
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                        >
                          <Search className="w-3.5 h-3.5" />
                          <span>查重核对</span>
                        </button>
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
                      </div>
                    </div>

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

                    {/* AI 辅助审核结果卡片 */}
                    {aiRes && (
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

                    {/* 审核意见与提交按钮 */}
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
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 右侧桌面端固定名录栏：已存在角色名单（去重不计编号） */}
      <aside className="hidden xl:block xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 space-y-3 sticky top-20">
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
