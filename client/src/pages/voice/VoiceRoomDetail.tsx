// client/src/pages/voice/VoiceRoomDetail.tsx
// 万物阁语音房详情页：Agora RTC 实时连麦、音量波纹与麦位管理、YouTube/B站 同步观影（3档权限+B站安全熔断）、共享音乐联动与三端响应式 OmniGe UI

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Crown,
  Disc3,
  Film,
  Gift,
  Heart,
  Loader2,
  Lock,
  MessageCircle,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Music2,
  PhoneOff,
  Play,
  RefreshCw,
  Search,
  Send,
  Sliders,
  Sparkles,
  Unlock,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppData } from '../../contexts/appDataContextShared';
import { useActiveRoom } from '../../contexts/ActiveRoomContext';
import { useMiniChatDock } from '../../contexts/MiniChatDockContext';
import { useI18n } from '../../i18n/i18nContextShared';
import AvatarFrame from '../../components/common/AvatarFrame';
import SmartBackButton from '../../components/common/SmartBackButton';
import RoomPersonaSwitcherModal from '../../components/common/RoomPersonaSwitcherModal';
import { ensurePermission } from '../../services/permissionService';
import { voiceApi, type Persona, type VoiceRoom } from '../../services/api';
import { MAINTENANCE_ACTIVATED_EVENT } from '../../utils/maintenanceHelpers';
import { ROOM_TRANSITION_EASE } from '../../utils/roomTransitionHelpers';
import { agoraService } from '../../services/agoraService';
import { VoiceMicrophoneManager } from '../../services/voiceMicrophoneManager';
import { APP_RESUME_EVENT } from '../../services/authLifecycleService';
import {
  evaluateVoiceMicRecoveryAction,
  mergeMessagesChronologically,
  shouldThrottleResync,
} from '../../services/socketResilience';
import {
  normalizeVoiceRoomState,
  voiceRealtimeService,
} from '../../services/voiceRealtimeService';
import {
  stringToAgoraUid,
  type MusicControlMode,
  type VoiceAudioDevice,
  type VoiceRoomMember,
  type VoiceRoomMessage,
  type VoiceRoomState,
  type VoiceSeat,
  type VoiceSharedMusicState,
  type VoiceWatchPartyState,
  type WatchControlMode,
} from '../../services/voiceTypes';
import {
  MUSIC_CONTROL_MODE_LABELS,
  buildCloseWatchPartyPatch,
  buildVoiceMusicCardMetadata,
  canApplyIntimacySeat,
  canControlSeatMute,
  canSitHostSeat,
  canSitRegularSeat,
  canUserRequestSong,
  computeVoiceRoomRoster,
  extractVoiceMusicCardTrack,
  resolveAccountMicTarget,
  type VoiceMusicCardTrack,
} from '../../utils/voiceRoomHelpers';
import {
  MAX_ROOM_PERSONAS_PER_ACCOUNT,
  addOrKeepPersonaInRoom,
  canExitSingleVoicePersona,
  getAccountPersonasInRoom,
  isRoomNotFoundOrClosedError,
  removeSinglePersonaFromRoom,
  resolveVoicePersonaSwitch,
  type ActivePersonaEntry,
  type VoiceSeatLayoutSnapshot,
} from '../../utils/musicPavilionHelpers';
import { VoiceWatchParty } from '../../components/voice/VoiceWatchParty';
import { VoiceMusicBar } from '../../components/voice/VoiceMusicBar';
import MusicSearchModal, { type MusicResult } from '../../components/chat/MusicSearchModal';
import {
  VoiceGiftModal,
  type VoiceGiftTarget,
} from '../../components/voice/VoiceGiftModal';
import { DEFAULT_AVATAR_URL } from '../../constants/assets';

function emitVoiceRoomClosedEvent(roomId: string | undefined) {
  if (!roomId || typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('omnige:voice-room-closed', { detail: { roomId } }));
  } catch {
    // ignore event errors
  }
}

const getFrameNameFromUrl = (url: unknown): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    const obj = url as { image?: unknown; name?: unknown };
    urlStr = typeof obj.image === 'string' ? obj.image : typeof obj.name === 'string' ? obj.name : '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

const CATEGORY_LABELS: Record<string, string> = {
  chat: '聊天闲谈',
  music: '音乐会',
  rp: '语C房',
  game: '开黑房',
  study: '自习室',
};

const WATCH_MODE_LABELS: Record<WatchControlMode, string> = {
  host_only: '仅房主可点',
  host_and_admin: '房主与房管可点',
  host_admin_speaker: '房主、房管与麦上成员可点',
};

function buildSharedMusicStartPayload(
  track: VoiceMusicCardTrack,
  updatedBy?: { userId: string; personaName: string }
): VoiceSharedMusicState {
  return {
    track: {
      id: track.id,
      title: track.title,
      artist: track.artist,
      coverUrl: track.coverUrl,
      videoUrl: track.videoUrl,
      platform: track.platform,
      duration: track.duration,
      durationSeconds: track.durationSeconds,
    },
    isPlaying: true,
    baseTime: 0,
    updatedAt: Date.now(),
    updatedBy,
  };
}

export const VoiceRoomDetail: React.FC = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useI18n();
  const {
    currentPersona,
    userInfo,
    personas: allMyPersonas,
    diamonds,
    refreshWallet,
  } = useAppData();
  const {
    registerActiveRoom,
    updateActiveRoomMeta,
    registerLeaveHandler,
    registerMuteHandler,
    registerSpeakerMuteHandler,
    minimizeActiveRoom,
    clearRoomForMemberLeave,
    notifyRoomClosed,
    isRoomMinimizing,
  } = useActiveRoom();
  const {
    isOpen: isMiniChatOpen,
    toggleDock: toggleMiniChatDock,
    totalUnread: miniChatUnread,
  } = useMiniChatDock();

  const [room, setRoom] = useState<VoiceRoom | null>(null);
  const [roomState, setRoomState] = useState<VoiceRoomState | null>(null);
  const [loading, setLoading] = useState(true);

  const [manualPersona, setManualPersona] = useState<Persona | null>(null);
  const [localJoinedPersonas, setLocalJoinedPersonas] = useState<ActivePersonaEntry[]>([]);
  const selectedPersona = manualPersona || currentPersona;
  const isMinimizingRef = useRef(false);

  const [isSwitchPersonaModalOpen, setIsSwitchPersonaModalOpen] = useState(false);
  const [isHostManualOpen, setIsHostManualOpen] = useState(false);
  const [isGiftModalOpen, setIsGiftModalOpen] = useState(false);
  const [isMusicSearchOpen, setIsMusicSearchOpen] = useState(false);
  const [showSwitchNotification, setShowSwitchNotification] = useState<string | null>(null);

  // 同步观影面板显示与展开状态
  const [isWatchPanelOpen, setIsWatchPanelOpen] = useState(false);
  const [isWatchTheaterExpanded, setIsWatchTheaterExpanded] = useState(false);
  const prevWatchEnabledRef = useRef(false);

  // 手机端底部 Tab
  const [mobileTab, setMobileTab] = useState<'chat' | 'members' | 'audio'>('chat');

  // Agora 语音连接、音量波纹与麦克风设备状态
  const [voiceStateName, setVoiceStateName] = useState<string>('初始化中');
  const [voiceConnectionError, setVoiceConnectionError] = useState<string | null>(null);
  const [voiceConfigured, setVoiceConfigured] = useState<boolean>(true);
  const [voiceConfigNote, setVoiceConfigNote] = useState<string | null>(null);
  const [agoraUid, setAgoraUid] = useState<number | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [micDevices, setMicDevices] = useState<VoiceAudioDevice[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>('');
  const [voiceLogs, setVoiceLogs] = useState<string[]>([]);
  const [isDesktopAudioLogOpen, setIsDesktopAudioLogOpen] = useState(false);
  const [speakingLevels, setSpeakingLevels] = useState<Map<string, number>>(new Map());
  const [remoteMuted, setRemoteMuted] = useState<boolean>(() => agoraService.isRemoteAudioMuted());

  // 聊天与礼物横幅
  const [chatMessages, setChatMessages] = useState<VoiceRoomMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [giftBanner, setGiftBanner] = useState<{
    senderName: string;
    targetName: string;
    giftName: string;
    giftImage?: string;
  } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const roomStateRef = useRef<VoiceRoomState | null>(null);
  const roomRef = useRef<VoiceRoom | null>(null);
  const agoraUidRef = useRef<number | null>(null);
  const joinVoiceStartedRef = useRef(false);
  const voiceJoinInFlightRef = useRef(false);
  const voiceConfiguredRef = useRef(voiceConfigured);
  const reconcileVoiceSessionRef = useRef<(() => void) | null>(null);
  const isExitingRef = useRef(false);
  const roomClosedHandledRef = useRef(false);
  const userInfoIdRef = useRef<string | null>(null);
  const remoteMutedRef = useRef(remoteMuted);
  const selectedPersonaRef = useRef<Persona | null>(selectedPersona);
  const localJoinedPersonasRef = useRef<ActivePersonaEntry[]>(localJoinedPersonas);
  const seatActionInFlightRef = useRef(false);
  const micPermissionDeniedRef = useRef(false);
  const locationPathRef = useRef(location.pathname);
  const loadedRoomIdRef = useRef<string | null>(null);
  const giftBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const switchNotifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    remoteMutedRef.current = remoteMuted;
  }, [remoteMuted]);

  useEffect(() => {
    selectedPersonaRef.current = selectedPersona;
  }, [selectedPersona]);

  useEffect(() => {
    localJoinedPersonasRef.current = localJoinedPersonas;
  }, [localJoinedPersonas]);

  useEffect(() => {
    locationPathRef.current = location.pathname;
  }, [location.pathname]);

  useEffect(() => {
    voiceConfiguredRef.current = voiceConfigured;
  }, [voiceConfigured]);

  useEffect(() => {
    roomStateRef.current = roomState;
  }, [roomState]);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    agoraUidRef.current = agoraUid;
  }, [agoraUid]);

  useEffect(() => {
    userInfoIdRef.current = userInfo?._id ? userInfo._id.toString() : null;
  }, [userInfo]);

  const addVoiceLog = useCallback((msg: string) => {
    setVoiceLogs((prev) => [...prev, `[${new Date().toLocaleTimeString()}] ${msg}`].slice(-30));
  }, []);

  const toMemberPayload = useCallback(
    (persona: Persona, uid: string): VoiceRoomMember => ({
      _id: persona._id,
      userId: uid,
      name: persona.name,
      displayName: persona.displayName || persona.name,
      avatar: persona.avatar || DEFAULT_AVATAR_URL,
      avatarFrame: getFrameNameFromUrl(persona.avatarFrame || persona.equipped?.avatarFrame) || undefined,
      sameNameNumber: persona.sameNameNumber,
      title: persona.title,
    }),
    []
  );

  const userInfoId = userInfo?._id ? userInfo._id.toString() : '';

  // 1. 拉取房间详情、初始权威状态和最近聊天记录
  useEffect(() => {
    if (!roomId || !userInfoId) return;
    let cancelled = false;
    const isFirstLoadForRoom = loadedRoomIdRef.current !== roomId;

    const loadInitial = async () => {
      try {
        if (isFirstLoadForRoom) {
          setLoading(true);
        }
        const roomData = await voiceApi.getRoomDetails(roomId);
        if (cancelled) return;

        if (!roomData.isActive) {
          toast('该语音房已关闭', { icon: '🚪' });
          notifyRoomClosed(roomId, 'voice_room');
          navigate('/voice-rooms', { replace: true });
          return;
        }

        loadedRoomIdRef.current = roomId;
        setRoom(roomData);
        const initialState = await voiceRealtimeService
          .initRoomState(roomId, roomData.creatorId)
          .catch(() =>
            normalizeVoiceRoomState(roomId, roomData.creatorId, roomData.state, [])
          );

        if (cancelled) return;
        setRoomState(initialState);
        if (initialState.watchParty.enabled && initialState.watchParty.videoId) {
          setIsWatchPanelOpen(true);
          prevWatchEnabledRef.current = true;
        }

        const recent = await voiceRealtimeService.fetchRecentMessages(roomId, 60).catch(() => []);
        if (!cancelled) {
          setChatMessages(recent);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          console.error('[VoiceRoom] 加载房间详情失败:', err);
          toast.error('房间不存在或已被关闭');
          notifyRoomClosed(roomId, 'voice_room');
          navigate('/voice-rooms', { replace: true });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, [navigate, notifyRoomClosed, roomId, userInfoId]);

  // 远端同步观影刚启动时自动展开观影区
  useEffect(() => {
    const enabled = Boolean(roomState?.watchParty?.enabled && roomState?.watchParty?.videoId);
    if (enabled && !prevWatchEnabledRef.current) {
      setIsWatchPanelOpen(true);
    }
    prevWatchEnabledRef.current = enabled;
  }, [roomState?.watchParty?.enabled, roomState?.watchParty?.videoId]);

  // 2. 聊天自动滚底
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages.length, mobileTab]);

  // 3. 建立 Agora RTC 实时语音频道（含音量波纹、设备列表、自动播放解锁监听与中途退出熔断）
  const joinVoice = useCallback(async () => {
    if (!roomId || !userInfoId || isExitingRef.current || voiceJoinInFlightRef.current) return;
    voiceJoinInFlightRef.current = true;
    try {
      const numericUid = stringToAgoraUid(userInfoId);
      agoraUidRef.current = numericUid;
      setAgoraUid(numericUid);

      if (agoraService.isJoinedToChannel(roomId)) {
        setVoiceConfigured(true);
        setVoiceConfigNote(null);
        setVoiceConnectionError(null);
        setVoiceStateName('已连接');
        addVoiceLog('↩️ 复用已保活的声网实时语音频道');
        const devices = await agoraService.getMicrophones().catch(() => []);
        if (!isExitingRef.current) {
          setMicDevices(devices);
          if (devices.length > 0 && !agoraService.getPreferredDeviceId()) {
            setSelectedMicId(devices[0].deviceId);
          }
        }
        return;
      }

      setVoiceStateName('获取凭证中');
      setVoiceConnectionError(null);
      addVoiceLog(`分配本地稳定 UID: ${numericUid}`);

      const config = await voiceApi.getConfig(roomId, numericUid);
      if (isExitingRef.current) return;

      if (!config.configured || !config.appId) {
        setVoiceConfigured(false);
        setVoiceStateName('文字/观影模式');
        setVoiceConfigNote(
          config.message || '声网语音密钥暂未配置，文字聊天与同步观影可正常使用'
        );
        addVoiceLog('⚠️ 声网 AppID 未配置，进入文字与同步观影兼容模式');
        return;
      }

      setVoiceConfigured(true);
      setVoiceConfigNote(null);
      setVoiceStateName('初始化音频引擎');
      addVoiceLog(`获取 AppID 成功 (${config.appId.slice(0, 6)}...) · 模式: ${config.tokenMode}`);

      await agoraService.init(config.appId);
      if (isExitingRef.current) {
        void agoraService.destroy().catch(() => {});
        return;
      }

      agoraService.onConnectionStateChange((curState, revState, reason) => {
        addVoiceLog(`Agora 状态: ${revState} -> ${curState}${reason ? ` (${reason})` : ''}`);
        if (curState === 'CONNECTED') {
          setVoiceStateName('已连接');
          setVoiceConnectionError(null);
          if (revState === 'RECONNECTING' || revState === 'DISCONNECTED') {
            reconcileVoiceSessionRef.current?.();
          }
        } else if (curState === 'CONNECTING') {
          setVoiceStateName('正在连接');
        } else if (curState === 'RECONNECTING') {
          setVoiceStateName('重连中');
        } else if (curState === 'DISCONNECTED') {
          setVoiceStateName('已断开');
          if (
            !isExitingRef.current &&
            !roomClosedHandledRef.current &&
            (typeof navigator === 'undefined' || navigator.onLine !== false)
          ) {
            reconcileVoiceSessionRef.current?.();
          }
        }
      });

      agoraService.onAutoplayBlocked((blocked) => {
        setAutoplayBlocked(blocked);
      });

      agoraService.onDevicesChanged((devices) => {
        setMicDevices(devices);
      });

      agoraService.onVolumeIndicator((uidLevels) => {
        const nextMap = new Map<string, number>();
        const curState = roomStateRef.current;
        const myId = userInfoId;
        const myLocalUid = agoraUidRef.current;

        const mapUserId = (targetUserId: string | null | undefined) => {
          if (!targetUserId) return;
          const uidForUser = stringToAgoraUid(targetUserId);
          let lvl = Number(uidLevels.get(uidForUser) || 0);
          if (targetUserId === myId) {
            const selfZero = Number(uidLevels.get(0) || 0);
            const selfOwn = myLocalUid ? Number(uidLevels.get(myLocalUid) || 0) : 0;
            lvl = Math.max(lvl, selfZero, selfOwn);
          }
          if (lvl > 0) {
            nextMap.set(targetUserId, lvl);
          }
        };

        if (curState) {
          mapUserId(curState.hostSeat?.userId);
          mapUserId(curState.intimacySeat?.userId);
          curState.seats.forEach((s) => mapUserId(s.userId));
          curState.members.forEach((m) => mapUserId(m.userId));
        } else {
          mapUserId(myId);
        }

        setSpeakingLevels(nextMap);
      });

      setVoiceStateName('加入频道中');
      let joined = false;
      try {
        joined = await agoraService.joinChannel(config.appId, roomId, config.token, numericUid);
      } catch (joinErr: unknown) {
        if (isExitingRef.current) {
          void agoraService.destroy().catch(() => {});
          return;
        }
        const errCode = (joinErr as { code?: string })?.code;
        const errMsgStr = joinErr instanceof Error ? joinErr.message : String(joinErr);
        if (errCode === 'UID_CONFLICT' || errMsgStr.includes('UID_CONFLICT')) {
          const retryUid = (numericUid + Math.floor(Math.random() * 89999) + 10000) % 2147483647 || 2;
          agoraUidRef.current = retryUid;
          setAgoraUid(retryUid);
          addVoiceLog(`检测到 UID 冲突，切换至 ${retryUid} 重试`);
          const retryCfg = await voiceApi.getConfig(roomId, retryUid);
          if (isExitingRef.current) {
            void agoraService.destroy().catch(() => {});
            return;
          }
          if (!retryCfg.configured || !retryCfg.appId) {
            throw new Error(retryCfg.message || '声网语音配置暂不可用，请稍后重试');
          }
          joined = await agoraService.joinChannel(
            retryCfg.appId,
            roomId,
            retryCfg.token,
            retryUid
          );
        } else {
          throw joinErr;
        }
      }

      if (!joined || isExitingRef.current) {
        void agoraService.destroy().catch(() => {});
        return;
      }

      setVoiceStateName('已连接');
      addVoiceLog('✅ 声网实时语音频道已连接');

      const devices = await agoraService.getMicrophones();
      if (isExitingRef.current) return;
      setMicDevices(devices);
      if (devices.length > 0 && !agoraService.getPreferredDeviceId()) {
        setSelectedMicId(devices[0].deviceId);
      }
    } catch (err: unknown) {
      if (isExitingRef.current) {
        void agoraService.destroy().catch(() => {});
        return;
      }
      console.error('[VoiceRoom] Agora 连接异常:', err);
      const errMsg = err instanceof Error ? err.message : '语音通道初始化失败';
      setVoiceStateName('连接失败');
      setVoiceConnectionError(errMsg);
      addVoiceLog(`❌ 语音通道异常: ${errMsg}`);
      toast('语音连麦连接受阻，已保持文字与同步观影可用', { icon: '⚠️' });
    } finally {
      voiceJoinInFlightRef.current = false;
    }
  }, [addVoiceLog, roomId, userInfoId]);

  const handleExitRoom = useCallback(
    async (targetPath = '/voice-rooms', shouldNavigate = true): Promise<boolean> => {
      if (isExitingRef.current) {
        if (shouldNavigate) navigate(targetPath, { replace: true });
        return false;
      }
      isExitingRef.current = true;

      const currentRoom = roomRef.current;
      const uid = userInfoIdRef.current;
      const amCreator = Boolean(currentRoom && uid && currentRoom.creatorId === uid);

      try {
        if (roomId && currentRoom) {
          if (amCreator) {
            await agoraService.destroy().catch(() => {});
            await voiceRealtimeService
              .performAction(roomId, currentRoom.creatorId, 'update_shared_music', {
                sharedMusic: null,
              })
              .catch(() => {});
            await voiceRealtimeService.broadcastRoomClosed(roomId).catch(() => {});
            try {
              await voiceApi.closeRoom(roomId);
            } catch {
              voiceApi.closeRoomKeepalive(roomId, currentRoom.creatorId);
            }
            roomClosedHandledRef.current = true;
            await voiceRealtimeService.unsubscribeRoomGracefully(roomId);
            emitVoiceRoomClosedEvent(roomId);
            notifyRoomClosed(roomId, 'voice_room');
            toast.success('已退出，语音房已即刻销毁');
          } else {
            voiceRealtimeService.markAccountLeftRoom(roomId);
            try {
              await voiceRealtimeService.performMultiPersonaAction(
                roomId,
                currentRoom.creatorId,
                'leave_account',
                {}
              );
            } catch (err) {
              const msg = err instanceof Error ? err.message : '';
              if (msg.includes('未知的多角色指令')) {
                try {
                  await voiceRealtimeService.performAction(
                    roomId,
                    currentRoom.creatorId,
                    'leave_my_seats',
                    {}
                  );
                } catch (fallbackErr) {
                  if (!isRoomNotFoundOrClosedError(fallbackErr)) {
                    voiceRealtimeService.clearAccountLeftRoom(roomId);
                    isExitingRef.current = false;
                    toast.error(
                      fallbackErr instanceof Error ? fallbackErr.message : '退出语音房失败，请重试'
                    );
                    return false;
                  }
                }
              } else if (!isRoomNotFoundOrClosedError(err)) {
                voiceRealtimeService.clearAccountLeftRoom(roomId);
                isExitingRef.current = false;
                toast.error(msg || '退出语音房失败，请重试');
                return false;
              }
            }
            roomClosedHandledRef.current = true;
            setLocalJoinedPersonas([]);
            if (uid) {
              setRoomState((prev) =>
                prev
                  ? {
                      ...prev,
                      activePersonas: (prev.activePersonas || []).filter((p) => p.userId !== uid),
                      members: (prev.members || []).filter((m) => m.userId !== uid),
                    }
                  : prev
              );
            }
            await agoraService.destroy().catch(() => {});
            await voiceRealtimeService.unsubscribeRoomGracefully(roomId);
            clearRoomForMemberLeave(roomId, 'voice_room');
          }
        } else {
          await agoraService.destroy().catch(() => {});
        }

        if (shouldNavigate) {
          navigate(targetPath, { replace: true });
        }
        return true;
      } catch (err) {
        if (roomId) {
          voiceRealtimeService.clearAccountLeftRoom(roomId);
        }
        isExitingRef.current = false;
        toast.error(err instanceof Error ? err.message : '退出语音房失败，请重试');
        return false;
      }
    },
    [clearRoomForMemberLeave, navigate, notifyRoomClosed, roomId]
  );

  const syncActiveRoomMetaFromState = useCallback(
    (state: VoiceRoomState) => {
      if (!roomId) return;
      const uid = userInfoIdRef.current || '';
      const mergedActivePersonas =
        state.activePersonas && state.activePersonas.length > 0
          ? state.activePersonas
          : localJoinedPersonasRef.current;
      const rosterSummary = computeVoiceRoomRoster({
        creatorId: room?.creatorId || '',
        currentUserId: uid,
        admins: state.admins,
        members: state.members,
        activePersonas: mergedActivePersonas,
        hostSeat: state.hostSeat,
        intimacySeat: state.intimacySeat,
        seats: state.seats,
      });
      const activeSeat = rosterSummary.myActiveSeat;
      const onSeat = Boolean(activeSeat);
      const matchedRegular =
        activeSeat && typeof activeSeat.index === 'number' && activeSeat.index >= 0
          ? state.seats.find((s) => s.index === activeSeat.index && s.userId === uid)
          : null;
      const matchedIntimacy =
        activeSeat && activeSeat.index === 'intimacy' && state.intimacySeat?.userId === uid
          ? state.intimacySeat
          : null;
      const seatMutedByHost = Boolean(
        matchedRegular?.isMutedByHost || matchedIntimacy?.isMutedByHost
      );
      const seatMuted = activeSeat
        ? Boolean(activeSeat.muted || seatMutedByHost)
        : true;

      updateActiveRoomMeta(roomId, {
        subtitle: state.sharedMusic?.isPlaying
          ? `听歌：${state.sharedMusic.track.title}`
          : state.watchParty?.enabled
            ? '同步观影中'
            : undefined,
        trackTitle: state.sharedMusic?.track?.title,
        trackArtist: state.sharedMusic?.track?.artist,
        coverUrl: state.sharedMusic?.track?.coverUrl || undefined,
        isPlaying: Boolean(state.sharedMusic?.isPlaying),
        onlineCount: Math.max(1, rosterSummary.uniqueAccountCount),
        isOnSeat: onSeat,
        isMuted: seatMuted,
        isMutedByHost: seatMutedByHost,
        isRemoteMuted: remoteMutedRef.current,
        isWatchPartyActive: Boolean(state.watchParty?.enabled),
        canToggleMute: onSeat,
        personaCount: Math.max(1, rosterSummary.myAccountPersonaCount),
      });
    },
    [room?.creatorId, roomId, updateActiveRoomMeta]
  );

  const syncHardwareMicFromState = useCallback((state: VoiceRoomState) => {
    if (!voiceConfiguredRef.current || isExitingRef.current) return;
    const uid = userInfoIdRef.current || '';
    if (!uid) return;
    const target = resolveAccountMicTarget({
      userId: uid,
      hostSeat: state.hostSeat,
      intimacySeat: state.intimacySeat,
      seats: state.seats,
    });
    if (!target.isOnSeat || target.targetMuted) {
      void agoraService.setMute(true);
      if (!target.isOnSeat) {
        void agoraService.unpublishMicrophone();
      }
    }
  }, []);

  // 同步更新 roomStateRef、组件状态与全局悬浮卡片（保证缩小卸载后操作仍实时刷新浮窗与硬件麦克风）
  const applyRoomState = useCallback(
    (nextState: VoiceRoomState) => {
      roomStateRef.current = nextState;
      setRoomState(nextState);
      syncHardwareMicFromState(nextState);
      syncActiveRoomMetaFromState(nextState);
    },
    [syncActiveRoomMetaFromState, syncHardwareMicFromState]
  );

  // 注册到全局 ActiveRoomContext，支持跨房切换确认、缩小浮窗与关闭清理
  useEffect(() => {
    if (!roomId || !room) return undefined;
    const initState = roomStateRef.current;
    const uid = userInfoIdRef.current || '';
    const activePersonaId = selectedPersonaRef.current?._id || '';
    const matchedRegular = initState?.seats.find(
      (s) => s.userId === uid && (s.persona?._id === activePersonaId || !activePersonaId)
    );
    const matchedHost = initState?.hostSeat?.userId === uid ? initState.hostSeat : null;
    const matchedIntimacy = initState?.intimacySeat?.userId === uid ? initState.intimacySeat : null;
    const onSeat = Boolean(matchedRegular || matchedHost || matchedIntimacy);
    const seatMutedByHost = Boolean(
      matchedRegular?.isMutedByHost || matchedIntimacy?.isMutedByHost
    );
    const seatMuted = matchedRegular
      ? Boolean(matchedRegular.muted || matchedRegular.isMutedByHost)
      : matchedHost
        ? Boolean(matchedHost.muted)
        : matchedIntimacy
          ? Boolean(matchedIntimacy.muted || matchedIntimacy.isMutedByHost)
          : true;

    const initRoster = initState
      ? computeVoiceRoomRoster({
          creatorId: room.creatorId,
          currentUserId: uid,
          admins: initState.admins,
          members: initState.members,
          activePersonas:
            initState.activePersonas && initState.activePersonas.length > 0
              ? initState.activePersonas
              : localJoinedPersonasRef.current,
          hostSeat: initState.hostSeat,
          intimacySeat: initState.intimacySeat,
          seats: initState.seats,
        })
      : null;

    registerActiveRoom(
      {
        type: 'voice_room',
        roomId,
        roomName: room.name,
        subtitle: initState?.sharedMusic?.isPlaying
          ? `听歌：${initState.sharedMusic.track.title}`
          : initState?.watchParty?.enabled
            ? '同步观影中'
            : `${Math.max(1, initRoster?.uniqueAccountCount || 1)} 人在房`,
        trackTitle: initState?.sharedMusic?.track?.title,
        trackArtist: initState?.sharedMusic?.track?.artist,
        coverUrl: initState?.sharedMusic?.track?.coverUrl || undefined,
        isPlaying: Boolean(initState?.sharedMusic?.isPlaying),
        isMinimized: Boolean(isMinimizingRef.current || isRoomMinimizing(roomId)),
        isCreator: Boolean(userInfo?._id && room.creatorId === userInfo._id),
        personaCount: Math.max(1, initRoster?.myAccountPersonaCount || localJoinedPersonasRef.current.length || 1),
        onlineCount: Math.max(1, initRoster?.uniqueAccountCount || 1),
        isOnSeat: onSeat,
        isMuted: seatMuted,
        isMutedByHost: seatMutedByHost,
        isRemoteMuted: remoteMutedRef.current,
        isWatchPartyActive: Boolean(initState?.watchParty?.enabled),
        canToggleMute: onSeat,
      },
      { preserveMinimizedIfActive: true }
    );
    return registerLeaveHandler(
      roomId,
      () => handleExitRoom('/voice-rooms', false),
      { persistOnMinimize: true }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, room?.name]);

  useEffect(() => {
    if (!roomState) return;
    syncActiveRoomMetaFromState(roomState);
  }, [localJoinedPersonas, remoteMuted, roomState, selectedPersona?._id, syncActiveRoomMetaFromState, userInfo?._id]);

  // 4. 仅在真正退出语音房详情页组件时清理物理麦克风、麦位，并在房主离开时即刻销毁房间（缩小时保留连接与浮窗）
  useEffect(() => {
    isExitingRef.current = false;
    roomClosedHandledRef.current = false;
    isMinimizingRef.current = false;

    return () => {
      if (isMinimizingRef.current || (roomId && isRoomMinimizing(roomId))) {
        return;
      }
      if (roomClosedHandledRef.current || isExitingRef.current) {
        return;
      }
      isExitingRef.current = true;
      roomClosedHandledRef.current = true;
      joinVoiceStartedRef.current = false;
      const currentRoom = roomRef.current;
      const uid = userInfoIdRef.current;
      const amCreator = Boolean(currentRoom && uid && currentRoom.creatorId === uid);

      if (roomId && currentRoom) {
        if (amCreator) {
          emitVoiceRoomClosedEvent(roomId);
          notifyRoomClosed(roomId, 'voice_room');
          void voiceRealtimeService
            .performAction(roomId, currentRoom.creatorId, 'update_shared_music', {
              sharedMusic: null,
            })
            .catch(() => {});
          void voiceRealtimeService.broadcastRoomClosed(roomId).catch(() => {});
          void voiceApi.closeRoom(roomId).catch(() => {
            voiceApi.closeRoomKeepalive(roomId, currentRoom.creatorId);
          });
        } else {
          voiceRealtimeService.markAccountLeftRoom(roomId);
          clearRoomForMemberLeave(roomId, 'voice_room');
          voiceRealtimeService.keepaliveLeaveAccount(roomId);
          void voiceRealtimeService
            .performMultiPersonaAction(roomId, currentRoom.creatorId, 'leave_account', {})
            .catch(() =>
              voiceRealtimeService
                .performAction(roomId, currentRoom.creatorId, 'leave_my_seats', {})
                .catch(() => {})
            );
        }
      }
      if (roomId) {
        void voiceRealtimeService.unsubscribeRoomGracefully(roomId);
      }
      void agoraService.destroy().catch(() => {});
    };
  }, [clearRoomForMemberLeave, isRoomMinimizing, notifyRoomClosed, roomId]);

  // 4a. 维护模式开启时立即通知、释放麦克风与音轨、断开 Agora 与 Realtime，并离开已销毁房间
  useEffect(() => {
    const handleMaintenanceActivated = () => {
      if (roomClosedHandledRef.current || isExitingRef.current) return;
      roomClosedHandledRef.current = true;
      isExitingRef.current = true;
      isMinimizingRef.current = false;
      joinVoiceStartedRef.current = false;

      toast.error('系统已进入维护模式，当前语音房即将关闭并销毁', {
        id: 'omnige-maintenance-room-teardown',
        duration: 5000,
      });

      emitVoiceRoomClosedEvent(roomId);
      if (roomId) {
        notifyRoomClosed(roomId, 'voice_room');
        voiceRealtimeService.unsubscribeRoom(roomId);
      }
      void agoraService.destroy().catch(() => {});

      if (roomId && locationPathRef.current === `/voice-room/${roomId}`) {
        navigate('/voice-rooms', { replace: true });
      }
    };

    window.addEventListener(MAINTENANCE_ACTIVATED_EVENT, handleMaintenanceActivated);
    return () => {
      window.removeEventListener(MAINTENANCE_ACTIVATED_EVENT, handleMaintenanceActivated);
    };
  }, [navigate, notifyRoomClosed, roomId]);

  // 4b. 订阅 Supabase Realtime 房间状态、在线成员、房间销毁广播与聊天记录
  // 注意：依赖仅绑定稳定房间与账号标识，严禁因切换角色或 room 对象引用变化而重建频道
  const roomKey = room?._id || '';
  const roomCreatorId = room?.creatorId || '';
  const hasSelectedPersona = Boolean(selectedPersona);

  useEffect(() => {
    const initialPersona = selectedPersonaRef.current;
    if (!roomId || !userInfoId || !initialPersona || !roomKey || isExitingRef.current) return;

    let lastVoiceResyncAtMs = 0;
    const reconcileVoiceAfterReconnect = () => {
      if (roomClosedHandledRef.current || isExitingRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const now = Date.now();
      if (shouldThrottleResync(lastVoiceResyncAtMs, now)) return;
      lastVoiceResyncAtMs = now;

      void Promise.all([
        voiceApi.getRoomDetails(roomId),
        voiceRealtimeService.fetchRecentMessages(roomId, 60).catch(() => null),
      ])
        .then(([latest, recentMsgs]) => {
          if (!latest || !latest.isActive) {
            if (roomClosedHandledRef.current || isExitingRef.current) return;
            roomClosedHandledRef.current = true;
            isExitingRef.current = true;
            emitVoiceRoomClosedEvent(roomId);
            notifyRoomClosed(roomId, 'voice_room');
            toast('房主已离开，语音房已销毁', { icon: '🚪' });
            void agoraService.destroy().catch(() => {});
            voiceRealtimeService.unsubscribeRoom(roomId);
            if (locationPathRef.current === `/voice-room/${roomId}`) {
              navigate('/voice-rooms', { replace: true });
            }
            return;
          }

          const nextState = normalizeVoiceRoomState(
            roomId,
            latest.creatorId,
            latest.state,
            roomStateRef.current?.members || []
          );
          applyRoomState(nextState);

          if (recentMsgs && recentMsgs.length > 0) {
            setChatMessages((prev) => mergeMessagesChronologically(prev, recentMsgs, 120));
          }

          const micTarget = resolveAccountMicTarget({
            userId: userInfoId,
            hostSeat: nextState.hostSeat,
            intimacySeat: nextState.intimacySeat,
            seats: nextState.seats,
          });
          const trackEnded = agoraService.isLocalTrackEnded();
          const micAction = evaluateVoiceMicRecoveryAction({
            isOnSeat: micTarget.isOnSeat,
            seatMuted: micTarget.targetMuted,
            voiceConfigured: voiceConfiguredRef.current,
            isJoinedToChannel: agoraService.isJoinedToChannel(roomId),
            isPublishingAudio: agoraService.isPublishingAudio() && !trackEnded,
          });

          if (micAction === 'rejoin_and_sync') {
            void joinVoice();
          } else if (micAction === 'publish_and_sync_mute') {
            if (!micPermissionDeniedRef.current) {
              void ensurePermission('microphone', {
                showGuideOnDenied: false,
                onRetry: () => {
                  if (!isExitingRef.current) {
                    micPermissionDeniedRef.current = false;
                    void agoraService.publishMicrophone(false);
                  }
                },
              }).then((perm) => {
                micPermissionDeniedRef.current = !perm.granted;
                if (perm.granted && !isExitingRef.current) {
                  void agoraService.publishMicrophone(false);
                }
              });
            }
          } else if (micAction === 'sync_mute_only') {
            void agoraService.setMute(micTarget.targetMuted);
          } else if (micAction === 'unpublish_and_mute') {
            void agoraService.setMute(true);
            void agoraService.unpublishMicrophone();
          }
        })
        .catch(() => {});
    };

    reconcileVoiceSessionRef.current = reconcileVoiceAfterReconnect;

    voiceRealtimeService.clearAccountLeftRoom(roomId);
    const memberPayload = toMemberPayload(initialPersona, userInfoId);
    const unsubscribe = voiceRealtimeService.subscribeRoom(
      roomId,
      roomCreatorId,
      memberPayload,
      {
        onStateChange: (nextState) => {
          if (isExitingRef.current || roomClosedHandledRef.current) return;
          applyRoomState(nextState);
        },
        onRoomClosed: () => {
          if (roomClosedHandledRef.current || isExitingRef.current) return;
          roomClosedHandledRef.current = true;
          isExitingRef.current = true;
          emitVoiceRoomClosedEvent(roomId);
          notifyRoomClosed(roomId, 'voice_room');
          toast('房主已离开，语音房已销毁', { icon: '🚪' });
          void agoraService.destroy().catch(() => {});
          void voiceRealtimeService.unsubscribeRoomGracefully(roomId);
          if (locationPathRef.current === `/voice-room/${roomId}`) {
            navigate('/voice-rooms', { replace: true });
          }
        },
        onMessageReceived: (msg) => {
          if (isExitingRef.current || roomClosedHandledRef.current) return;
          setChatMessages((prev) => {
            if (prev.some((m) => m.id === msg.id)) return prev;
            return [...prev, msg].slice(-120);
          });
        },
        onGiftEffect: (gift) => {
          setGiftBanner(gift);
          if (giftBannerTimerRef.current) {
            clearTimeout(giftBannerTimerRef.current);
          }
          giftBannerTimerRef.current = setTimeout(() => {
            giftBannerTimerRef.current = null;
            setGiftBanner((curr) =>
              curr && curr.senderName === gift.senderName && curr.giftName === gift.giftName
                ? null
                : curr
            );
          }, 4200);
        },
        onReconnect: reconcileVoiceAfterReconnect,
      }
    );

    // 同步当前初始角色进入服务端 activePersonas，保证在房人数与角色列表多端一致
    void voiceRealtimeService
      .performMultiPersonaAction(roomId, roomCreatorId, 'join_persona', {
        personaId: initialPersona._id,
      })
      .then((nextState) => {
        if (!isExitingRef.current && !roomClosedHandledRef.current && nextState) {
          applyRoomState(nextState);
        }
      })
      .catch(() => {});

    if (!joinVoiceStartedRef.current && !isExitingRef.current) {
      joinVoiceStartedRef.current = true;
      void joinVoice();
    }

    const handleResumeSync = () => {
      if (document.visibilityState === 'hidden' || roomClosedHandledRef.current || isExitingRef.current) return;
      reconcileVoiceAfterReconnect();
    };

    const handlePageHide = (event: PageTransitionEvent) => {
      // 忽略 BFCache / 切后台缓存场景，避免误断音轨或误清在房状态
      if (event.persisted) return;
      const amCreator = Boolean(userInfoId && roomCreatorId === userInfoId);
      // 房主刷新页面或切后台绝不自动销毁房间；房间销毁仅由显式关闭/退出操作触发
      if (!amCreator) {
        isExitingRef.current = true;
        void agoraService.destroy().catch(() => {});
        voiceRealtimeService.markAccountLeftRoom(roomId);
        voiceRealtimeService.keepaliveLeaveAccount(roomId);
      } else {
        void agoraService.destroy().catch(() => {});
      }
    };

    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('online', handleResumeSync);
    window.addEventListener(APP_RESUME_EVENT, handleResumeSync);
    window.addEventListener('pageshow', handleResumeSync);
    document.addEventListener('visibilitychange', handleResumeSync);

    return () => {
      reconcileVoiceSessionRef.current = null;
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('online', handleResumeSync);
      window.removeEventListener(APP_RESUME_EVENT, handleResumeSync);
      window.removeEventListener('pageshow', handleResumeSync);
      document.removeEventListener('visibilitychange', handleResumeSync);
      if (giftBannerTimerRef.current) {
        clearTimeout(giftBannerTimerRef.current);
        giftBannerTimerRef.current = null;
      }
      if (switchNotifyTimerRef.current) {
        clearTimeout(switchNotifyTimerRef.current);
        switchNotifyTimerRef.current = null;
      }
      if (!isMinimizingRef.current && !(roomId && isRoomMinimizing(roomId))) {
        unsubscribe();
      }
    };
  }, [
    applyRoomState,
    hasSelectedPersona,
    isRoomMinimizing,
    joinVoice,
    navigate,
    notifyRoomClosed,
    roomCreatorId,
    roomId,
    roomKey,
    toMemberPayload,
    userInfoId,
  ]);

  // 4c. 切换角色时仅更新现有已加入频道的 Presence，不销毁/重建 Realtime 频道
  useEffect(() => {
    if (!roomId || !userInfoId || !selectedPersona || !roomKey || isExitingRef.current) return;
    void voiceRealtimeService.updatePresencePersona(
      roomId,
      toMemberPayload(selectedPersona, userInfoId)
    );
  }, [roomId, roomKey, selectedPersona, toMemberPayload, userInfoId]);

  // iOS Safari / PWA 首次用户手势自动解锁 Agora 语音播放
  useEffect(() => {
    if (!autoplayBlocked) return undefined;
    const unlock = () => {
      void agoraService.resumeAudioPlayback();
    };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('touchend', unlock, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchend', unlock);
    };
  }, [autoplayBlocked]);

  // 5. 根据权威 roomState 同步本地物理麦克风发布与静音状态（单麦克风互斥）
  useEffect(() => {
    if (!roomState || !userInfoId || !voiceConfigured || isExitingRef.current) return;

    const micTarget = resolveAccountMicTarget({
      userId: userInfoId,
      hostSeat: roomState.hostSeat,
      intimacySeat: roomState.intimacySeat,
      seats: roomState.seats,
    });

    if (micTarget.isOnSeat) {
      void agoraService.setMute(micTarget.targetMuted);
      // 仅当用户主动尝试开麦，或已拥有麦克风权限时才发布本地轨道；始终以 targetMuted 作为初始静音态防止上麦漏音
      if (!micTarget.targetMuted && !micPermissionDeniedRef.current) {
        void ensurePermission('microphone', {
          showGuideOnDenied: false,
          onRetry: () => {
            if (isExitingRef.current) return;
            micPermissionDeniedRef.current = false;
            void agoraService.publishMicrophone(false);
          },
        }).then((perm) => {
          micPermissionDeniedRef.current = !perm.granted;
          if (!perm.granted || isExitingRef.current) return;
          void agoraService.publishMicrophone(false);
        });
      }
    } else {
      void agoraService.setMute(true);
      if (agoraService.isPublishingAudio()) {
        void agoraService.unpublishMicrophone();
      }
    }
  }, [roomState, userInfoId, voiceConfigured]);

  // 当前角色所处麦位与权限计算（房管权限按账号名下任一角色对齐 SQL 权威判定）
  const myUserKey = userInfoId;
  const isCreator = Boolean(room && myUserKey && room.creatorId === myUserKey);
  const isAdmin = Boolean(
    roomState?.admins?.some((adminPersonaId) =>
      selectedPersona?._id === adminPersonaId ||
      allMyPersonas.some((p) => p._id === adminPersonaId)
    )
  );
  const canManage = isCreator || isAdmin;

  const mySeat = useMemo(() => {
    if (!roomState || !selectedPersona) return null;
    const std = roomState.seats.find(
      (s) => s.persona && s.persona._id === selectedPersona._id
    );
    if (std) return std;
    if (roomState.hostSeat?.persona?._id === selectedPersona._id) {
      return {
        index: -1 as number | string,
        persona: roomState.hostSeat.persona,
        muted: roomState.hostSeat.muted,
        isLocked: false,
        isMutedByHost: false,
        userId: roomState.hostSeat.userId,
      };
    }
    if (roomState.intimacySeat?.persona?._id === selectedPersona._id) {
      return {
        index: 'intimacy' as number | string,
        persona: roomState.intimacySeat.persona,
        muted: roomState.intimacySeat.muted,
        isLocked: false,
        isMutedByHost: Boolean(roomState.intimacySeat.isMutedByHost),
        userId: roomState.intimacySeat.userId,
      };
    }
    return null;
  }, [roomState, selectedPersona]);

  const roster = useMemo(
    () =>
      computeVoiceRoomRoster({
        creatorId: room?.creatorId || '',
        currentUserId: myUserKey,
        admins: roomState?.admins || [],
        members: roomState?.members || [],
        activePersonas:
          roomState?.activePersonas && roomState.activePersonas.length > 0
            ? roomState.activePersonas
            : localJoinedPersonas,
        hostSeat: roomState?.hostSeat,
        intimacySeat: roomState?.intimacySeat,
        seats: roomState?.seats || [],
      }),
    [localJoinedPersonas, myUserKey, room?.creatorId, roomState]
  );

  const isUserSpeakerAnySeat = Boolean(roster.myActiveSeat);

  const isAnyoneSpeaking = useMemo(() => {
    if (!roomState) return false;
    const isSpeakingUser = (uid: string | null | undefined, muted: boolean) => {
      if (!uid || muted) return false;
      return (speakingLevels.get(uid) || 0) > 8;
    };
    if (
      roomState.hostSeat?.persona &&
      isSpeakingUser(roomState.hostSeat.userId, roomState.hostSeat.muted)
    ) {
      return true;
    }
    if (
      roomState.intimacySeat?.persona &&
      isSpeakingUser(
        roomState.intimacySeat.userId,
        Boolean(roomState.intimacySeat.muted || roomState.intimacySeat.isMutedByHost)
      )
    ) {
      return true;
    }
    return roomState.seats.some(
      (s) => s.persona && isSpeakingUser(s.userId, Boolean(s.muted || s.isMutedByHost))
    );
  }, [roomState, speakingLevels]);

  const giftTargets: VoiceGiftTarget[] = useMemo(() => {
    if (!roomState) return [];
    const list: VoiceGiftTarget[] = [];
    const seenPersona = new Set<string>();

    if (roomState.hostSeat?.persona && roomState.hostSeat.userId) {
      seenPersona.add(roomState.hostSeat.persona._id);
      list.push({
        userId: roomState.hostSeat.userId,
        persona: roomState.hostSeat.persona,
        seatLabel: '房主主麦',
      });
    }
    if (
      roomState.intimacySeat?.persona &&
      roomState.intimacySeat.userId &&
      !seenPersona.has(roomState.intimacySeat.persona._id)
    ) {
      seenPersona.add(roomState.intimacySeat.persona._id);
      list.push({
        userId: roomState.intimacySeat.userId,
        persona: roomState.intimacySeat.persona,
        seatLabel: '亲密座位',
      });
    }
    roomState.seats.forEach((s) => {
      if (s.persona && s.userId && !seenPersona.has(s.persona._id)) {
        seenPersona.add(s.persona._id);
        list.push({
          userId: s.userId,
          persona: s.persona,
          seatLabel: `${s.index + 1}号麦`,
        });
      }
    });
    return list;
  }, [roomState]);

  // 辅助动作：向房间广播系统消息
  const sendSystemLog = useCallback(
    async (content: string) => {
      if (!roomId || !userInfo) return;
      await voiceRealtimeService
        .sendMessage({
          roomId,
          userId: userInfo._id,
          personaId: selectedPersona?._id || null,
          senderName: '系统',
          content,
          msgType: 'system',
        })
        .catch(() => {});
    },
    [roomId, selectedPersona?._id, userInfo]
  );

  // 6. 开关麦克风（基于最新 Ref 读取，修复缩小卡片闭包陈旧与多角色互斥问题）
  const handleToggleMute = useCallback(
    async (seatIndex: number | string, currentMuted: boolean) => {
      const currentRoom = roomRef.current;
      const curState = roomStateRef.current;
      const uid = userInfoIdRef.current || '';
      if (!roomId || !uid || !currentRoom || !curState) return;
      if (seatActionInFlightRef.current) return;

      const targetMuted = !currentMuted;
      let seatOwnerUserId: string | null = null;
      let isMutedByHost = false;

      if (seatIndex === -1) {
        seatOwnerUserId = curState.hostSeat?.userId || null;
      } else if (seatIndex === 'intimacy') {
        seatOwnerUserId = curState.intimacySeat?.userId || null;
        isMutedByHost = Boolean(curState.intimacySeat?.isMutedByHost);
      } else if (typeof seatIndex === 'number' && seatIndex >= 0) {
        const seat = curState.seats[seatIndex];
        seatOwnerUserId = seat?.userId || null;
        isMutedByHost = Boolean(seat?.isMutedByHost);
      }

      const muteCheck = canControlSeatMute({
        userId: uid,
        seatOwnerUserId,
        targetMuted,
        isMutedByHost,
      });
      if (!muteCheck.allowed) {
        toast.error(muteCheck.reason || '当前无法切换麦克风状态');
        return;
      }

      seatActionInFlightRef.current = true;
      try {
        const micManager = new VoiceMicrophoneManager(
          uid,
          roomId,
          currentRoom.creatorId
        );
        const allSeats: Array<{
          index: number | string;
          persona: VoiceSeat['persona'];
          userId: string | null;
          muted: boolean;
        }> = [...curState.seats];
        if (curState.hostSeat?.persona) {
          allSeats.push({
            index: -1,
            persona: curState.hostSeat.persona,
            userId: curState.hostSeat.userId,
            muted: curState.hostSeat.muted,
          });
        }
        if (curState.intimacySeat?.persona) {
          allSeats.push({
            index: 'intimacy',
            persona: curState.intimacySeat.persona,
            userId: curState.intimacySeat.userId,
            muted: curState.intimacySeat.muted,
          });
        }

        await micManager.enforceSingleMicrophone(allSeats, seatIndex, targetMuted);

        // 若准备开麦，先确保麦克风权限并发布轨道，再切换远端权威状态，确保 UI 与实际音频流一致
        if (!targetMuted) {
          const perm = await ensurePermission('microphone', { showGuideOnDenied: true });
          micPermissionDeniedRef.current = !perm.granted;
          if (!perm.granted) {
            toast.error('请先授予麦克风权限后再开麦');
            return;
          }
          const published = await agoraService.publishMicrophone(false);
          if (!published) {
            toast.error('麦克风轨道初始化失败，请检查设备权限后重试');
            return;
          }
        }

        const applied = await agoraService.setMute(targetMuted);
        if (!applied) {
          toast.error(targetMuted ? '静音麦克风失败，请重试' : '开启麦克风失败，请重试');
          return;
        }

        const nextState = await voiceRealtimeService.performAction(
          roomId,
          currentRoom.creatorId,
          'seat_toggle_mute',
          { seatIndex, muted: targetMuted }
        );
        applyRoomState(nextState);
        toast.success(targetMuted ? '已关闭麦克风' : '已开启麦克风');
      } catch (err: unknown) {
        await agoraService.setMute(true).catch(() => {});
        const latest = roomStateRef.current;
        if (latest) {
          const micTarget = resolveAccountMicTarget({
            userId: uid,
            hostSeat: latest.hostSeat,
            intimacySeat: latest.intimacySeat,
            seats: latest.seats,
          });
          if (!micTarget.isOnSeat) {
            void agoraService.unpublishMicrophone();
          }
        }
        toast.error(err instanceof Error ? err.message : '切换麦克风状态失败');
      } finally {
        seatActionInFlightRef.current = false;
      }
    },
    [applyRoomState, roomId]
  );

  // 6b. 本地扬声器静音切换（仅静音自己听到的远端语音，不影响麦上发言与他人）
  const handleToggleRemoteMute = useCallback(async () => {
    const nextMuted = !remoteMutedRef.current;
    remoteMutedRef.current = nextMuted;
    setRemoteMuted(nextMuted);
    agoraService.setRemoteAudioMuted(nextMuted);
    if (roomId) {
      updateActiveRoomMeta(roomId, { isRemoteMuted: nextMuted });
    }
    toast.success(nextMuted ? '已静音收听房间语音' : '已恢复房间声音');
  }, [roomId, updateActiveRoomMeta]);

  // 7. 点击普通麦位（上麦 / 下麦 / 管理，含房主/亲密座互斥保护）
  const handleSeatClick = async (seatIndex: number, seat: VoiceSeat) => {
    if (!roomId || !userInfo || !selectedPersona || !room || !roomState) return;
    if (seatActionInFlightRef.current) return;

    if (seat.isLocked) {
      if (canManage) {
        setIsHostManualOpen(true);
      } else {
        toast.error('该麦位已被房主锁定');
      }
      return;
    }

    if (seat.persona) {
      const isMySeat = seat.userId === myUserKey;
      if (isMySeat) {
        seatActionInFlightRef.current = true;
        try {
          const nextState = await voiceRealtimeService.performAction(
            roomId,
            room.creatorId,
            'seat_leave',
            { seatIndex }
          );
          applyRoomState(nextState);
          await sendSystemLog(`角色「${seat.persona.displayName}」主动离开了 ${seatIndex + 1} 号麦`);
        } catch (err: unknown) {
          toast.error(err instanceof Error ? err.message : '下麦失败');
        } finally {
          seatActionInFlightRef.current = false;
        }
      } else if (canManage) {
        setIsHostManualOpen(true);
      } else {
        toast(`这是「${seat.persona.displayName}」的麦位`, { icon: '🎙️' });
      }
      return;
    }

    const sitCheck = canSitRegularSeat({
      userId: myUserKey,
      isCreator,
      hostSeatUserId: roomState.hostSeat?.userId,
      hostSeatPersonaName:
        roomState.hostSeat?.persona?.displayName || roomState.hostSeat?.persona?.name,
      intimacySeatUserId: roomState.intimacySeat?.userId,
      intimacySeatPersonaName:
        roomState.intimacySeat?.persona?.displayName || roomState.intimacySeat?.persona?.name,
      seats: roomState.seats,
    });
    if (!sitCheck.allowed) {
      toast.error(sitCheck.reason || t('voiceRoom.singleMicLimit', '当前无法上普通麦位'));
      return;
    }

    seatActionInFlightRef.current = true;
    try {
      await agoraService.setMute(true);
      const nextState = await voiceRealtimeService.performAction(
        roomId,
        room.creatorId,
        'seat_sit',
        { seatIndex, personaId: selectedPersona._id, muted: true }
      );
      // 兼容旧版未执行 SQL 迁移的数据库：若服务端仍返回 muted=false，立即补发一次静音
      const landedSeat = nextState.seats[seatIndex];
      if (landedSeat && landedSeat.userId === myUserKey && !landedSeat.muted) {
        const mutedState = await voiceRealtimeService
          .performAction(roomId, room.creatorId, 'seat_toggle_mute', {
            seatIndex,
            muted: true,
          })
          .catch(() => nextState);
        applyRoomState(mutedState);
      } else {
        applyRoomState(nextState);
      }
      await sendSystemLog(
        `角色「${selectedPersona.displayName || selectedPersona.name}」登上了 ${seatIndex + 1} 号麦（默认静音）`
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '上麦失败');
    } finally {
      seatActionInFlightRef.current = false;
    }
  };

  // 7b. 房主主动登上主麦 / 主动从主麦下麦 / 手动将当前角色换到主麦
  const handleHostSeatSit = async () => {
    if (!roomId || !room || !roomState || !selectedPersona) return;
    if (seatActionInFlightRef.current) return;
    const hostCheck = canSitHostSeat({
      userId: myUserKey,
      isCreator,
      hostSeatUserId: roomState.hostSeat?.userId,
      hostSeatPersonaId: roomState.hostSeat?.persona?._id,
      hostSeatPersonaName:
        roomState.hostSeat?.persona?.displayName || roomState.hostSeat?.persona?.name,
      intimacySeatUserId: roomState.intimacySeat?.userId,
      seats: roomState.seats,
      currentPersonaId: selectedPersona._id,
    });
    if (!hostCheck.allowed) {
      toast.error(hostCheck.reason || t('voiceRoom.hostSeatOnly', '当前无法登上房主主麦'));
      return;
    }
    seatActionInFlightRef.current = true;
    try {
      await agoraService.setMute(true);
      const nextState = await voiceRealtimeService.performAction(
        roomId,
        room.creatorId,
        'seat_sit',
        { seatIndex: -1, personaId: selectedPersona._id, muted: true }
      );
      applyRoomState(nextState);
      await sendSystemLog(
        `房主「${selectedPersona.displayName || selectedPersona.name}」登上了房主主麦（默认静音）`
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '登上房主主麦失败');
    } finally {
      seatActionInFlightRef.current = false;
    }
  };

  const handleSeatLeaveByIndex = async (seatIndex: number | string) => {
    if (!roomId || !room || seatActionInFlightRef.current) return;
    if (seatIndex === -1 && !isCreator) {
      toast.error(t('voiceRoom.hostSeatOnly', '房主主麦为房主专属席位，其他成员不可占用'));
      return;
    }
    seatActionInFlightRef.current = true;
    try {
      const actionName = seatIndex === 'intimacy' ? 'leave_intimacy' : 'seat_leave';
      await agoraService.setMute(true).catch(() => {});
      const nextState = await voiceRealtimeService.performAction(
        roomId,
        room.creatorId,
        actionName,
        { seatIndex }
      );
      applyRoomState(nextState);
      if (seatIndex === -1) {
        const leftName =
          roomState?.hostSeat?.persona?.displayName ||
          roomState?.hostSeat?.persona?.name ||
          '房主';
        await sendSystemLog(`房主「${leftName}」主动离开了主麦位`);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '下麦失败');
    } finally {
      seatActionInFlightRef.current = false;
    }
  };

  const handleExplicitSwapHostSeat = async () => {
    if (!roomId || !room || !roomState || !selectedPersona || !isCreator) return;
    if (seatActionInFlightRef.current) return;
    if (roomState.hostSeat?.persona?._id === selectedPersona._id) return;
    seatActionInFlightRef.current = true;
    try {
      const swapped = await voiceRealtimeService.performMultiPersonaAction(
        roomId,
        room.creatorId,
        'swap_host_persona',
        { personaId: selectedPersona._id }
      );
      if (swapped) applyRoomState(swapped);
      const nextName = selectedPersona.displayName || selectedPersona.name;
      toast.success(
        t('voiceRoom.hostManualSwapSuccess', '已将房主主麦更换为「{name}」', {
          name: nextName,
        })
      );
      await sendSystemLog(`房主手动将主麦角色更换为「${nextName}」`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '更换房主主麦角色失败');
    } finally {
      seatActionInFlightRef.current = false;
    }
  };

  const handleQuickSitFirstEmpty = async () => {
    if (!roomState) return;
    if (isCreator && !roomState.hostSeat?.persona) {
      await handleHostSeatSit();
      return;
    }
    const sitCheck = canSitRegularSeat({
      userId: myUserKey,
      isCreator,
      hostSeatUserId: roomState.hostSeat?.userId,
      hostSeatPersonaName:
        roomState.hostSeat?.persona?.displayName || roomState.hostSeat?.persona?.name,
      intimacySeatUserId: roomState.intimacySeat?.userId,
      intimacySeatPersonaName:
        roomState.intimacySeat?.persona?.displayName || roomState.intimacySeat?.persona?.name,
      seats: roomState.seats,
    });
    if (!sitCheck.allowed) {
      toast.error(sitCheck.reason || t('voiceRoom.singleMicLimit', '当前无法上普通麦位'));
      return;
    }
    const emptySeat = roomState.seats.find((s) => !s.isLocked && !s.persona);
    if (!emptySeat) {
      toast.error('当前暂无空闲常规麦位');
      return;
    }
    await handleSeatClick(emptySeat.index, emptySeat);
  };

  // 8. 亲密座位点击（申请 / 离开 / 抱下麦，含房主与已上座互斥校验）
  const handleIntimacySeatClick = async () => {
    if (!roomId || !userInfo || !selectedPersona || !room || !roomState) return;
    if (seatActionInFlightRef.current) return;

    if (roomState.intimacySeat?.persona) {
      const isOccupant = roomState.intimacySeat.userId === myUserKey;
      if (isOccupant || canManage) {
        const prevName = roomState.intimacySeat.persona.displayName;
        seatActionInFlightRef.current = true;
        try {
          const nextState = await voiceRealtimeService.performAction(
            roomId,
            room.creatorId,
            'leave_intimacy',
            {}
          );
          applyRoomState(nextState);
          await sendSystemLog(
            isOccupant
              ? `角色「${prevName}」离开了亲密座位`
              : `管理员将「${prevName}」请下了亲密座位`
          );
        } catch (err: unknown) {
          toast.error(err instanceof Error ? err.message : '操作失败');
        } finally {
          seatActionInFlightRef.current = false;
        }
      } else {
        toast(`「${roomState.intimacySeat.persona.displayName}」正在亲密座位陪伴房主`, {
          icon: '💖',
        });
      }
      return;
    }

    const applyCheck = canApplyIntimacySeat({
      userId: myUserKey,
      isCreator,
      hostSeatUserId: roomState.hostSeat?.userId,
      intimacySeatEnabled: Boolean(roomState.intimacySeatEnabled),
      intimacySeatUserId: roomState.intimacySeat?.userId,
      seats: roomState.seats,
      applicants: roomState.intimacySeatApplicants,
      currentPersonaId: selectedPersona._id,
    });
    if (!applyCheck.allowed) {
      if (canManage && (roomState.intimacySeatApplicants?.length || 0) > 0) {
        setIsHostManualOpen(true);
        return;
      }
      toast.error(applyCheck.reason || '当前无法申请亲密座位');
      return;
    }

    seatActionInFlightRef.current = true;
    try {
      const nextState = await voiceRealtimeService.performAction(
        roomId,
        room.creatorId,
        'apply_intimacy',
        { personaId: selectedPersona._id }
      );
      applyRoomState(nextState);
      await sendSystemLog(
        `角色「${selectedPersona.displayName || selectedPersona.name}」申请登上亲密座位`
      );
      toast.success('已向房主提交亲密座申请');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '提交申请失败');
    } finally {
      seatActionInFlightRef.current = false;
    }
  };

  // 9. 多角色进房、保留原角色与一账号一麦保护（房主换角不下座，原地更新主麦角色）
  const buildSeatLayoutSnapshot = (state: VoiceRoomState): VoiceSeatLayoutSnapshot => ({
    hostSeat:
      state.hostSeat?.persona && state.hostSeat.userId
        ? {
            personaId: state.hostSeat.persona._id,
            userId: state.hostSeat.userId,
            muted: state.hostSeat.muted,
          }
        : null,
    intimacySeat:
      state.intimacySeat?.persona && state.intimacySeat.userId
        ? {
            personaId: state.intimacySeat.persona._id,
            userId: state.intimacySeat.userId,
            muted: state.intimacySeat.muted,
          }
        : null,
    seats: state.seats.map((s) => ({
      index: s.index,
      personaId: s.persona?._id || null,
      userId: s.userId,
      muted: s.muted,
    })),
  });

  const handleSwitchPersona = async (persona: Persona) => {
    if (!roomId || !userInfo || !roomState || !room) return;
    const amCreator = room.creatorId === userInfo._id;
    const currentJoined = getAccountPersonasInRoom(
      roomState.activePersonas && roomState.activePersonas.length > 0
        ? roomState.activePersonas
        : localJoinedPersonas,
      userInfo._id
    );
    const entry: ActivePersonaEntry = {
      personaId: persona._id,
      userId: userInfo._id,
      name: persona.name,
      displayName: persona.displayName || persona.name,
      avatar: persona.avatar || '',
      avatarFrame: getFrameNameFromUrl(persona.avatarFrame || persona.equipped?.avatarFrame) || undefined,
      title: persona.title,
      sameNameNumber: persona.sameNameNumber,
      joinedAt: new Date().toISOString(),
    };

    const addCheck = addOrKeepPersonaInRoom(currentJoined, entry, MAX_ROOM_PERSONAS_PER_ACCOUNT);
    if ('reason' in addCheck) {
      toast.error(addCheck.reason);
      return;
    }

    // 服务端记录多角色共在（若未部署多角色 RPC 则降级本地维护，其余业务/网络错误明确提示）
    let joinedState: VoiceRoomState | null = null;
    try {
      joinedState = await voiceRealtimeService.performMultiPersonaAction(
        roomId,
        room.creatorId,
        'join_persona',
        { personaId: persona._id }
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const isLegacyMissingRpc =
        /does not exist|schema cache|rpc_voice_room_multi_persona|PGRST202/i.test(msg);
      if (!isLegacyMissingRpc) {
        toast.error(msg || '添加角色进房失败，请重试');
        return;
      }
    }
    if (joinedState) applyRoomState(joinedState);
    setLocalJoinedPersonas(addCheck.next);

    // 严格校验麦位保护：一账号一麦、不顶掉/不静音当前已占麦位；切换发言角色不会自动改写房主主麦
    const resolution = resolveVoicePersonaSwitch({
      layout: buildSeatLayoutSnapshot(joinedState || roomState),
      userId: userInfo._id,
      isCreator: amCreator,
      nextPersonaId: persona._id,
    });

    setManualPersona(persona);
    setIsSwitchPersonaModalOpen(false);

    await voiceRealtimeService
      .updatePresencePersona(roomId, toMemberPayload(persona, userInfo._id))
      .catch(() => {});

    const nextDisplayName = persona.displayName || persona.name;
    setShowSwitchNotification(nextDisplayName);
    if (switchNotifyTimerRef.current) {
      clearTimeout(switchNotifyTimerRef.current);
    }
    switchNotifyTimerRef.current = setTimeout(() => {
      switchNotifyTimerRef.current = null;
      setShowSwitchNotification(null);
    }, 3500);
    toast.success(
      resolution.action === 'keep_existing_seat'
        ? t(
            'voiceRoom.switchKeptSeat',
            '已切换发言角色为「{name}」（原麦位与开麦状态保留，未顶掉原角色）',
            { name: nextDisplayName }
          )
        : t(
            'voiceRoom.switchAddedPersona',
            '已添加并切换角色「{name}」（原角色保留在房）',
            { name: nextDisplayName }
          )
    );
  };

  // 9b. 长按单独退出某一个已在房角色（不影响该账号其他角色）
  const handleExitSinglePersona = async (persona: Persona) => {
    if (!roomId || !userInfo || !roomState || !room) return;
    const amCreator = room.creatorId === userInfo._id;
    const exitCheck = canExitSingleVoicePersona({
      layout: buildSeatLayoutSnapshot(roomState),
      userId: userInfo._id,
      personaId: persona._id,
      isCreator: amCreator,
    });

    if (!exitCheck.allowed) {
      toast.error(exitCheck.reason || '当前角色暂不可退出');
      return;
    }

    let nextState: VoiceRoomState | null = null;
    try {
      nextState = await voiceRealtimeService.performMultiPersonaAction(
        roomId,
        room.creatorId,
        'leave_persona',
        { personaId: persona._id }
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const isLegacyMissingRpc =
        /does not exist|schema cache|rpc_voice_room_multi_persona|PGRST202/i.test(msg);
      if (!isLegacyMissingRpc) {
        toast.error(msg || '退出角色失败，请重试');
        return;
      }
    }

    if (nextState) {
      applyRoomState(nextState);
    }
    setLocalJoinedPersonas((prev) =>
      removeSinglePersonaFromRoom(prev, userInfo._id, persona._id)
    );

    if (selectedPersona?._id === persona._id) {
      const remaining = getAccountPersonasInRoom(
        nextState?.activePersonas || removeSinglePersonaFromRoom(localJoinedPersonas, userInfo._id, persona._id),
        userInfo._id
      );
      if (remaining.length > 0) {
        const fallback = allMyPersonas.find((p) => p._id === remaining[0].personaId) || null;
        if (fallback) {
          setManualPersona(fallback);
          void voiceRealtimeService.updatePresencePersona(
            roomId,
            toMemberPayload(fallback, userInfo._id)
          );
        }
      }
    }

    toast.success(`已单独退出角色「${persona.displayName || persona.name}」`);
  };

  // 10. 房主 / 房管控制动作
  const handleHostControl = async (
    controlAction: 'lock' | 'mute' | 'kick' | 'lock_all' | 'unlock_all',
    seatIndex?: number | 'intimacy',
    value?: boolean
  ) => {
    if (!roomId || !room) return;
    try {
      const nextState = await voiceRealtimeService.performAction(
        roomId,
        room.creatorId,
        'host_control',
        { controlAction, seatIndex, value }
      );
      applyRoomState(nextState);
      toast.success('房间管理指令已执行');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '执行管理指令失败');
    }
  };

  const handleChangeWatchControlMode = async (mode: WatchControlMode) => {
    if (!roomId || !room) return;
    try {
      const nextState = await voiceRealtimeService.performAction(
        roomId,
        room.creatorId,
        'set_watch_control_mode',
        { controlMode: mode }
      );
      applyRoomState(nextState);
      await sendSystemLog(`房主已将同步观影控播权限调整为「${WATCH_MODE_LABELS[mode]}」`);
      toast.success(`控播权限已调整为：${WATCH_MODE_LABELS[mode]}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '修改控播权限失败');
    }
  };

  const handleChangeMusicControlMode = async (mode: MusicControlMode) => {
    if (!roomId || !room) return;
    try {
      const nextState = await voiceRealtimeService.performAction(
        roomId,
        room.creatorId,
        'set_music_control_mode',
        { musicControlMode: mode }
      );
      applyRoomState(nextState);
      await sendSystemLog(`房主已将点歌权限调整为「${MUSIC_CONTROL_MODE_LABELS[mode]}」`);
      toast.success(`点歌权限已调整为：${MUSIC_CONTROL_MODE_LABELS[mode]}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '修改点歌权限失败');
    }
  };

  const handleUpdateWatchParty = async (patch: Partial<VoiceWatchPartyState>) => {
    if (!roomId || !room) return;
    const hadPlayingMusic = Boolean(patch.enabled && roomState?.sharedMusic?.isPlaying);
    // 服务端 RPC (20261243) 已原子化处理观影与共享音乐互斥，避免双 RPC 竞态
    const nextState = await voiceRealtimeService.performAction(
      roomId,
      room.creatorId,
      'update_watch_party',
      patch
    );
    applyRoomState(nextState);
    if (hadPlayingMusic) {
      toast('已自动暂停房间共享音乐，避免与同步观影声音冲突', { icon: '🎵' });
    }
  };

  const handleUpdateSharedMusic = async (next: VoiceSharedMusicState | null) => {
    if (!roomId || !room) return;
    const hadWatchParty = Boolean(next?.isPlaying && roomState?.watchParty?.enabled);
    // 服务端 RPC (20261243) 已原子化处理共享音乐与同步观影互斥，避免双 RPC 竞态
    const nextState = await voiceRealtimeService.performAction(
      roomId,
      room.creatorId,
      'update_shared_music',
      { sharedMusic: next }
    );
    applyRoomState(nextState);
    if (hadWatchParty) {
      setIsWatchPanelOpen(false);
    }
  };

  const handleCloseRoom = async () => {
    setIsHostManualOpen(false);
    await handleExitRoom('/voice-rooms');
  };

  // 11. 发送文字消息
  const handleSendTextMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = chatInput.trim();
    if (!content || !selectedPersona || !roomId || !userInfo || sendingChat) return;

    try {
      setSendingChat(true);
      setChatInput('');
      await voiceRealtimeService.sendMessage({
        roomId,
        userId: userInfo._id,
        personaId: selectedPersona._id,
        senderName: selectedPersona.displayName || selectedPersona.name,
        senderAvatar: selectedPersona.avatar || DEFAULT_AVATAR_URL,
        content,
        msgType: 'text',
      });
    } catch (err: unknown) {
      setChatInput(content);
      toast.error(err instanceof Error ? err.message : '发送失败');
    } finally {
      setSendingChat(false);
    }
  };

  const handleShareMusicCardToChat = async (item: MusicResult | VoiceMusicCardTrack) => {
    if (!roomId || !userInfo || !selectedPersona) return;
    const track: VoiceMusicCardTrack = {
      id: item.id,
      title: item.title,
      artist: item.artist,
      coverUrl: item.coverUrl || '',
      videoUrl: item.videoUrl,
      platform: item.platform,
      duration: item.duration,
      durationSeconds: item.durationSeconds,
    };
    setIsMusicSearchOpen(false);
    try {
      await voiceRealtimeService.sendMessage({
        roomId,
        userId: userInfo._id,
        personaId: selectedPersona._id,
        senderName: selectedPersona.displayName || selectedPersona.name,
        senderAvatar: selectedPersona.avatar || DEFAULT_AVATAR_URL,
        content: `分享了歌曲《${track.title}》`,
        msgType: 'music_card',
        metadata: buildVoiceMusicCardMetadata(track),
      });
      toast.success('已分享音乐卡片到公屏');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '分享音乐卡片失败');
    }
  };

  const handlePlayMusicCardInRoom = async (track: VoiceMusicCardTrack) => {
    if (!roomId || !room || !roomState) return;
    const allowed = canUserRequestSong({
      isCreator,
      isAdmin,
      mode: roomState.musicControlMode,
    });
    if (!allowed) {
      toast.error(`当前房间仅限${MUSIC_CONTROL_MODE_LABELS[roomState.musicControlMode]}点歌播放`);
      return;
    }
    try {
      await handleUpdateSharedMusic(
        buildSharedMusicStartPayload(
          track,
          userInfo
            ? {
                userId: userInfo._id,
                personaName: selectedPersona?.displayName || selectedPersona?.name || '旅人',
              }
            : undefined
        )
      );
      toast.success(`正在房间共享播放：${track.title}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '播放分享歌曲失败');
    }
  };

  // 注册最小化悬浮卡片上的快捷静音/开麦与扬声器静音控制
  const handleToggleMuteRef = useRef(handleToggleMute);
  const handleToggleRemoteMuteRef = useRef(handleToggleRemoteMute);
  useEffect(() => {
    handleToggleMuteRef.current = handleToggleMute;
    handleToggleRemoteMuteRef.current = handleToggleRemoteMute;
  });

  useEffect(() => {
    if (!roomId) return undefined;
    const unregisterMic = registerMuteHandler(
      roomId,
      async () => {
        const curState = roomStateRef.current;
        const uid = userInfoIdRef.current || '';
        if (!curState || !uid) return;
        const regSeat = curState.seats.find((s) => s.userId === uid);
        if (regSeat) {
          await handleToggleMuteRef.current(regSeat.index, regSeat.muted);
          return;
        }
        if (curState.hostSeat?.userId === uid) {
          await handleToggleMuteRef.current(-1, curState.hostSeat.muted);
          return;
        }
        if (curState.intimacySeat?.userId === uid) {
          await handleToggleMuteRef.current('intimacy', curState.intimacySeat.muted);
          return;
        }
        toast('当前未上麦，请回到房间上麦后开麦');
      },
      { persistOnMinimize: true }
    );
    const unregisterSpeaker = registerSpeakerMuteHandler(
      roomId,
      async () => {
        await handleToggleRemoteMuteRef.current();
      },
      { persistOnMinimize: true }
    );
    return () => {
      unregisterMic();
      unregisterSpeaker();
    };
  }, [registerMuteHandler, registerSpeakerMuteHandler, roomId]);

  // 12. 切换麦克风硬件设备
  const handleSelectMicDevice = async (deviceId: string) => {
    setSelectedMicId(deviceId);
    const ok = await agoraService.setMicrophoneDevice(deviceId);
    if (ok) {
      toast.success('已切换麦克风输入设备');
    } else {
      toast.error('切换设备失败，请确认浏览器已授予麦克风权限');
    }
  };

  const isReady = !loading && Boolean(room && roomState);

  const hostLevel =
    roomState?.hostSeat?.persona && !roomState.hostSeat.muted && roomState.hostSeat.userId
      ? speakingLevels.get(roomState.hostSeat.userId) || 0
      : 0;
  const hostSpeaking = hostLevel > 8;

  const intimacyLevel =
    roomState?.intimacySeat?.persona &&
    !roomState.intimacySeat.muted &&
    !roomState.intimacySeat.isMutedByHost &&
    roomState.intimacySeat.userId
      ? speakingLevels.get(roomState.intimacySeat.userId) || 0
      : 0;
  const intimacySpeaking = intimacyLevel > 8;

  const pendingIntimacyCount = roomState?.intimacySeatApplicants?.length || 0;
  const isCurrentPersonaApplyingForIntimacy = Boolean(
    selectedPersona &&
      (roomState?.intimacySeatApplicants || []).some(
        (a) => a.personaId === selectedPersona._id || (myUserKey && a.userId === myUserKey)
      )
  );
  const intimacyApplyCheck = canApplyIntimacySeat({
    userId: myUserKey,
    isCreator,
    hostSeatUserId: roomState?.hostSeat?.userId,
    intimacySeatEnabled: Boolean(roomState?.intimacySeatEnabled),
    intimacySeatUserId: roomState?.intimacySeat?.userId,
    seats: roomState?.seats || [],
    applicants: roomState?.intimacySeatApplicants,
    currentPersonaId: selectedPersona?._id,
  });
  const regularSitCheck = canSitRegularSeat({
    userId: myUserKey,
    isCreator,
    hostSeatUserId: roomState?.hostSeat?.userId,
    hostSeatPersonaName:
      roomState?.hostSeat?.persona?.displayName || roomState?.hostSeat?.persona?.name,
    intimacySeatUserId: roomState?.intimacySeat?.userId,
    intimacySeatPersonaName:
      roomState?.intimacySeat?.persona?.displayName || roomState?.intimacySeat?.persona?.name,
    seats: roomState?.seats || [],
  });
  const hostSeatCheck = canSitHostSeat({
    userId: myUserKey,
    isCreator,
    hostSeatUserId: roomState?.hostSeat?.userId,
    hostSeatPersonaId: roomState?.hostSeat?.persona?._id,
    hostSeatPersonaName:
      roomState?.hostSeat?.persona?.displayName || roomState?.hostSeat?.persona?.name,
    intimacySeatUserId: roomState?.intimacySeat?.userId,
    seats: roomState?.seats || [],
    currentPersonaId: selectedPersona?._id,
  });

  const canControlSharedMusic = canUserRequestSong({
    isCreator,
    isAdmin,
    mode: roomState?.musicControlMode || 'host_only',
  });

  // 聊天列表组件片段（桌面右侧栏和手机 Tab 共用）
  const renderChatFeed = () => (
    <div className="flex-1 min-h-0 flex flex-col w-full">
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch] px-2 sm:px-3.5 py-3 space-y-2.5 w-full">
        {chatMessages.length === 0 ? (
          <div className="h-full min-h-[120px] flex flex-col items-center justify-center text-center text-xs text-slate-400 dark:text-slate-500">
            <MessageSquare className="w-6 h-6 mb-1.5 text-sky-400/70" />
            <p>暂无公屏发言，打个招呼或分享一首歌吧～</p>
          </div>
        ) : (
          chatMessages.map((msg) => {
            const cardTrack =
              msg.msgType === 'music_card' ? extractVoiceMusicCardTrack(msg.metadata) : null;
            const isCardPlaying = Boolean(
              cardTrack &&
                roomState?.sharedMusic?.isPlaying &&
                roomState.sharedMusic.track.videoUrl === cardTrack.videoUrl
            );
            return (
              <div key={msg.id} className="text-xs leading-relaxed">
                {msg.msgType === 'system' ? (
                  <div className="px-2.5 py-1.5 rounded-xl bg-sky-50/90 dark:bg-sky-950/40 border border-sky-100 dark:border-sky-900/50 text-sky-700 dark:text-sky-300">
                    {msg.content}
                  </div>
                ) : msg.msgType === 'gift' ? (
                  <div className="px-2.5 py-1.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/50 text-amber-700 dark:text-amber-300 font-medium">
                    🎁 {msg.content}
                  </div>
                ) : msg.msgType === 'music_card' && cardTrack ? (
                  <div className="flex items-start gap-2">
                    <img
                      src={msg.senderAvatar || DEFAULT_AVATAR_URL}
                      alt={msg.sender}
                      className="w-6 h-6 aspect-square rounded-full object-cover shrink-0 mt-0.5 border border-sky-100 dark:border-slate-700"
                    />
                    <div className="min-w-0 flex-1 max-w-[290px] rounded-2xl bg-white dark:bg-slate-800/95 border border-sky-200/80 dark:border-sky-800/60 overflow-hidden shadow-sm">
                      <div className="px-2.5 pt-2 text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                        {msg.sender} 分享了歌曲
                      </div>
                      <div className="p-2.5 flex items-center gap-2.5">
                        {cardTrack.coverUrl ? (
                          <img
                            src={cardTrack.coverUrl}
                            alt={cardTrack.title}
                            referrerPolicy="no-referrer"
                            className="w-11 h-11 rounded-xl object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-xl bg-sky-50 dark:bg-sky-950/60 flex items-center justify-center shrink-0">
                            <Disc3 className={`w-5 h-5 text-sky-500 ${isCardPlaying ? 'animate-[spin_6s_linear_infinite]' : ''}`} />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {cardTrack.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {cardTrack.artist}
                            {cardTrack.duration ? ` · ${cardTrack.duration}` : ''}
                            {isCardPlaying ? ' · 播放中' : ''}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handlePlayMusicCardInRoom(cardTrack)}
                        className="w-full min-h-[38px] border-t border-sky-100 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/40 hover:bg-sky-100/80 dark:hover:bg-sky-900/50 text-sky-700 dark:text-sky-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>{isCardPlaying ? '重新同步播放' : '在房间播放'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2">
                    <img
                      src={msg.senderAvatar || DEFAULT_AVATAR_URL}
                      alt={msg.sender}
                      className="w-6 h-6 aspect-square rounded-full object-cover shrink-0 mt-0.5 border border-sky-100 dark:border-slate-700"
                    />
                    <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm bg-slate-50 dark:bg-slate-800/90 border border-slate-100 dark:border-slate-700/70 px-3 py-1.5">
                      <span className="font-semibold text-sky-600 dark:text-sky-400 mr-1.5">
                        {msg.sender}:
                      </span>
                      <span className="text-slate-700 dark:text-slate-200 break-words">
                        {msg.content}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      <form
        onSubmit={handleSendTextMessage}
        className="shrink-0 p-2.5 sm:p-3 pb-[max(0.625rem,env(safe-area-inset-bottom,0px))] border-t border-sky-100 dark:border-slate-800 bg-white/95 dark:bg-slate-900 flex items-center gap-2"
      >
        <button
          type="button"
          onClick={() => setIsMusicSearchOpen(true)}
          className="min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] rounded-xl bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0 cursor-pointer"
          title="搜歌并分享音乐卡片到公屏"
          aria-label="搜歌并分享音乐卡片到公屏"
        >
          <Search className="w-4 h-4" />
        </button>
        {roomState?.sharedMusic?.track && (
          <button
            type="button"
            onClick={() =>
              void handleShareMusicCardToChat({
                id: roomState.sharedMusic!.track.id || roomState.sharedMusic!.track.videoUrl,
                title: roomState.sharedMusic!.track.title,
                artist: roomState.sharedMusic!.track.artist,
                coverUrl: roomState.sharedMusic!.track.coverUrl,
                videoUrl: roomState.sharedMusic!.track.videoUrl,
                platform: roomState.sharedMusic!.track.platform,
                duration: roomState.sharedMusic!.track.duration,
                durationSeconds: roomState.sharedMusic!.track.durationSeconds,
              })
            }
            className="min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] rounded-xl bg-cyan-50 dark:bg-cyan-950/40 hover:bg-cyan-100 dark:hover:bg-cyan-900/50 text-cyan-700 dark:text-cyan-300 flex items-center justify-center shrink-0 cursor-pointer"
            title="分享当前房间音乐到公屏"
            aria-label="分享当前房间音乐到公屏"
          >
            <Music2 className="w-4 h-4" />
          </button>
        )}
        <input
          type="text"
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          maxLength={300}
          placeholder={`以「${selectedPersona?.displayName || selectedPersona?.name || '旅人'}」发言...`}
          className="flex-1 min-w-0 h-10 sm:h-9 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-sky-400"
        />
        <button
          type="submit"
          disabled={!chatInput.trim() || sendingChat}
          className="min-w-[44px] min-h-[40px] sm:min-h-[36px] px-3.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-600 hover:to-cyan-600 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1 shadow-sm cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">发送</span>
        </button>
      </form>
    </div>
  );

  // 音频设备与连接状态面板（桌面底部折叠 + 手机 Tab 共用）
  const renderAudioDevicePanel = () => (
    <div className="rounded-2xl bg-white/90 dark:bg-slate-900/90 border border-sky-100 dark:border-slate-800 p-3.5 space-y-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              voiceStateName === '已连接'
                ? 'bg-emerald-500 animate-pulse'
                : voiceStateName === '连接失败'
                  ? 'bg-rose-500'
                  : 'bg-sky-500 animate-pulse'
            }`}
          />
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            声网实时语音 · {voiceStateName}
          </span>
          {agoraUid && (
            <span className="text-[11px] font-mono text-slate-400">
              UID {agoraUid}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleToggleRemoteMute()}
            className={`min-h-[34px] px-2.5 rounded-xl text-xs font-medium flex items-center gap-1 cursor-pointer transition ${
              remoteMuted
                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-900'
                : 'bg-sky-50 dark:bg-slate-800 hover:bg-sky-100 text-sky-600 dark:text-sky-300'
            }`}
            aria-label={remoteMuted ? '恢复房间声音' : '静音收听'}
            title={remoteMuted ? '恢复房间声音' : '静音收听'}
          >
            {remoteMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            <span>{remoteMuted ? '已静音收听' : '静音收听'}</span>
          </button>
          {voiceConfigured && (
            <button
              type="button"
              onClick={() => {
                void agoraService.leaveChannel().then(() => joinVoice());
              }}
              className="min-h-[34px] px-2.5 rounded-xl bg-sky-50 dark:bg-slate-800 hover:bg-sky-100 text-sky-600 dark:text-sky-300 text-xs font-medium flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>重连语音</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsDesktopAudioLogOpen((v) => !v)}
            className="min-h-[34px] px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs cursor-pointer"
          >
            {isDesktopAudioLogOpen ? '收起日志' : '连接日志'}
          </button>
        </div>
      </div>

      {/* 麦克风设备切换 */}
      <div className="flex items-center gap-2">
        <label className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
          麦克风输入:
        </label>
        <select
          value={selectedMicId}
          onChange={(e) => void handleSelectMicDevice(e.target.value)}
          disabled={micDevices.length === 0}
          className="flex-1 min-w-0 h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-sky-400"
        >
          {micDevices.length === 0 ? (
            <option value="">默认系统麦克风（上麦开麦后自动识别）</option>
          ) : (
            micDevices.map((dev) => (
              <option key={dev.deviceId} value={dev.deviceId}>
                {dev.label}
              </option>
            ))
          )}
        </select>
      </div>

      {voiceConnectionError && (
        <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl px-3 py-2">
          连接提示：{voiceConnectionError}
        </p>
      )}

      {(isDesktopAudioLogOpen || mobileTab === 'audio') && (
        <div className="rounded-xl bg-slate-900 text-slate-300 p-2.5 max-h-36 overflow-y-auto font-mono text-[11px] space-y-1">
          {voiceLogs.length === 0 ? (
            <p className="text-slate-500">暂无语音通道日志</p>
          ) : (
            voiceLogs.map((log, i) => <div key={i}>{log}</div>)
          )}
        </div>
      )}
    </div>
  );

  return (
    <AnimatePresence mode="wait">
      {!isReady || !room || !roomState ? (
        <motion.div
          key="voice-room-loading"
          data-unified-ui="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: ROOM_TRANSITION_EASE }}
          className="h-[100dvh] bg-gradient-to-br from-[#f8fafc] via-[#f0f9ff] to-[#eff6ff] dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 flex flex-col items-center justify-center gap-3 text-slate-600 dark:text-slate-300"
        >
          <Loader2 className="w-8 h-8 text-sky-500 animate-spin" />
          <p className="text-sm font-medium">正在进入万物阁语音房...</p>
        </motion.div>
      ) : (
        <motion.div
          key={`voice-room-ready-${room._id}`}
          data-unified-ui="true"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: ROOM_TRANSITION_EASE }}
          className="h-[100dvh] w-full overflow-hidden flex flex-col bg-gradient-to-br from-[#f8fafc] via-[#f0f9ff] to-[#eff6ff] dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 text-slate-800 dark:text-slate-100 select-none"
        >
      {/* 角色切换浮层提示 */}
      <AnimatePresence>
        {showSwitchNotification && (
          <motion.div
            key="voice-switch-toast"
            initial={{ opacity: 0, y: -14, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.94 }}
            transition={{ duration: 0.2, ease: ROOM_TRANSITION_EASE }}
            className="fixed top-16 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-2xl bg-sky-600 text-white text-xs font-semibold shadow-xl flex items-center gap-2"
          >
            <Sparkles className="w-4 h-4 text-amber-300" />
            <span>已切换至「{showSwitchNotification}」，原角色与麦位已保留</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 礼物飘屏横幅 */}
      <AnimatePresence>
        {giftBanner && (
          <motion.div
            key="voice-gift-banner"
            initial={{ opacity: 0, y: -16, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.92 }}
            transition={{ duration: 0.22, ease: ROOM_TRANSITION_EASE }}
            className="fixed top-28 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 text-white text-xs font-bold shadow-xl flex items-center gap-2"
          >
            <Gift className="w-4 h-4" />
            <span>
              {giftBanner.senderName} 送给 {giftBanner.targetName} 「{giftBanner.giftName}」
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 顶部栏 */}
      <header className="shrink-0 z-20 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-sky-100 dark:border-slate-800 px-3 sm:px-6 pt-[max(0.625rem,env(safe-area-inset-top,0px))] pb-2.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <SmartBackButton
              fallback="/voice-rooms"
              onClick={() => {
                isMinimizingRef.current = true;
                minimizeActiveRoom('/voice-rooms');
              }}
              variant="glass"
              className="!rounded-xl !bg-sky-50 dark:!bg-slate-800 !border-sky-100 dark:!border-slate-700 hover:!bg-sky-100 min-w-[40px] min-h-[40px]"
              iconClassName="w-5 h-5 text-slate-600 dark:text-slate-300"
              title="缩小返回语音房大厅（保持连麦在线）"
              ariaLabel="缩小返回语音房大厅"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 truncate max-w-[140px] sm:max-w-xs">
                  {room.name}
                </h1>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                {CATEGORY_LABELS[room.category] || '聊天闲谈'} ·{' '}
                {t('voiceRoom.peopleInRoom', '{count} 人在房', {
                  count: Math.max(1, roster.uniqueAccountCount),
                })}
                {roster.totalPersonaCount > roster.uniqueAccountCount &&
                  `（${t('voiceRoom.personasCount', '{count} 角色', {
                    count: roster.totalPersonaCount,
                  })}）`}{' '}
                · {voiceStateName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => void handleToggleRemoteMute()}
              className={`hidden lg:flex min-w-[40px] min-h-[40px] px-2.5 rounded-xl text-xs font-semibold border items-center justify-center gap-1.5 transition cursor-pointer ${
                remoteMuted
                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 border-rose-200 dark:border-rose-900'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-sky-200 dark:border-slate-700 hover:bg-sky-50'
              }`}
              title={remoteMuted ? '恢复房间声音' : '静音收听房间语音'}
              aria-label={remoteMuted ? '恢复房间声音' : '静音收听房间语音'}
            >
              {remoteMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              <span className="hidden xl:inline">{remoteMuted ? '恢复声音' : '静音收听'}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={toggleMiniChatDock}
              className={`hidden lg:flex relative min-w-[40px] min-h-[40px] px-2.5 rounded-xl text-xs font-semibold border items-center justify-center gap-1.5 transition cursor-pointer ${
                isMiniChatOpen
                  ? 'bg-sky-500 text-white border-sky-500 shadow-sm'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-sky-200 dark:border-slate-700 hover:bg-sky-50'
              }`}
              title="房内快捷消息"
              aria-label="房内快捷消息"
            >
              <MessageCircle className="w-4 h-4" />
              <span className="hidden xl:inline">消息</span>
              {miniChatUnread > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center leading-none shadow-sm">
                  {miniChatUnread > 99 ? '99+' : miniChatUnread}
                </span>
              )}
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => setIsWatchPanelOpen((v) => !v)}
              className={`min-w-[40px] min-h-[40px] px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 transition cursor-pointer ${
                isWatchPanelOpen || roomState.watchParty.enabled
                  ? 'bg-sky-500 text-white border-sky-500 shadow-sm'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-sky-200 dark:border-slate-700 hover:bg-sky-50'
              }`}
              title="同步观影（YouTube / B站）"
              aria-label="同步观影"
            >
              <Film className="w-4 h-4" />
              <span className="hidden sm:inline">
                {isWatchPanelOpen ? '收起观影' : '同步观影'}
              </span>
            </motion.button>

            {canManage && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => setIsHostManualOpen(true)}
                className="min-w-[40px] min-h-[40px] px-2.5 sm:px-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                title={isCreator ? '房主管理' : '房管控制'}
                aria-label={isCreator ? '房主管理' : '房管控制'}
              >
                <Crown className="w-4 h-4 text-amber-500" />
                <span className="hidden sm:inline">
                  {isCreator ? '房主管理' : '房管控制'}
                </span>
              </motion.button>
            )}

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => {
                isMinimizingRef.current = true;
                minimizeActiveRoom('/voice-rooms');
              }}
              className="min-w-[40px] min-h-[40px] px-2.5 rounded-xl bg-sky-50 dark:bg-slate-800 hover:bg-sky-100 text-sky-600 dark:text-sky-400 border border-sky-200/80 dark:border-slate-700 flex items-center justify-center gap-1 text-xs font-semibold transition cursor-pointer"
              title="缩小为全局悬浮卡片"
              aria-label="缩小为全局悬浮卡片"
            >
              <Minimize2 className="w-4 h-4" />
              <span className="hidden md:inline">缩小</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => void handleExitRoom('/voice-rooms')}
              className="min-w-[40px] min-h-[40px] px-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 border border-rose-200/70 dark:border-rose-900 flex items-center justify-center gap-1 text-xs font-semibold transition cursor-pointer"
              title={isCreator ? '退出并销毁语音房' : '退出语音房'}
              aria-label={isCreator ? '退出并销毁语音房' : '退出语音房'}
            >
              <PhoneOff className="w-4 h-4" />
              <span className="hidden md:inline">{isCreator ? '退出销毁' : '离开'}</span>
            </motion.button>
          </div>
        </div>
      </header>

      {/* 移动端自动播放解锁横幅 */}
      {autoplayBlocked && (
        <button
          type="button"
          onClick={() => void agoraService.resumeAudioPlayback()}
          className="shrink-0 w-full px-4 py-2 bg-amber-50 dark:bg-amber-950/70 border-b border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
        >
          <Volume2 className="w-4 h-4 animate-pulse" />
          <span>浏览器限制了自动播放 · 点击此处立即开启房间声音</span>
        </button>
      )}

      {/* 未配置声网提示条（不阻断观影和聊天） */}
      {!voiceConfigured && voiceConfigNote && (
        <div className="shrink-0 px-4 py-2 bg-sky-50 dark:bg-slate-800 border-b border-sky-100 dark:border-slate-700 text-xs text-sky-700 dark:text-sky-300 flex items-center justify-center gap-2 text-center">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-500" />
          <span>{voiceConfigNote}</span>
        </div>
      )}

      {/* 主体：桌面双栏 / 手机平板单栏自适应 */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row max-w-7xl w-full mx-auto overflow-hidden">
        {/* 左侧主舞台区 */}
        <section className="lg:flex-1 min-w-0 max-h-[54dvh] lg:max-h-none overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch] px-3 sm:px-5 lg:px-6 py-3 sm:py-4 space-y-3 sm:space-y-4 shrink-0 lg:shrink">
          {/* 同步观影模块 */}
          <AnimatePresence>
            {isWatchPanelOpen && (
              <motion.div
                key="voice-watch-party-panel"
                initial={{ opacity: 0, y: -10, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={{ duration: 0.2, ease: ROOM_TRANSITION_EASE }}
              >
                <VoiceWatchParty
                  watchParty={roomState.watchParty}
                  isCreator={isCreator}
                  isAdmin={isAdmin}
                  isSpeaker={isUserSpeakerAnySeat}
                  currentUserId={myUserKey}
                  currentPersonaId={selectedPersona?._id}
                  currentPersonaName={
                    selectedPersona?.displayName || selectedPersona?.name || '旅人'
                  }
                  isExpanded={isWatchTheaterExpanded}
                  onToggleExpand={() => setIsWatchTheaterExpanded((v) => !v)}
                  onUpdateWatchParty={handleUpdateWatchParty}
                  onChangeControlMode={isCreator ? handleChangeWatchControlMode : undefined}
                  onSafeCloseLocal={() => setIsWatchPanelOpen(false)}
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* 房主主麦与亲密座位 */}
          <div className="rounded-3xl bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border border-sky-100/80 dark:border-slate-800 p-3.5 sm:p-5 shadow-sm space-y-4">
            <div className="flex items-start justify-center gap-6 sm:gap-14">
              {/* 房主主麦 */}
              <div className="flex flex-col items-center min-w-0 max-w-[144px]">
                <div className="relative">
                  {hostSpeaking && (
                    <span className="absolute -inset-2 rounded-full border-2 border-sky-400 animate-ping opacity-60 pointer-events-none" />
                  )}
                  <div
                    onClick={() => {
                      if (!roomState.hostSeat?.persona) {
                        if (!isCreator) {
                          toast.error(
                            t(
                              'voiceRoom.hostSeatOnly',
                              '房主主麦为房主专属席位，其他成员不可占用'
                            )
                          );
                          return;
                        }
                        void handleHostSeatSit();
                      } else if (!isCreator) {
                        toast.error(
                          t(
                            'voiceRoom.hostSeatOnly',
                            '房主主麦为房主专属席位，其他成员不可占用'
                          )
                        );
                      }
                    }}
                    title={
                      !roomState.hostSeat?.persona
                        ? isCreator
                          ? t('voiceRoom.hostSitMain', '点击登上房主主麦')
                          : t('voiceRoom.hostSeatOnly', '房主主麦为房主专属席位，其他成员不可占用')
                        : isCreator
                          ? t('voiceRoom.hostSeat', '房主主麦')
                          : t('voiceRoom.hostSeatOnly', '房主主麦为房主专属席位，其他成员不可占用')
                    }
                    className={`relative w-[72px] h-[72px] aspect-square shrink-0 rounded-full p-1 transition-all cursor-pointer ${
                      hostSpeaking
                        ? 'bg-gradient-to-tr from-sky-400 to-cyan-400 ring-4 ring-sky-400/25'
                        : roomState.hostSeat?.persona
                          ? 'bg-gradient-to-tr from-amber-400 to-sky-400'
                          : 'bg-slate-200/80 dark:bg-slate-700/80 border-2 border-dashed border-amber-300 dark:border-amber-600/70'
                    } flex items-center justify-center`}
                  >
                    {roomState.hostSeat?.persona ? (
                      <AvatarFrame
                        avatarUrl={roomState.hostSeat.persona.avatar || room.creatorAvatar || ''}
                        frameName={getFrameNameFromUrl(
                          roomState.hostSeat.persona.avatarFrame || room.creatorAvatarFrame
                        )}
                        size="md"
                      />
                    ) : (
                      <div className="w-full h-full rounded-full bg-white/90 dark:bg-slate-900/90 flex items-center justify-center">
                        <MicOff className="w-5 h-5 text-amber-400/80" />
                      </div>
                    )}
                    <div className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-white dark:bg-slate-900 border border-amber-300 flex items-center justify-center shadow">
                      <Crown className="w-3.5 h-3.5 text-amber-500" />
                    </div>
                    {roomState.hostSeat?.persona && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isCreator) {
                            void handleToggleMute(
                              -1,
                              Boolean(roomState.hostSeat?.muted)
                            );
                          }
                        }}
                        className={`absolute -bottom-0.5 -left-0.5 w-6 h-6 rounded-full flex items-center justify-center border shadow cursor-pointer ${
                          roomState.hostSeat.muted
                            ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-500'
                            : 'bg-emerald-500 border-emerald-400 text-white'
                        }`}
                        title={
                          isCreator
                            ? roomState.hostSeat.muted
                              ? '点击开麦'
                              : '点击静音'
                            : '房主麦克风状态'
                        }
                        aria-label={
                          isCreator
                            ? roomState.hostSeat.muted
                              ? '开启房主麦克风'
                              : '静音房主麦克风'
                            : '房主麦克风状态'
                        }
                      >
                        {roomState.hostSeat.muted ? (
                          <MicOff className="w-3 h-3" />
                        ) : (
                          <Mic className="w-3 h-3" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-2 truncate max-w-[132px]">
                  {roomState.hostSeat?.persona
                    ? t('voiceRoom.hostSeatLabel', '房主 · {name}', {
                        name: roomState.hostSeat.persona.displayName,
                      })
                    : t('voiceRoom.hostSeat', '房主主麦')}
                </p>
                {isCreator && roomState.hostSeat?.persona && (
                  <div className="mt-1.5 flex items-center justify-center gap-1 flex-wrap">
                    {selectedPersona &&
                      roomState.hostSeat.persona._id !== selectedPersona._id && (
                        <button
                          type="button"
                          onClick={() => void handleExplicitSwapHostSeat()}
                          className="min-h-[28px] px-2 rounded-lg bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800 text-[10px] font-semibold transition cursor-pointer"
                          title={t('voiceRoom.hostSwapToMain', '将「{name}」换到主麦', {
                            name: selectedPersona.displayName || selectedPersona.name,
                          })}
                        >
                          换到此麦
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => void handleSeatLeaveByIndex(-1)}
                      className="min-h-[28px] px-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 border border-rose-200/70 dark:border-rose-900 text-[10px] font-semibold transition cursor-pointer"
                    >
                      {t('voiceRoom.hostStepDown', '下麦')}
                    </button>
                  </div>
                )}
              </div>

              {/* 亲密特等座 */}
              {roomState.intimacySeatEnabled && (
                <div className="flex flex-col items-center">
                  <div className="relative">
                    {intimacySpeaking && (
                      <span className="absolute -inset-2 rounded-full border-2 border-rose-400 animate-ping opacity-60 pointer-events-none" />
                    )}
                    <div
                      onClick={() => void handleIntimacySeatClick()}
                      title={
                        roomState.intimacySeat?.persona
                          ? roomState.intimacySeat.userId === myUserKey || canManage
                            ? '点击离开或请下亲密座位'
                            : '亲密座位当前已有嘉宾'
                          : isCreator
                            ? pendingIntimacyCount > 0
                              ? `点击审批 ${pendingIntimacyCount} 条亲密座申请`
                              : '房主专属亲密位，留待嘉宾申请'
                            : intimacyApplyCheck.reason || '点击申请亲密座位'
                      }
                      className={`relative w-[72px] h-[72px] aspect-square shrink-0 rounded-full p-1 transition-all ${
                        intimacySpeaking
                          ? 'bg-gradient-to-tr from-rose-400 to-pink-400 ring-4 ring-rose-400/25 cursor-pointer'
                          : !roomState.intimacySeat?.persona && !intimacyApplyCheck.allowed && !(canManage && pendingIntimacyCount > 0)
                            ? 'bg-gradient-to-tr from-slate-200 to-rose-200 dark:from-slate-700 dark:to-rose-900/50 opacity-85 cursor-not-allowed'
                            : 'bg-gradient-to-tr from-pink-400 to-rose-400 cursor-pointer'
                      } flex items-center justify-center`}
                    >
                      {roomState.intimacySeat?.persona ? (
                        <AvatarFrame
                          avatarUrl={roomState.intimacySeat.persona.avatar || ''}
                          frameName={getFrameNameFromUrl(
                            roomState.intimacySeat.persona.avatarFrame
                          )}
                          size="md"
                        />
                      ) : (
                        <div className="w-full h-full rounded-full bg-rose-50 dark:bg-slate-800 flex flex-col items-center justify-center text-rose-500 dark:text-rose-300 text-[10px] font-semibold leading-tight text-center px-1">
                          <Heart className="w-4 h-4 mb-0.5 shrink-0" />
                          <span>
                            {isCreator
                              ? pendingIntimacyCount > 0
                                ? `待审批${pendingIntimacyCount}`
                                : '留待嘉宾'
                              : isCurrentPersonaApplyingForIntimacy
                                ? '申请中'
                                : isUserSpeakerAnySeat
                                  ? '已在麦上'
                                  : '申请席位'}
                          </span>
                        </div>
                      )}

                      {roomState.intimacySeat?.persona && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (roomState.intimacySeat?.userId === myUserKey) {
                              void handleToggleMute(
                                'intimacy',
                                Boolean(roomState.intimacySeat.muted)
                              );
                            } else {
                              toast.error('仅亲密席位本人可切换自己的麦克风');
                            }
                          }}
                          title={
                            roomState.intimacySeat.isMutedByHost
                              ? '已被房主禁言'
                              : roomState.intimacySeat.muted
                                ? '点击开麦'
                                : '点击静音'
                          }
                          aria-label={
                            roomState.intimacySeat.isMutedByHost
                              ? '亲密席位已被房主禁言'
                              : roomState.intimacySeat.muted
                                ? '开启亲密席位麦克风'
                                : '静音亲密席位麦克风'
                          }
                          className={`absolute -bottom-0.5 -left-0.5 w-6 h-6 rounded-full flex items-center justify-center border shadow cursor-pointer ${
                            roomState.intimacySeat.isMutedByHost
                              ? 'bg-amber-500 border-amber-400 text-white'
                              : roomState.intimacySeat.muted
                                ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 text-slate-500'
                                : 'bg-emerald-500 border-emerald-400 text-white'
                          }`}
                        >
                          {roomState.intimacySeat.muted || roomState.intimacySeat.isMutedByHost ? (
                            <MicOff className="w-3 h-3" />
                          ) : (
                            <Mic className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs font-semibold text-rose-600 dark:text-rose-300 mt-2 truncate max-w-[120px]">
                    {roomState.intimacySeat?.persona
                      ? roomState.intimacySeat.persona.displayName
                      : '亲密座位'}
                  </p>
                </div>
              )}
            </div>

            {/* 1-8 号常规声波麦位 */}
            <div className="grid grid-cols-4 gap-2 sm:gap-3">
              {roomState.seats.map((seat, idx) => {
                const isOccupied = Boolean(seat.persona);
                const isMe = isOccupied && seat.userId === myUserKey;
                const isEmptyBlockedForMe = !isOccupied && !seat.isLocked && !regularSitCheck.allowed;
                const level =
                  isOccupied && !seat.muted && !seat.isMutedByHost && seat.userId
                    ? speakingLevels.get(seat.userId) || 0
                    : 0;
                const isSpeaking = level > 8;

                return (
                  <div
                    key={idx}
                    onClick={() => void handleSeatClick(idx, seat)}
                    title={
                      isEmptyBlockedForMe
                        ? regularSitCheck.reason
                        : undefined
                    }
                    className={`relative rounded-xl p-2 sm:p-3 border flex flex-col items-center justify-center transition ${
                      isSpeaking
                        ? 'bg-sky-50/90 dark:bg-sky-950/40 border-sky-400 dark:border-sky-500 shadow-sm cursor-pointer'
                        : isMe
                          ? 'bg-sky-50/70 dark:bg-sky-900/25 border-sky-300 dark:border-sky-600 cursor-pointer'
                          : isOccupied
                            ? 'bg-slate-50/80 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 hover:border-sky-300 cursor-pointer'
                            : seat.isLocked
                              ? 'bg-slate-100/80 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 opacity-65 cursor-pointer'
                              : isEmptyBlockedForMe
                                ? 'bg-slate-50/40 dark:bg-slate-800/30 border-dashed border-slate-200 dark:border-slate-700 opacity-75 cursor-not-allowed'
                                : 'bg-slate-50/40 dark:bg-slate-800/40 border-dashed border-sky-200 dark:border-slate-700 hover:border-sky-400 hover:bg-sky-50/50 cursor-pointer'
                    }`}
                  >
                    <div className="relative">
                      {isSpeaking && (
                        <span className="absolute -inset-1.5 rounded-full border-2 border-sky-400 animate-ping opacity-60 pointer-events-none" />
                      )}
                      <div
                        className={`w-11 h-11 aspect-square shrink-0 rounded-full flex items-center justify-center ${
                          isSpeaking
                            ? 'ring-2 ring-sky-400 bg-sky-100 dark:bg-sky-900/40'
                            : isOccupied
                              ? 'bg-white dark:bg-slate-900 border border-sky-200 dark:border-slate-700'
                              : 'bg-white/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400'
                        }`}
                      >
                        {isOccupied ? (
                          <AvatarFrame
                            avatarUrl={seat.persona?.avatar || ''}
                            frameName={getFrameNameFromUrl(seat.persona?.avatarFrame)}
                            size="sm"
                          />
                        ) : seat.isLocked ? (
                          <Lock className="w-4 h-4 text-slate-400" />
                        ) : (
                          <Mic className="w-4 h-4 text-sky-400/80" />
                        )}
                      </div>

                      {isOccupied && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isMe) {
                              void handleToggleMute(idx, seat.muted);
                            }
                          }}
                          className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full flex items-center justify-center border shadow-sm ${
                            seat.muted
                              ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-500'
                              : 'bg-emerald-500 border-emerald-400 text-white'
                          } ${isMe ? 'cursor-pointer' : ''}`}
                        >
                          {seat.muted ? (
                            <MicOff className="w-2.5 h-2.5" />
                          ) : (
                            <Mic className="w-2.5 h-2.5" />
                          )}
                        </button>
                      )}
                    </div>

                    <p className="text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate w-full text-center mt-1.5">
                      {isOccupied
                        ? seat.persona?.displayName
                        : seat.isLocked
                          ? '已锁麦'
                          : `${idx + 1}号空麦`}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 房间共享音乐 */}
          <VoiceMusicBar
            roomId={roomId!}
            roomName={room.name}
            sharedMusic={roomState.sharedMusic}
            canControlMusic={canControlSharedMusic}
            musicControlMode={roomState.musicControlMode}
            isWatchPartyActive={Boolean(roomState.watchParty.enabled)}
            isAnyoneSpeaking={isAnyoneSpeaking}
            currentUserId={myUserKey}
            currentPersonaName={
              selectedPersona?.displayName || selectedPersona?.name || '旅人'
            }
            onUpdateSharedMusic={handleUpdateSharedMusic}
            onRequestStopWatchParty={async () => {
              await handleUpdateWatchParty(buildCloseWatchPartyPatch());
              setIsWatchPanelOpen(false);
            }}
          />

          {/* 桌面端音频与麦克风设备面板 */}
          <div className="hidden lg:block">{renderAudioDevicePanel()}</div>
        </section>

        {/* 手机/平板端 Tab 切换栏 */}
        <div className="lg:hidden shrink-0 px-3 py-1.5 border-y border-sky-100 dark:border-slate-800 bg-white/85 dark:bg-slate-900/90 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileTab('chat')}
            className={`flex-1 min-h-[36px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              mobileTab === 'chat'
                ? 'bg-sky-500 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:bg-sky-50 dark:hover:bg-slate-800'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>公屏聊天</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('members')}
            className={`flex-1 min-h-[36px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              mobileTab === 'members'
                ? 'bg-sky-500 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:bg-sky-50 dark:hover:bg-slate-800'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span className="tabular-nums">
              {t('voiceRoom.membersTab', '成员 ({count})', {
                count: Math.max(1, roster.uniqueAccountCount),
              })}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('audio')}
            className={`flex-1 min-h-[36px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              mobileTab === 'audio'
                ? 'bg-sky-500 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:bg-sky-50 dark:hover:bg-slate-800'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>设备/状态</span>
          </button>
        </div>

        {/* 手机/平板端内容面板 */}
        <div className="lg:hidden flex-1 min-h-0 flex flex-col bg-white/80 dark:bg-slate-900/80 overflow-hidden">
          <AnimatePresence mode="wait">
          {mobileTab === 'chat' && (
            <motion.div
              key="voice-mobile-tab-chat"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14, ease: ROOM_TRANSITION_EASE }}
              className="flex-1 min-h-0 flex flex-col"
            >
              {renderChatFeed()}
            </motion.div>
          )}
          {mobileTab === 'members' && (
            <motion.div
              key="voice-mobile-tab-members"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14, ease: ROOM_TRANSITION_EASE }}
              className="flex-1 overflow-y-auto p-3.5 space-y-2"
            >
              {roster.totalPersonaCount > roster.uniqueAccountCount && (
                <div className="px-3 py-1.5 rounded-xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-100 dark:border-sky-900/50 text-[11px] text-sky-700 dark:text-sky-300 tabular-nums">
                  {t('voiceRoom.peopleInRoom', '{count} 人在房', {
                    count: roster.uniqueAccountCount,
                  })}{' '}
                  ·{' '}
                  {t('voiceRoom.personasCount', '{count} 角色', {
                    count: roster.totalPersonaCount,
                  })}
                </div>
              )}
              {roster.rosterPersonas.map((member) => (
                <div
                  key={`${member.userId}-${member.personaId}`}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-white/95 dark:bg-slate-800/90 border border-sky-100/80 dark:border-slate-700/80"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AvatarFrame
                      avatarUrl={member.avatar || DEFAULT_AVATAR_URL}
                      frameName={getFrameNameFromUrl(member.avatarFrame)}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {member.displayName}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {member.seatLabel || member.title || '万物阁旅人'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {member.seatLabel && (
                      <span className="px-1.5 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-300 text-[10px] font-semibold">
                        {member.seatLabel}
                      </span>
                    )}
                    <span
                      className={`px-1.5 py-0.5 rounded-lg text-[10px] font-semibold ${
                        member.isCreator
                          ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300'
                          : member.isAdmin
                            ? 'bg-cyan-100 dark:bg-cyan-900/40 text-cyan-700 dark:text-cyan-300'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {member.isCreator
                        ? t('voiceRoom.roleHost', '房主')
                        : member.isAdmin
                          ? t('voiceRoom.roleAdmin', '房管')
                          : t('voiceRoom.roleListener', '听众')}
                    </span>
                  </div>
                </div>
              ))}
            </motion.div>
          )}
          {mobileTab === 'audio' && (
            <motion.div
              key="voice-mobile-tab-audio"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14, ease: ROOM_TRANSITION_EASE }}
              className="flex-1 overflow-y-auto p-3.5"
            >
              {renderAudioDevicePanel()}
            </motion.div>
          )}
          </AnimatePresence>
        </div>

        {/* 桌面端右侧在线成员 + 聊天栏 */}
        <aside className="hidden lg:flex w-[360px] xl:w-[400px] shrink-0 border-l border-sky-100 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md flex-col min-h-0">
          {/* 在线成员条 */}
          <div className="shrink-0 p-3.5 border-b border-sky-100 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
              <span className="flex items-center gap-1.5 tabular-nums">
                <Users className="w-3.5 h-3.5 text-sky-500" />
                <span>
                  {t('voiceRoom.membersTitle', '在房成员（{count}）', {
                    count: Math.max(1, roster.uniqueAccountCount),
                  })}
                </span>
                {roster.totalPersonaCount > roster.uniqueAccountCount && (
                  <span className="px-1.5 py-0.5 rounded-lg bg-sky-100/80 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-[10px]">
                    {t('voiceRoom.personasCount', '{count} 角色', {
                      count: roster.totalPersonaCount,
                    })}
                  </span>
                )}
              </span>
              <span className="text-[11px] text-slate-400">
                {t('voiceRoom.realtimeOnline', '实时在线')}
              </span>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {roster.rosterPersonas.map((member) => (
                <div
                  key={`${member.userId}-${member.personaId}`}
                  className="flex flex-col items-center shrink-0 w-12"
                  title={`${member.displayName}${member.seatLabel ? ` · ${member.seatLabel}` : ''}`}
                >
                  <div className="relative">
                    <AvatarFrame
                      avatarUrl={member.avatar || DEFAULT_AVATAR_URL}
                      frameName={getFrameNameFromUrl(member.avatarFrame)}
                      size="sm"
                    />
                    {(member.isCreator || member.isAdmin) && (
                      <span
                        className={`absolute -top-1 -right-1 w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center border border-white dark:border-slate-900 ${
                          member.isCreator
                            ? 'bg-amber-400 text-slate-900'
                            : 'bg-sky-500 text-white'
                        }`}
                      >
                        {member.isCreator ? '主' : '管'}
                      </span>
                    )}
                    {member.seatIndex !== null && (
                      <span
                        className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border border-white dark:border-slate-900 flex items-center justify-center"
                        aria-hidden="true"
                      >
                        <Mic className="w-2 h-2 text-white" />
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate w-full text-center mt-1">
                    {member.displayName}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {renderChatFeed()}
        </aside>
      </div>

      {/* 底部交互控制 Dock（手机 >= 44px 触控，兼容 360px 窄屏） */}
      <footer className="shrink-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border-t border-sky-100/80 dark:border-slate-800 px-2.5 sm:px-6 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-1.5 sm:gap-2">
          {/* 角色切换按钮 */}
          <button
            type="button"
            onClick={() => setIsSwitchPersonaModalOpen(true)}
            className="min-h-[44px] min-w-0 px-2 sm:px-3 rounded-2xl bg-sky-50/85 dark:bg-slate-800 hover:bg-sky-100 dark:hover:bg-slate-700 border border-sky-100 dark:border-slate-700 flex items-center gap-1.5 sm:gap-2 transition cursor-pointer shrink"
            aria-label={t('voiceRoom.switchPersona', '切换角色')}
            title={t('voiceRoom.switchPersona', '切换角色')}
          >
            <AvatarFrame
              avatarUrl={selectedPersona?.avatar || ''}
              frameName={getFrameNameFromUrl(
                selectedPersona?.avatarFrame || selectedPersona?.equipped?.avatarFrame
              )}
              size="sm"
            />
            <div className="text-left min-w-0 max-w-[78px] sm:max-w-[140px]">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                {selectedPersona?.displayName || selectedPersona?.name}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {mySeat
                  ? mySeat.index === -1
                    ? t('voiceRoom.hostSeat', '房主主麦')
                    : mySeat.index === 'intimacy'
                      ? t('voiceRoom.intimacySeat', '亲密座位')
                      : `${Number(mySeat.index) + 1}号麦位`
                  : roster.myActiveSeat
                    ? t('voiceRoom.originalOnMic', '原角色在麦')
                    : t('voiceRoom.switchPersona', '切换角色')}
              </p>
            </div>
          </button>

          {/* 中央上麦 / 开关麦控区 */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {mySeat ? (
              <>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => void handleToggleMute(mySeat.index, mySeat.muted)}
                  className={`min-w-[44px] min-h-[44px] px-3 sm:px-4 rounded-2xl font-semibold text-xs flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer ${
                    mySeat.muted
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                      : 'bg-emerald-500 hover:bg-emerald-600 text-white'
                  }`}
                >
                  {mySeat.muted ? (
                    <MicOff className="w-4 h-4 shrink-0" />
                  ) : (
                    <Mic className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {mySeat.muted
                      ? t('voiceRoom.micOpen', '开麦')
                      : t('voiceRoom.micClose', '关麦')}
                  </span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => void handleSeatLeaveByIndex(mySeat.index)}
                  className="min-h-[44px] px-2.5 sm:px-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 text-xs font-semibold cursor-pointer"
                >
                  {t('voiceRoom.leaveMic', '下麦')}
                </motion.button>
              </>
            ) : roster.myActiveSeat ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => void handleSeatLeaveByIndex(roster.myActiveSeat!.index)}
                className="min-h-[44px] px-3 sm:px-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                title={`「${roster.myActiveSeat.personaName}」仍在麦上，点击让其下麦`}
              >
                <MicOff className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-[96px] sm:max-w-none">
                  {roster.myActiveSeat.index === -1
                    ? t('voiceRoom.hostStepDownMain', '主麦下麦')
                    : t('voiceRoom.leaveMic', '下麦')}
                </span>
              </motion.button>
            ) : isCreator && !roomState.hostSeat?.persona ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => void handleHostSeatSit()}
                disabled={!hostSeatCheck.allowed}
                title={hostSeatCheck.reason || t('voiceRoom.hostSitMain', '点击登上房主主麦')}
                className={`min-h-[44px] px-3 sm:px-4 rounded-2xl text-xs font-semibold flex items-center gap-1.5 shadow-sm transition ${
                  hostSeatCheck.allowed
                    ? 'bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-600 hover:to-cyan-600 text-white cursor-pointer'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700 cursor-not-allowed'
                }`}
              >
                <Crown className="w-4 h-4 shrink-0" />
                <span>{t('voiceRoom.hostSeat', '房主主麦')}</span>
              </motion.button>
            ) : (
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => void handleQuickSitFirstEmpty()}
                disabled={!regularSitCheck.allowed}
                title={regularSitCheck.reason || '快速登上第一个空闲麦位'}
                className={`min-h-[44px] px-3 sm:px-4 rounded-2xl text-xs font-semibold flex items-center gap-1.5 shadow-sm transition ${
                  regularSitCheck.allowed
                    ? 'bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-600 hover:to-cyan-600 text-white cursor-pointer'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700 cursor-not-allowed'
                }`}
              >
                <Mic className="w-4 h-4 shrink-0" />
                <span>
                  {!regularSitCheck.allowed
                    ? t('voiceRoom.alreadyOnMic', '已在麦位')
                    : t('voiceRoom.quickSit', '一键上麦')}
                </span>
              </motion.button>
            )}
          </div>

          {/* 右侧快捷消息与送礼按钮 */}
          <div className="flex items-center gap-1.5 shrink-0">
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={toggleMiniChatDock}
              data-testid="voice-room-mini-chat-btn"
              className={`relative min-w-[44px] min-h-[44px] px-2.5 sm:px-3 rounded-2xl border flex items-center justify-center gap-1.5 text-xs font-semibold transition cursor-pointer ${
                isMiniChatOpen
                  ? 'bg-sky-500 text-white border-sky-500 shadow-sm'
                  : 'bg-sky-50 dark:bg-slate-800 hover:bg-sky-100 dark:hover:bg-slate-700 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-slate-700'
              }`}
              title={t('voiceRoom.quickChat', '打开房内快捷消息')}
              aria-label={
                miniChatUnread > 0
                  ? `${t('voiceRoom.quickChat', '房内快捷消息')}，${miniChatUnread} 条未读`
                  : t('voiceRoom.quickChat', '房内快捷消息')
              }
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{t('voiceRoom.footerMessage', '消息')}</span>
              {miniChatUnread > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center leading-none shadow-sm tabular-nums">
                  {miniChatUnread > 99 ? '99+' : miniChatUnread}
                </span>
              )}
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => setIsGiftModalOpen(true)}
              className="min-w-[44px] min-h-[44px] px-2.5 sm:px-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 border border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-300 flex items-center justify-center gap-1.5 text-xs font-semibold transition cursor-pointer"
              title="向麦上嘉宾赠送礼物"
              aria-label={t('voiceRoom.footerGift', '送礼')}
            >
              <Gift className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{t('voiceRoom.footerGift', '送礼')}</span>
            </motion.button>
          </div>
        </div>
      </footer>

      {/* 送礼弹窗 */}
      <VoiceGiftModal
        isOpen={isGiftModalOpen}
        onClose={() => setIsGiftModalOpen(false)}
        targets={giftTargets}
        currentDiamonds={diamonds}
        senderPersonaId={selectedPersona?._id}
        onGiftSent={async ({ targetPersona, gift, message }) => {
          await refreshWallet().catch(() => {});
          if (roomId && userInfo && selectedPersona) {
            const note = message ? `（${message}）` : '';
            await voiceRealtimeService
              .sendMessage({
                roomId,
                userId: userInfo._id,
                personaId: selectedPersona._id,
                senderName: selectedPersona.displayName || selectedPersona.name,
                senderAvatar: selectedPersona.avatar || DEFAULT_AVATAR_URL,
                content: `${selectedPersona.displayName || selectedPersona.name} 向 ${targetPersona.displayName} 送出了「${gift.name}」${note}`,
                msgType: 'gift',
                metadata: {
                  targetName: targetPersona.displayName,
                  giftName: gift.name,
                  giftImage: gift.image,
                  diamondCost: gift.price,
                },
              })
              .catch(() => {});
          }
          toast.success(`已向 ${targetPersona.displayName} 送出「${gift.name}」`);
        }}
      />

      {/* 弹窗 A：多角色共在切换（单房最多 4 个角色，保留原角色，长按单独退出，一账号一麦保护） */}
      <RoomPersonaSwitcherModal
        isOpen={isSwitchPersonaModalOpen}
        onClose={() => setIsSwitchPersonaModalOpen(false)}
        personas={allMyPersonas}
        currentPersonaId={selectedPersona?._id}
        joinedPersonaIds={roster.rosterPersonas
          .filter((p) => p.userId === userInfo?._id)
          .map((p) => p.personaId)}
        seatedPersonaIds={[
          ...(roomState?.hostSeat?.userId === userInfo?._id && roomState.hostSeat.persona
            ? [roomState.hostSeat.persona._id]
            : []),
          ...(roomState?.intimacySeat?.userId === userInfo?._id && roomState.intimacySeat.persona
            ? [roomState.intimacySeat.persona._id]
            : []),
          ...(roomState?.seats || [])
            .filter((s) => s.userId === userInfo?._id && s.persona)
            .map((s) => s.persona!._id),
        ]}
        hostSeatPersonaId={
          roomState?.hostSeat?.userId === userInfo?._id && roomState.hostSeat.persona
            ? roomState.hostSeat.persona._id
            : undefined
        }
        onSelectPersona={handleSwitchPersona}
        onExitSinglePersona={handleExitSinglePersona}
      />

      {/* 弹窗 B：房主 / 房管控制面板 */}
      <AnimatePresence>
        {isHostManualOpen && (
          <motion.div
            key="voice-host-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: ROOM_TRANSITION_EASE }}
            className="fixed inset-0 z-[8700] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/50 backdrop-blur-sm"
          >
            <motion.div
              key="voice-host-modal-dialog"
              initial={{ opacity: 0, y: 26, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.96 }}
              transition={{ duration: 0.22, ease: ROOM_TRANSITION_EASE }}
              className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-sky-100/80 dark:border-slate-700/80 shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom,0px)]"
            >
            <div className="px-5 py-4 border-b border-sky-100/70 dark:border-slate-800 bg-sky-50/70 dark:bg-slate-800/70 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Crown className="w-4 h-4 text-amber-500" />
                <span>{isCreator ? '房主房间管理' : '房管麦位控制'}</span>
              </h2>
              <button
                type="button"
                onClick={() => setIsHostManualOpen(false)}
                className="min-w-[36px] min-h-[36px] rounded-xl text-slate-400 hover:text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 max-h-[68dvh] overflow-y-auto space-y-4">
              {/* 房主主麦管理（显式主动下麦 / 手动换角，切换发言角色不会自动顶替主麦） */}
              {isCreator && (
                <div className="p-3.5 rounded-2xl bg-amber-50/75 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-800/50 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                      <Crown className="w-4 h-4 text-amber-500" />
                      <span>{t('voiceRoom.hostSeat', '房主主麦')}</span>
                    </p>
                    <span className="text-[11px] text-amber-700/80 dark:text-amber-300/80 truncate max-w-[160px]">
                      {roomState.hostSeat?.persona
                        ? roomState.hostSeat.persona.displayName
                        : '当前空置'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {t(
                      'voiceRoom.hostSeatManageTip',
                      '房主主麦独立保留，切换发言角色不会自动顶替主麦；如需更换主麦请点击下方按钮。'
                    )}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {roomState.hostSeat?.persona ? (
                      <>
                        {selectedPersona &&
                          roomState.hostSeat.persona._id !== selectedPersona._id && (
                            <button
                              type="button"
                              onClick={() => void handleExplicitSwapHostSeat()}
                              className="min-h-[38px] px-3 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold transition cursor-pointer"
                            >
                              {t('voiceRoom.hostSwapToMain', '将「{name}」换到主麦', {
                                name: selectedPersona.displayName || selectedPersona.name,
                              })}
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => void handleSeatLeaveByIndex(-1)}
                          className="min-h-[38px] px-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900 text-xs font-semibold transition cursor-pointer"
                        >
                          {t('voiceRoom.hostStepDownMain', '主麦下麦')}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleHostSeatSit()}
                        className="min-h-[38px] px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold transition cursor-pointer"
                      >
                        {t('voiceRoom.hostSitMain', '点击登上房主主麦')}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* 同步观影 3 档控播权限（仅房主可设置） */}
              {isCreator && (
                <div className="p-3.5 rounded-2xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/50 space-y-2">
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <Film className="w-4 h-4 text-sky-500" />
                    <span>同步观影控播权限</span>
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'host_only', label: '仅房主可点' },
                        { id: 'host_and_admin', label: '房主与房管可点' },
                        { id: 'host_admin_speaker', label: '房主+房管+麦上人' },
                      ] as const
                    ).map((opt) => {
                      const active = roomState.watchParty.controlMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void handleChangeWatchControlMode(opt.id)}
                          className={`min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                            active
                              ? 'bg-sky-500 text-white border-sky-500 shadow-sm'
                              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-sky-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 谁可以点歌权限（仅房主可设置） */}
              {isCreator && (
                <div className="p-3.5 rounded-2xl bg-cyan-50/80 dark:bg-cyan-950/30 border border-cyan-200/70 dark:border-cyan-800/50 space-y-2">
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                    <span>谁可以点歌</span>
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'host_only', label: '仅房主' },
                        { id: 'host_and_admin', label: '房主与房管' },
                        { id: 'everyone', label: '房间内所有人' },
                      ] as const
                    ).map((opt) => {
                      const active = roomState.musicControlMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void handleChangeMusicControlMode(opt.id)}
                          className={`min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                            active
                              ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm'
                              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-cyan-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 亲密特等座开关 */}
              {isCreator && (
                <div className="p-3.5 rounded-2xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/60 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-rose-700 dark:text-rose-300">
                      亲密特等座位
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      开启后可在房主旁增加专属双人密友席位
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void voiceRealtimeService
                        .performAction(roomId!, room.creatorId, 'toggle_intimacy_seat', {
                          enabled: !roomState.intimacySeatEnabled,
                        })
                        .then((next) => applyRoomState(next))
                        .catch((e) => toast.error(e.message));
                    }}
                    className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                      roomState.intimacySeatEnabled
                        ? 'bg-rose-500 text-white'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {roomState.intimacySeatEnabled ? '已开启' : '开启'}
                  </button>
                </div>
              )}

              {/* 亲密座申请审批 */}
              {roomState.intimacySeatEnabled &&
                roomState.intimacySeatApplicants.length > 0 && (
                  <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-800/80 border border-rose-200/70 dark:border-rose-900/50 space-y-2">
                    <p className="text-xs font-bold text-rose-600 dark:text-rose-300">
                      亲密座位待审批（{roomState.intimacySeatApplicants.length}）
                    </p>
                    {roomState.intimacySeatApplicants.map((app) => (
                      <div
                        key={app.personaId}
                        className="flex items-center justify-between p-2 rounded-xl bg-rose-50/60 dark:bg-slate-900"
                      >
                        <div className="flex items-center gap-2">
                          <AvatarFrame
                            avatarUrl={app.persona?.avatar || ''}
                            frameName={getFrameNameFromUrl(app.persona?.avatarFrame)}
                            size="sm"
                          />
                          <span className="text-xs font-semibold">
                            {app.persona?.displayName}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              void voiceRealtimeService
                                .performAction(
                                  roomId!,
                                  room.creatorId,
                                  'approve_intimacy',
                                  { applicantPersonaId: app.personaId, approved: true }
                                )
                                .then((next) => applyRoomState(next))
                                .catch((e) => toast.error(e.message));
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                          >
                            同意
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void voiceRealtimeService
                                .performAction(
                                  roomId!,
                                  room.creatorId,
                                  'approve_intimacy',
                                  { applicantPersonaId: app.personaId, approved: false }
                                )
                                .then((next) => applyRoomState(next))
                                .catch((e) => toast.error(e.message));
                            }}
                            className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-xs font-semibold cursor-pointer"
                          >
                            驳回
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

              {/* 房间管理员任命（仅房主，最多 5 位） */}
              {isCreator && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    房间管理员（最多 5 位）
                  </p>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {roster.rosterPersonas
                      .filter((m) => !m.isCreator)
                      .map((m) => {
                        const isMgr = roomState.admins.includes(m.personaId);
                        return (
                          <div
                            key={`${m.userId}-${m.personaId}`}
                            className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <AvatarFrame
                                avatarUrl={m.avatar || ''}
                                frameName={getFrameNameFromUrl(m.avatarFrame)}
                                size="sm"
                              />
                              <span className="text-xs font-medium truncate">{m.displayName}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                void voiceRealtimeService
                                  .performAction(roomId!, room.creatorId, 'toggle_admin', {
                                    personaId: m.personaId,
                                    add: !isMgr,
                                  })
                                  .then((next) => applyRoomState(next))
                                  .catch((e) => toast.error(e.message));
                              }}
                              className={`shrink-0 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                                isMgr
                                  ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300'
                                  : 'bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-200'
                              }`}
                            >
                              {isMgr ? '撤销房管' : '设为房管'}
                            </button>
                          </div>
                        );
                      })}
                    {roster.rosterPersonas.filter((m) => !m.isCreator).length === 0 && (
                      <p className="text-xs text-slate-400">
                        {t('voiceRoom.noOtherMembers', '暂无其他在线成员可任命')}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* 全锁 / 全解 + 单麦精细控制 */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleHostControl('lock_all')}
                    className="min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>一键全锁麦</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleHostControl('unlock_all')}
                    className="min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>一键全解锁</span>
                  </button>
                </div>

                {roomState.intimacySeatEnabled && roomState.intimacySeat?.persona && (
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/50 text-xs">
                    <span className="font-medium truncate max-w-[160px] text-rose-700 dark:text-rose-200">
                      亲密座位 · {roomState.intimacySeat.persona.displayName}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void handleHostControl(
                            'mute',
                            'intimacy',
                            !roomState.intimacySeat?.isMutedByHost
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer ${
                          roomState.intimacySeat.isMutedByHost
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                            : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-600'
                        }`}
                      >
                        {roomState.intimacySeat.isMutedByHost ? '解禁' : '禁言'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleHostControl('kick', 'intimacy')}
                        className="px-2.5 py-1 rounded-lg bg-rose-100/80 dark:bg-rose-900/40 text-rose-600 dark:text-rose-300 font-medium cursor-pointer"
                      >
                        抱下台
                      </button>
                    </div>
                  </div>
                )}

                {roomState.seats.map((seat, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-xs"
                  >
                    <span className="font-medium truncate max-w-[160px]">
                      {idx + 1}号麦 ·{' '}
                      {seat.persona ? seat.persona.displayName : '空闲'}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void handleHostControl('lock', idx, !seat.isLocked)
                        }
                        className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer ${
                          seat.isLocked
                            ? 'bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300'
                            : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-600'
                        }`}
                      >
                        {seat.isLocked ? '已锁' : '锁麦'}
                      </button>
                      {seat.persona && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void handleHostControl('mute', idx, !seat.isMutedByHost)
                            }
                            className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer ${
                              seat.isMutedByHost
                                ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                                : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-600'
                            }`}
                          >
                            {seat.isMutedByHost ? '解禁' : '禁言'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleHostControl('kick', idx)}
                            className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-300 font-medium cursor-pointer"
                          >
                            抱下台
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-900">
              {isCreator ? (
                <button
                  type="button"
                  onClick={() => void handleCloseRoom()}
                  className="min-h-[40px] px-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900 text-xs font-bold cursor-pointer"
                >
                  关闭当前语音房
                </button>
              ) : (
                <span className="text-xs text-slate-400">房管不可关闭房间</span>
              )}
              <button
                type="button"
                onClick={() => setIsHostManualOpen(false)}
                className="min-h-[40px] px-4 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold cursor-pointer"
              >
                完成
              </button>
            </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <MusicSearchModal
        isOpen={isMusicSearchOpen}
        onClose={() => setIsMusicSearchOpen(false)}
        onSelect={(item) => void handleShareMusicCardToChat(item)}
      />
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default VoiceRoomDetail;
