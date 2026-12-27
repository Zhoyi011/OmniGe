// client/src/components/emoji/EmojiUploader.tsx
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { X, Upload, Loader2, Trash2, CheckCircle, AlertCircle, Crop } from 'lucide-react';
import { batchUploadEmojis } from '../../services/emojiApi';
import { useCropDraft } from '../../contexts/cropDraftContextShared';
import toast from 'react-hot-toast';

interface EmojiUploaderProps {
  onClose: () => void;
  onSuccess: () => void;
}

export interface UploadingFile {
  id: string;
  file: File;
  preview: string;
  status: 'pending' | 'uploading' | 'success' | 'error';
  error?: string;
}

export const EMOJI_UPLOADER_FILES_KEY = 'emoji_uploader_files';
export const EMOJI_UPLOADER_CROP_SCOPE = 'emoji_uploader_crop';

export const EmojiUploader: React.FC<EmojiUploaderProps> = ({ onClose, onSuccess }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    startCropJob,
    peekCropResult,
    clearCropResult,
    setMemoryPayload,
    getMemoryPayload,
    clearMemoryPayload,
  } = useCropDraft();

  const [files, setFiles] = useState<UploadingFile[]>(() => {
    return getMemoryPayload<UploadingFile[]>(EMOJI_UPLOADER_FILES_KEY) || [];
  });
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragCounterRef = useRef(0);
  const navigatingToCropRef = useRef(false);
  const processedCropJobIdRef = useRef<string | null>(null);

  // Sync queued files in memory across /crop route round-trip
  useEffect(() => {
    setMemoryPayload(EMOJI_UPLOADER_FILES_KEY, files);
  }, [files, setMemoryPayload]);

  // Consume cropped emoji returned from /crop safely under StrictMode
  useEffect(() => {
    const cropped = peekCropResult(EMOJI_UPLOADER_CROP_SCOPE);
    if (!cropped) return undefined;
    if (processedCropJobIdRef.current === cropped.jobId) return undefined;
    processedCropJobIdRef.current = cropped.jobId;

    const targetId = cropped.meta?.targetId as string | undefined;
    const origName = (cropped.meta?.name as string | undefined) || `emoji-${Date.now()}`;
    if (!targetId) {
      clearCropResult(EMOJI_UPLOADER_CROP_SCOPE, cropped.jobId);
      return undefined;
    }

    const baseName = origName.replace(/\.[^.]+$/, '') || `emoji-${Date.now()}`;
    const ext = cropped.mimeType === 'image/png' ? 'png' : 'jpg';
    const nextFile = new File([cropped.blob], `${baseName}.${ext}`, {
      type: cropped.mimeType || 'image/png',
    });

    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setFiles((prev) =>
        prev.map((item) => {
          if (item.id !== targetId) return item;
          if (item.preview && item.preview.startsWith('blob:')) {
            URL.revokeObjectURL(item.preview);
          }
          return {
            ...item,
            file: nextFile,
            preview: cropped.dataUrl,
          };
        })
      );
      clearCropResult(EMOJI_UPLOADER_CROP_SCOPE, cropped.jobId);
    });
    return () => {
      active = false;
    };
  }, [peekCropResult, clearCropResult]);

  const handleClose = () => {
    files.forEach((f) => {
      if (f.preview && f.preview.startsWith('blob:')) URL.revokeObjectURL(f.preview);
    });
    clearMemoryPayload(EMOJI_UPLOADER_FILES_KEY);
    onClose();
  };

  const processFiles = useCallback(
    (selectedFiles: FileList | File[]) => {
      const fileArray = Array.from(selectedFiles);

      if (files.length + fileArray.length > 10) {
        toast.error('单次最多上传10张，请分批上传');
        return;
      }

      const validFiles: UploadingFile[] = [];

      for (const file of fileArray) {
        const isValidType = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type);
        const maxSize = file.type === 'image/gif' ? 5 * 1024 * 1024 : 2 * 1024 * 1024;
        const isValidSize = file.size <= maxSize;

        if (!isValidType) {
          toast.error(`${file.name}: 不支持的格式（仅支持 PNG、JPG、GIF、WebP）`);
          continue;
        }
        if (!isValidSize) {
          toast.error(`${file.name}: ${file.type === 'image/gif' ? 'GIF不能超过5MB' : '图片不能超过2MB'}`);
          continue;
        }

        validFiles.push({
          id: `${Date.now()}-${Math.random()}-${file.name}`,
          file,
          preview: URL.createObjectURL(file),
          status: 'pending',
        });
      }

      setFiles((prev) => [...prev, ...validFiles]);
    },
    [files.length]
  );

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current++;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current--;
    if (dragCounterRef.current === 0) {
      setIsDragging(false);
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      dragCounterRef.current = 0;

      const droppedFiles = e.dataTransfer.files;
      if (droppedFiles && droppedFiles.length > 0) {
        processFiles(droppedFiles);
      }
    },
    [processFiles]
  );

  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files.length > 0) {
        processFiles(e.target.files);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
    },
    [processFiles]
  );

  const handleRemoveFile = (id: string) => {
    const file = files.find((f) => f.id === id);
    if (file?.preview && file.preview.startsWith('blob:')) URL.revokeObjectURL(file.preview);
    setFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const handleClearAll = () => {
    files.forEach((f) => {
      if (f.preview && f.preview.startsWith('blob:')) URL.revokeObjectURL(f.preview);
    });
    setFiles([]);
    clearMemoryPayload(EMOJI_UPLOADER_FILES_KEY);
  };

  const handleOpenCropForFile = (item: UploadingFile) => {
    if (item.file.type === 'image/gif') {
      toast('动态 GIF 建议直接原图上传以保留动画', { icon: '✨' });
      return;
    }
    navigatingToCropRef.current = true;
    setMemoryPayload(EMOJI_UPLOADER_FILES_KEY, files);
    startCropJob({
      scope: EMOJI_UPLOADER_CROP_SCOPE,
      imageSrc: item.preview,
      returnTo: `${location.pathname}${location.search}`,
      title: '制作与裁剪表情包',
      defaultPreset: 'emoji',
      aspect: 1,
      cropShape: 'rect',
      meta: { targetId: item.id, name: item.file.name },
    });
    navigate('/crop');
  };

  const handleUpload = async () => {
    if (files.length === 0) {
      toast.error('请选择要上传的表情');
      return;
    }

    if (files.length > 10) {
      toast.error('单次最多上传10张表情');
      return;
    }

    setUploading(true);
    setFiles((prev) => prev.map((f) => ({ ...f, status: 'uploading' })));

    try {
      const fileObjects = files.map((f) => f.file);
      const result = await batchUploadEmojis(fileObjects);

      setFiles((prev) => prev.map((f) => ({ ...f, status: 'success' })));
      toast.success(`成功上传 ${result.emojis.length} 个表情`);

      setTimeout(() => {
        clearMemoryPayload(EMOJI_UPLOADER_FILES_KEY);
        onSuccess();
      }, 1200);
    } catch (error: unknown) {
      console.error('上传失败:', error);
      const msg = error instanceof Error ? error.message : '上传失败';
      setFiles((prev) =>
        prev.map((f) => ({
          ...f,
          status: 'error',
          error: msg,
        }))
      );
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  const getStatusIcon = (status: UploadingFile['status']) => {
    switch (status) {
      case 'uploading':
        return <Loader2 className="w-4 h-4 animate-spin text-sky-500" />;
      case 'success':
        return <CheckCircle className="w-4 h-4 text-emerald-500" />;
      case 'error':
        return <AlertCircle className="w-4 h-4 text-rose-500" />;
      default:
        return null;
    }
  };

  const getStatusBgColor = (status: UploadingFile['status']) => {
    switch (status) {
      case 'uploading':
        return 'ring-2 ring-sky-500';
      case 'success':
        return 'ring-2 ring-emerald-500';
      case 'error':
        return 'ring-2 ring-rose-500';
      default:
        return '';
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center z-50 p-0 sm:p-4"
      onClick={handleClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 12 }}
        className="bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl w-full max-w-2xl max-h-[90dvh] overflow-hidden flex flex-col shadow-2xl pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">上传表情</h2>
          <button
            type="button"
            onClick={handleClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition"
            aria-label="关闭"
          >
            <X className="w-5 h-5 text-slate-500" />
          </button>
        </div>

        {/* 提示信息 */}
        <div className="px-4 py-2 bg-sky-50 dark:bg-sky-900/20 text-xs sm:text-sm text-sky-700 dark:text-sky-300 shrink-0">
          支持 PNG、JPG、GIF、WebP 格式，单张最大 2MB（GIF 5MB），可点击图片进入裁剪配字
        </div>

        {/* 拖拽上传区域 */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4">
          <div
            className={`
              relative w-full min-h-[160px] border-2 border-dashed rounded-xl 
              transition-all duration-200 cursor-pointer
              ${
                isDragging
                  ? 'border-sky-500 bg-sky-50 dark:bg-sky-900/20 scale-[1.02]'
                  : 'border-slate-300 dark:border-slate-700 hover:border-sky-500 hover:bg-sky-50/50 dark:hover:bg-sky-900/10'
              }
              ${files.length > 0 ? 'mb-4' : ''}
            `}
            onDragEnter={handleDragEnter}
            onDragLeave={handleDragLeave}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            <div className="flex flex-col items-center justify-center py-8">
              {isDragging ? (
                <>
                  <Upload className="w-12 h-12 text-sky-500 mb-3 animate-bounce" />
                  <span className="text-sky-500 font-medium">释放以上传表情</span>
                </>
              ) : (
                <>
                  <Upload className="w-12 h-12 text-slate-400 mb-3" />
                  <span className="text-slate-500 dark:text-slate-400 font-medium">点击或拖拽图片到此区域</span>
                  <span className="text-xs text-slate-400 mt-1">最多10张，支持批量上传</span>
                </>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              multiple
              onChange={handleFileSelect}
              className="hidden"
              disabled={uploading}
            />
          </div>

          {/* 文件列表 */}
          {files.length > 0 && (
            <div className="mt-4 space-y-2">
              <div className="flex justify-between items-center text-sm text-slate-500 mb-2">
                <span>已选择 {files.length} 个文件</span>
                {!uploading && files.every((f) => f.status === 'pending') && (
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="text-rose-500 hover:text-rose-600 text-sm"
                  >
                    清空全部
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-64 overflow-y-auto">
                {files.map((file) => (
                  <div
                    key={file.id}
                    className={`relative bg-slate-100 dark:bg-slate-800 rounded-xl overflow-hidden group ${getStatusBgColor(
                      file.status
                    )}`}
                  >
                    <img
                      src={file.preview}
                      alt="预览"
                      className="w-full aspect-square object-cover"
                    />
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-2">
                      {file.status === 'pending' && !uploading && (
                        <>
                          {file.file.type !== 'image/gif' && (
                            <button
                              type="button"
                              onClick={() => handleOpenCropForFile(file)}
                              className="p-2 bg-sky-500 rounded-full hover:bg-sky-600 transition"
                              title="裁剪与加字"
                            >
                              <Crop className="w-4 h-4 text-white" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveFile(file.id)}
                            className="p-2 bg-rose-500 rounded-full hover:bg-rose-600 transition"
                            title="移除"
                          >
                            <Trash2 className="w-4 h-4 text-white" />
                          </button>
                        </>
                      )}
                      {file.status !== 'pending' && (
                        <div className="p-1.5 bg-black/50 rounded-full">
                          {getStatusIcon(file.status)}
                        </div>
                      )}
                    </div>
                    {file.status === 'error' && (
                      <div className="absolute bottom-0 left-0 right-0 bg-rose-500 text-white text-[10px] p-1 truncate">
                        {file.error}
                      </div>
                    )}
                    {file.file.type === 'image/gif' && (
                      <span className="absolute top-1 right-1 text-[9px] bg-black/60 text-white px-1 rounded">
                        GIF
                      </span>
                    )}
                    {file.status === 'success' && (
                      <div className="absolute inset-0 bg-emerald-500/50 flex items-center justify-center">
                        <CheckCircle className="w-8 h-8 text-white" />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 底部按钮 */}
        <div className="flex gap-3 p-4 border-t border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={handleClose}
            className="flex-1 min-h-[44px] px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition font-medium text-sm"
            disabled={uploading}
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleUpload}
            disabled={files.length === 0 || uploading}
            className="flex-1 min-h-[44px] px-4 py-2 bg-gradient-to-r from-sky-500 to-cyan-500 text-white rounded-xl hover:brightness-105 transition disabled:opacity-50 flex items-center justify-center gap-2 shadow-md font-semibold text-sm"
          >
            {uploading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                上传中...
              </>
            ) : (
              <>
                <Upload className="w-4 h-4" />
                上传 {files.length > 0 ? `(${files.length})` : ''}
              </>
            )}
          </button>
        </div>
      </motion.div>
    </div>
  );
};
