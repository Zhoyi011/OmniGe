// client/src/components/feed/MobileFeed.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Heart, MessageCircle, MoreVertical, UserPlus, Bell, ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { friendApi, type FeedPost } from '../../services/friendApi';
import { personaApi } from '../../services/api';
import { useAppData } from '../../contexts/AppDataContext';
import AvatarFrame from '../common/AvatarFrame';
import toast from 'react-hot-toast';

export const MobileFeed: React.FC = () => {
  const navigate = useNavigate();
  const { currentPersona, switchPersona, personas: personasList } = useAppData();
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  // 获取好友动态
  const fetchFeedPosts = useCallback(async (showRefresh = false) => {
    if (showRefresh) setRefreshing(true);
    try {
      // 注意：需要先在 friendApi 中添加 getFriendFeed 方法
      const res = await friendApi.getFriendFeed(20);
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

  // 快捷切换化身角色
  const handleSwitchPersona = async (p: any) => {
    if (p._id === currentPersona?._id) return;
    setSwitchingId(p._id);
    try {
      const success = await switchPersona(p);
      if (success) {
        toast.success(`切换成功！已化身为 ${p.displayName || p.name}`);
        // 切换后立即刷新当前角色的好友动态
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

  // 初始加载
  useEffect(() => {
    fetchFeedPosts();
  }, [fetchFeedPosts]);

  // 点赞
  const handleLike = async (postId: string, isLiked: boolean) => {
    const post = posts.find(p => p._id === postId);
    if (!post || !post.personaId?._id) {
      toast.error('找不到关联的角色');
      return;
    }

    // 乐观更新
    setPosts(prev => prev.map(p => 
      p._id === postId 
        ? { 
            ...p, 
            isLiked: !isLiked, 
            likeCount: p.likeCount + (isLiked ? -1 : 1) 
          }
        : p
    ));

    try {
      const res = await personaApi.likePost(post.personaId._id, postId);
      if (res) {
        toast.success(isLiked ? '已取消点赞' : '点赞成功');
      }
    } catch (error) {
      console.error('点赞失败:', error);
      // 回滚
      setPosts(prev => prev.map(p => 
        p._id === postId 
          ? { 
              ...p, 
              isLiked: isLiked, 
              likeCount: p.likeCount + (isLiked ? 1 : -1) 
            }
          : p
      ));
      toast.error('操作失败，请稍后重试');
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

  // 获取显示名称
  const getDisplayName = (post: FeedPost) => {
    return post.personaId?.displayName || post.personaId?.name || '未知角色';
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-500"></div>
        <p className="text-gray-500 mt-3">加载动态中...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 pb-20">
      {/* 头部 */}
      <div className="sticky top-0 z-10 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700 px-4 py-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/chat')}
              className="p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 hover:text-gray-700 dark:hover:text-gray-200 transition-colors"
              title="返回聊天"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-xl font-bold text-gray-900 dark:text-white">好友动态</h1>
          </div>
          <button
            onClick={() => fetchFeedPosts(true)}
            disabled={refreshing}
            className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          >
            <Bell className={`w-5 h-5 text-gray-500 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
        <p className="text-xs text-gray-400 mt-1 pl-9">
          只显示当前角色好友的最新动态
        </p>
      </div>

      {/* 快捷切换角色 */}
      {personasList && personasList.length > 0 && (
        <div className="bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 py-2.5 flex items-center gap-2">
          <span className="text-[10px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-wider flex-shrink-0">
            快捷切换:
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
                      ? 'bg-purple-500/10 border-purple-500 text-purple-600 dark:text-purple-400 shadow-sm'
                      : 'bg-gray-50 dark:bg-gray-950 border-gray-200 dark:border-gray-800 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                  }`}
                >
                  <img src={p.avatar} alt={p.displayName || p.name} className="w-4 h-4 rounded-full object-cover border border-gray-300 dark:border-gray-700" />
                  <span className="truncate max-w-[80px]">{p.displayName || p.name}</span>
                  {switchingId === p._id && (
                    <div className="absolute inset-0 bg-black/10 dark:bg-black/20 rounded-full flex items-center justify-center">
                      <div className="w-3 h-3 border border-purple-500 border-t-transparent rounded-full animate-spin"></div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 动态列表 */}
      <div className="divide-y divide-gray-100 dark:divide-gray-800">
        {posts.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <UserPlus className="w-16 h-16 text-gray-400 mb-3" />
            <p className="text-gray-500 mb-2">暂无好友动态</p>
            <p className="text-sm text-gray-400">添加好友后，他们的动态会显示在这里</p>
          </div>
        ) : (
          posts.map((post, index) => (
            <motion.div
              key={post._id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(index * 0.03, 0.5) }}
              className="bg-white dark:bg-gray-900 p-4"
            >
              {/* 角色信息 - 只显示角色，不显示用户 */}
              <div className="flex items-start gap-3">
                <AvatarFrame
                  avatarUrl={post.personaId?.avatar || ''}
                  frameName={post.personaId?.equipped?.avatarFrame?.image || post.personaId?.equipped?.avatarFrame?.name || null}
                  size="md"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-gray-900 dark:text-white">
                      {getDisplayName(post)}
                    </span>
                    {post.personaId?.sameNameNumber && (
                      <span className="text-xs text-gray-400">
                        #{post.personaId.sameNameNumber}
                      </span>
                    )}
                    <span className="text-xs text-gray-400">
                      {formatTime(post.createdAt)}
                    </span>
                  </div>
                  
                  {/* 动态内容 */}
                  <p className="text-gray-700 dark:text-gray-300 mt-2 whitespace-pre-wrap break-words">
                    {post.content}
                  </p>
                  
                  {/* 图片 */}
                  {post.images && post.images.length > 0 && (
                    <div className={`grid gap-2 mt-3 ${
                      post.images.length === 1 ? 'grid-cols-1' :
                      post.images.length === 2 ? 'grid-cols-2' :
                      'grid-cols-3'
                    }`}>
                      {post.images.map((img, idx) => (
                        <img
                          key={idx}
                          src={img}
                          alt=""
                          className="rounded-lg object-cover w-full aspect-square cursor-pointer"
                          onClick={() => window.open(img, '_blank')}
                        />
                      ))}
                    </div>
                  )}
                  
                  {/* 操作按钮 */}
                  <div className="flex items-center gap-6 mt-3">
                    <button
                      onClick={() => handleLike(post._id, post.isLiked || false)}
                      className={`flex items-center gap-1 transition-colors ${
                        post.isLiked 
                          ? 'text-red-500' 
                          : 'text-gray-400 hover:text-red-500'
                      }`}
                    >
                      <Heart className={`w-5 h-5 ${post.isLiked ? 'fill-red-500' : ''}`} />
                      <span className="text-sm">{post.likeCount || 0}</span>
                    </button>
                    <button className="flex items-center gap-1 text-gray-400 hover:text-blue-500 transition-colors">
                      <MessageCircle className="w-5 h-5" />
                      <span className="text-sm">{post.commentCount || 0}</span>
                    </button>
                    <button className="ml-auto text-gray-400 hover:text-gray-600">
                      <MoreVertical className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          ))
        )}
      </div>

      {/* 加载更多提示 */}
      {posts.length > 0 && (
        <div className="text-center py-4">
          <p className="text-xs text-gray-400">—— 已经到底了 ——</p>
        </div>
      )}
    </div>
  );
};

export default MobileFeed;