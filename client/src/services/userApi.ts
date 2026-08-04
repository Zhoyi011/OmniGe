// client/src/services/userApi.ts
import { fetchWithAuth, request, type User, type UserSettings } from './api';

export interface UpdateProfilePayload {
  displayName?: string;
  birthday?: string | null;
  zodiac?: string;
}

let inFlightSyncPromise: Promise<any> | null = null;
let lastSyncTime = 0;
let lastSyncResult: any = null;

export const userApi = {
  /**
   * 静默同步用户信息/钻石数/未读数等 (带有 In-Flight 锁、3秒防抖和缓存)
   */
  async syncUser(options: { silent?: boolean } = {}): Promise<any> {
    const now = Date.now();
    // 1. 3秒内防抖：如果已有最近请求结果，直接返回缓存
    if (lastSyncResult && (now - lastSyncTime < 3000)) {
      return lastSyncResult;
    }

    // 2. In-Flight 防重：如果有并发请求在进行中，复用该 Promise，绝对不取消并重发
    if (inFlightSyncPromise) {
      return inFlightSyncPromise;
    }

    // 3. 发起同步请求
    inFlightSyncPromise = (async () => {
      try {
        const data = await request<any>('/user/sync', { silent: true, ...options } as any);
        if (data && data.success) {
          lastSyncResult = data;
          lastSyncTime = Date.now();
        }
        return data;
      } catch (error: any) {
        // 静默处理取消及常见静默异常
        if (error?.name === 'AbortError' || error?.isAborted || error?.message?.includes('aborted')) {
          return lastSyncResult || null;
        }
        return null;
      } finally {
        inFlightSyncPromise = null;
      }
    })();

    return inFlightSyncPromise;
  },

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
