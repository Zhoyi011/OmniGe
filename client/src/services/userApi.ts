// client/src/services/userApi.ts
import { fetchWithAuth, type User, type UserSettings } from './api';

export interface UpdateProfilePayload {
  displayName?: string;
  birthday?: string | null;
  zodiac?: string;
}

export const userApi = {
  /**
   * 获取当前用户信息
   */
  async getCurrentUser(signal?: AbortSignal): Promise<User> {
    const res = await fetchWithAuth('/api/auth/me', {
      method: 'GET',
      signal
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || '获取用户信息失败');
    }
    return data.user || data;
  },

  /**
   * 更新个人基本信息 (昵称、生日、星座)
   */
  async updateProfile(payload: UpdateProfilePayload, signal?: AbortSignal) {
    const res = await fetchWithAuth('/api/user/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
      signal
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || '更新档案失败');
    }
    return data;
  },

  /**
   * 获取用户偏好设置
   */
  async getSettings(signal?: AbortSignal): Promise<UserSettings> {
    const res = await fetchWithAuth('/api/user/settings', {
      method: 'GET',
      signal
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || '获取设置失败');
    }
    return data.settings || data;
  },

  /**
   * 保存用户偏好设置
   */
  async updateSettings(settings: Partial<UserSettings>, signal?: AbortSignal) {
    const res = await fetchWithAuth('/api/user/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
      signal
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || '保存设置失败');
    }
    return data;
  }
};
