// client/src/services/voiceTypes.ts
// 语音房共享类型定义（麦位、同步观影、共享音乐、成员与消息）

import type { ActivePersonaEntry } from '../utils/musicPavilionHelpers';

export type WatchControlMode = 'host_only' | 'host_and_admin' | 'host_admin_speaker';

export type WatchVideoPlatform = 'youtube' | 'bilibili';

export interface VoiceSeatPersona {
  _id: string;
  name: string;
  displayName: string;
  avatar: string;
  avatarFrame?: string;
  sameNameNumber: number;
  title: string;
}

export interface VoiceSeat {
  index: number;
  persona: VoiceSeatPersona | null;
  userId: string | null;
  muted: boolean;
  isLocked: boolean;
  isMutedByHost: boolean;
}

export interface VoiceHostSeat {
  persona: VoiceSeatPersona | null;
  userId: string | null;
  muted: boolean;
}

export interface VoiceIntimacySeat {
  persona: VoiceSeatPersona | null;
  userId: string | null;
  muted: boolean;
  isMutedByHost?: boolean;
}

export interface VoiceIntimacyApplicant {
  personaId: string;
  userId: string;
  persona: VoiceSeatPersona;
}

export interface VoiceWatchPartyState {
  enabled: boolean;
  controlMode: WatchControlMode;
  platform: WatchVideoPlatform | null;
  videoId: string;
  part: number;
  rawUrl: string;
  title: string;
  isPlaying: boolean;
  baseTime: number;
  updatedAt: number;
  updatedBy: {
    userId: string;
    personaId?: string;
    personaName: string;
  } | null;
}

export interface VoiceSharedMusicTrack {
  id?: string;
  title: string;
  artist: string;
  coverUrl: string;
  videoUrl: string;
  platform: string;
  duration?: string;
  durationSeconds?: number;
}

export interface VoiceSharedMusicState {
  track: VoiceSharedMusicTrack;
  isPlaying: boolean;
  baseTime: number;
  updatedAt: number;
  updatedBy?: {
    userId: string;
    personaName: string;
  };
}

export interface VoiceRoomMember {
  _id: string; // personaId
  userId: string;
  name: string;
  displayName: string;
  avatar: string;
  avatarFrame?: string;
  sameNameNumber?: number;
  title?: string;
  joinedAt?: string;
}

export type MusicControlMode = 'host_only' | 'host_and_admin' | 'everyone';

export interface VoiceRoomState {
  roomId: string;
  creatorId: string;
  members: VoiceRoomMember[];
  seats: VoiceSeat[];
  hostSeat: VoiceHostSeat | null;
  intimacySeatEnabled: boolean;
  intimacySeat: VoiceIntimacySeat | null;
  intimacySeatApplicants: VoiceIntimacyApplicant[];
  admins: string[];
  musicControlMode: MusicControlMode;
  sharedMusic: VoiceSharedMusicState | null;
  watchParty: VoiceWatchPartyState;
  activePersonas?: ActivePersonaEntry[];
}

export interface VoiceRoomMessage {
  id: string;
  roomId: string;
  userId?: string | null;
  personaId?: string | null;
  sender: string;
  senderAvatar?: string;
  content: string;
  msgType: 'text' | 'system' | 'gift' | 'music_card';
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface VoiceAudioDevice {
  deviceId: string;
  label: string;
}

export function stringToAgoraUid(str: string): number {
  if (!str) return 1;
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const normalized = Math.abs(hash) >>> 0;
  return normalized === 0 ? 1 : normalized % 2147483647 || 1;
}

export function createDefaultWatchPartyState(): VoiceWatchPartyState {
  return {
    enabled: false,
    controlMode: 'host_only',
    platform: null,
    videoId: '',
    part: 1,
    rawUrl: '',
    title: '',
    isPlaying: false,
    baseTime: 0,
    updatedAt: Date.now(),
    updatedBy: null,
  };
}
