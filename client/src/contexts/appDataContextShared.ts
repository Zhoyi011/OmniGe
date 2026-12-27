// client/src/contexts/appDataContextShared.ts
import React, { createContext, useContext } from 'react';
import type { Session } from '@supabase/supabase-js';
import { type Room, type Persona, type User, type Message } from '../services/api';

export type { Room, Persona, User, Message };

export interface FriendRequest {
  _id?: string;
  id?: string;
  fromPersona?: any;
  fromPersonaId?: any;
  toPersonaId?: any;
  status?: string;
  message?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface Friend {
  _id?: string;
  id?: string;
  friend?: any;
  friendPersonaId?: any;
  personaId?: any;
  status?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface Notification {
  _id: string;
  type: string;
  title?: string;
  message: string;
  content?: string;
  read: boolean;
  createdAt: string;
  metadata?: Record<string, unknown>;
  [key: string]: any;
}

export interface Transaction {
  _id: string;
  type: string;
  amount: number;
  description: string;
  createdAt: string;
  [key: string]: any;
}

export interface AppData {
  userInfo: User | null;
  authSession: Session | null;
  isAuthenticated: boolean;
  diamonds: number;
  paidDiamonds: number;
  freeDiamonds: number;
  userStats: any;
  personas: Persona[];
  currentPersona: Persona | null;
  activePersonaId: string | null;
  rooms: Room[];
  pendingRooms: Room[];
  unreadTotal: number;
  friends: Friend[];
  friendRequests: FriendRequest[];
  friendRequestCount: number;
  transactions: Transaction[];
  redeemHistory: any[];
  walletStats: any;
  notifications: Notification[];
  unreadNotificationCount: number;
  isLoading: boolean;
  isInitialized: boolean;
  lastUpdated: Date;
  isOnline: boolean;
}

export interface AppDataContextType extends AppData {
  refreshAll: () => Promise<void>;
  refreshRooms: (uidOverride?: string) => Promise<void>;
  refreshFriends: () => Promise<void>;
  refreshPersonas: () => Promise<void>;
  refreshWallet: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  refreshUserInfo: () => Promise<void>;
  refreshQuickSync: () => Promise<any>;
  switchPersona: (persona: Persona) => Promise<boolean>;
  setRooms: React.Dispatch<React.SetStateAction<Room[]>>;
  setPendingRooms: React.Dispatch<React.SetStateAction<Room[]>>;
  setUnreadTotal: React.Dispatch<React.SetStateAction<number>>;
  setFriendRequests: React.Dispatch<React.SetStateAction<FriendRequest[]>>;
  setCurrentPersona: React.Dispatch<React.SetStateAction<Persona | null>>;
  setPersonas: React.Dispatch<React.SetStateAction<Persona[]>>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  deleteReadNotifications: () => Promise<void>;
  deleteAllNotifications: () => Promise<void>;
  addNotification: (notification: Notification) => void;
  pausePolling: () => void;
  resumePolling: () => void;
}

const noopAsync = async () => {};
const noop = () => {};

export const FALLBACK_APP_DATA: AppDataContextType = {
  userInfo: null,
  authSession: null,
  isAuthenticated: false,
  diamonds: 0,
  paidDiamonds: 0,
  freeDiamonds: 0,
  userStats: null,
  personas: [],
  currentPersona: null,
  activePersonaId: null,
  rooms: [],
  pendingRooms: [],
  unreadTotal: 0,
  friends: [],
  friendRequests: [],
  friendRequestCount: 0,
  transactions: [],
  redeemHistory: [],
  walletStats: null,
  notifications: [],
  unreadNotificationCount: 0,
  isLoading: false,
  isInitialized: false,
  lastUpdated: new Date(),
  isOnline: true,
  refreshAll: noopAsync,
  refreshRooms: noopAsync,
  refreshFriends: noopAsync,
  refreshPersonas: noopAsync,
  refreshWallet: noopAsync,
  refreshNotifications: noopAsync,
  refreshUserInfo: noopAsync,
  refreshQuickSync: noopAsync,
  switchPersona: async () => false,
  setRooms: noop as any,
  setPendingRooms: noop as any,
  setUnreadTotal: noop as any,
  setFriendRequests: noop as any,
  setCurrentPersona: noop as any,
  setPersonas: noop as any,
  markNotificationRead: noopAsync,
  markAllNotificationsRead: noopAsync,
  deleteNotification: noopAsync,
  deleteReadNotifications: noopAsync,
  deleteAllNotifications: noopAsync,
  addNotification: noop,
  pausePolling: noop,
  resumePolling: noop,
};

export const AppDataContext = createContext<AppDataContextType>(FALLBACK_APP_DATA);

export const useAppData = (): AppDataContextType => {
  return useContext(AppDataContext) || FALLBACK_APP_DATA;
};
