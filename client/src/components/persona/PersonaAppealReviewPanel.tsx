// client/src/components/persona/PersonaAppealReviewPanel.tsx
// 管理后台角色申诉审核面板（对照原信息与申诉建议，同意时除 signature 个性签名外全部同步）

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import {
  personaManagementApi,
  type PersonaAppealRecord,
} from '../../services/personaManagementApi';
import { stripSignatureFromAppealChanges } from '../../utils/personaManagementHelpers';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';

interface PersonaAppealReviewPanelProps {
  isSuperAdminOrOwner: boolean;
  onPendingCountChange?: (count: number) => void;
}

type AppealFilter = 'pending' | 'approved' | 'rejected' | 'all';

const FIELD_LABELS: Record<string, string> = {
  name: '基准名',
  display_name: '展示昵称',
  displayName: '展示昵称',
  category: '角色类别',
  ai_origin: 'AI 来源',
  aiOrigin: 'AI 来源',
  title: '头衔',
  avatar_url: '头像地址',
  avatar: '头像地址',
  description: '背景设定',
  bio: '个人简介（bio）',
  tags: '标签',
  is_public: '广场可见',
  isPublic: '广场可见',
  speech_style_config: '说话风格',
  speechStyleConfig: '说话风格',
};

const CATEGORY_TEXT: Record<string, string> = {
  public: '公开角色（编号制）',
  original: '原创角色（OC）',
  ai: 'AI 共演角色',
};

function formatFieldValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '（空）';
  if (key === 'category' && typeof value === 'string') return CATEGORY_TEXT[value] || value;
  if (key === 'ai_origin' || key === 'aiOrigin') {
    if (value === 'public') return '公开衍生 AI';
    if (value === 'original') return '原创衍生 AI';
    return '无';
  }
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (Array.isArray(value)) return value.map(String).join('、') || '（空）';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function getOriginalSnapshotValue(
  appeal: PersonaAppealRecord,
  key: string
): unknown {
  const snap = appeal.personaSnapshot;
  const curr = appeal.currentPersona;
  switch (key) {
    case 'name':
      return curr?.name ?? snap.name;
    case 'display_name':
    case 'displayName':
      return curr?.displayName ?? snap.display_name;
    case 'category':
      return curr?.category ?? snap.category;
    case 'ai_origin':
    case 'aiOrigin':
      return curr?.aiOrigin ?? snap.ai_origin;
    case 'title':
      return curr?.title ?? snap.title;
    case 'avatar_url':
    case 'avatar':
      return curr?.avatar ?? snap.avatar_url;
    case 'description':
      return curr?.description ?? snap.description;
    case 'bio':
      return curr?.bio ?? snap.bio;
    case 'tags':
      return curr?.tags ?? snap.tags;
    case 'is_public':
    case 'isPublic':
      return curr?.isPublic ?? snap.is_public;
    case 'speech_style_config':
    case 'speechStyleConfig':
      return curr?.speechStyleConfig ?? snap.speech_style_config;
    default:
      return undefined;
  }
}

export const PersonaAppealReviewPanel: React.FC<PersonaAppealReviewPanelProps> = ({
  isSuperAdminOrOwner,
  onPendingCountChange,
}) => {
  const [filter, setFilter] = useState<AppealFilter>('pending');
  const [appeals, setAppeals] = useState<PersonaAppealRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);

  const loadAppeals = useCallback(
    async (targetFilter: AppealFilter) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const list = await personaManagementApi.getPersonaAppeals(targetFilter);
        setAppeals(list);
        if (targetFilter === 'pending') {
          onPendingCountChange?.(list.length);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '加载角色申诉列表失败';
        setErrorMsg(msg);
      } finally {
        setLoading(false);
      }
    },
    [onPendingCountChange]
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadAppeals(filter);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [filter, loadAppeals]);

  const handleReview = async (appealId: string, decision: 'approved' | 'rejected') => {
    if (!isSuperAdminOrOwner || processingId) return;
    setProcessingId(appealId);
    try {
      const note = notes[appealId] || '';
      await personaManagementApi.reviewPersonaAppeal(appealId, decision, note);
      toast.success(
        decision === 'approved'
          ? '已同意申诉并同步角色资料（已严格保留原个性签名）'
          : '已驳回该申诉并通知提交人'
      );
      await loadAppeals(filter);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '审核角色申诉失败');
    } finally {
      setProcessingId(null);
    }
  };

  if (!isSuperAdminOrOwner) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900/50 rounded-2xl p-8 text-center space-y-2">
        <Lock className="w-8 h-8 mx-auto text-amber-500" />
        <h3 className="text-base font-bold text-slate-800 dark:text-white">
          仅超级管理员与站长可审核角色申诉
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          为保护角色资料与编号一致性，普通管理员无法查看全部申诉或执行同意同步。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 筛选栏 */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'pending', label: '待审核' },
              { id: 'approved', label: '已同意' },
              { id: 'rejected', label: '已驳回' },
              { id: 'all', label: '全部记录' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                filter === item.id
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void loadAppeals(filter)}
          disabled={loading}
          className="min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>刷新</span>
        </button>
      </div>

      {errorMsg && (
        <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-2xl p-4 text-xs text-rose-700 dark:text-rose-300">
          {errorMsg}
          {errorMsg.includes('persona_appeals') && (
            <div className="mt-1 opacity-85">
              提示：请先在 Supabase 执行迁移脚本 20261233_persona_management_and_appeals.sql。
            </div>
          )}
        </div>
      )}

      {loading && appeals.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" />
          正在加载角色申诉...
        </div>
      ) : appeals.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-400">
          当前筛选下暂无角色申诉记录
        </div>
      ) : (
        <div className="space-y-4">
          {appeals.map((appeal) => {
            const safeProposed = stripSignatureFromAppealChanges(appeal.proposedChanges);
            const changedEntries = Object.entries(safeProposed).filter(
              ([key]) => key in FIELD_LABELS
            );
            const displayAvatar =
              appeal.currentPersona?.avatar ||
              appeal.personaSnapshot.avatar_url ||
              DEFAULT_AVATAR_URL;
            const roleLabel =
              appeal.currentPersona?.displayName ||
              appeal.personaSnapshot.display_name ||
              appeal.currentPersona?.name ||
              appeal.personaSnapshot.name ||
              '已删除角色';
            const protectedSignature =
              appeal.currentPersona?.signature ?? appeal.personaSnapshot.signature ?? '';
            const personaDeleted = !appeal.personaId || !appeal.currentPersona;
            const isPending = appeal.status === 'pending';
            const busy = processingId === appeal.id;

            return (
              <div
                key={appeal.id}
                className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4"
              >
                {/* 头部信息 */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={displayAvatar}
                      alt={roleLabel}
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = DEFAULT_AVATAR_URL;
                      }}
                      className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 dark:text-white truncate">
                          {roleLabel}
                        </span>
                        {appeal.personaSnapshot.instance_number ? (
                          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            #{appeal.personaSnapshot.instance_number}
                          </span>
                        ) : null}
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            appeal.status === 'pending'
                              ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200'
                              : appeal.status === 'approved'
                              ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-200'
                              : 'bg-rose-100 dark:bg-rose-900/40 text-rose-700 dark:text-rose-200'
                          }`}
                        >
                          {appeal.status === 'pending'
                            ? '待审核'
                            : appeal.status === 'approved'
                            ? '已同意并同步'
                            : '已驳回'}
                        </span>
                        {personaDeleted && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                            原角色已删除
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-2">
                        <span>提交于 {new Date(appeal.createdAt).toLocaleString()}</span>
                        {appeal.personaId && !personaDeleted && (
                          <Link
                            to={`/persona/${appeal.personaId}`}
                            className="inline-flex items-center gap-0.5 text-sky-600 dark:text-sky-400 hover:underline font-medium"
                          >
                            <span>查看角色主页</span>
                            <ExternalLink className="w-3 h-3" />
                          </Link>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 申诉原因 */}
                <div className="p-3.5 rounded-xl bg-sky-50/70 dark:bg-sky-950/25 border border-sky-100 dark:border-sky-900/40 text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                  <div className="text-xs font-bold text-sky-700 dark:text-sky-300 mb-1">
                    用户申诉原因 / 错误说明
                  </div>
                  <div className="whitespace-pre-wrap break-words">{appeal.reason}</div>
                </div>

                {/* 受保护原个性签名 */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-800/50 text-xs">
                  <span className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>原个性签名（signature · 审核同意时严格保留）</span>
                  </span>
                  <span className="text-amber-800 dark:text-amber-100 break-all">
                    {protectedSignature ? `“ ${protectedSignature} ”` : '（空）'}
                  </span>
                </div>

                {/* 字段对照表 */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    建议修改对照（共 {changedEntries.length} 项）
                  </div>
                  {changedEntries.length === 0 ? (
                    <div className="text-xs text-slate-400 bg-slate-50 dark:bg-slate-800/60 rounded-xl px-3.5 py-2.5">
                      提交人未附带具体字段修改项（仅提交说明）。
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2">
                      {changedEntries.map(([key, nextVal]) => {
                        const prevVal = getOriginalSnapshotValue(appeal, key);
                        return (
                          <div
                            key={key}
                            className="grid grid-cols-1 md:grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="text-slate-400 mb-0.5">
                                原{FIELD_LABELS[key]}
                              </div>
                              <div className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words">
                                {formatFieldValue(key, prevVal)}
                              </div>
                            </div>
                            <div className="min-w-0 md:border-l md:border-slate-200 md:dark:border-slate-700 md:pl-3">
                              <div className="text-sky-600 dark:text-sky-400 font-semibold mb-0.5">
                                建议{FIELD_LABELS[key]}
                              </div>
                              <div className="text-slate-900 dark:text-white font-medium whitespace-pre-wrap break-words">
                                {formatFieldValue(key, nextVal)}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 审核操作区或审核结果 */}
                {isPending ? (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
                    <input
                      type="text"
                      value={notes[appeal.id] || ''}
                      onChange={(e) =>
                        setNotes((prev) => ({ ...prev, [appeal.id]: e.target.value }))
                      }
                      maxLength={300}
                      placeholder="填写审核备注（将随站内邮箱通知发送给提交人/角色拥有者，可选）"
                      className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-xs text-slate-900 dark:text-white"
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReview(appeal.id, 'rejected')}
                        className="min-h-[40px] px-4 py-2 rounded-xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs font-semibold hover:bg-rose-100 dark:hover:bg-rose-900/40 transition inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        <span>驳回</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy || personaDeleted}
                        onClick={() => void handleReview(appeal.id, 'approved')}
                        data-testid={`approve-appeal-btn-${appeal.id}`}
                        className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>同意并同步（保留原个性签名）</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      审核时间：
                      {appeal.reviewedAt ? new Date(appeal.reviewedAt).toLocaleString() : '—'}
                    </span>
                    {appeal.reviewNote && <span>审核备注：{appeal.reviewNote}</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default PersonaAppealReviewPanel;
