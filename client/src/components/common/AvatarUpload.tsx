import React, { useState, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';
import { uploadAvatarToCloudinary } from '../../services/cloudinaryUpload';
import { useCropDraft } from '../../contexts/CropDraftContext';

interface Props {
  currentAvatar?: string;
  onUpload: (url: string) => void;
  onClose: () => void;
  title?: string;
  type?: 'user' | 'persona';
  personaId?: string;
  draftScope?: string;
  onBeforeNavigateCrop?: () => void;
}

const AvatarUpload: React.FC<Props> = ({
  currentAvatar,
  onUpload,
  onClose,
  title = '更换头像',
  type = 'user',
  personaId,
  draftScope,
  onBeforeNavigateCrop,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { startCropJob } = useCropDraft();

  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片文件');
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast.error('图片大小不能超过 10MB');
      return;
    }

    if (fileInputRef.current) fileInputRef.current.value = '';

    // GIF 保留动图直接无损上传至 Cloudinary
    if (file.type === 'image/gif') {
      setUploading(true);
      try {
        const result = await uploadAvatarToCloudinary(file, type);
        setPreview(result.url);
        toast.success('动态头像上传成功');
        onUpload(result.url);
        window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));
        setTimeout(() => {
          onClose();
        }, 200);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '头像上传失败';
        toast.error(msg);
      } finally {
        setUploading(false);
      }
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      const imageSrc = reader.result as string;
      onBeforeNavigateCrop?.();
      startCropJob({
        scope: draftScope || `avatar_upload:${type}:${personaId || 'default'}`,
        imageSrc,
        returnTo: `${location.pathname}${location.search}`,
        title: title || '裁剪头像',
        defaultPreset: 'avatar',
        aspect: 1,
        cropShape: 'round',
        meta: { type, personaId },
      });
      onClose();
      navigate('/crop');
    };
    reader.readAsDataURL(file);
  };

  const handleDelete = () => {
    setDeleting(true);
    setPreview(DEFAULT_AVATAR_URL);
    toast.success('已恢复默认头像');
    onUpload(DEFAULT_AVATAR_URL);
    window.dispatchEvent(new CustomEvent('refreshData', { detail: { type: 'all' } }));
    setDeleting(false);
    setTimeout(() => {
      onClose();
    }, 200);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.96, opacity: 0, y: 12 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.96, opacity: 0, y: 12 }}
        className="bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-sky-500 to-cyan-600 px-6 py-4 shrink-0">
          <h2 className="text-lg font-bold text-white">{title}</h2>
          <p className="text-sky-100 text-xs mt-0.5">支持 JPG、PNG、GIF，选择后将进入全屏裁剪工坊</p>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          <div className="flex justify-center mb-6">
            <div className="relative">
              <div className="w-32 h-32 rounded-full overflow-hidden bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-700 dark:to-slate-600 shadow-lg">
                <img
                  src={preview || currentAvatar || DEFAULT_AVATAR_URL}
                  alt="头像预览"
                  className="w-full h-full object-cover"
                />
              </div>
              {uploading && (
                <div className="absolute inset-0 bg-black/50 rounded-full flex items-center justify-center">
                  <div className="w-8 h-8 border-4 border-white border-t-transparent rounded-full animate-spin" />
                </div>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="w-full min-h-[44px] bg-gradient-to-r from-sky-500 to-cyan-600 text-white py-2.5 rounded-xl font-medium hover:brightness-105 transition disabled:opacity-50 shadow-md"
            >
              {uploading ? '上传中...' : '选择图片并裁剪'}
            </button>

            {(currentAvatar || preview) && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className="w-full min-h-[44px] border border-rose-300 dark:border-rose-700 text-rose-500 py-2.5 rounded-xl font-medium hover:bg-rose-50 dark:hover:bg-rose-900/20 transition disabled:opacity-50"
              >
                {deleting ? '删除中...' : '删除头像'}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 py-2.5 rounded-xl font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition"
            >
              取消
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp"
            onChange={handleFileSelect}
            className="hidden"
          />
        </div>
      </motion.div>
    </motion.div>
  );
};

export default AvatarUpload;
