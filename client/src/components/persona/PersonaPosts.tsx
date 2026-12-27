import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { personaApi, postApi } from '../../services/api';
import toast from 'react-hot-toast';
import AvatarFrame from '../common/AvatarFrame';
import SafeImage from '../common/SafeImage';
import { useAppData } from '../../contexts/appDataContextShared';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import {
  normalizeModeratedImages,
  prepareAndModerateImages,
  type MediaModerationStatus,
  type ModeratedImageItem,
} from '../../services/moderationService';

const getFrameNameFromUrl = (url: unknown): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    const frameObj = url as { image?: unknown; name?: unknown };
    urlStr =
      typeof frameObj.image === 'string'
        ? frameObj.image
        : typeof frameObj.name === 'string'
        ? frameObj.name
        : '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

interface Post {
  _id: string;
  content: string;
  images?: string[];
  imageItems?: ModeratedImageItem[];
  moderationStatus?: MediaModerationStatus;
  likes: string[];
  likeCount: number;
  equippedAvatarFrame?: unknown;
  personaId?: {
    _id?: string;
    name?: string;
    displayName?: string;
    avatar?: string;
    avatarFrame?: string | null;
    equipped?: {
      avatarFrame?: unknown;
    } | null;
  };
  userId?: {
    _id: string;
    username: string;
    avatar?: string;
  };
  comments?: Array<{
    userId: { _id: string; username: string; avatar?: string };
    content: string;
    createdAt: string;
  }>;
  createdAt: string;
  isLiked?: boolean;
}

interface Props {
  personaId: string;
  isOwner: boolean;
}

const PersonaPosts: React.FC<Props> = ({ personaId, isOwner }) => {
  const navigate = useNavigate();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [newPostContent, setNewPostContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedImages, setSelectedImages] = useState<ModeratedImageItem[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const { currentPersona, userInfo } = useAppData();
  const currentUserId = userInfo?._id || '';
  const publisherAvatar = currentPersona?.avatar || DEFAULT_AVATAR_URL;
  const publisherFrame = getFrameNameFromUrl(currentPersona?.avatarFrame || currentPersona?.equipped?.avatarFrame);

  const renderContentWithTags = (content: string) => {
    if (!content) return null;
    const parts = content.split(/(#[^\s#.,，。！？!?()[\]{}<>;；:：'"“”‘’`~@$%^&*+=\-/\\|]+)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('#')) {
        const tagName = part.slice(1);
        return (
          <button
            key={idx}
            onClick={(e) => {
              e.stopPropagation();
              navigate('/feed', { state: { tag: tagName } });
            }}
            className="inline-flex items-center text-blue-500 hover:text-blue-600 font-bold bg-blue-500/5 hover:bg-blue-500/10 px-1.5 py-0.5 rounded transition mx-0.5 text-xs align-baseline border border-blue-500/10 active:scale-95"
          >
            #{tagName}
          </button>
        );
      }
      return <span key={idx}>{part}</span>;
    });
  };

  const loadPosts = useCallback(async () => {
    try {
      setLoading(true);
      const data = await personaApi.getPosts(personaId, page);
      // 确保每个 post 都有 isLiked 字段
      const postsWithLikeStatus = data.posts.map((post: Post) => ({
        ...post,
        isLiked: post.likes?.includes(currentUserId) || false
      }));
      setPosts(postsWithLikeStatus);
      setTotalPages(data.totalPages);
    } catch (error) {
      console.error('加载动态失败:', error);
    } finally {
      setLoading(false);
    }
  }, [personaId, page, currentUserId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadPosts();
      }
    });
    return () => {
      active = false;
    };
  }, [loadPosts]);

  const handleSelectPostImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const filesToUpload = Array.from(fileList).slice(0, Math.max(0, 4 - selectedImages.length));
    if (imageInputRef.current) imageInputRef.current.value = '';

    if (filesToUpload.length === 0) {
      toast.error('每条动态最多添加 4 张配图');
      return;
    }

    setUploadingImage(true);
    try {
      const { results } = await prepareAndModerateImages(filesToUpload, {
        targetType: 'post',
        folder: 'posts',
        tags: ['persona-post'],
      });
      const accepted: ModeratedImageItem[] = [];
      let rejectedCount = 0;
      let warningCount = 0;
      for (const item of results) {
        if (item.storageMode === 'rejected' || !item.displayUrl) {
          rejectedCount += 1;
          continue;
        }
        if (item.status === 'warning') warningCount += 1;
        accepted.push({
          url: item.displayUrl,
          publicId: item.publicId,
          width: item.width,
          height: item.height,
          status: item.status,
          reason: item.reason,
          storageMode: item.storageMode,
        });
      }
      if (accepted.length > 0) {
        setSelectedImages((prev) => [...prev, ...accepted].slice(0, 4));
      }
      if (rejectedCount > 0) {
        toast.error(`有 ${rejectedCount} 张图片涉嫌严重违规，已被拦截`);
      } else if (warningCount > 0) {
        toast(`已添加 ${accepted.length} 张配图，其中敏感图已转本地遮罩存储`);
      } else if (accepted.length > 0) {
        toast.success(`已添加 ${accepted.length} 张配图`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '图片处理失败';
      toast.error(msg);
    } finally {
      setUploadingImage(false);
    }
  };

  const handleAddPost = async () => {
    if (!newPostContent.trim() && selectedImages.length === 0) {
      toast.error('请输入内容或上传图片');
      return;
    }

    setSubmitting(true);
    try {
      try {
        await postApi.createModeratedPost(personaId, newPostContent, selectedImages);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('image_items') || msg.includes('moderation_status')) {
          await personaApi.addPost(
            personaId,
            newPostContent,
            selectedImages.map((img) => img.url).filter(Boolean)
          );
        } else {
          throw err;
        }
      }
      toast.success('发布成功');
      setNewPostContent('');
      setSelectedImages([]);
      loadPosts();
    } catch {
      toast.error('发布失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLike = async (postId: string) => {
    try {
      const result = await personaApi.likePost(personaId, postId);
      // result 的类型是 { message: string; isLiked: boolean; likeCount: number }
      setPosts(prev => prev.map(post => 
        post._id === postId 
          ? { ...post, isLiked: result.isLiked, likeCount: result.likeCount }
          : post
      ));
    } catch {
      toast.error('点赞失败');
    }
  };

  const formatTimeAgo = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);
    
    if (diffMins < 1) return '刚刚';
    if (diffMins < 60) return `${diffMins}分钟前`;
    if (diffHours < 24) return `${diffHours}小时前`;
    return `${diffDays}天前`;
  };

  if (loading && page === 1) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-4">
        <div className="text-center py-8 text-gray-400 dark:text-gray-500">加载中...</div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 发布动态 */}
      {isOwner && (
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5">
          <div className="flex gap-3">
            <AvatarFrame
              avatarUrl={publisherAvatar}
              frameName={publisherFrame}
              size="sm"
            />
            <div className="flex-1">
              <textarea
                ref={textareaRef}
                value={newPostContent}
                onChange={(e) => setNewPostContent(e.target.value)}
                placeholder="分享你的角色故事..."
                className="w-full p-3 bg-gray-100 dark:bg-gray-700 rounded-xl resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 dark:text-white text-sm"
                rows={3}
              />
              
              {/* 图片预览 */}
              {selectedImages.length > 0 && (
                <div className="flex gap-2 mt-2">
                  {selectedImages.map((img, i) => (
                    <div key={i} className="relative">
                      <img
                        src={img.url || undefined}
                        alt=""
                        className={`w-16 h-16 object-cover rounded-lg ${
                          img.status === 'warning' ? 'blur-sm' : ''
                        }`}
                      />
                      <button
                        onClick={() => setSelectedImages(prev => prev.filter((_, idx) => idx !== i))}
                        className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center text-xs"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
              
              <div className="flex justify-between items-center mt-3">
                <div className="flex gap-2 items-center">
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/gif,image/webp"
                    multiple
                    onChange={handleSelectPostImages}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    disabled={uploadingImage || selectedImages.length >= 4}
                    title="上传配图（先检后存，敏感图自动遮罩隔离）"
                    className="text-gray-400 hover:text-blue-500 transition p-1 disabled:opacity-40 flex items-center gap-1 text-xs"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                    {uploadingImage && <span>检测处理中...</span>}
                  </button>
                </div>
                <button
                  onClick={handleAddPost}
                  disabled={submitting || uploadingImage || (!newPostContent.trim() && selectedImages.length === 0)}
                  className="bg-gradient-to-r from-blue-500 to-cyan-600 text-white px-5 py-1.5 rounded-lg text-sm font-medium hover:from-blue-600 hover:to-cyan-700 transition disabled:opacity-50 shadow-md"
                >
                  {submitting ? '发布中...' : '发布动态'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 动态列表 */}
      {posts.length === 0 ? (
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow p-4">
          <div className="text-center py-12 text-gray-400 dark:text-gray-500">
            {isOwner ? '还没有动态，发布第一条吧' : '还没有动态'}
          </div>
        </div>
      ) : (
        posts.map((post, index) => (
          <motion.div
            key={post._id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.05 }}
            className="bg-white dark:bg-gray-800 rounded-2xl shadow p-5"
          >
            <div className="flex items-start gap-3">
              <AvatarFrame
                avatarUrl={post.personaId?.avatar || DEFAULT_AVATAR_URL}
                frameName={getFrameNameFromUrl(post.personaId?.avatarFrame || post.personaId?.equipped?.avatarFrame || post.equippedAvatarFrame)}
                size="sm"
              />
              <div className="flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-gray-800 dark:text-gray-200">
                    {post.personaId?.displayName || post.personaId?.name || '旅人'}
                  </span>
                  <span className="text-xs text-gray-400 dark:text-gray-500">
                    {formatTimeAgo(post.createdAt)}
                  </span>
                </div>
                <p className="text-gray-700 dark:text-gray-300 mt-2 whitespace-pre-wrap leading-relaxed">
                  {renderContentWithTags(post.content)}
                </p>
                {(() => {
                  const normalized = normalizeModeratedImages(
                    post.images || [],
                    post.imageItems,
                    post.moderationStatus || 'safe'
                  );
                  if (normalized.length === 0) return null;
                  return (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-3 max-w-md">
                      {normalized.map((img, i) => (
                        <SafeImage
                          key={`${post._id}-pimg-${i}`}
                          src={img.url}
                          alt=""
                          status={img.status}
                          reason={img.reason}
                          targetId={post._id}
                          aspectClassName="aspect-square"
                        />
                      ))}
                    </div>
                  );
                })()}
                <div className="flex gap-4 mt-4 pt-2 border-t border-gray-100 dark:border-gray-700">
                  <button
                    onClick={() => handleLike(post._id)}
                    className={`flex items-center gap-1.5 text-sm transition ${
                      post.isLiked ? 'text-red-500' : 'text-gray-400 hover:text-red-500'
                    }`}
                  >
                    <svg className="w-5 h-5" fill={post.isLiked ? 'currentColor' : 'none'} stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                    </svg>
                    <span>{post.likeCount || 0}</span>
                  </button>
                  <button className="flex items-center gap-1.5 text-sm text-gray-400 hover:text-blue-500 transition">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                    </svg>
                    <span>{post.comments?.length || 0}</span>
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        ))
      )}

      {/* 分页 */}
      {totalPages > 1 && (
        <div className="flex justify-center gap-2">
          <button
            onClick={() => setPage(p => Math.max(1, p - 1))}
            disabled={page === 1}
            className="px-4 py-2 border dark:border-gray-600 rounded-lg disabled:opacity-50 hover:bg-gray-100 dark:hover:bg-gray-700 transition text-gray-600 dark:text-gray-400"
          >
            上一页
          </button>
          <span className="px-4 py-2 text-gray-600 dark:text-gray-400">
            第 {page} / {totalPages} 页
          </span>
          <button
            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            disabled={page === totalPages}
            className="px-4 py-2 border dark:border-gray-600 rounded-lg disabled:opacity-50 hover:bg-gray-100 dark:hover:bg-gray-700 transition text-gray-600 dark:text-gray-400"
          >
            下一页
          </button>
        </div>
      )}
    </div>
  );
};

export default PersonaPosts;