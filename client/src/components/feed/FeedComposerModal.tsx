// client/src/components/feed/FeedComposerModal.tsx
// 万物阁发布动态弹窗（支持选择出场角色、快捷标签、最多 9 图 Cloudinary 直传 + 自动触发审核）

import React, { useState, useRef, useEffect } from 'react';
import { X, Image as ImageIcon, Loader2, Send, Hash, AlertCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { uploadPostImageToCloudinary } from '../../services/cloudinaryUpload';
import { postApi } from '../../services/api';
import {
  requestMediaModeration,
  type ModeratedImageItem,
} from '../../services/moderationService';
import type { FeedPost } from '../../services/friendApi';
import AvatarFrame from '../common/AvatarFrame';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import { normalizeToFeedPost } from './feedSnapshot';

const MAX_IMAGES = 9;
const QUICK_TAGS = ['日常碎片', '人设存档', '随手拍', '对戏招募', '世界观', '同人图'];

interface UploadedDraftImage {
  id: string;
  previewUrl: string;
  url?: string;
  publicId?: string;
  width?: number;
  height?: number;
  progress: number;
  status: 'uploading' | 'done' | 'error';
  error?: string;
}

interface FeedComposerModalProps {
  isOpen: boolean;
  personas: any[];
  defaultPersonaId?: string;
  onClose: () => void;
  onPublished: (post: FeedPost) => void;
  onModerationUpdated: (postId: string, updated: Partial<FeedPost>) => void;
}

export const FeedComposerModal: React.FC<FeedComposerModalProps> = ({
  isOpen,
  personas,
  defaultPersonaId,
  onClose,
  onPublished,
  onModerationUpdated,
}) => {
  const [personaId, setPersonaId] = useState(defaultPersonaId || '');
  const [content, setContent] = useState('');
  const [images, setImages] = useState<UploadedDraftImage[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (defaultPersonaId) {
      setPersonaId(defaultPersonaId);
    } else if (personas.length > 0 && !personaId) {
      setPersonaId(personas[0]._id);
    }
  }, [isOpen, defaultPersonaId, personas, personaId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const isAnyUploading = images.some((i) => i.status === 'uploading');

  const handlePickFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (fileList.length === 0) return;

    const remaining = MAX_IMAGES - images.length;
    if (remaining <= 0) {
      toast.error(`最多上传 ${MAX_IMAGES} 张图片`);
      return;
    }

    const accepted = fileList.slice(0, remaining);
    if (fileList.length > remaining) {
      toast(`已自动选取前 ${remaining} 张（单条动态上限 ${MAX_IMAGES} 图）`);
    }

    for (const file of accepted) {
      if (!file.type.startsWith('image/')) {
        toast.error(`「${file.name}」不是图片文件`);
        continue;
      }
      if (file.size > 15 * 1024 * 1024) {
        toast.error(`「${file.name}」超过 15MB 限制`);
        continue;
      }

      const tempId = `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const previewUrl = URL.createObjectURL(file);
      setImages((prev) => [
        ...prev,
        { id: tempId, previewUrl, progress: 5, status: 'uploading' },
      ]);

      uploadPostImageToCloudinary(file, {
        onProgress: (percent) => {
          setImages((prev) =>
            prev.map((item) => (item.id === tempId ? { ...item, progress: percent } : item))
          );
        },
      })
        .then((res) => {
          setImages((prev) =>
            prev.map((item) =>
              item.id === tempId
                ? {
                    ...item,
                    url: res.url,
                    publicId: res.publicId,
                    width: res.width,
                    height: res.height,
                    progress: 100,
                    status: 'done',
                  }
                : item
            )
          );
        })
        .catch((err) => {
          setImages((prev) =>
            prev.map((item) =>
              item.id === tempId
                ? {
                    ...item,
                    status: 'error',
                    error: err instanceof Error ? err.message : '上传失败',
                  }
                : item
            )
          );
          toast.error(`图片上传失败：${file.name}`);
        });
    }
  };

  const handleRemoveImage = (id: string) => {
    setImages((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target?.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((i) => i.id !== id);
    });
  };

  const appendTag = (tag: string) => {
    const token = `#${tag}`;
    if (content.includes(token)) return;
    setContent((prev) => `${prev.trim() ? `${prev.trim()} ` : ''}${token} `);
  };

  const handleSubmit = async () => {
    if (!personaId) {
      toast.error('请先选择发布动态的角色');
      return;
    }
    if (isAnyUploading) {
      toast.error('请等待图片上传完成');
      return;
    }
    const readyImages: ModeratedImageItem[] = images
      .filter((i) => i.status === 'done' && i.url)
      .map((i) => ({
        url: i.url!,
        publicId: i.publicId,
        width: i.width,
        height: i.height,
        status: 'pending',
      }));

    if (!content.trim() && readyImages.length === 0) {
      toast.error('请输入文字或上传至少一张图片');
      return;
    }

    setSubmitting(true);
    try {
      const res = await postApi.createModeratedPost(personaId, content.trim(), readyImages);
      const created = normalizeToFeedPost(res.post);
      onPublished(created);

      // 清理草稿与临时预览 URL
      images.forEach((i) => {
        if (i.previewUrl.startsWith('blob:')) URL.revokeObjectURL(i.previewUrl);
      });
      setContent('');
      setImages([]);
      onClose();
      toast.success(readyImages.length > 0 ? '已发布，图片正在安全检测中' : '动态发布成功');

      // 异步触发后端 Sightengine 分级检测与自动处置
      if (readyImages.length > 0 && created._id) {
        void requestMediaModeration({
          targetType: 'post',
          targetId: created._id,
          items: readyImages.map((i) => ({ url: i.url, publicId: i.publicId })),
        }).then((modRes) => {
          const nextItems: ModeratedImageItem[] = modRes.items.map((item) => ({
            url: item.status === 'blocked' ? '' : item.url,
            publicId: item.publicId,
            status: item.status,
            reason: item.reason,
          }));
          onModerationUpdated(created._id, {
            moderationStatus: modRes.overallStatus,
            imageItems: nextItems,
            images: nextItems.filter((i) => i.status !== 'blocked' && i.url).map((i) => i.url),
          });
          if (modRes.overallStatus === 'blocked') {
            toast.error('部分图片涉嫌严重违规，已被系统移除并撤回');
          } else if (modRes.overallStatus === 'warning') {
            toast('部分图片被标记为敏感内容，默认已启用毛玻璃遮罩');
          }
        });
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      // 兼容尚未执行 migration 时回退到旧 createPost 接口
      if (
        readyImages.length === 0 ||
        msg.includes('image_items') ||
        msg.includes('moderation_status')
      ) {
        try {
          const fallback = await postApi.createPost(
            personaId,
            content.trim(),
            readyImages.map((i) => i.url)
          );
          if (fallback.post) {
            onPublished(normalizeToFeedPost(fallback.post));
          }
          setContent('');
          setImages([]);
          onClose();
          toast.success('动态发布成功');
          return;
        } catch (fallbackErr: any) {
          toast.error(fallbackErr?.message || '发布动态失败');
          return;
        }
      }
      toast.error(msg || '发布动态失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="发布新动态"
      onClick={() => !submitting && onClose()}
      className="fixed inset-0 z-[9985] bg-slate-950/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl max-h-[90dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">发布动态</h3>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭发布框"
            className="min-h-[40px] min-w-[40px] -mr-2 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {/* 选择发布角色 */}
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
              选择出场角色
            </p>
            {personas.length === 0 ? (
              <p className="text-xs text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 rounded-xl px-3 py-2">
                暂无可用角色，请先创建角色后再发布动态
              </p>
            ) : (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {personas.map((p) => {
                  const selected = p._id === personaId;
                  return (
                    <button
                      key={p._id}
                      type="button"
                      onClick={() => setPersonaId(p._id)}
                      className={`shrink-0 min-h-[44px] pl-1.5 pr-3 rounded-xl border inline-flex items-center gap-2 text-xs font-medium transition ${
                        selected
                          ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/70'
                      }`}
                    >
                      <AvatarFrame
                        avatarUrl={p.avatar || DEFAULT_AVATAR_URL}
                        frameName={p.avatarFrame || null}
                        size="sm"
                      />
                      <span className="max-w-[96px] truncate">{p.displayName || p.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 文本编辑区 */}
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={2000}
            rows={4}
            placeholder="分享角色此刻的想法、故事或碎片... 输入 #标签 可自动聚合话题"
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 px-3.5 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-400 resize-none"
          />

          {/* 快捷标签 */}
          <div className="flex flex-wrap gap-1.5">
            {QUICK_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => appendTag(tag)}
                className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-300 inline-flex items-center gap-0.5 transition"
              >
                <Hash className="w-3 h-3 opacity-60" />
                {tag}
              </button>
            ))}
          </div>

          {/* 图片九宫格预览 + 上传进度 */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                图片 · {images.length} / {MAX_IMAGES}
              </span>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                直传 Cloudinary，发布后自动安全检测
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {images.map((item) => (
                <div
                  key={item.id}
                  className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                >
                  <img
                    src={item.url || item.previewUrl}
                    alt="待发布图片"
                    className="w-full h-full object-cover"
                  />
                  {item.status === 'uploading' && (
                    <div className="absolute inset-0 bg-slate-950/55 flex flex-col items-center justify-center gap-1.5 px-2">
                      <Loader2 className="w-4 h-4 text-white animate-spin" />
                      <div className="w-full h-1 bg-white/25 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-indigo-400 transition-all duration-150"
                          style={{ width: `${Math.max(8, item.progress)}%` }}
                        />
                      </div>
                      <span className="text-[10px] text-white tabular-nums">{item.progress}%</span>
                    </div>
                  )}
                  {item.status === 'error' && (
                    <div className="absolute inset-0 bg-rose-950/70 flex flex-col items-center justify-center text-white px-2 text-center gap-1">
                      <AlertCircle className="w-4 h-4" />
                      <span className="text-[10px]">上传失败</span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemoveImage(item.id)}
                    aria-label="移除图片"
                    className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-slate-950/70 hover:bg-slate-950 text-white flex items-center justify-center transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              {images.length < MAX_IMAGES && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500 bg-slate-50 dark:bg-slate-800/40 flex items-center justify-center gap-2 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition ${
                    images.length === 0
                      ? 'col-span-3 h-24 flex-row'
                      : 'aspect-square flex-col gap-1'
                  }`}
                >
                  <ImageIcon className="w-5 h-5" />
                  <span className="text-xs font-medium">
                    {images.length === 0 ? `点击上传图片（最多 ${MAX_IMAGES} 张）` : '添加图片'}
                  </span>
                </button>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handlePickFiles}
              className="hidden"
            />
          </div>
        </div>

        {/* 底部操作条 */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 shrink-0">
          <span className="text-xs text-slate-400 tabular-nums">{content.length} / 2000</span>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || isAnyUploading || personas.length === 0}
            className="min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition active:scale-95"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                发布中
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                立即发布
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default FeedComposerModal;
