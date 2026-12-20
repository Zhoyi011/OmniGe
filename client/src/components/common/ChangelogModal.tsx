import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Sparkles, GitCommit, Calendar, User, RefreshCw, Layers, ExternalLink, Plus } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { usePermissions } from '../../hooks/usePermissions';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import SmartBackButton from './SmartBackButton';
import toast from 'react-hot-toast';

interface CommitEntry {
  _id?: string;
  type: 'auto' | 'manual' | 'discord';
  sha?: string;
  title?: string;
  content?: string;
  message?: string;
  formattedMessage?: string;
  date: string;
  author: string;
  url?: string;
  commitType?: string;
}

interface Props {
  isOpen?: boolean;
  onClose?: () => void;
  isStandalone?: boolean;
}

export const ChangelogModal: React.FC<Props> = ({
  isOpen = true,
  onClose,
  isStandalone = false,
}) => {
  const { t } = useI18n();
  const { isAdmin, isOwner } = usePermissions();

  const [entries, setEntries] = useState<CommitEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualContent, setManualContent] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadChangelog = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setEntries([]);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('changelogs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;

      setEntries(
        (data || []).map((row: any) => ({
          _id: String(row.id),
          type: row.type === 'commit' ? 'auto' : 'manual',
          sha: row.sha || undefined,
          title: String(row.title || '系统更新'),
          content: String(row.content || ''),
          date: String(row.created_at),
          author: String(row.author || 'OmniGe Team'),
          url: row.url || undefined,
          commitType: String(row.commit_type || 'feat'),
        }))
      );
    } catch (err: any) {
      console.error('加载更新日志失败:', err);
      toast.error(err?.message || '加载更新日志失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen || isStandalone) {
      void loadChangelog();
    }
  }, [isOpen, isStandalone, loadChangelog]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      await loadChangelog();
      toast.success('已同步最新云端更新日志');
    } finally {
      setSyncing(false);
    }
  };

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim() || !manualContent.trim()) {
      toast.error('请填写完整标题和内容');
      return;
    }

    setSubmitting(true);
    try {
      const { data, error } = await supabase
        .from('changelogs')
        .insert({
          type: 'notice',
          title: manualTitle.trim(),
          content: manualContent.trim(),
          author: '管理员',
          commit_type: 'manual',
        })
        .select('*')
        .single();
      if (error) throw error;

      const newEntry: CommitEntry = {
        _id: String(data.id),
        type: 'manual',
        title: String(data.title),
        content: String(data.content),
        date: String(data.created_at),
        author: String(data.author || '管理员'),
        commitType: 'manual',
      };
      setEntries((prev) => [newEntry, ...prev]);
      toast.success('更新公告发布成功');
      setManualTitle('');
      setManualContent('');
      setShowManualForm(false);
    } catch (err: any) {
      toast.error(err?.message || '发布更新公告失败');
    } finally {
      setSubmitting(false);
    }
  };

  const getBadgeStyle = (commitType?: string) => {
    switch (commitType) {
      case 'feat':
        return { icon: '✨', label: '新功能', bg: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' };
      case 'fix':
        return { icon: '🐛', label: '修复', bg: 'bg-rose-500/20 text-rose-300 border-rose-500/30' };
      case 'docs':
        return { icon: '📝', label: '文档', bg: 'bg-blue-500/20 text-blue-300 border-blue-500/30' };
      case 'style':
        return { icon: '🎨', label: '界面样式', bg: 'bg-purple-500/20 text-purple-300 border-purple-500/30' };
      case 'refactor':
        return { icon: '♻️', label: '重构', bg: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30' };
      case 'perf':
        return { icon: '⚡', label: '性能优化', bg: 'bg-amber-500/20 text-amber-300 border-amber-500/30' };
      case 'manual':
        return { icon: '📢', label: '系统公告', bg: 'bg-pink-500/20 text-pink-300 border-pink-500/30' };
      default:
        return { icon: '💬', label: '更新节点', bg: 'bg-slate-700/40 text-slate-300 border-slate-600/40' };
    }
  };

  const formatDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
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
    <div className="relative w-full max-w-3xl max-h-[85dvh] flex flex-col rounded-3xl bg-slate-900/90 text-slate-100 border border-slate-800/80 backdrop-blur-xl shadow-2xl overflow-hidden">
      <div className="px-4 sm:px-6 py-4 bg-slate-900/95 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {isStandalone && !onClose && (
            <SmartBackButton
              variant="dark"
              className="!rounded-xl"
              title="返回"
              ariaLabel="返回"
            />
          )}
          <div className="p-2.5 rounded-2xl bg-purple-500/10 border border-purple-500/20 text-purple-400 shrink-0">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              {t('changelog.title', '万物阁更新日志')}
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 font-mono">
                Cloud Live
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              {t('changelog.subtitle', '实时同步版本迭代动态、功能演进与系统公告记录')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {(isAdmin || isOwner) && (
            <>
              <button
                onClick={handleSync}
                disabled={syncing}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition flex items-center gap-1.5 text-xs"
                title="刷新云端日志"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">刷新</span>
              </button>
              <button
                onClick={() => setShowManualForm(!showManualForm)}
                className="p-2 rounded-xl bg-purple-600/30 hover:bg-purple-600/50 text-purple-300 border border-purple-500/40 transition flex items-center gap-1.5 text-xs"
                title="发布更新公告"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">添加</span>
              </button>
            </>
          )}

          {onClose && (
            <button
              onClick={onClose}
              className="p-2 rounded-full hover:bg-white/10 text-slate-400 hover:text-white transition"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      <AnimatePresence>
        {showManualForm && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="bg-slate-950/80 border-b border-slate-800/80 px-6 py-4 overflow-hidden shrink-0"
          >
            <form onSubmit={handleAddManual} className="space-y-3">
              <h4 className="text-xs font-bold text-purple-300 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" />
                发布系统更新 / 重要公告
              </h4>
              <input
                type="text"
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="更新标题（例如：Feat: 升级角色模型交互机制）"
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-purple-500"
              />
              <textarea
                value={manualContent}
                onChange={(e) => setManualContent(e.target.value)}
                placeholder="更新详细说明..."
                rows={3}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-purple-500 resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualForm(false)}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-xl text-xs hover:bg-slate-700"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-1.5 bg-purple-600 text-white rounded-xl text-xs font-medium hover:bg-purple-500 disabled:opacity-50"
                >
                  {submitting ? '发布中...' : '发布公告'}
                </button>
              </div>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex-1 p-6 overflow-y-auto min-h-0 space-y-6">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 text-slate-500 space-y-3">
            <RefreshCw className="w-8 h-8 animate-spin text-purple-400" />
            <p className="text-xs">{t('common.loading', '正在调取更新节点...')}</p>
          </div>
        ) : entries.length === 0 ? (
          <div className="text-center py-16 text-slate-500 space-y-2">
            <div className="text-4xl">📜</div>
            <p className="text-sm font-medium">{t('changelog.empty', '暂无更新日志记录')}</p>
            <p className="text-xs text-slate-600">研发更新节点将持续同步至云端</p>
          </div>
        ) : (
          <div className="relative border-l-2 border-purple-500/30 ml-4 pl-6 space-y-6">
            {entries.map((entry, idx) => {
              const badge = getBadgeStyle(entry.commitType);
              const titleText = entry.title || entry.formattedMessage || entry.message || '系统更新';
              const detailContent = entry.content || (entry.message && entry.message !== titleText ? entry.message : '');

              return (
                <motion.div
                  key={entry._id || entry.sha || idx}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: Math.min(idx * 0.03, 0.3) }}
                  className="relative group"
                >
                  <div className="absolute -left-[31px] top-1.5 w-4 h-4 rounded-full bg-slate-900 border-2 border-purple-500 group-hover:scale-125 group-hover:border-pink-400 transition-all shadow-lg shadow-purple-950/80" />

                  <div className="p-4 rounded-2xl bg-slate-800/50 border border-slate-700/60 hover:border-purple-500/40 hover:bg-slate-800/80 transition-all duration-200 shadow-md">
                    <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-medium flex items-center gap-1 ${badge.bg}`}>
                          <span>{badge.icon}</span>
                          <span>{badge.label}</span>
                        </span>

                        {entry.sha && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-900/80 text-slate-400 border border-slate-800 flex items-center gap-1">
                            <GitCommit className="w-3 h-3 text-purple-400" />
                            {entry.sha.slice(0, 7)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 text-[11px] text-slate-400">
                        <span className="flex items-center gap-1">
                          <User className="w-3 h-3 text-slate-500" />
                          {entry.author || 'OmniGe Team'}
                        </span>
                        <span className="flex items-center gap-1 text-slate-500">
                          <Calendar className="w-3 h-3" />
                          {formatDate(entry.date)}
                        </span>
                      </div>
                    </div>

                    <h4 className="text-sm font-semibold text-slate-100 leading-snug">
                      {titleText}
                    </h4>

                    {detailContent && (
                      <p className="text-xs text-slate-400 mt-2 whitespace-pre-wrap leading-relaxed bg-slate-900/40 p-2.5 rounded-xl border border-slate-800/60">
                        {detailContent}
                      </p>
                    )}

                    {entry.url && (
                      <a
                        href={entry.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-cyan-400 hover:underline mt-2.5"
                      >
                        <span>查看详情</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  if (isStandalone) {
    return (
      <div className="min-h-[100dvh] bg-slate-950 flex items-center justify-center p-4 md:p-8">
        {contentBody}
      </div>
    );
  }

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-black/80 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          className="w-full flex justify-center"
        >
          {contentBody}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default ChangelogModal;
