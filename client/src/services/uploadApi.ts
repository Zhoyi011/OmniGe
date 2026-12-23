// client/src/services/uploadApi.ts
// Cloudinary 无签名直传 API（头像、动态配图与语音消息，零 any）

import { getFastAuthUser, isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  getCloudinaryConfig,
  uploadAvatarToCloudinary,
  uploadPostImageToCloudinary,
} from './cloudinaryUpload';

async function requireAuthUser() {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase 服务未配置，请检查环境变量');
  }
  const user = await getFastAuthUser();
  if (!user) {
    throw new Error('请先登录后再继续操作');
  }
  return user;
}

export const uploadApi = {
  uploadUserAvatar: async (
    file: File | Blob | string
  ): Promise<{ success: boolean; avatar: string; publicId?: string; message: string }> => {
    const result = await uploadAvatarToCloudinary(file, 'user');
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        await supabase.from('profiles').update({ avatar_url: result.url }).eq('id', user.id);
      }
    } catch {
      // 允许单独预览上传
    }
    return {
      success: true,
      avatar: result.url,
      publicId: result.publicId,
      message: '头像已上传至云端',
    };
  },

  deleteUserAvatar: async (): Promise<{ success: boolean; message: string }> => {
    const user = await requireAuthUser();
    const { error } = await supabase.from('profiles').update({ avatar_url: '' }).eq('id', user.id);
    if (error) throw error;
    return { success: true, message: '已恢复默认头像' };
  },

  uploadPersonaAvatar: async (
    personaId: string,
    file: File | Blob | string
  ): Promise<{ success: boolean; avatar: string; publicId?: string; message: string }> => {
    const result = await uploadAvatarToCloudinary(file, 'persona');
    if (
      personaId &&
      personaId !== 'temp' &&
      personaId !== 'room' &&
      /^[0-9a-f-]{36}$/i.test(personaId)
    ) {
      await supabase.from('personas').update({ avatar_url: result.url }).eq('id', personaId);
    }
    return {
      success: true,
      avatar: result.url,
      publicId: result.publicId,
      message: '角色头像已上传至云端',
    };
  },

  deletePersonaAvatar: async (personaId: string): Promise<{ success: boolean; message: string }> => {
    if (/^[0-9a-f-]{36}$/i.test(personaId)) {
      const { error } = await supabase
        .from('personas')
        .update({ avatar_url: '' })
        .eq('id', personaId);
      if (error) throw error;
    }
    return { success: true, message: '已重置角色头像' };
  },

  uploadPostImage: async (
    file: File | Blob | string
  ): Promise<{ success: boolean; url: string; publicId?: string; message: string }> => {
    const result = await uploadPostImageToCloudinary(file);
    return {
      success: true,
      url: result.url,
      publicId: result.publicId,
      message: '配图已上传至云端',
    };
  },

  uploadAudio: async (
    audioBlob: Blob
  ): Promise<{ success: boolean; url: string; message: string }> => {
    const { cloudName, uploadPreset } = getCloudinaryConfig();
    const formData = new FormData();
    formData.append('file', audioBlob, `voice-${Date.now()}.webm`);
    formData.append('upload_preset', uploadPreset);
    formData.append('folder', 'omnige/audio');

    const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`, {
      method: 'POST',
      body: formData,
    });
    const payload = (await response.json().catch(() => ({}))) as {
      secure_url?: string;
      url?: string;
      error?: { message?: string };
    };
    const url = payload.secure_url || payload.url || '';
    if (!response.ok || !url) {
      throw new Error(payload.error?.message || '语音消息上传失败');
    }
    return {
      success: true,
      url,
      message: '语音已上传至云端',
    };
  },

  deleteAudio: async (_audioUrl: string): Promise<{ success: boolean; message: string }> => {
    void _audioUrl;
    return {
      success: true,
      message: '已移除语音消息',
    };
  },
};
