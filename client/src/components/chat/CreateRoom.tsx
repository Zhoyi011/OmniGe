import React, { useState, useRef, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { roomApi, uploadApi } from '../../services/api';
import { Camera, Loader2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useCropDraft } from '../../contexts/CropDraftContext';

interface Props {
  onClose?: () => void;
  onSuccess?: () => void;
}

export const CREATE_ROOM_DRAFT_KEY = 'create_room';
export const CREATE_ROOM_CROP_SCOPE = 'create_room_avatar';

export interface CreateRoomDraft {
  isOpen: boolean;
  name: string;
  description: string;
  avatar: string;
}

const CreateRoom: React.FC<Props> = ({ onClose, onSuccess }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    saveDraft,
    getDraft,
    clearDraft,
    startCropJob,
    peekCropResult,
    clearCropResult,
  } = useCropDraft();

  const initialDraft = getDraft<CreateRoomDraft>(CREATE_ROOM_DRAFT_KEY);
  const [formData, setFormData] = useState({
    name: initialDraft?.name || '',
    description: initialDraft?.description || '',
    avatar: initialDraft?.avatar || '',
  });
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef(formData);
  const isMountedRef = useRef(true);
  const processedJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    formRef.current = formData;
    saveDraft<CreateRoomDraft>(CREATE_ROOM_DRAFT_KEY, {
      isOpen: true,
      name: formData.name,
      description: formData.description,
      avatar: formData.avatar,
    });
  }, [formData, saveDraft]);

  // StrictMode-safe: peek cropped avatar result, upload once per jobId, persist draft & state, then clear result
  useEffect(() => {
    const cropped = peekCropResult(CREATE_ROOM_CROP_SCOPE);
    if (!cropped) return;
    if (processedJobIdRef.current === cropped.jobId) return;
    processedJobIdRef.current = cropped.jobId;

    const uploadCropped = async () => {
      if (isMountedRef.current) {
        setUploading(true);
        setError('');
      }
      try {
        const { avatar } = await uploadApi.uploadPersonaAvatar(
          'room',
          cropped.blob || cropped.dataUrl
        );
        clearCropResult(CREATE_ROOM_CROP_SCOPE, cropped.jobId);
        const nextForm = { ...formRef.current, avatar };
        formRef.current = nextForm;
        saveDraft<CreateRoomDraft>(CREATE_ROOM_DRAFT_KEY, {
          isOpen: true,
          name: nextForm.name,
          description: nextForm.description,
          avatar,
        });
        if (isMountedRef.current) {
          setFormData(nextForm);
        }
        toast.success('群头像已裁剪并上传');
      } catch (err: unknown) {
        clearCropResult(CREATE_ROOM_CROP_SCOPE, cropped.jobId);
        const msg = err instanceof Error ? err.message : '群头像上传失败，请重试';
        if (isMountedRef.current) {
          setError(msg);
        }
        toast.error(msg);
      } finally {
        if (isMountedRef.current) {
          setUploading(false);
        }
      }
    };

    void uploadCropped();
  }, [peekCropResult, clearCropResult, saveDraft]);

  const handleClose = () => {
    clearDraft(CREATE_ROOM_DRAFT_KEY);
    onClose?.();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (fileInputRef.current) fileInputRef.current.value = '';

    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片文件');
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast.error('图片大小不能超过 10MB');
      return;
    }

    // GIF 保留动图直传
    if (file.type === 'image/gif') {
      setUploading(true);
      setError('');
      try {
        const { avatar } = await uploadApi.uploadPersonaAvatar('room', file);
        setFormData((prev) => ({ ...prev, avatar }));
        toast.success('动态群头像已上传');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '动态头像上传失败';
        setError(msg);
        toast.error(msg);
      } finally {
        setUploading(false);
      }
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      const imageSrc = reader.result as string;
      saveDraft<CreateRoomDraft>(CREATE_ROOM_DRAFT_KEY, {
        isOpen: true,
        name: formData.name,
        description: formData.description,
        avatar: formData.avatar,
      });
      startCropJob({
        scope: CREATE_ROOM_CROP_SCOPE,
        imageSrc,
        returnTo: `${location.pathname}${location.search}`,
        title: '裁剪群头像',
        defaultPreset: 'avatar',
        aspect: 1,
        cropShape: 'round',
      });
      navigate('/crop');
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.avatar) {
      toast.error('请上传群头像');
      setError('创建群组前必须上传并裁剪群头像');
      return;
    }
    if (!formData.name.trim()) {
      setError('请输入房间名称');
      return;
    }

    setLoading(true);
    setError('');

    try {
      await roomApi.createRoom(formData.name.trim(), formData.description.trim(), formData.avatar);
      clearDraft(CREATE_ROOM_DRAFT_KEY);
      toast.success('聊天室创建成功');
      if (onSuccess) onSuccess();
      if (onClose) onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '创建失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center z-[9990] p-0 sm:p-4 animate-in fade-in duration-200"
      onClick={handleClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl w-full max-w-md sm:max-w-lg max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl pb-[env(safe-area-inset-bottom)]"
      >
        <div className="h-1.5 bg-gradient-to-r from-sky-500 to-cyan-500 shrink-0" />

        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <h2 className="text-lg font-bold bg-gradient-to-r from-sky-600 to-cyan-600 bg-clip-text text-transparent">
            创建新聊天室
          </h2>
          <button
            type="button"
            onClick={handleClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition"
            aria-label="关闭"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-5">
            {error && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-300 rounded-xl text-sm">
                {error}
              </div>
            )}

            {/* 头像上传区 */}
            <div className="flex flex-col items-center">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2 text-center w-full">
                群头像 <span className="text-rose-500">*</span>
              </label>

              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className={`relative w-24 h-24 rounded-full border-2 border-dashed flex flex-col items-center justify-center cursor-pointer overflow-hidden group transition ${
                  formData.avatar
                    ? 'border-solid border-sky-500'
                    : 'border-slate-300 dark:border-slate-700 hover:border-sky-500 bg-slate-50 dark:bg-slate-800'
                }`}
              >
                {uploading ? (
                  <div className="flex flex-col items-center justify-center gap-1">
                    <Loader2 className="w-6 h-6 text-sky-500 animate-spin" />
                    <span className="text-[10px] text-sky-600 dark:text-sky-400 font-medium">上传中</span>
                  </div>
                ) : formData.avatar ? (
                  <>
                    <img
                      src={formData.avatar}
                      alt="Room Avatar Preview"
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition duration-200">
                      <Camera className="w-6 h-6 text-white" />
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center text-slate-400 group-hover:text-sky-500 transition">
                    <Camera className="w-6 h-6 mb-1" />
                    <span className="text-[10px]">点击上传</span>
                  </div>
                )}
              </button>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept="image/jpeg,image/png,image/gif,image/webp"
                className="hidden"
              />
              {!formData.avatar && !uploading && (
                <p className="text-xs text-rose-500 mt-1.5">创建房间前必须上传群头像</p>
              )}
              {formData.avatar && !uploading && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-2 text-xs text-sky-600 dark:text-sky-400 hover:underline font-medium"
                >
                  重新选择并裁剪群头像
                </button>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                房间名称 <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none transition"
                placeholder="例如：闲聊室"
                maxLength={30}
                required
              />
              <p className="text-xs text-slate-400 mt-1">最多30个字符</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                房间描述
              </label>
              <textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none transition resize-none"
                placeholder="简单介绍一下这个聊天室..."
                rows={3}
                maxLength={200}
              />
              <p className="text-xs text-slate-400 mt-1">最多200个字符</p>
            </div>
          </div>

          <div className="flex gap-3 p-4 sm:px-6 border-t border-slate-100 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900">
            <button
              type="button"
              onClick={handleClose}
              className="flex-1 min-h-[44px] px-4 py-2.5 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={loading || uploading || !formData.avatar}
              className="flex-1 min-h-[44px] bg-gradient-to-r from-sky-500 to-cyan-500 text-white px-4 py-2.5 rounded-xl font-medium hover:brightness-105 transition disabled:opacity-50 shadow-md flex items-center justify-center gap-2"
            >
              {loading ? '创建中...' : uploading ? '头像上传中...' : '创建房间'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreateRoom;
