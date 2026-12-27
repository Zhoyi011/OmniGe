// client/src/components/common/ChangelogModal.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertCircle,
  Calendar,
  History,
  Plus,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useI18n } from '../../i18n/i18nContextShared';
import { usePermissions } from '../../hooks/usePermissions';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import SmartBackButton from './SmartBackButton';
import { DiscordCommunityLink } from './DiscordCommunityLink';
import {
  buildFallbackChangelogEntry,
  getChangelogCategoryMeta,
  sanitizePublicChangelogRow,
  stripSensitiveRepoInfo,
  type ChangelogCategory,
  type PublicChangelogEntry,
} from '../../utils/changelogPrivacy';

interface Props {
  isOpen?: boolean;
  onClose?: () => void;
  isStandalone?: boolean;
}

const CATEGORY_OPTIONS: Array<{ value: ChangelogCategory; label: string }> = [
  { value: 'feat', label: '新功能' },
  { value: 'improve', label: '优化' },
  { value: 'fix', label: '修复' },
  { value: 'perf', label: '性能' },
  { value: 'style', label: '界面' },
  { value: 'docs', label: '说明' },
  { value: 'manual', label: '公告' },
];

export const ChangelogModal: React.FC<Props> = ({
  isOpen = true,
  onClose,
  isStandalone = false,
}) => {
  const { t } = useI18n();
  const { isAdmin, isOwner } = usePermissions();

  const [entries, setEntries] = useState<PublicChangelogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualContent, setManualContent] = useState('');
  const [manualVersion, setManualVersion] = useState('');
  const [manualCategory, setManualCategory] = useState<ChangelogCategory>('manual');
  const [syncToDiscord, setSyncToDiscord] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const loadChangelog = useCallback(async (opts?: { showToast?: boolean }) => {
    if (!isSupabaseConfigured) {
      setEntries([]);
      setLoadError('当前环境尚未连接云端数据库，暂无法加载更新日志');
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const { data, error } = await supabase
        .from('changelogs')
        .select('id, type, title, content, bullets, commit_type, version, ai_polished, created_at')
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) {
        // 兼容尚未执行新迁移、仅包含基础列的旧表结构
        if (error.code === '42703') {
          const fallback = await supabase
            .from('changelogs')
            .select('id, type, title, content, commit_type, created_at')
            .order('created_at', { ascending: false })
            .limit(50);
          if (fallback.error) throw fallback.error;
          setEntries(
            (fallback.data || []).map((row) =>
              sanitizePublicChangelogRow(row as Record<string, unknown>)
            )
          );
          if (opts?.showToast) toast.success('已刷新最新更新日志');
          return;
        }
        throw error;
      }

      setEntries(
        (data || []).map((row) =>
          sanitizePublicChangelogRow(row as Record<string, unknown>)
        )
      );
      if (opts?.showToast) toast.success('已刷新最新更新日志');
    } catch (err: unknown) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message?: unknown }).message || '')
          : '';
      const friendly =
        /does not exist|42P01/i.test(msg)
          ? '云端更新日志数据表尚未初始化，请先执行数据库迁移脚本'
          : '加载更新日志失败，请检查网络后重试';
      setLoadError(friendly);
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen && !isStandalone) return;
    const timer = window.setTimeout(() => {
      void loadChangelog();
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isOpen, isStandalone, loadChangelog]);

  const handleRefresh = async () => {
    setSyncing(true);
    try {
      await loadChangelog({ showToast: true });
    } finally {
      setSyncing(false);
    }
  };

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = stripSensitiveRepoInfo(manualTitle.trim());
    const cleanContent = stripSensitiveRepoInfo(manualContent.trim());
    if (!cleanTitle || !cleanContent) {
      toast.error('请填写有效的标题和更新说明（请勿包含仓库链接）');
      return;
    }

    setSubmitting(true);
    try {
      if (syncToDiscord) {
        const { data: fnData, error: fnErr } = await supabase.functions.invoke('sync-changelog', {
          body: {
            source: 'admin',
            title: cleanTitle,
            content: cleanContent,
            category: manualCategory,
            version: manualVersion.trim() || undefined,
            skipDiscord: false,
          },
        });

        if (!fnErr && fnData?.ok && fnData?.entry) {
          const entry = sanitizePublicChangelogRow(fnData.entry as Record<string, unknown>);
          setEntries((prev) => [entry, ...prev.filter((item) => item.id !== entry.id)]);
          toast.success(
            fnData.discordSynced
              ? '已发布并同步至 Discord 官方社群'
              : '更新日志已发布（Discord 推送未配置或暂不可用）'
          );
          setManualTitle('');
          setManualContent('');
          setManualVersion('');
          setShowManualForm(false);
          return;
        }
      }

      // 降级：若 Edge Function 尚未部署或未勾选同步，直接写入脱敏记录到 changelogs
      const fallbackDraft = buildFallbackChangelogEntry(
        cleanContent.split(/\r?\n/).filter(Boolean),
        { category: manualCategory, version: manualVersion.trim() || undefined }
      );
      const { data, error } = await supabase
        .from('changelogs')
        .insert({
          type: 'notice',
          title: cleanTitle,
          content: fallbackDraft.content,
          bullets: fallbackDraft.bullets,
          commit_type: manualCategory,
          version: manualVersion.trim() || null,
          source: 'admin',
          ai_polished: false,
          author: '万物阁团队',
        })
        .select('id, type, title, content, bullets, commit_type, version, ai_polished, created_at')
        .single();
      if (error) throw error;

      const entry = sanitizePublicChangelogRow(data as Record<string, unknown>);
      setEntries((prev) => [entry, ...prev]);
      toast.success(
        syncToDiscord
          ? '更新日志已写入云端（Edge Function 暂未部署，未推送 Discord）'
          : '更新日志已发布'
      );
      setManualTitle('');
      setManualContent('');
      setManualVersion('');
      setShowManualForm(false);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '发布更新日志失败';
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  const formatDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      if (Number.isNaN(d.getTime())) return dateStr;
      return d.toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return dateStr;
    }
  };

  if (!isOpen && !isStandalone) return null;

  const contentBody = (
    <div
      className={`relative w-full max-w-3xl flex flex-col bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-800 shadow-xl overflow-hidden ${
        isStandalone
          ? 'rounded-3xl min-h-[min(78dvh,760px)] max-h-[88dvh]'
          : 'rounded-3xl max-h-[86dvh]'
      }`}
    >
      {/* 头部 */}
      <div className="px-4 sm:px-6 py-4 bg-white/95 dark:bg-slate-900/95 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {isStandalone && !onClose && (
            <SmartBackButton
              fallback="/home"
              variant="ghost"
              className="!rounded-xl"
              title="返回"
              ariaLabel="返回"
            />
          )}
          <div className="w-10 h-10 rounded-2xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200/70 dark:border-sky-800/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <History className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
              {t('changelog.title', '万物阁更新日志')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {t('changelog.subtitle', '查看功能上新、体验优化与问题修复动态')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={syncing || loading}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition flex items-center gap-1.5 text-xs font-medium disabled:opacity-50"
            title="刷新更新日志"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing || loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">刷新</span>
          </button>

          {(isAdmin || isOwner) && (
            <button
              type="button"
              onClick={() => setShowManualForm((prev) => !prev)}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white transition flex items-center gap-1.5 text-xs font-semibold shadow-sm"
              title="新增更新日志"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">新增日志</span>
            </button>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition"
              aria-label="关闭"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* 管理员手动新增面板 */}
      <AnimatePresence>
        {showManualForm && (isAdmin || isOwner) && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200/80 dark:border-slate-800 px-4 sm:px-6 py-4 overflow-hidden shrink-0"
          >
            <form onSubmit={(e) => void handleAddManual(e)} className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-sky-500" />
                  <span>发布更新说明（自动脱敏，支持 AI 润色与 Discord 同步）</span>
                </h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="简短中文标题"
                  className="sm:col-span-2 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
                />
                <input
                  type="text"
                  value={manualVersion}
                  onChange={(e) => setManualVersion(e.target.value)}
                  placeholder="版本号（可选，如 2.4.0）"
                  className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
                />
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {CATEGORY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setManualCategory(opt.value)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                      manualCategory === opt.value
                        ? 'bg-sky-500 text-white border-sky-500'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-sky-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <textarea
                value={manualContent}
                onChange={(e) => setManualContent(e.target.value)}
                placeholder="更新要点（每行一条，切勿粘贴内部仓库链接）..."
                rows={3}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500 resize-none"
              />

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncToDiscord}
                    onChange={(e) => setSyncToDiscord(e.target.checked)}
                    className="rounded border-slate-300 text-sky-500 focus:ring-sky-500"
                  />
                  <span>经云端 AI 润色并同步推送至 Discord</span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowManualForm(false)}
                    className="min-h-[36px] px-3 py-1.5 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-medium hover:bg-slate-300 dark:hover:bg-slate-700"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[36px] px-4 py-1.5 bg-sky-500 text-white rounded-xl text-xs font-semibold hover:bg-sky-600 disabled:opacity-50"
                  >
                    {submitting ? '发布中...' : '确认发布'}
                  </button>
                </div>
              </div>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 内容列表区 */}
      <div className="flex-1 p-4 sm:p-6 overflow-y-auto min-h-0 space-y-5">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 text-slate-500 dark:text-slate-400 space-y-3">
            <RefreshCw className="w-7 h-7 animate-spin text-sky-500" />
            <p className="text-xs">{t('common.loading', '正在加载更新日志...')}</p>
          </div>
        ) : loadError ? (
          <div className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-6 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-amber-500 mx-auto" />
            <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadChangelog()}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold transition inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>重新加载</span>
            </button>
          </div>
        ) : entries.length === 0 ? (
          <div className="text-center py-14 space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <History className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              {t('changelog.empty', '暂无更新日志记录')}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              新版本发布后将自动同步到这里，也可以加入官方社群第一时间查看动态
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {entries.map((entry, idx) => {
              const badge = getChangelogCategoryMeta(entry.category);
              return (
                <motion.article
                  key={entry.id || idx}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(idx * 0.03, 0.25) }}
                  className="p-4 sm:p-5 rounded-2xl bg-slate-50/80 dark:bg-slate-800/45 border border-slate-200/80 dark:border-slate-700/70 hover:border-sky-300 dark:hover:border-sky-700/70 transition space-y-3"
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${badge.badgeClass}`}
                      >
                        <span>{badge.emoji}</span>
                        <span>{badge.label}</span>
                      </span>
                      {entry.version && (
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          v{entry.version.replace(/^v/i, '')}
                        </span>
                      )}
                      {entry.aiPolished && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-sky-600 dark:text-sky-400 font-medium">
                          <Sparkles className="w-3 h-3" />
                          <span>已整理</span>
                        </span>
                      )}
                    </div>

                    <time className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <Calendar className="w-3 h-3" />
                      <span>{formatDate(entry.createdAt)}</span>
                    </time>
                  </div>

                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug">
                    {entry.title}
                  </h3>

                  {entry.bullets.length > 0 ? (
                    <ul className="space-y-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {entry.bullets.map((line, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="mt-2 w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0" />
                          <span className="min-w-0 break-words">{line}</span>
                        </li>
                      ))}
                    </ul>
                  ) : entry.content ? (
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                      {entry.content}
                    </p>
                  ) : null}
                </motion.article>
              );
            })}
          </div>
        )}

        {/* 底部官方社群卡片 */}
        <div className="pt-2">
          <DiscordCommunityLink variant="card" />
        </div>
      </div>
    </div>
  );

  if (isStandalone) {
    return (
      <div className="min-h-[100dvh] bg-gradient-to-br from-slate-50 via-sky-50/40 to-slate-100 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 flex items-center justify-center p-3 sm:p-6">
        {contentBody}
      </div>
    );
  }

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-slate-950/60 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 16 }}
          className="w-full flex justify-center"
        >
          {contentBody}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default ChangelogModal;
