// client/src/services/authApi.ts
// 万物阁 (OmniGe) — Supabase 认证与资料 API（从 api.ts 拆出）

import {
  signInWithIdentifierPassword,
  supabase,
} from '../lib/supabase';
import { inviteApi } from './inviteApi';
import { userApi } from './userApi';

export interface ReferralRecord {
  _id: string;
  username: string;
  email: string;
  createdAt: string;
}

export interface LoginResponse {
  message: string;
  token: string;
  user: User;
  needsInvite?: boolean;
}

export interface User {
  _id: string;
  username: string;
  email: string;
  displayName?: string;
  avatar?: string;
  role: 'owner' | 'super_admin' | 'admin' | 'user';
  status: 'active' | 'banned' | 'muted' | 'online' | 'away';
  frozenUntil?: string | null;
  freezeReason?: string | null;
  hasAccess: boolean;
  coins: number;
  diamonds: number;
  paidDiamonds?: number;
  freeDiamonds?: number;
  rechargeDiamonds?: number;
  theme: string;
  notifications: boolean;
  soundEnabled: boolean;
  defaultTranslate: string;
  createdAt: string;
  lastLogin?: string;
  loginStreak?: number;
  dailyDiamondStreak?: number;
  birthday?: string | null;
  zodiac?: string;
  onboarded?: boolean;
  onboardingStep?: number;
  isTourCompleted?: boolean;
  groupTourCompleted?: boolean;
  activePersonaId?: string;
  myReferralCode?: string;
  referredBy?: string;
  referralCount?: number;
  referralEarnings?: number;
  equippedItems?: {
    avatarFrame?: string;
    ring?: string;
    relationshipCard?: string;
  };
  stats?: {
    totalMessages: number;
    totalRooms: number;
    totalPersonas: number;
  };
}

export interface UserSettings {
  theme: 'light' | 'dark' | 'auto';
  notifications: boolean;
  soundEnabled: boolean;
  defaultTranslate: 'off' | 'simplified' | 'traditional';
}

export interface UpdateSettingsResponse {
  message: string;
  user: User;
}

export interface RefreshTokenResponse {
  success: boolean;
  token: string;
  user: User;
}

export interface GetReferralsResponse {
  success: boolean;
  referrals: ReferralRecord[];
}

export const authApi = {
  register: async (email: string, password: string, inviteCode?: string): Promise<LoginResponse> => {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    if (inviteCode?.trim()) {
      await inviteApi.bindInviteCode(inviteCode.trim()).catch(() => {});
    }
    const user = await userApi.getCurrentUser();
    return {
      message: '注册成功',
      token: data.session?.access_token || '',
      user,
    };
  },

  login: async (identifier: string, password: string): Promise<LoginResponse> => {
    const data = await signInWithIdentifierPassword(identifier, password);
    const user = await userApi.getCurrentUser();
    return {
      message: '登录成功',
      token: data.session?.access_token || '',
      user,
    };
  },

  verifyInvite: async (inviteCode: string): Promise<LoginResponse> => {
    const res = await inviteApi.bindInviteCode(inviteCode);
    const user = await userApi.getCurrentUser();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return {
      message: res.message,
      token: session?.access_token || '',
      user,
    };
  },

  getCurrentUser: async (): Promise<User> => userApi.getCurrentUser(),
  getMe: async (): Promise<User> => userApi.getCurrentUser(),
  getSettings: async (): Promise<UserSettings> => userApi.getSettings(),
  updateSettings: async (settings: Partial<UserSettings>): Promise<UpdateSettingsResponse> => {
    const res = await userApi.updateSettings(settings);
    const user = await userApi.getCurrentUser();
    return {
      message: res.message,
      user,
    };
  },
  refreshToken: async (): Promise<RefreshTokenResponse> => {
    const { data, error } = await supabase.auth.refreshSession();
    if (error) throw error;
    const user = await userApi.getCurrentUser();
    return {
      success: true,
      token: data.session?.access_token || '',
      user,
    };
  },
  getReferrals: async (): Promise<GetReferralsResponse> => {
    const stats = await inviteApi.getReferralStats();
    return {
      success: true,
      referrals: stats.referrals.map((r) => ({
        _id: r._id,
        username: r.username,
        email: r.email || '',
        createdAt: r.createdAt,
      })),
    };
  },
};
