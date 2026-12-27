// client/src/contexts/friendContextShared.ts
import { createContext, useContext } from 'react';
import {
  type DmLastMessageSummary,
  type OutgoingFriendRequest,
  type RelationshipDetails,
  type SearchPersonaResult,
} from '../services/friendApi';
import type { Friend, FriendRequest } from './appDataContextShared';

export const getCompositeKey = (
  userId: string | undefined | null,
  personaId: string | undefined | null
): string => {
  return `${userId || 'system'}#${personaId || ''}`;
};

export interface FriendContextType {
  friends: Friend[];
  requests: FriendRequest[];
  outgoingRequests: OutgoingFriendRequest[];
  unreadCount: number;
  loading: boolean;
  dmUnreadByPersona: Record<string, number>;
  lastDmByPersona: Record<string, DmLastMessageSummary>;
  totalDmUnread: number;
  fetchFriends: () => Promise<void>;
  fetchRequests: () => Promise<void>;
  fetchOutgoingRequests: () => Promise<void>;
  refreshDmSummaries: () => Promise<void>;
  markDmConversationRead: (dmKey: string, peerPersonaId?: string) => Promise<void>;
  sendRequest: (toPersonaId: string, message?: string, fromPersonaId?: string) => Promise<boolean>;
  acceptRequest: (requestId: string) => Promise<boolean>;
  rejectRequest: (requestId: string) => Promise<boolean>;
  cancelRequest: (requestId: string) => Promise<boolean>;
  removeFriend: (friendPersonaId: string, myPersonaId?: string) => Promise<boolean>;
  searchPersonas: (q: string) => Promise<SearchPersonaResult[]>;
  getRelationshipWithPersona: (
    targetPersonaId: string,
    activePersonaIdOverride?: string | null
  ) => Promise<RelationshipDetails>;
  friendsMap: Record<string, Friend>;
  checkFriendship: (userId: string, personaId: string) => boolean;
  getCompositeKey: (
    userId: string | undefined | null,
    personaId: string | undefined | null
  ) => string;
}

export const FALLBACK_FRIEND_CONTEXT: FriendContextType = {
  friends: [],
  requests: [],
  outgoingRequests: [],
  unreadCount: 0,
  loading: false,
  dmUnreadByPersona: {},
  lastDmByPersona: {},
  totalDmUnread: 0,
  fetchFriends: async () => {},
  fetchRequests: async () => {},
  fetchOutgoingRequests: async () => {},
  refreshDmSummaries: async () => {},
  markDmConversationRead: async () => {},
  sendRequest: async () => false,
  acceptRequest: async () => false,
  rejectRequest: async () => false,
  cancelRequest: async () => false,
  removeFriend: async () => false,
  searchPersonas: async () => [],
  getRelationshipWithPersona: async () => ({ status: 'none' }),
  friendsMap: {},
  checkFriendship: () => false,
  getCompositeKey,
};

export const FriendContext = createContext<FriendContextType>(FALLBACK_FRIEND_CONTEXT);

export const useFriend = () => {
  return useContext(FriendContext) || FALLBACK_FRIEND_CONTEXT;
};
