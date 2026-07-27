// client/src/services/activityApi.ts
const API_BASE = import.meta.env.VITE_API_BASE || '/api';

const getToken = () => localStorage.getItem('token');

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '请求失败');
  return data;
}

export interface ActivityRewardFrame {
  _id?: string;
  name: string;
  image?: string;
  previewImage?: string;
  description?: string;
  rarity?: string;
}

export interface Activity {
  _id: string;
  title: string;
  description: string;
  coverUrl: string;
  embedUrl: string;
  githubUrl?: string;
  rewardDiamonds: number;
  rewardFrameId?: ActivityRewardFrame | string | null;
  startTime: string;
  endTime: string;
  isActive: boolean;
  maxClaimsPerUser: number;
  userClaimCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ClaimRewardResult {
  success: boolean;
  message: string;
  rewardDiamonds: number;
  rewardFrame?: {
    id: string;
    name: string;
    image: string;
    rarity?: string;
  } | null;
  totalDiamonds: number;
  paidDiamonds: number;
  freeDiamonds: number;
  claimCount: number;
}

export const activityApi = {
  // 1. 获取玩家生效中的活动列表
  getActiveActivities: () => request<Activity[]>('/activity/active'),

  // 2. (管理员) 获取所有活动
  getAllActivitiesAdmin: () => request<Activity[]>('/activity/admin/all'),

  // 3. (管理员) 创建新活动
  createActivityAdmin: (data: Partial<Activity>) =>
    request<{ success: boolean; message: string; activity: Activity }>('/activity/admin/create', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // 4. (管理员) 修改活动
  updateActivityAdmin: (id: string, data: Partial<Activity>) =>
    request<{ success: boolean; message: string; activity: Activity }>(`/activity/admin/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  // 5. (管理员) 删除活动
  deleteActivityAdmin: (id: string) =>
    request<{ success: boolean; message: string }>(`/activity/admin/${id}`, {
      method: 'DELETE',
    }),

  // 6. (玩家) 通关领奖请求
  claimReward: (activityId: string, body: { score?: number } = {}) =>
    request<ClaimRewardResult>(`/activity/${activityId}/claim`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
