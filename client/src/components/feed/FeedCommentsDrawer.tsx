// client/src/components/feed/FeedCommentsDrawer.tsx
// 万物阁动态真实评论区抽屉（接入 post_comments，支持以当前角色发表/删除/举报评论）

import React, { useState, useEffect, useCallback } from 'react';
import { X, Send, Loader2, Trash2, Flag, MessageCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { postApi, type PostComment } from '../../services/api';
import type { FeedPost } from '../../services/friendApi';
import AvatarFrame from '../common/AvatarFrame';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import { RoleIdentityBadges, type RoleCategory } from '../common/RoleBadge';
import { formatPersonaNameWithNumber } from '../../utils/personaNumber';

interface FeedCommentsDrawerProps {
  post: FeedPost | null;
  currentUserId?: string;
  currentPersona?: {
    _id: string;
    name?: string;
    displayName?: string;
    avatar?: string;
    category?: string;
    roleMode?: string;
    aiOrigin?: string | null;
    instanceNumber?: number | null;
    sameNameNumber?: number | null;
  } | null;
  onClose: () => void;
  onCommentCountChange: (postId: string, delta: number) => void;
  onReportComment: (comment: PostComment) => void;
}

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}小时前`;
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

export const FeedCommentsDrawer: React.FC<FeedCommentsDrawerProps> = ({
  post,
  currentUserId,
  currentPersona,
  onClose,
  onCommentCountChange,
  onReportComment,
}) => {
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadComments = useCallback(async (postId: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await postApi.getComments(postId);
      setComments(res.comments || []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      const errCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (msg.toLowerCase().includes('post_comments') || errCode === 'PGRST205') {
        setLoadError('评论数据表尚未执行迁移，请先在数据库执行最新迁移脚本');
      } else {
        setLoadError('加载评论失败，请稍后重试');
      }
      setComments([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const [prevPostId, setPrevPostId] = useState<string | undefined>(post?._id);
  if (post?._id !== prevPostId) {
    setPrevPostId(post?._id);
    if (post?._id) {
      setDraft('');
    }
  }

  useEffect(() => {
    if (!post?._id) return undefined;
    const targetPostId = post._id;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadComments(targetPostId);
      }
    });
    return () => {
      active = false;
    };
  }, [post?._id, loadComments]);

  useEffect(() => {
    if (!post) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [post, onClose]);

  if (!post) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      const res = await postApi.addComment(post._id, currentPersona?._id || null, trimmed);
      setComments((prev) => [...prev, res.comment]);
      setDraft('');
      onCommentCountChange(post._id, 1);
      toast.success('评论已发送');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '发送评论失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    try {
      await postApi.deleteComment(commentId);
      setComments((prev) => prev.filter((c) => c._id !== commentId));
      onCommentCountChange(post._id, -1);
      toast.success('已删除评论');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '删除评论失败');
    }
  };

  const activeName = currentPersona
    ? formatPersonaNameWithNumber(currentPersona, '旅人')
    : '旅人';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="动态评论区"
      onClick={onClose}
      className="fixed inset-0 z-[9980] bg-slate-950/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[85dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* 顶栏 */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-indigo-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              评论 · {comments.length || post.commentCount || 0}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭评论区"
            className="min-h-[40px] min-w-[40px] -mr-2 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 评论列表 */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4 min-h-[200px]">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 text-slate-400 gap-2">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span className="text-xs">加载评论中...</span>
            </div>
          ) : loadError ? (
            <div className="text-center py-10 px-4 text-xs text-amber-600 dark:text-amber-400 bg-amber-50/70 dark:bg-amber-950/20 rounded-xl border border-amber-200/70 dark:border-amber-900/50">
              {loadError}
            </div>
          ) : comments.length === 0 ? (
            <div className="text-center py-12 text-xs text-slate-400 dark:text-slate-500">
              暂无评论，来抢先留言吧
            </div>
          ) : (
            comments.map((comment) => {
              const p = comment.personaId;
              const name = p?.displayName || p?.name || '旅人';
              const isMine = Boolean(currentUserId && comment.userId === currentUserId);
              return (
                <div key={comment._id} className="flex items-start gap-3">
                  <div className="shrink-0 mt-0.5">
                    <AvatarFrame
                      avatarUrl={p?.avatar || DEFAULT_AVATAR_URL}
                      frameName={p?.avatarFrame || null}
                      size="sm"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-1.5 flex-wrap text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {name}
                        </span>
                        {p && (
                          <RoleIdentityBadges
                            category={p.category as RoleCategory | null | undefined}
                            roleMode={p.roleMode as 'normal' | 'oc' | null | undefined}
                            aiOrigin={p.aiOrigin as 'public' | 'original' | null | undefined}
                            instanceNumber={p.instanceNumber ?? undefined}
                            sameNameNumber={p.sameNameNumber ?? undefined}
                          />
                        )}
                        <span className="text-slate-400 shrink-0 tabular-nums">
                          {formatShortTime(comment.createdAt)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {isMine ? (
                          <button
                            type="button"
                            onClick={() => handleDelete(comment._id)}
                            aria-label="删除评论"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onReportComment(comment)}
                            aria-label="举报评论"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="mt-1 text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                      {comment.content}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* 底部输入栏 */}
        <form
          onSubmit={handleSubmit}
          className="px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 shrink-0"
        >
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2 truncate">
            以角色「{activeName}」身份回复
          </p>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={500}
              placeholder="写下你的评论..."
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-400"
            />
            <button
              type="submit"
              disabled={!draft.trim() || submitting}
              aria-label="发送评论"
              className="min-h-[44px] min-w-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 transition shrink-0"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default FeedCommentsDrawer;
