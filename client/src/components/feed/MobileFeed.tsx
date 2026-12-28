// client/src/components/feed/MobileFeed.tsx
// 万物阁动态模块（重构版）：全部广场 / 好友 / 热门标签 三视图 + 快照秒开 + 真实评论 + 举报 + 站内灯箱 + 9图直传与分级审核

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Globe,
  Users,
  Hash,
  Plus,
  RefreshCw,
  X,
  TrendingUp,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { useNavigate, useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';
import { friendApi, type FeedPost } from '../../services/friendApi';
import { personaApi, postApi, type Persona, type PostComment } from '../../services/api';
import { useAppData } from '../../contexts/appDataContextShared';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { normalizeModeratedImages } from '../../services/moderationService';
import SmartBackButton from '../common/SmartBackButton';
import ImageLightbox, { type LightboxImage } from '../common/ImageLightbox';
import { ReportModal } from '../common/ReportModal';
import FeedPostCard from './FeedPostCard';
import FeedCommentsDrawer from './FeedCommentsDrawer';
import FeedComposerModal from './FeedComposerModal';
import FeedSidebar from './FeedSidebar';
import { FeedListSkeleton } from '../common/ListSkeletonBlocks';
import { createListContentSwapMotion } from '../../utils/skeletonLayout';
import {
  readFeedSnapshot,
  writeFeedSnapshot,
  readPopularTagsSnapshot,
  writePopularTagsSnapshot,
  normalizeToFeedPost,
  type CachedPopularTag,
} from './feedSnapshot';

type FeedTab = 'square' | 'friends' | 'tags';

export const MobileFeed: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    userInfo,
    currentPersona,
    switchPersona,
    personas: personasList = [],
  } = useAppData();

  const currentUserId = userInfo?._id || undefined;
  const currentPersonaId = currentPersona?._id;
  const myPersonaIdSet = useMemo(() => {
    const s = new Set<string>();
    for (const p of personasList) {
      if (p?._id) s.add(String(p._id));
    }
    if (currentPersonaId) s.add(String(currentPersonaId));
    return s;
  }, [personasList, currentPersonaId]);

  // 三视图 Tab 与标签状态
  const [activeTab, setActiveTab] = useState<FeedTab>('square');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [popularTags, setPopularTags] = useState<CachedPopularTag[]>(() =>
    readPopularTagsSnapshot()
  );

  // 动态列表与快照秒开
  const scopeKey =
    activeTab === 'tags' && selectedTag ? `tag:${selectedTag}` : activeTab;
  const [posts, setPosts] = useState<FeedPost[]>(() => readFeedSnapshot('square') || []);
  const [loading, setLoading] = useState<boolean>(() => !readFeedSnapshot('square'));
  const [refreshing, setRefreshing] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  // 弹层状态
  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [commentTarget, setCommentTarget] = useState<FeedPost | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    isOpen: boolean;
    images: LightboxImage[];
    initialIndex: number;
  }>({ isOpen: false, images: [], initialIndex: 0 });
  const [reportTarget, setReportTarget] = useState<{
    targetType: 'post' | 'comment';
    targetId: string;
    targetName: string;
  } | null>(null);

  // 接收外部页面带入的 #tag 跳转
  const stateTag = (location.state as { tag?: string } | null)?.tag;
  const [prevStateTag, setPrevStateTag] = useState<string | undefined>(stateTag);
  if (stateTag !== prevStateTag) {
    setPrevStateTag(stateTag);
    if (stateTag) {
      setActiveTab('tags');
      setSelectedTag(stateTag);
    }
  }

  useEffect(() => {
    if (stateTag) {
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [stateTag, location.pathname, navigate]);

  // 拉取热门标签
  const fetchPopularTags = useCallback(async () => {
    try {
      const res = await postApi.getPopularTags();
      if (res.success && Array.isArray(res.tags)) {
        setPopularTags(res.tags);
        writePopularTagsSnapshot(res.tags);
      }
    } catch {
      // 保持缓存内容，不打扰用户
    }
  }, []);

  // 按当前视图加载动态（先用本地快照秒渲染，再后台静默刷新）
  const fetchFeed = useCallback(
    async (tab: FeedTab, tag: string | null, options?: { showSpinner?: boolean; manual?: boolean }) => {
      const key = tab === 'tags' && tag ? `tag:${tag}` : tab;
      if (options?.manual) {
        setRefreshing(true);
      } else if (options?.showSpinner) {
        const cached = readFeedSnapshot(key);
        if (cached) {
          setPosts(cached);
          setLoading(false);
        } else {
          setLoading(true);
        }
      }

      try {
        let nextPosts: FeedPost[] = [];
        if (tab === 'square') {
          const res = await postApi.getSquarePosts(40, 0);
          nextPosts = (res.posts || []).map(normalizeToFeedPost);
        } else if (tab === 'friends') {
          const res = await friendApi.getFriendFeed(40, { onlyFriends: true });
          nextPosts = res.data || [];
        } else if (tab === 'tags') {
          if (tag) {
            const res = await postApi.getPostsByTag(tag, 1, 40);
            nextPosts = (res.posts || []).map(normalizeToFeedPost);
          } else {
            const res = await postApi.getSquarePosts(40, 0);
            nextPosts = (res.posts || []).map(normalizeToFeedPost);
          }
        }
        setPosts(nextPosts);
        writeFeedSnapshot(key, nextPosts);
      } catch (err) {
        console.error('[MobileFeed] fetch error:', err);
        if (options?.manual) {
          toast.error('刷新动态失败，请稍后重试');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  // 初始化与视图切换
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void fetchFeed(activeTab, selectedTag, { showSpinner: true });
      }
    });
    return () => {
      active = false;
    };
  }, [activeTab, selectedTag, fetchFeed]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void fetchPopularTags();
      }
    });
    return () => {
      active = false;
    };
  }, [fetchPopularTags]);

  // Realtime 监听帖子审核状态变更（如后端从 pending -> warning/blocked）
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const channel = supabase
      .channel('feed_posts_moderation_sync')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'posts' },
        (payload) => {
          const row = payload.new as Record<string, unknown> | undefined;
          if (!row?.id) return;
          const id = String(row.id);
          if (row.is_deleted) {
            setPosts((prev) => prev.filter((p) => p._id !== id));
            return;
          }
          const rawStatus = String(row.moderation_status || 'safe');
          const status =
            rawStatus === 'pending' ||
            rawStatus === 'warning' ||
            rawStatus === 'blocked' ||
            rawStatus === 'safe'
              ? rawStatus
              : 'safe';
          const images = Array.isArray(row.images) ? row.images : [];
          const imageItems = normalizeModeratedImages(images, row.image_items, status);
          setPosts((prev) =>
            prev.map((p) =>
              p._id === id
                ? {
                    ...p,
                    images,
                    imageItems,
                    moderationStatus: status,
                    commentCount:
                      row.comments_count != null ? Number(row.comments_count) : p.commentCount,
                    likeCount:
                      row.likes_count != null ? Number(row.likes_count) : p.likeCount,
                  }
                : p
            )
          );
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, []);

  const handleSelectTag = (tag: string) => {
    if (activeTab === 'tags' && selectedTag === tag) {
      setSelectedTag(null);
      return;
    }
    setActiveTab('tags');
    setSelectedTag(tag);
  };

  const handleLike = async (postId: string, currentlyLiked: boolean) => {
    const target = posts.find((p) => p._id === postId);
    if (!target) return;

    // 乐观更新
    setPosts((prev) =>
      prev.map((p) =>
        p._id === postId
          ? {
              ...p,
              isLiked: !currentlyLiked,
              likeCount: Math.max(0, (p.likeCount || 0) + (currentlyLiked ? -1 : 1)),
            }
          : p
      )
    );

    try {
      const res = await personaApi.likePost(target.personaId?._id || '', postId);
      setPosts((prev) => {
        const next = prev.map((p) =>
          p._id === postId
            ? { ...p, isLiked: res.isLiked, likeCount: res.likeCount }
            : p
        );
        writeFeedSnapshot(scopeKey, next);
        return next;
      });
    } catch (err: unknown) {
      // 回滚
      setPosts((prev) =>
        prev.map((p) =>
          p._id === postId
            ? { ...p, isLiked: currentlyLiked, likeCount: target.likeCount }
            : p
        )
      );
      toast.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const handleDeletePost = async (postId: string) => {
    try {
      await postApi.deletePost(postId);
      setPosts((prev) => {
        const next = prev.filter((p) => p._id !== postId);
        writeFeedSnapshot(scopeKey, next);
        return next;
      });
      toast.success('动态已删除');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '删除动态失败');
    }
  };

  const handleSwitchPersona = async (persona: Persona) => {
    if (!persona?._id || persona._id === currentPersona?._id) return;
    setSwitchingId(persona._id);
    try {
      const ok = await switchPersona(persona);
      if (ok) {
        toast.success(`已切换为「${persona.displayName || persona.name}」`);
      } else {
        toast.error('切换角色失败');
      }
    } catch {
      toast.error('切换角色出错');
    } finally {
      setSwitchingId(null);
    }
  };

  const handlePublished = (created: FeedPost) => {
    setPosts((prev) => {
      const next = [created, ...prev.filter((p) => p._id !== created._id)];
      writeFeedSnapshot(scopeKey, next);
      return next;
    });
    void fetchPopularTags();
  };

  const handleModerationUpdated = (postId: string, updated: Partial<FeedPost>) => {
    setPosts((prev) => {
      const next = prev.map((p) => (p._id === postId ? { ...p, ...updated } : p));
      writeFeedSnapshot(scopeKey, next);
      return next;
    });
  };

  const handleCommentCountChange = (postId: string, delta: number) => {
    setPosts((prev) => {
      const next = prev.map((p) =>
        p._id === postId
          ? { ...p, commentCount: Math.max(0, (p.commentCount || 0) + delta) }
          : p
      );
      writeFeedSnapshot(scopeKey, next);
      return next;
    });
  };

  const tabs: Array<{ id: FeedTab; label: string; icon: React.ReactNode }> = [
    { id: 'square', label: '全部广场', icon: <Globe className="w-4 h-4" /> },
    { id: 'friends', label: '好友', icon: <Users className="w-4 h-4" /> },
    { id: 'tags', label: '热门标签', icon: <Hash className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-24 sm:pb-12">
      {/* 紧凑单层吸顶顶栏（移动端严格控制高度占比） */}
      <header className="sticky top-0 z-40 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-3 sm:px-6">
          <div className="h-14 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <SmartBackButton fallback="/chat" />
              <h1 className="text-base sm:text-lg font-bold tracking-tight truncate">
                万物阁动态
              </h1>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => fetchFeed(activeTab, selectedTag, { manual: true })}
                disabled={refreshing}
                aria-label="刷新动态"
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setIsComposerOpen(true)}
                className="min-h-[40px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center gap-1.5 shadow-sm transition active:scale-95 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>发布</span>
              </button>
            </div>
          </div>

          {/* 三视图切换 Tab */}
          <nav aria-label="动态视图切换" className="flex items-center gap-1 -mb-px overflow-x-auto">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id !== 'tags') setSelectedTag(null);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`relative min-h-[44px] px-3.5 inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap transition shrink-0 ${
                    active
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {active && (
                    <span className="absolute left-3 right-3 bottom-0 h-0.5 bg-indigo-600 dark:bg-indigo-400 rounded-full" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* 主体：移动端单列 / 桌面端 2 列（max-w-6xl） */}
      <main className="max-w-6xl mx-auto sm:px-6 pt-3 sm:pt-6 flex items-start gap-6">
        <div className="flex-1 min-w-0">
          {/* 热门标签条（在“热门标签”视图或已选中标签时显示） */}
          {(activeTab === 'tags' || selectedTag) && (
            <section className="mb-3 sm:mb-4 px-3 sm:px-0">
              <div className="sm:rounded-2xl bg-white dark:bg-slate-900 border-y sm:border border-slate-200/80 dark:border-slate-800 p-3.5">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5 text-indigo-500" />
                    {selectedTag ? `当前筛选：#${selectedTag}` : '点击标签筛选动态'}
                  </span>
                  {selectedTag && (
                    <button
                      type="button"
                      onClick={() => setSelectedTag(null)}
                      className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 inline-flex items-center gap-1"
                    >
                      <X className="w-3.5 h-3.5" />
                      清除
                    </button>
                  )}
                </div>
                {popularTags.length === 0 ? (
                  <p className="text-xs text-slate-400">暂无热门标签</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {popularTags.map((tag) => {
                      const isActive = selectedTag === tag.name;
                      return (
                        <button
                          key={tag.name}
                          type="button"
                          onClick={() => handleSelectTag(tag.name)}
                          className={`min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1 border transition ${
                            isActive
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:border-indigo-300'
                          }`}
                        >
                          <span>#{tag.name}</span>
                          <span className="text-[11px] opacity-60 tabular-nums">{tag.count}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* 动态列表 */}
          <AnimatePresence mode="wait" initial={false}>
            {loading && posts.length === 0 ? (
              <motion.div
                key="feed-skeleton"
                {...createListContentSwapMotion().skeleton}
                role="status"
                aria-label="正在同步动态"
              >
                <span className="sr-only">正在同步动态...</span>
                <FeedListSkeleton />
              </motion.div>
            ) : posts.length === 0 ? (
              <motion.div
                key="feed-empty"
                {...createListContentSwapMotion().content}
                className="mx-3 sm:mx-0 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 py-16 px-6 text-center"
              >
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {activeTab === 'friends'
                    ? '暂无好友动态'
                    : selectedTag
                    ? `标签 #${selectedTag} 下还没有动态`
                    : '广场暂时还没有动态'}
                </p>
                <p className="mt-1.5 text-xs text-slate-400 dark:text-slate-500">
                  {activeTab === 'friends'
                    ? '添加角色好友或前往“全部广场”发现更多内容'
                    : '点击右上角“发布”，分享角色的第一个故事'}
                </p>
                <div className="mt-5 flex items-center justify-center gap-2.5">
                  {activeTab === 'friends' && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('square')}
                      className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                    >
                      逛逛广场
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsComposerOpen(true)}
                    className="min-h-[42px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition"
                  >
                    发布动态
                  </button>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key={`feed-list-${activeTab}-${selectedTag || 'all'}`}
                {...createListContentSwapMotion().content}
                className="space-y-0 sm:space-y-4"
              >
                {posts.map((post) => {
                  const isOwn = Boolean(
                    (currentUserId && post.userId && post.userId === currentUserId) ||
                      (post.personaId?._id && myPersonaIdSet.has(post.personaId._id))
                  );
                  return (
                    <FeedPostCard
                      key={post._id}
                      post={post}
                      isOwnPost={isOwn}
                      onLike={handleLike}
                      onOpenComments={(p) => setCommentTarget(p)}
                      onSelectTag={handleSelectTag}
                      onOpenLightbox={(images, initialIndex) =>
                        setLightboxState({ isOpen: true, images, initialIndex })
                      }
                      onReport={(p) =>
                        setReportTarget({
                          targetType: 'post',
                          targetId: p._id,
                          targetName: `${p.personaId?.displayName || p.personaId?.name || '旅人'}的动态`,
                        })
                      }
                      onDelete={handleDeletePost}
                      onOpenPersona={(pid) => navigate(`/persona/${pid}`)}
                    />
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 桌面端右侧边栏 */}
        <FeedSidebar
          popularTags={popularTags}
          selectedTag={selectedTag}
          onSelectTag={handleSelectTag}
          personas={personasList}
          currentPersonaId={currentPersona?._id}
          switchingId={switchingId}
          onSwitchPersona={handleSwitchPersona}
        />
      </main>

      {/* 发布动态弹窗（最多 9 图直传 Cloudinary + 触发审核） */}
      <FeedComposerModal
        isOpen={isComposerOpen}
        personas={personasList}
        defaultPersonaId={currentPersona?._id}
        onClose={() => setIsComposerOpen(false)}
        onPublished={handlePublished}
        onModerationUpdated={handleModerationUpdated}
      />

      {/* 真实评论区抽屉 */}
      <FeedCommentsDrawer
        post={commentTarget}
        currentUserId={currentUserId}
        currentPersona={currentPersona}
        onClose={() => setCommentTarget(null)}
        onCommentCountChange={handleCommentCountChange}
        onReportComment={(comment: PostComment) =>
          setReportTarget({
            targetType: 'comment',
            targetId: comment._id,
            targetName: `${comment.personaId?.displayName || comment.personaId?.name || '旅人'}的评论`,
          })
        }
      />

      {/* 站内多图大图预览 */}
      <ImageLightbox
        images={lightboxState.images}
        initialIndex={lightboxState.initialIndex}
        isOpen={lightboxState.isOpen}
        onClose={() => setLightboxState((prev) => ({ ...prev, isOpen: false }))}
      />

      {/* 举报弹窗 */}
      <ReportModal
        isOpen={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        targetType={reportTarget?.targetType || 'post'}
        targetId={reportTarget?.targetId || ''}
        targetName={reportTarget?.targetName || ''}
      />
    </div>
  );
};

export default MobileFeed;
