// client/src/services/personaApi.ts
import { request } from './api';
import type { Persona } from './api';

export type { Persona };

export interface PersonaRequestPayload {
  name: string;
  description: string;
  tags?: string[];
  avatar?: string;
}

export interface PersonaSearchResponse {
  personas: Persona[];
  total: number;
  page: number;
  totalPages: number;
}

export interface PersonaReviewPayload {
  status: 'approved' | 'rejected';
  comment?: string;
}

export interface PersonaUpdateSettingsPayload {
  avatar?: string;
  signature?: string;
  displayName?: string;
}

export interface AddRelationshipPayload {
  targetPersonaId: string;
  type: 'friend' | 'couple' | 'soulmate' | 'master' | 'apprentice';
  cardId?: string;
}

export interface PersonaPostsResponse {
  posts: any[];
  total: number;
  page: number;
  totalPages: number;
}

/**
 * 角色 Persona API 服务层
 */
export const personaApi = {
  /**
   * 获取我的角色列表
   */
  getMyPersonas: (signal?: AbortSignal) =>
    request<Persona[]>('/persona/my', { signal }),

  /**
   * 提交角色申请 (别名)
   */
  requestPersona: (data: PersonaRequestPayload) =>
    request<{ message: string; persona: Persona }>('/persona/request', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  createRequest: (data: PersonaRequestPayload) =>
    request<{ message: string; persona: Persona }>('/persona/request', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  /**
   * 获取待审核角色列表
   */
  getPending: (signal?: AbortSignal) =>
    request<Persona[]>('/persona/pending', { signal }),

  /**
   * 审核角色
   */
  reviewPersona: (id: string, status: 'approved' | 'rejected', comment?: string) =>
    request<{ message: string; persona: Persona }>(`/persona/review/${id}`, {
      method: 'POST',
      body: JSON.stringify({ status, comment }),
    }),

  /**
   * 搜索角色 (已批准)
   */
  searchPersonas: (q: string, page = 1, limit = 20, signal?: AbortSignal) =>
    request<PersonaSearchResponse>(
      `/persona/search?q=${encodeURIComponent(q)}&page=${page}&limit=${limit}`,
      { signal }
    ),

  /**
   * 获取角色详情
   */
  getPersonaDetail: (personaId: string, signal?: AbortSignal) =>
    request<Persona>(`/persona/${personaId}`, { signal }),

  /**
   * 给角色添加守护
   */
  addGuardian: (personaId: string, amount: number) =>
    request<{ message: string; totalGuardianAmount: number }>(`/persona/${personaId}/guardian`, {
      method: 'POST',
      body: JSON.stringify({ amount }),
    }),

  /**
   * 发布角色动态
   */
  addPost: (personaId: string, content: string, images?: string[]) =>
    request<{ message: string; posts: any[] }>(`/persona/${personaId}/post`, {
      method: 'POST',
      body: JSON.stringify({ content, images }),
    }),

  /**
   * 获取角色动态列表
   */
  getPosts: (personaId: string, page = 1, limit = 20, signal?: AbortSignal) =>
    request<PersonaPostsResponse>(
      `/persona/${personaId}/posts?page=${page}&limit=${limit}`,
      { signal }
    ),

  /**
   * 点赞/取消点赞动态
   */
  likePost: (personaId: string, postId: string) =>
    request<{ message: string; isLiked: boolean; likeCount: number }>(
      `/persona/${personaId}/posts/${postId}/like`,
      { method: 'POST' }
    ),

  /**
   * 修改角色基本设置 (头像/签名/昵称)
   */
  updateSettings: (personaId: string, data: PersonaUpdateSettingsPayload) =>
    request<{ success: boolean; message: string; persona: Persona }>(
      `/persona/${personaId}/settings`,
      {
        method: 'PUT',
        body: JSON.stringify(data),
      }
    ),

  /**
   * 建立关系
   */
  addRelationship: (personaId: string, payload: AddRelationshipPayload) =>
    request<{ message: string; relationships: any[] }>(`/persona/${personaId}/relationship`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /**
   * 移除关系
   */
  removeRelationship: (personaId: string, targetId: string) =>
    request<{ message: string; relationships: any[] }>(`/persona/${personaId}/relationship/${targetId}`, {
      method: 'DELETE',
    }),

  /**
   * 引导流程：选择系统预设角色模板并激活
   */
  adoptTemplate: (templateId: string) =>
    request<{ message: string; persona: Persona }>('/persona/adopt-template', {
      method: 'POST',
      body: JSON.stringify({ templateId }),
    }),

  /**
   * 引导流程：自定义角色快速审核并激活
   */
  onboardingAutoApprove: (id: string) =>
    request<{ message: string; persona: Persona }>(`/persona/onboarding-auto-approve/${id}`, {
      method: 'POST',
    }),
};
