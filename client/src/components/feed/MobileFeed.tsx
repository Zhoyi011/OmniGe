// client/src/components/feed/MobileFeed.tsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { openLink } from '../../utils/openLink';
import { 
  Heart, 
  MessageCircle, 
  MoreVertical, 
  UserPlus, 
  Bell, 
  ArrowLeft, 
  Hash, 
  X, 
  Plus, 
  Image as ImageIcon, 
  Send, 
  Sparkles,
  TrendingUp,
  Globe
} from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { friendApi, type FeedPost } from '../../services/friendApi';
import { personaApi, postApi } from '../../services/api';
import { useAppData } from '../../contexts/AppDataContext';
import AvatarFrame from '../common/AvatarFrame';
import toast from 'react-hot-toast';

export const MobileFeed: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { currentPersona, switchPersona, personas: personasList } = useAppData();
  
  // 核心状态
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  // 标签系统状态
  const [popularTags, setPopularTags] = useState<Array<{ name: string; count: number }>>([]);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [tagPosts, setTagPosts] = useState<FeedPost[]>([]);
  const [tagLoading, setTagLoading] = useState(false);

  // 发布动态状态
  const [isPublishOpen, setIsPublishOpen] = useState(false);
  const [publishPersonaId, setPublishPersonaId] = useState<string>('');
  const [publishContent, setPublishContent] = useState('');
  const [selectedImages, setSelectedImages] = useState<string[]>([]);
  const [isPublishing, setIsPublishing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 初始化发布角色
  useEffect(() => {
    if (currentPersona?._id) {
      setPublishPersonaId(currentPersona._id);
    } else if (personasList && personasList.length > 0) {
      setPublishPersonaId(personasList[0]._id);
    }
  }, [currentPersona, personasList]);

  // 监听来自其他页面的标签跳转状态
  useEffect(() => {
    if (location.state && (location.state as any).tag) {
      setSelectedTag((location.state as any).tag);
      // 清除状态，防止返回时死循环
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location, navigate]);

  // 获取好友动态
  const fetchFeedPosts = useCallback(async (showRefresh = false) => {
    if (showRefresh) setRefreshing(true);
    try {
      const res = await friendApi.getFriendFeed(30);
      if (res.success) {
        setPosts(res.data);
      }
    } catch (error) {
      console.error('获取动态失败:', error);
      toast.error('加载动态失败');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // 获取热门标签
  const fetchPopularTags = async () => {
    try {
      const res = await postApi.getPopularTags();
      if (res.success) {
        setPopularTags(res.tags);
      }
    } catch (err) {
      console.error('获取热门标签失败:', err);
    }
  };

  // 根据标签获取动态
  const fetchPostsByTag = async (tagName: string) => {
    setTagLoading(true);
    try {
      const res = await postApi.getPostsByTag(tagName, 1, 30);
      if (res.success) {
        setTagPosts(res.posts);
      }
    } catch (err) {
      console.error('获取标签动态失败:', err);
      toast.error('加载标签动态失败');
    } finally {
      setTagLoading(false);
    }
  };

  // 快捷切换化身角色
  const handleSwitchPersona = async (p: any) => {
    if (p._id === currentPersona?._id) return;
    setSwitchingId(p._id);
    try {
      const success = await switchPersona(p);
      if (success) {
        toast.success(`切换成功！已化身为 ${p.displayName || p.name}`);
        setPublishPersonaId(p._id);
        // 切换后立即刷新
        await fetchFeedPosts(true);
      } else {
        toast.error('切换失败');
      }
    } catch (err) {
      toast.error('切换出错');
    } finally {
      setSwitchingId(null);
    }
  };

  // 初始加载数据
  useEffect(() => {
    fetchFeedPosts();
    fetchPopularTags();
  }, [fetchFeedPosts]);

  // 监听标签切换
  useEffect(() => {
    if (selectedTag) {
      fetchPostsByTag(selectedTag);
    }
  }, [selectedTag]);

  // 点赞
  const handleLike = async (postId: string, isLiked: boolean) => {
    const postList = selectedTag ? tagPosts : posts;
    const post = postList.find(p => p._id === postId);
    if (!post || !post.personaId?._id) {
      toast.error('找不到关联的角色');
      return;
    }

    // 乐观更新
    const updateFn = (prev: FeedPost[]) => prev.map(p => 
      p._id === postId 
        ? { 
            ...p, 
            isLiked: !isLiked, 
            likeCount: Math.max(0, p.likeCount + (isLiked ? -1 : 1)) 
          }
        : p
    );

    if (selectedTag) {
      setTagPosts(updateFn);
    } else {
      setPosts(updateFn);
    }

    try {
      const res = await personaApi.likePost(post.personaId._id, postId);
      if (res) {
        toast.success(isLiked ? '已取消点赞' : '点赞成功');
      }
    } catch (error) {
      console.error('点赞失败:', error);
      // 回滚
      const rollbackFn = (prev: FeedPost[]) => prev.map(p => 
        p._id === postId 
          ? { 
              ...p, 
              isLiked: isLiked, 
              likeCount: p.likeCount + (isLiked ? 1 : -1) 
            }
          : p
      );
      if (selectedTag) {
        setTagPosts(rollbackFn);
      } else {
        setPosts(rollbackFn);
      }
      toast.error('操作失败，请稍后重试');
    }
  };

  // 处理图片选择 (转为 base64)
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    
    if (selectedImages.length + files.length > 2) {
      toast.error('最多只能上传2张图片');
      return;
    }

    Array.from(files).forEach(file => {
      if (file.size > 5 * 1024 * 1024) {
        toast.error('图片大小不能超过 5MB');
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          setSelectedImages(prev => [...prev, reader.result as string].slice(0, 2));
        }
      };
      reader.readAsDataURL(file);
    });
  };

  // 发布动态
  const handlePublish = async () => {
    if (!publishContent.trim()) {
      toast.error('内容不能为空');
      return;
    }
    if (!publishPersonaId) {
      toast.error('请选择要发布动态的化身角色');
      return;
    }

    setIsPublishing(true);
    try {
      const res = await postApi.createPost(publishPersonaId, publishContent.trim(), selectedImages);
      if (res.success) {
        toast.success('动态发布成功！');
        setPublishContent('');
        setSelectedImages([]);
        setIsPublishOpen(false);
        // 重新获取动态与热门标签
        await fetchFeedPosts(true);
        await fetchPopularTags();
      } else {
        toast.error('发布失败');
      }
    } catch (err: any) {
      console.error('发布动态出错:', err);
      toast.error(err.message || '发布失败，请检查网络');
    } finally {
      setIsPublishing(false);
    }
  };

  // 点击快捷标签添加
  const handleQuickAddTag = (tagName: string) => {
    const tagString = ` #${tagName} `;
    if (!publishContent.includes(tagString.trim())) {
      setPublishContent(prev => prev + tagString);
    }
  };

  // 格式化时间
  const formatTime = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 1) return '刚刚';
    if (minutes < 60) return `${minutes}分钟前`;
    if (hours < 24) return `${hours}小时前`;
    if (days < 7) return `${days}天前`;
    return date.toLocaleDateString();
  };

  // 智能渲染动态文本（将 #标签 渲染为高亮交互按钮）
  const renderContentWithTags = (content: string) => {
    if (!content) return null;
    const parts = content.split(/(#[^\s#.,，。！？!?()[\]{}<>;；:：'\"“”‘’`~@$%^&*+=\-\/\\|]+)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('#')) {
        const tagName = part.slice(1);
        return (
          <button
            key={idx}
            onClick={(e) => {
              e.stopPropagation();
              setSelectedTag(tagName);
            }}
            className="inline-flex items-center text-purple-500 hover:text-purple-600 font-bold bg-purple-500/5 hover:bg-purple-500/10 px-1.5 py-0.5 rounded transition mx-0.5 text-[13px] align-baseline border border-purple-500/10 active:scale-95"
          >
            <Hash className="w-3 h-3 mr-0.5" />
            {tagName}
          </button>
        );
      }
      return <span key={idx}>{part}</span>;
    });
  };

  // 获取显示名称
  const getDisplayName = (post: FeedPost) => {
    return post.personaId?.displayName || post.personaId?.name || '未知角色';
  };

  // 渲染动态卡片
  const renderPostCard = (post: FeedPost, index: number) => {
    return (
      <motion.div
        key={post._id}
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: Math.min(index * 0.04, 0.4) }}
        className="bg-white dark:bg-gray-900 p-4 border-b border-gray-100 dark:border-gray-800 hover:bg-gray-50/50 dark:hover:bg-gray-900/50 transition-colors"
      >
        <div className="flex items-start gap-3">
          <AvatarFrame
            avatarUrl={post.personaId?.avatar || 'https://ui-avatars.com/api/?name=U&background=3b82f6&color=fff&size=128'}
            frameName={
              typeof post.personaId?.equipped?.avatarFrame === 'object'
                ? (post.personaId?.equipped?.avatarFrame?.image || post.personaId?.equipped?.avatarFrame?.name || null)
                : (post.personaId?.equipped?.avatarFrame || post.personaId?.avatarFrame || null)
            }
            size="md"
          />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-gray-900 dark:text-white hover:text-purple-500 transition-colors cursor-pointer text-[15px]">
                {getDisplayName(post)}
              </span>
              {post.personaId?.sameNameNumber && (
                <span className="text-[10px] font-black bg-gray-100 dark:bg-gray-800 text-gray-400 dark:text-gray-500 px-1 py-0.5 rounded">
                  #{post.personaId.sameNameNumber}
                </span>
              )}
              <span className="text-xs text-gray-400 dark:text-gray-500">
                {formatTime(post.createdAt)}
              </span>
            </div>
            
            {/* 动态内容 */}
            <p className="text-gray-700 dark:text-gray-300 mt-2 whitespace-pre-wrap break-words leading-relaxed text-[14.5px]">
              {renderContentWithTags(post.content)}
            </p>
            
            {/* 图片附件 */}
            {post.images && post.images.length > 0 && (
              <div className={`grid gap-2 mt-3 max-w-md ${
                post.images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
              }`}>
                {post.images.filter(img => !!img).map((img, idx) => (
                  <div key={idx} className="relative rounded-xl overflow-hidden group border border-gray-100 dark:border-gray-800">
                    <img
                      src={img || undefined}
                      alt=""
                      className="object-cover w-full aspect-square cursor-pointer hover:scale-105 transition-transform duration-300"
                      onClick={() => openLink(img)}
                    />
                  </div>
                ))}
              </div>
            )}
            
            {/* 底部操作按钮 */}
            <div className="flex items-center gap-6 mt-3.5">
              <button
                onClick={() => handleLike(post._id, post.isLiked || false)}
                className={`flex items-center gap-1.5 py-1 px-2.5 rounded-full text-xs font-semibold transition ${
                  post.isLiked 
                    ? 'bg-red-50 text-red-500 dark:bg-red-500/10' 
                    : 'text-gray-400 hover:text-red-500 hover:bg-gray-100 dark:hover:bg-gray-800'
                }`}
              >
                <Heart className={`w-4 h-4 ${post.isLiked ? 'fill-red-500' : ''}`} />
                <span>{post.likeCount || 0}</span>
              </button>
              <button className="flex items-center gap-1.5 py-1 px-2.5 rounded-full text-xs font-semibold text-gray-400 hover:text-blue-500 hover:bg-gray-100 dark:hover:bg-gray-800 transition">
                <MessageCircle className="w-4 h-4" />
                <span>{post.commentCount || 0}</span>
              </button>
              <button className="ml-auto p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 transition">
                <MoreVertical className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 pb-24 text-gray-900 dark:text-gray-100">
      {/* 头部 */}
      <div className="sticky top-0 z-30 bg-white/95 dark:bg-gray-900/95 backdrop-blur-md border-b border-gray-100 dark:border-gray-800 px-4 py-3 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/chat')}
              className="p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 hover:text-gray-700 dark:hover:text-gray-200 transition-all"
              title="返回聊天"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-lg font-black text-transparent bg-clip-text bg-gradient-to-r from-purple-600 to-indigo-500 dark:from-purple-400 dark:to-indigo-300">
                万物阁动态
              </h1>
              <p className="text-[10px] text-gray-400 dark:text-gray-500 font-medium">
                {selectedTag ? `正在查看 #${selectedTag} 标签的动态` : '只显示当前角色好友的最新动态'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => {
                fetchFeedPosts(true);
                fetchPopularTags();
                if (selectedTag) fetchPostsByTag(selectedTag);
              }}
              disabled={refreshing}
              className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 transition-all"
              title="刷新"
            >
              <Bell className={`w-5 h-5 text-gray-500 ${refreshing ? 'animate-spin text-purple-500' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* 热门标签滚动排 (新功能) */}
      <div className="bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 py-3">
        <div className="flex items-center gap-1.5 mb-2 text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider">
          <TrendingUp className="w-3.5 h-3.5 text-purple-500" />
          <span>热门话题榜:</span>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
          {/* 全部 按钮 */}
          <button
            onClick={() => setSelectedTag(null)}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold transition flex-shrink-0 active:scale-95 ${
              selectedTag === null
                ? 'bg-purple-600 text-white shadow-md shadow-purple-500/20'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}
          >
            <Globe className="w-3 h-3" />
            <span>全部动态</span>
          </button>

          {popularTags.map((tag) => {
            const isTagActive = selectedTag === tag.name;
            return (
              <button
                key={tag.name}
                onClick={() => setSelectedTag(tag.name)}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold transition flex-shrink-0 active:scale-95 border ${
                  isTagActive
                    ? 'bg-gradient-to-r from-purple-600 to-indigo-600 border-transparent text-white shadow-md shadow-purple-500/20'
                    : 'bg-gray-50 dark:bg-gray-950 border-gray-100 dark:border-gray-800/80 text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 hover:border-gray-300 dark:hover:border-gray-700'
                }`}
              >
                <Hash className={`w-3 h-3 ${isTagActive ? 'text-white' : 'text-purple-400'}`} />
                <span>{tag.name}</span>
                <span className={`text-[9px] px-1 rounded-full ${
                  isTagActive ? 'bg-white/20 text-white' : 'bg-purple-500/10 text-purple-500 dark:text-purple-400'
                }`}>
                  {tag.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 标签过滤顶横条 */}
      {selectedTag && (
        <div className="bg-purple-50/60 dark:bg-purple-950/20 px-4 py-2 flex items-center justify-between border-b border-purple-100 dark:border-purple-900/30">
          <div className="flex items-center gap-1.5 text-xs font-bold text-purple-700 dark:text-purple-300">
            <Sparkles className="w-3.5 h-3.5 animate-pulse text-purple-500" />
            <span>正在浏览热门话题 </span>
            <span className="bg-purple-100 dark:bg-purple-900/50 px-1.5 py-0.5 rounded text-purple-800 dark:text-purple-200">
              #{selectedTag}
            </span>
          </div>
          <button
            onClick={() => setSelectedTag(null)}
            className="p-1 rounded-full text-purple-500 hover:bg-purple-100 dark:hover:bg-purple-900/30 transition-all"
            title="清除筛选"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 快捷切换角色（只在主页模式显示） */}
      {!selectedTag && personasList && personasList.length > 0 && (
        <div className="bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800/50 px-4 py-2.5 flex items-center gap-2">
          <span className="text-[10px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-wider flex-shrink-0">
            我的化身:
          </span>
          <div className="flex gap-2 overflow-x-auto pb-0.5 scrollbar-none flex-1">
            {personasList.map((p) => {
              const isActive = p._id === currentPersona?._id;
              return (
                <button
                  key={p._id}
                  disabled={switchingId === p._id}
                  onClick={() => handleSwitchPersona(p)}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold transition flex-shrink-0 relative active:scale-95 ${
                    isActive
                      ? 'bg-purple-500/10 border-purple-500/30 text-purple-600 dark:text-purple-400 shadow-sm'
                      : 'bg-gray-50 dark:bg-gray-950 border-gray-200/50 dark:border-gray-800 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                  }`}
                >
                  <img 
                    src={p.avatar || undefined} 
                    alt={p.displayName || p.name} 
                    className="w-4 h-4 rounded-full object-cover border border-gray-300 dark:border-gray-700" 
                  />
                  <span className="truncate max-w-[80px]">{p.displayName || p.name}</span>
                  {switchingId === p._id && (
                    <div className="absolute inset-0 bg-black/10 dark:bg-black/25 rounded-full flex items-center justify-center">
                      <div className="w-3 h-3 border border-purple-500 border-t-transparent rounded-full animate-spin"></div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 动态列表区 */}
      <div className="bg-white dark:bg-gray-900">
        {selectedTag ? (
          // 标签筛选动态列表
          tagLoading ? (
            <div className="flex flex-col items-center justify-center py-20">
              <div className="animate-spin rounded-full h-8 w-8 border-2 border-purple-500 border-t-transparent"></div>
              <p className="text-gray-500 dark:text-gray-400 mt-3 text-xs">加载标签动态中...</p>
            </div>
          ) : tagPosts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
              <Hash className="w-12 h-12 text-gray-300 dark:text-gray-600 mb-3" />
              <p className="text-gray-500 dark:text-gray-400 font-semibold mb-1">话题下暂无动态</p>
              <p className="text-xs text-gray-400">去发布新动态，并带上 #{selectedTag} 话题吧！</p>
            </div>
          ) : (
            tagPosts.map((post, idx) => renderPostCard(post, idx))
          )
        ) : (
          // 主流好友动态列表
          loading ? (
            <div className="flex flex-col items-center justify-center py-20">
              <div className="animate-spin rounded-full h-8 w-8 border-2 border-purple-500 border-t-transparent"></div>
              <p className="text-gray-500 dark:text-gray-400 mt-3 text-xs">加载动态中...</p>
            </div>
          ) : posts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
              <UserPlus className="w-16 h-16 text-gray-300 dark:text-gray-600 mb-3" />
              <p className="text-gray-500 dark:text-gray-400 font-semibold mb-1">暂无好友动态</p>
              <p className="text-sm text-gray-400">添加好友或发布角色动态后，这里会显示精彩内容</p>
            </div>
          ) : (
            posts.map((post, idx) => renderPostCard(post, idx))
          )
        )}
      </div>

      {/* 底封线 */}
      {!loading && !tagLoading && (
        <div className="text-center py-6">
          <p className="text-xs text-gray-400 dark:text-gray-600">—— 已到达万物核心尽头 ——</p>
        </div>
      )}

      {/* 悬浮发布按钮 FAB */}
      <motion.button
        onClick={() => setIsPublishOpen(true)}
        whileHover={{ scale: 1.08 }}
        whileTap={{ scale: 0.95 }}
        className="fixed bottom-6 right-6 z-40 bg-gradient-to-r from-purple-600 to-indigo-600 text-white p-4 rounded-full shadow-lg shadow-purple-500/30 flex items-center justify-center border border-purple-500/20 focus:outline-none"
        title="写动态"
      >
        <Plus className="w-6 h-6" />
      </motion.button>

      {/* 发布动态 Overlay Modal */}
      <AnimatePresence>
        {isPublishOpen && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsPublishOpen(false)}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />

            {/* Modal Body */}
            <motion.div
              initial={{ y: '100%', opacity: 0.5 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: '100%', opacity: 0.5 }}
              transition={{ type: 'spring', damping: 25, stiffness: 220 }}
              className="relative w-full sm:max-w-md bg-white dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[92vh] sm:max-h-[85vh]"
            >
              {/* Modal Head */}
              <div className="px-4 py-4 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between bg-gray-50/50 dark:bg-gray-900/50">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-5 h-5 text-purple-500" />
                  <h3 className="font-bold text-gray-900 dark:text-white">发布化身动态</h3>
                </div>
                <button
                  onClick={() => setIsPublishOpen(false)}
                  className="p-1 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Content */}
              <div className="p-4 overflow-y-auto flex-1 space-y-4">
                {/* 1. 发布者化身角色切换 */}
                <div>
                  <label className="block text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-2">
                    发布化身角色:
                  </label>
                  <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
                    {personasList && personasList.map((p) => {
                      const isPublishActive = p._id === publishPersonaId;
                      return (
                        <button
                          key={p._id}
                          type="button"
                          onClick={() => setPublishPersonaId(p._id)}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-bold transition flex-shrink-0 active:scale-95 ${
                            isPublishActive
                              ? 'bg-purple-600 border-transparent text-white shadow-md shadow-purple-500/20'
                              : 'bg-gray-50 dark:bg-gray-950 border-gray-200 dark:border-gray-800 text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                          }`}
                        >
                          <img 
                            src={p.avatar || undefined} 
                            alt={p.displayName || p.name} 
                            className="w-4 h-4 rounded-full object-cover" 
                          />
                          <span>{p.displayName || p.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. 写动态文本区 */}
                <div>
                  <label className="block text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-2">
                    动态故事内容:
                  </label>
                  <div className="relative">
                    <textarea
                      value={publishContent}
                      onChange={(e) => setPublishContent(e.target.value)}
                      placeholder="这一刻在想什么？带上 #话题 会同步到热门板块中哦~"
                      maxLength={500}
                      rows={4}
                      className="w-full p-3 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-xl resize-none focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent text-sm text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-600"
                    />
                    <div className="absolute bottom-2.5 right-2.5 text-[10px] font-black text-gray-400 dark:text-gray-600">
                      {publishContent.length}/500
                    </div>
                  </div>
                </div>

                {/* 3. 热门话题快捷添加 (新玩法) */}
                <div>
                  <label className="block text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-1">
                    <TrendingUp className="w-3.5 h-3.5 text-purple-500" />
                    <span>快捷添加热门标签:</span>
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {(popularTags.length > 0 ? popularTags : [
                      { name: '修炼', count: 0 },
                      { name: '日常', count: 0 },
                      { name: '吐槽', count: 0 },
                      { name: '仙侠', count: 0 },
                      { name: '魔法', count: 0 },
                      { name: '傲娇', count: 0 }
                    ]).map((tag) => (
                      <button
                        key={tag.name}
                        type="button"
                        onClick={() => handleQuickAddTag(tag.name)}
                        className="flex items-center text-[11px] font-bold text-purple-600 dark:text-purple-400 bg-purple-500/5 hover:bg-purple-500/10 border border-purple-500/10 px-2 py-0.5 rounded-full transition active:scale-95"
                      >
                        <Plus className="w-2.5 h-2.5 mr-0.5" />
                        <span>#{tag.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 4. 上传图片附件 */}
                <div>
                  <label className="block text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-2">
                    添加图片 (最多2张):
                  </label>
                  <div className="flex items-center gap-2">
                    {selectedImages.map((img, i) => (
                      <div key={i} className="relative w-16 h-16 rounded-lg overflow-hidden border border-gray-200 dark:border-gray-800">
                        <img src={img || undefined} alt="" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setSelectedImages(prev => prev.filter((_, idx) => idx !== i))}
                          className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center text-[10px] font-bold shadow shadow-black/20"
                        >
                          ✕
                        </button>
                      </div>
                    ))}

                    {selectedImages.length < 2 && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-16 h-16 border-2 border-dashed border-gray-200 dark:border-gray-800 hover:border-purple-500 hover:bg-purple-50/10 rounded-lg flex flex-col items-center justify-center text-gray-400 transition"
                      >
                        <ImageIcon className="w-5 h-5 mb-0.5" />
                        <span className="text-[9px] font-bold">加图</span>
                      </button>
                    )}
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>
              </div>

              {/* Modal Foot */}
              <div className="p-4 border-t border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/50 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsPublishOpen(false)}
                  className="flex-1 py-2 rounded-xl border border-gray-200 dark:border-gray-800 text-xs font-black text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 active:scale-95 transition-all"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handlePublish}
                  disabled={isPublishing || !publishContent.trim()}
                  className="flex-1 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 disabled:from-purple-400 disabled:to-indigo-400 text-xs font-black text-white hover:opacity-95 shadow-md shadow-purple-500/15 disabled:opacity-50 active:scale-95 transition-all flex items-center justify-center gap-1.5"
                >
                  {isPublishing ? (
                    <>
                      <div className="w-3.5 h-3.5 border border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>发布中...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>发布动态</span>
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default MobileFeed;
