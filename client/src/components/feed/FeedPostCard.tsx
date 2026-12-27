// client/src/components/feed/FeedPostCard.tsx
// 万物阁动态单条卡片组件（复用 SafeImage、支持点击大图预览、真实评论入口、举报/删除）

import React, { useMemo, useState, useRef, useEffect } from 'react';
import {
  Heart,
  MessageCircle,
  MoreHorizontal,
  Flag,
  Trash2,
  Copy,
  UserCircle2,
  ShieldAlert,
} from 'lucide-react';
import toast from 'react-hot-toast';
import type { FeedPost } from '../../services/friendApi';
import { normalizeModeratedImages } from '../../services/moderationService';
import AvatarFrame from '../common/AvatarFrame';
import SafeImage from '../common/SafeImage';
import type { LightboxImage } from '../common/ImageLightbox';
import { isOriginalPersona, resolvePersonaNumber } from '../../utils/personaNumber';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import { copyTextWithPermission } from '../../utils/clipboard';

interface FeedPostCardProps {
  post: FeedPost;
  isOwnPost: boolean;
  onLike: (postId: string, currentlyLiked: boolean) => void;
  onOpenComments: (post: FeedPost) => void;
  onSelectTag: (tag: string) => void;
  onOpenLightbox: (images: LightboxImage[], initialIndex: number) => void;
  onReport: (post: FeedPost) => void;
  onDelete: (postId: string) => void;
  onOpenPersona?: (personaId: string) => void;
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)} 天前`;
  const m = date.getMonth() + 1;
  const d = date.getDate();
  return date.getFullYear() === new Date().getFullYear()
    ? `${m}月${d}日`
    : `${date.getFullYear()}/${m}/${d}`;
}

function renderContentWithTags(
  content: string,
  onSelectTag: (tag: string) => void
): React.ReactNode {
  if (!content) return null;
  const parts = content.split(/(#[^\s#]{1,24})/g);
  return parts.map((part, idx) => {
    if (part.startsWith('#') && part.length > 1) {
      const tag = part.slice(1);
      return (
        <button
          key={`${idx}-${tag}`}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelectTag(tag);
          }}
          className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium inline px-0.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-indigo-400 rounded"
        >
          {part}
        </button>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const FeedPostCard: React.FC<FeedPostCardProps> = ({
  post,
  isOwnPost,
  onLike,
  onOpenComments,
  onSelectTag,
  onOpenLightbox,
  onReport,
  onDelete,
  onOpenPersona,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuOpen]);

  const persona = post.personaId;
  const authorName = persona?.displayName || persona?.name || '旅人';
  const authorAvatar = persona?.avatar || DEFAULT_AVATAR_URL;
  const authorFrame =
    persona?.avatarFrame ||
    (typeof persona?.equipped?.avatarFrame === 'string'
      ? persona.equipped.avatarFrame
      : persona?.equipped?.avatarFrame?.image || persona?.equipped?.avatarFrame?.name || null);

  const imageItems = useMemo(
    () =>
      normalizeModeratedImages(
        post.images || [],
        post.imageItems,
        post.moderationStatus || 'safe'
      ),
    [post.images, post.imageItems, post.moderationStatus]
  );

  // 可打开大图预览的列表仅包含已通过或轻度敏感（点击展开后可看）且有有效 URL 的图片
  const lightboxEntries = useMemo(() => {
    const entries: Array<{ itemIndex: number; url: string; alt: string }> = [];
    imageItems.forEach((item, index) => {
      if (item.url && item.status !== 'blocked' && item.status !== 'pending') {
        entries.push({
          itemIndex: index,
          url: item.url,
          alt: `${authorName} 的动态图片 ${index + 1}`,
        });
      }
    });
    return entries;
  }, [imageItems, authorName]);

  const handleImageClick = (itemIndex: number) => {
    const lbIndex = lightboxEntries.findIndex((e) => e.itemIndex === itemIndex);
    if (lbIndex === -1) return;
    onOpenLightbox(
      lightboxEntries.map(({ url, alt }) => ({ url, alt })),
      lbIndex
    );
  };

  const handleCopyText = async () => {
    setMenuOpen(false);
    const ok = await copyTextWithPermission(post.content || '');
    if (ok) {
      toast.success('已复制动态内容');
    } else {
      toast.error('复制失败，请手动复制');
    }
  };

  const imageCount = imageItems.length;
  const gridClass =
    imageCount === 1
      ? 'grid-cols-1 max-w-md'
      : imageCount === 2 || imageCount === 4
      ? 'grid-cols-2 max-w-lg'
      : 'grid-cols-3';

  const metaParts: string[] = [];
  if (post.createdAt) {
    const rel = formatRelativeTime(post.createdAt);
    if (rel) metaParts.push(rel);
  }
  const personaNum = resolvePersonaNumber(persona);
  if (persona?.category === 'ai') {
    metaParts.push(personaNum ? `AI 角色 · #${personaNum}` : 'AI 角色');
  } else if (isOriginalPersona(persona)) {
    metaParts.push('原创角色');
  } else if (personaNum) {
    metaParts.push(`#${personaNum}`);
  }

  return (
    <article className="bg-white dark:bg-slate-900 border-b sm:border border-slate-200/80 dark:border-slate-800 sm:rounded-2xl px-4 py-4 sm:p-5 transition-colors">
      {/* 头部：角色身份（严禁暴露账号显示名/用户名） */}
      <div className="flex items-start justify-between gap-3">
        <div
          className={`flex items-center gap-3 min-w-0 ${
            onOpenPersona && persona?._id ? 'cursor-pointer' : ''
          }`}
          onClick={() => {
            if (onOpenPersona && persona?._id) onOpenPersona(persona._id);
          }}
        >
          <div className="shrink-0">
            <AvatarFrame avatarUrl={authorAvatar} frameName={authorFrame} size="sm" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate leading-snug">
              {authorName}
            </h3>
            {metaParts.length > 0 && (
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate mt-0.5">
                {metaParts.join(' · ')}
              </p>
            )}
          </div>
        </div>

        {/* 更多操作菜单 */}
        <div className="relative shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="更多操作"
            className="min-h-[40px] min-w-[40px] -mr-2 -mt-1 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-1 w-36 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-lg py-1 z-30"
            >
              {persona?._id && onOpenPersona && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenPersona(persona._id);
                  }}
                  className="w-full min-h-[40px] px-3 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/70 flex items-center gap-2"
                >
                  <UserCircle2 className="w-4 h-4 text-slate-400" />
                  查看角色
                </button>
              )}
              {post.content && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleCopyText}
                  className="w-full min-h-[40px] px-3 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/70 flex items-center gap-2"
                >
                  <Copy className="w-4 h-4 text-slate-400" />
                  复制文字
                </button>
              )}
              {isOwnPost ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete(post._id);
                  }}
                  className="w-full min-h-[40px] px-3 text-left text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2"
                >
                  <Trash2 className="w-4 h-4" />
                  删除动态
                </button>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onReport(post);
                  }}
                  className="w-full min-h-[40px] px-3 text-left text-xs text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 flex items-center gap-2"
                >
                  <Flag className="w-4 h-4" />
                  举报动态
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 整体审核状态说明（仅当被自动撤回或存在警告时给出轻量文字提示） */}
      {post.moderationStatus === 'blocked' && imageCount === 0 && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3 py-2.5 text-xs text-slate-600 dark:text-slate-300">
          <ShieldAlert className="w-4 h-4 text-slate-400 shrink-0" />
          <span>该动态中的违规图片已被系统自动清除并撤回</span>
        </div>
      )}

      {/* 正文 */}
      {post.content && (
        <div className="mt-3 text-[15px] leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words">
          {renderContentWithTags(post.content, onSelectTag)}
        </div>
      )}

      {/* 图片九宫格（统一走 SafeImage） */}
      {imageCount > 0 && (
        <div className={`mt-3 grid gap-1.5 sm:gap-2 ${gridClass}`}>
          {imageItems.map((img, idx) => (
            <SafeImage
              key={`${post._id}-img-${idx}-${img.publicId || img.url}`}
              src={img.url}
              alt={`${authorName} 的动态图片 ${idx + 1}`}
              status={img.status}
              reason={img.reason}
              targetId={post._id}
              aspectClassName={imageCount === 1 ? 'aspect-[4/3] sm:aspect-[16/10]' : 'aspect-square'}
              onClick={
                img.status === 'blocked' || img.status === 'pending'
                  ? undefined
                  : () => handleImageClick(idx)
              }
            />
          ))}
        </div>
      )}

      {/* 底部操作栏（44px 触控热区） */}
      <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center gap-1 sm:gap-3">
        <button
          type="button"
          onClick={() => onLike(post._id, Boolean(post.isLiked))}
          aria-pressed={Boolean(post.isLiked)}
          aria-label={post.isLiked ? '取消点赞' : '点赞'}
          className={`min-h-[44px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${
            post.isLiked
              ? 'text-rose-600 dark:text-rose-400 font-medium hover:bg-rose-50 dark:hover:bg-rose-950/30'
              : 'text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-50 dark:hover:bg-slate-800/70'
          }`}
        >
          <Heart className={`w-[18px] h-[18px] ${post.isLiked ? 'fill-current' : ''}`} />
          <span className="tabular-nums text-xs sm:text-sm">{post.likeCount || 0}</span>
        </button>

        <button
          type="button"
          onClick={() => onOpenComments(post)}
          aria-label="查看或发表评论"
          className="min-h-[44px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <MessageCircle className="w-[18px] h-[18px]" />
          <span className="tabular-nums text-xs sm:text-sm">{post.commentCount || 0}</span>
        </button>
      </div>
    </article>
  );
};

export default FeedPostCard;
