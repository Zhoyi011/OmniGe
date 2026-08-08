import React, { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { roomApi } from '../../services/api';
import { Camera, Loader2, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { ImageCropperModal } from '../common/ImageCropperModal';

interface Props {
  onClose?: () => void;
  onSuccess?: () => void;
}

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

function dataURLtoFile(dataurl: string, filename: string): File {
  const arr = dataurl.split(',');
  const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new File([u8arr], filename, { type: mime });
}

const CreateRoom: React.FC<Props> = ({ onClose, onSuccess }) => {
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    avatar: ''
  });
  const [rawCropImage, setRawCropImage] = useState<string | null>(null);
  const [showCropper, setShowCropper] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      toast.error('图片大小不能超过 15MB');
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setRawCropImage(reader.result as string);
      setShowCropper(true);
    };
    reader.readAsDataURL(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCropComplete = (croppedBase64: string) => {
    setShowCropper(false);
    const croppedFile = dataURLtoFile(croppedBase64, `room_${Date.now()}.jpg`);
    uploadCroppedAvatar(croppedFile);
  };

  const uploadCroppedAvatar = async (file: File) => {
    setUploading(true);
    const toastId = toast.loading('正在上传群头像...');
    const body = new FormData();
    body.append('avatar', file);

    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/upload/room-avatar-temp`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        },
        body
      });

      if (!res.ok) {
        throw new Error('上传头像失败');
      }

      const data = await res.json();
      setFormData(prev => ({ ...prev, avatar: data.avatar }));
      toast.success('群头像上传成功！', { id: toastId });
    } catch (err: any) {
      toast.error(err.message || '头像上传失败', { id: toastId });
    } finally {
      setUploading(false);
    }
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
      if (onSuccess) onSuccess();
      if (onClose) onClose();
      navigate(0);
    } catch (err: any) {
      setError(err.message || '创建失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-2xl">
        <div className="h-2 bg-gradient-to-r from-blue-500 to-cyan-500"></div>
        
        <div className="p-6">
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-xl font-bold bg-gradient-to-r from-blue-600 to-cyan-600 bg-clip-text text-transparent">
              创建新聊天室
            </h2>
            <button
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition"
            >
              ✕
            </button>
          </div>

          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-600 rounded-xl text-sm">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit}>
            {/* 头像上传区 */}
            <div className="flex flex-col items-center mb-6">
              <label className="block text-sm font-medium text-gray-700 mb-2 text-center w-full">
                群头像 <span className="text-red-500">*</span>
              </label>
              
              <div 
                onClick={() => !uploading && fileInputRef.current?.click()}
                className={`relative w-24 h-24 rounded-full border-2 border-dashed flex flex-col items-center justify-center cursor-pointer overflow-hidden group transition ${
                  formData.avatar ? 'border-solid border-blue-500' : 'border-gray-300 hover:border-blue-500 bg-gray-50'
                }`}
              >
                {formData.avatar ? (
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
                ) : uploading ? (
                  <Loader2 className="w-6 h-6 text-blue-500 animate-spin" />
                ) : (
                  <div className="flex flex-col items-center text-gray-400 group-hover:text-blue-500 transition">
                    <Camera className="w-6 h-6 mb-1" />
                    <span className="text-[10px]">点击上传</span>
                  </div>
                )}
              </div>
              <input 
                type="file" 
                ref={fileInputRef} 
                onChange={handleFileChange} 
                accept="image/*" 
                className="hidden" 
              />
              {!formData.avatar && !uploading && (
                <p className="text-xs text-red-500 mt-1">创建房间前必须上传群头像</p>
              )}
            </div>

            <div className="mb-5">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                房间名称 <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition"
                placeholder="例如：闲聊室"
                maxLength={30}
                required
              />
              <p className="text-xs text-gray-400 mt-1">最多30个字符</p>
            </div>

            <div className="mb-6">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                房间描述
              </label>
              <textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition resize-none"
                placeholder="简单介绍一下这个聊天室..."
                rows={3}
                maxLength={200}
              />
              <p className="text-xs text-gray-400 mt-1">最多200个字符</p>
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-4 py-3 border border-gray-200 text-gray-600 rounded-xl font-medium hover:bg-gray-50 transition"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={loading || uploading || !formData.avatar}
                className="flex-1 bg-gradient-to-r from-blue-500 to-cyan-500 text-white px-4 py-3 rounded-xl font-medium hover:from-blue-600 hover:to-cyan-600 transition disabled:opacity-50 shadow-md flex items-center justify-center gap-2"
              >
                {loading ? '创建中...' : '创建房间'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {showCropper && rawCropImage && (
        <ImageCropperModal
          isOpen={showCropper}
          imageSrc={rawCropImage}
          title="裁剪群头像"
          aspect={1}
          cropShape="rect"
          onCropComplete={handleCropComplete}
          onCancel={() => setShowCropper(false)}
        />
      )}
    </div>
  );
};

export default CreateRoom;