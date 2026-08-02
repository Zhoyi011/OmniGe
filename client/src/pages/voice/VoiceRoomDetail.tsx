import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAppData } from '../../contexts/AppDataContext';
import AvatarFrame from '../../components/common/AvatarFrame';

const getFrameNameFromUrl = (url: any): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    urlStr = url.image || url.name || '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};
import { voiceApi, type VoiceRoom, type Persona } from '../../services/api';
import { agoraService } from '../../services/agoraService';
import { VoiceMicrophoneManager } from '../../services/voiceMicrophoneManager';
import { socketService } from '../../services/socket';
import { detectEnvironment, getEnvPolicy } from '../../utils/uaHelper';
import { 
  Mic, 
  MicOff, 
  PhoneOff, 
  Users, 
  Shield, 
  Lock, 
  Unlock, 
  Volume2, 
  VolumeX, 
  Crown, 
  Grid, 
  Sparkles, 
  RefreshCw,
  Plus,
  Compass,
  ArrowRight,
  MessageSquare,
  Gift
} from 'lucide-react';
import toast from 'react-hot-toast';

// 辅助函数：将 MongoDB ObjectId 字符串转换为确定性的 32位无符号整数，作为 Agora UID
function stringToUint32(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return Math.abs(hash) >>> 0;
}

interface Seat {
  index: number | string;
  persona: {
    _id: string;
    name: string;
    displayName: string;
    avatar: string;
    sameNameNumber: number;
    title: string;
  } | null;
  userId: string | null;
  muted: boolean;
  isLocked: boolean;
  isMutedByHost: boolean;
}

interface RoomState {
  roomId: string;
  creatorId: string;
  members: any[];
  seats: Seat[];
  hostSeat?: {
    persona: {
      _id: string;
      name: string;
      displayName: string;
      avatar: string;
      sameNameNumber: number;
      title: string;
    } | null;
    userId: string | null;
    muted: boolean;
  } | null;
  intimacySeatEnabled?: boolean;
  intimacySeat?: {
    persona: {
      _id: string;
      name: string;
      displayName: string;
      avatar: string;
      sameNameNumber: number;
      title: string;
    } | null;
    userId: string | null;
    muted: boolean;
  } | null;
  intimacySeatApplicants?: Array<{
    personaId: string;
    persona: any;
    userId: string;
  }>;
  admins?: string[];
}

export const VoiceRoomDetail: React.FC = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const { currentPersona, userInfo, personas: allMyPersonas } = useAppData();
  
  // 静默解析用户的环境 (使用 ua-parser-js)
  const [envPolicy] = useState(() => getEnvPolicy());
  // 高内聚的策略开关（是否根据 WebView 环境限制或替换特定的音视频接口/投屏行为）
  const restrictScreenShareInWebView = envPolicy.recommendRestrictScreenShare;

  useEffect(() => {
    const env = detectEnvironment();
    if (env.isAndroidWebView) {
      console.warn('⚠️ [VoiceRoom] 静默侦测：检测到 Android WebView (APK壳环境)，某些音视频/投屏API在此环境下可能会受限。');
    }
  }, []);

  const [room, setRoom] = useState<VoiceRoom | null>(null);
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [agoraAppId, setAgoraAppId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  
  // 选中的进房角色
  const [selectedPersona, setSelectedPersona] = useState<Persona | null>(currentPersona);
  const [showSwitchNotification, setShowSwitchNotification] = useState<string | null>(null);
  
  // 保持 selectedPersona 与异步加载 of currentPersona 同步
  useEffect(() => {
    if (currentPersona && !selectedPersona) {
      setSelectedPersona(currentPersona);
    }
  }, [currentPersona, selectedPersona]);
  const [isSwitchPersonaModalOpen, setIsSwitchPersonaModalOpen] = useState(false);
  const [isHostManualOpen, setIsHostManualOpen] = useState(false);
  
  // 语音连接状态与详细日志状态
  const [voiceLogs, setVoiceLogs] = useState<string[]>([]);
  const [voiceStateName, setVoiceStateName] = useState<string>('未连接');
  const [voiceConnectionError, setVoiceConnectionError] = useState<string | null>(null);
  const [isLogOpen, setIsLogOpen] = useState(false);
  const [agoraUid, setAgoraUid] = useState<number | null>(null);

  const addVoiceLog = useCallback((msg: string) => {
    console.log(`📡 [VoiceRoom] ${msg}`);
    setVoiceLogs(prev => [...prev, `[${new Date().toLocaleTimeString()}] ${msg}`].slice(-30));
  }, []);
  
  // 文字聊天与系统日志
  const [chatMessages, setChatMessages] = useState<Array<{ sender: string; content: string; isSystem?: boolean }>>([]);
  const [chatInput, setChatInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const activePersonaRef = useRef<Persona | null>(null);
  const joinedPersonaIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    activePersonaRef.current = selectedPersona;
    if (selectedPersona) {
      joinedPersonaIdsRef.current.add(selectedPersona._id);
    }
  }, [selectedPersona]);

  // 1. 获取基础数据 (房间详情 + Agora AppID)
  useEffect(() => {
    const initData = async () => {
      if (!roomId) return;
      try {
        setLoading(true);
        const roomData = await voiceApi.getRoomDetails(roomId);
        setRoom(roomData);
        
        const config = await voiceApi.getConfig();
        setAgoraAppId(config.appId);
      } catch (err: any) {
        console.error('获取语音房数据失败:', err);
        toast.error('房间不存在或已被关闭');
        navigate('/voice-rooms');
      } finally {
        setLoading(false);
      }
    };
    initData();
  }, [roomId, navigate]);

  // 2. 文字聊天滚动
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const initialPersonaLoaded = !!selectedPersona;

  // B. 初始化 Agora 并加入频道（观众身份） - 异步后台执行，绝不阻塞 Socket.IO 文字轨道和房间主渲染！
  const joinVoice = useCallback(async () => {
    if (!roomId || !userInfo) return;

    setVoiceStateName('正在获取动态凭证...');
    addVoiceLog('开始建立星波语音轨道...');
    
    // 1. 生成唯一且极其稳定的数字 ID (使用确定性的用户 ID 哈希值，绝不使用随机数防止多标签或重连冲突)
    const numericUid = stringToUint32(userInfo._id) || 1;
    setAgoraUid(numericUid);
    addVoiceLog(`分配本地稳定数字 UID: ${numericUid}`);
    
    try {
      addVoiceLog('正在请求 Agora 鉴权服务获取 Token...');
      // 获取包含动态 Token 的语音配置
      const config = await voiceApi.getConfig(roomId, numericUid);
      const appToken = config.token;
      const currentAppId = config.appId;
      
      if (!currentAppId) {
        throw new Error('未能从服务器获取有效的 Agora AppID，请检查后台环境变量配置。');
      }
      
      setAgoraAppId(currentAppId);
      addVoiceLog(`获取 AppID 成功: ${currentAppId.slice(0, 8)}...`);

      // 3. 初始化 Agora 客户端
      setVoiceStateName('正在初始化音频引擎...');
      addVoiceLog('正在创建并配置 Agora 语音客户端...');
      await agoraService.init(currentAppId);
      
      // 绑定详细的底层连接事件，随时记录状态变化，不放过任何一个环节
      agoraService.onConnectionStateChange((curState, revState, reason) => {
        addVoiceLog(`引擎底层物理状态变更: ${revState} ➡️ ${curState} ${reason ? `(原因: ${reason})` : ''}`);
        if (curState === 'CONNECTED') {
          setVoiceStateName('已连接');
          setVoiceConnectionError(null);
        } else if (curState === 'CONNECTING') {
          setVoiceStateName('正在打通...');
        } else if (curState === 'DISCONNECTED') {
          setVoiceStateName('断开连接');
        } else if (curState === 'RECONNECTING') {
          setVoiceStateName('正在重连...');
        }
      });

      // 4. 作为观众加入频道 (传入整型 UID，完美提升连接稳定性和解析性能)
      setVoiceStateName('正在打通星波语音轨道...');
      addVoiceLog(`正在打通语音通道: 频道[${roomId}]，UID[${numericUid}]...`);
      try {
        const joined = await agoraService.joinChannel(currentAppId, roomId, appToken, numericUid);
        if (joined) {
          setVoiceStateName('已连接');
          addVoiceLog('✅ 星波语音轨道打通成功！当前作为观众模式监听。');
        } else {
          throw new Error('Agora 引擎加入语音信道被拒绝，可能因为 Token 无效或证书配置有误。');
        }
      } catch (joinErr: any) {
        if (joinErr?.code === 'UID_CONFLICT' || joinErr?.message?.includes('UID_CONFLICT')) {
          addVoiceLog('⚠️ 检测到 UID 冲突，正在重新生成随机 UID 重试...');
          const retryUid = (numericUid + Math.floor(Math.random() * 89999) + 10000) % 2147483647;
          setAgoraUid(retryUid);
          const retryConfig = await voiceApi.getConfig(roomId, retryUid);
          const retryJoined = await agoraService.joinChannel(currentAppId, roomId, retryConfig.token, retryUid);
          if (retryJoined) {
            setVoiceStateName('已连接');
            addVoiceLog('✅ 重试成功，星波语音轨道已打通！');
            return;
          }
        }
        throw joinErr;
      }
    } catch (err: any) {
      console.error('[VoiceRoom] 初始化 Agora 失败:', err);
      setVoiceStateName('连接失败');
      const errMsg = err.message || '未知异常';
      setVoiceConnectionError(errMsg);
      addVoiceLog(`❌ 语音通道加载失败: ${errMsg}`);
      toast('🔊 语音服务打通失败，已自动切换到【文字互动模式】。您可以展开连接日志查看详细错误。', { icon: '⚠️', duration: 6000 });
    }
  }, [roomId, userInfo, addVoiceLog]);

  // 3. 核心：Socket.IO 实时状态监听 与 语音房多角色同步与星波语音引擎连接
  useEffect(() => {
    if (!roomId || !userInfo || !initialPersonaLoaded) return;

    // 🔌 自动打通 Socket 连接：若此时 Socket 尚未连接（例如用户刷新页面直接进入语音房），在此主动建立连接
    const token = localStorage.getItem('token');
    if (token && !socketService.isConnected()) {
      console.log('🔌 [VoiceRoomDetail] 检测到 Socket 未建立，正在主动初始化并打通 Socket 轨道...');
      socketService.connect(token, userInfo._id);
    }

    // A. 注册 Socket 监听
    const handleVoiceState = (state: RoomState) => {
      console.log('📡 [VoiceRoom] 收到语音房状态更新:', state);
      setRoomState(state);
    };

    const handleVoiceError = (err: { message: string }) => {
      toast.error(err.message || '操作失败');
    };

    const handleRoomClosed = (data?: { reason?: string }) => {
      if (data && data.reason === 'inactive') {
        toast('⏳ 提示：由于房间连续 10 分钟没有进行任何语音或文字交流，系统已自动回收该闲置房间。', { icon: '🚪', duration: 8000 });
      } else {
        toast('🔒 房主关闭了房间，正在退出...', { icon: '🚪' });
      }
      navigate('/voice-rooms');
    };

    const handleChatReceive = (msg: { sender: string; content: string; isSystem?: boolean }) => {
      setChatMessages(prev => [...prev, {
        sender: msg.sender,
        content: msg.content,
        isSystem: msg.isSystem
      }]);
    };

    socketService.on('voice:state', handleVoiceState);
    socketService.on('voice:error', handleVoiceError);
    socketService.on('voice:room-closed', handleRoomClosed);
    socketService.on('voice:chat:receive', handleChatReceive);

    // 无论 Agora 成功与否，必须立即进行 Socket.IO 连接，保证用户能进房进行文字交互与查看麦位状态
    try {
      const firstPersId = activePersonaRef.current?._id;
      if (firstPersId) {
        joinedPersonaIdsRef.current.add(firstPersId);
        socketService.emit('voice:join', {
          roomId,
          personaId: firstPersId,
          userId: userInfo._id
        });
      }
      
      // 请求最新状态
      socketService.emit('voice:get-state', { roomId });
      
      if (activePersonaRef.current) {
        setChatMessages(prev => [...prev, {
          sender: '系统',
          content: `角色「${activePersonaRef.current?.displayName || activePersonaRef.current?.name}」已加入语音房`,
          isSystem: true
        }]);
      }
    } catch (socketErr) {
      console.error('[VoiceRoom] Socket 进房指令发送失败:', socketErr);
      toast.error('连接服务器失败，请稍后重试');
    }

    // 后台独立执行 Agora 加载连接任务，绝不阻塞主聊天渲染
    joinVoice();

    // C. 卸载清理（完全释放资源，彻底关闭麦克风，将该用户的所有多角色一并退出）
    return () => {
      console.log('🧹 [VoiceRoom] 离开房间，开始资源大扫除...');
      
      joinedPersonaIdsRef.current.forEach(persId => {
        socketService.emit('voice:leave', {
          roomId,
          personaId: persId
        });
      });
      
      socketService.off('voice:state', handleVoiceState);
      socketService.off('voice:error', handleVoiceError);
      socketService.off('voice:room-closed', handleRoomClosed);
      socketService.off('voice:chat:receive', handleChatReceive);
      
      // 完全离开 Agora 语音道，关闭 hardware 指示器
      agoraService.leaveChannel();
    };
  }, [roomId, userInfo, initialPersonaLoaded, navigate, joinVoice]);

  // 3.5 保持 Agora 麦克风物理状态与当前用户的全部麦位状态同步 (单麦克风合规)
  useEffect(() => {
    if (!roomState || !userInfo) return;

    const mySeats = roomState.seats.filter(s => s.persona && s.userId === userInfo._id.toString());
    
    // 检查并包含房主大座
    if (roomState.hostSeat && roomState.hostSeat.persona && roomState.hostSeat.userId === userInfo._id.toString()) {
      mySeats.push({
        index: -1,
        persona: roomState.hostSeat.persona,
        muted: roomState.hostSeat.muted,
        isLocked: false,
        isMutedByHost: false,
        userId: roomState.hostSeat.userId
      });
    }

    // 检查并包含亲密特等座
    if (roomState.intimacySeat && roomState.intimacySeat.persona && roomState.intimacySeat.userId === userInfo._id.toString()) {
      mySeats.push({
        index: -2,
        persona: roomState.intimacySeat.persona,
        muted: roomState.intimacySeat.muted,
        isLocked: false,
        isMutedByHost: false,
        userId: roomState.intimacySeat.userId
      });
    }

    const isUserOnAnySeat = mySeats.length > 0;
    const hasAnyUnmutedSeat = mySeats.some(s => !s.muted);

    if (isUserOnAnySeat) {
      console.log(`🎙️ [VoiceRoom] 账号在麦位上数量: ${mySeats.length}, 是否有开麦角色: ${hasAnyUnmutedSeat}`);
      agoraService.publishMicrophone().then(success => {
        if (success) {
          agoraService.setMute(!hasAnyUnmutedSeat);
        }
      });
    } else {
      console.log(`🎙️ [VoiceRoom] 账号所有角色均不在麦位上，释放麦克风物理发布`);
      agoraService.unpublishMicrophone();
    }
  }, [roomState, userInfo]);

  // 3.6 语音连接挂起检测与自动重连 (10秒超时)
  const watchdogTimerRef = useRef<any>(null);

  useEffect(() => {
    // 凡是处于这些连接/重连的中间状态，都启动 10 秒超时检测
    const isConnectingState = [
      '正在获取动态凭证...',
      '正在初始化音频引擎...',
      '正在打通...',
      '正在重连...',
      '正在打通星波语音轨道...',
      '网络重连中...'
    ].includes(voiceStateName);

    if (watchdogTimerRef.current) {
      clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }

    if (isConnectingState && roomId && userInfo) {
      console.log(`⏱️ [VoiceWatchdog] 启动 10 秒连接超时/挂起检测，当前状态: ${voiceStateName}`);
      watchdogTimerRef.current = setTimeout(async () => {
        addVoiceLog('⚠️ 检测到连接挂起超过 10 秒，正在触发自动静默重连...');
        setVoiceStateName('网络重连中...');
        
        try {
          await agoraService.leaveChannel();
          await agoraService.destroy();
        } catch (resetErr) {
          console.error('[VoiceWatchdog] 重置 Agora 异常:', resetErr);
        }

        // 触发重连
        joinVoice();
      }, 10000);
    }

    return () => {
      if (watchdogTimerRef.current) {
        clearTimeout(watchdogTimerRef.current);
        watchdogTimerRef.current = null;
      }
    };
  }, [voiceStateName, roomId, userInfo, joinVoice, addVoiceLog]);

  // 4. 选择不同的角色进房
  const handleSwitchPersona = (persona: Persona) => {
    if (!roomId || !userInfo || !roomState) return;

    // 切换角色时，原角色的麦克风平滑转入静音状态，保证互斥逻辑
    if (selectedPersona) {
      let activeSeatIdx: number | string | null = null;
      if (roomState.hostSeat?.persona?._id === selectedPersona._id && !roomState.hostSeat.muted) {
        activeSeatIdx = -1;
      } else if (roomState.intimacySeat?.persona?._id === selectedPersona._id && !roomState.intimacySeat.muted) {
        activeSeatIdx = 'intimacy';
      } else {
        const foundSeat = roomState.seats.find(s => s.persona?._id === selectedPersona._id && !s.muted);
        if (foundSeat) {
          activeSeatIdx = foundSeat.index;
        }
      }

      if (activeSeatIdx !== null) {
        console.log(`🎙️ [SwitchPersona] 触发平滑静音原活跃角色: ${selectedPersona.displayName}, 麦位: ${activeSeatIdx}`);
        socketService.emit('voice:seat:toggle-mute', {
          roomId,
          seatIndex: activeSeatIdx,
          muted: true
        });
        agoraService.setMute(true);
      }
    }
    
    // 如果该角色已经加入房间了，只需在前端切换活跃选择，不需要重复 join 
    setSelectedPersona(persona);
    setIsSwitchPersonaModalOpen(false);

    joinedPersonaIdsRef.current.add(persona._id);

    // 发送 join 确保服务器也记录该角色已进房
    socketService.emit('voice:join', {
      roomId,
      personaId: persona._id,
      userId: userInfo._id
    });
    
    // 增加全局视觉通知
    setShowSwitchNotification(persona.displayName || persona.name);
    setTimeout(() => {
      setShowSwitchNotification(null);
    }, 4000);
    
    toast.success(`已切换至 [${persona.displayName || persona.name}]`);
  };

  // 5. 点击麦位 (上座/下座)
  const handleSeatClick = (seatIndex: number, seat: Seat) => {
    if (!roomId || !userInfo || !selectedPersona) return;

    const myUserKey = userInfo._id.toString();

    // 情况 A：麦位已被锁定
    if (seat.isLocked) {
      toast.error('该麦位已被房主锁定');
      return;
    }

    // 情况 B：该麦位已被占用
    if (seat.persona) {
      const isMySeat = seat.userId === myUserKey;
      
      if (isMySeat) {
        // 如果占座者是当前用户自己，点击可以下座
        // 房主 (Seat 0) 限制不能下麦
        const isHost = room?.creatorId === myUserKey;
        if (isHost && seat.index === 0) {
          toast.error('房主无法下麦，请保持在麦位上');
          return;
        }

        socketService.emit('voice:seat:leave', { roomId, seatIndex });
        socketService.emit('voice:chat:send', {
          roomId,
          sender: '系统',
          content: `角色「${seat.persona?.displayName}」主动离开了麦位`,
          isSystem: true
        });
      } else {
        // 别人占领了
        const isCreator = room?.creatorId === myUserKey;
        const isAdmin = roomState?.admins?.includes(selectedPersona._id) || false;
        if (isCreator || isAdmin) {
          // 如果我是房主或房管，点击可以进行实时精细操作
          setIsHostManualOpen(true);
        } else {
          toast.success(`这是「${seat.persona.displayName}」的麦位`);
        }
      }
      return;
    }

    // 情况 C：麦位是空的，我们申请坐下 (上座)
    socketService.emit('voice:seat:sit', {
      roomId,
      seatIndex,
      personaId: selectedPersona._id,
      userId: userInfo._id
    });

    socketService.emit('voice:chat:send', {
      roomId,
      sender: '系统',
      content: `角色「${selectedPersona.displayName || selectedPersona.name}」申请入座 ${seatIndex + 1} 号麦...`,
      isSystem: true
    });
  };

  // 6. 开启/关闭麦克风 (只有在麦位上的人可以执行)
  const handleToggleMute = (seatIndex: number | string, currentMuted: boolean) => {
    if (!roomId || !userInfo) return;
    
    const targetMuted = !currentMuted;
    
    // 如果是1-8号麦位，校验房主禁言
    if (typeof seatIndex === 'number' && seatIndex >= 0) {
      const seat = roomState?.seats[seatIndex];
      if (!targetMuted && seat?.isMutedByHost) {
        toast.error('您已被管理员静音，请联系他们解禁');
        return;
      }
    }

    // 实例化客户端状态管理器，校验多麦克风激活冲突
    const micManager = new VoiceMicrophoneManager(userInfo._id, roomId);
    
    // 组合当前所有麦位(含房主座, 亲密座)进行冲突校验
    const allSeats: any[] = [...(roomState?.seats || [])];
    if (roomState?.hostSeat && roomState.hostSeat.persona) {
      allSeats.push({
        index: -1,
        persona: roomState.hostSeat.persona,
        muted: roomState.hostSeat.muted,
        isLocked: false,
        isMutedByHost: false,
        userId: roomState.hostSeat.userId
      });
    }
    if (roomState?.intimacySeat && roomState.intimacySeat.persona) {
      allSeats.push({
        index: 'intimacy',
        persona: roomState.intimacySeat.persona,
        muted: roomState.intimacySeat.muted,
        isLocked: false,
        isMutedByHost: false,
        userId: roomState.intimacySeat.userId
      });
    }

    micManager.enforceSingleMicrophone(allSeats, seatIndex, targetMuted);

    // 1. 同步给 Socket.IO 
    socketService.emit('voice:seat:toggle-mute', {
      roomId,
      seatIndex,
      muted: targetMuted
    });
    
    // 2. 控制 Agora 本地音轨状态
    agoraService.setMute(targetMuted);
    
    toast.success(targetMuted ? '🎙️ 麦克风已静音' : '🎙️ 麦克风已开启');
  };

  // 7. 发送本地文字信息
  const handleSendTextMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !selectedPersona || !roomId) return;
    
    socketService.emit('voice:chat:send', {
      roomId,
      sender: selectedPersona.displayName || selectedPersona.name,
      content: chatInput.trim()
    });

    setChatInput('');
  };

  // 8. 房主对手册里的麦位进行管理操作
  const handleHostControl = (seatIndex: number | string, action: 'lock' | 'mute' | 'kick', value?: boolean) => {
    if (!roomId || !userInfo) return;
    socketService.emit('voice:host:control', {
      roomId,
      seatIndex,
      action,
      value,
      userId: userInfo._id,
      personaId: selectedPersona?._id
    });
    toast.success('管理指令已下达');
  };

  // 9. 房主关闭房间
  const handleCloseRoom = () => {
    if (!roomId || !userInfo) return;
    if (window.confirm('确定要关闭此语音房吗？这会断开所有用户的连线。')) {
      socketService.emit('voice:host:close-room', { roomId, userId: userInfo._id });
    }
  };

  // 10. 亲密座位点击交互（申请上座/下座/抱下麦）
  const handleIntimacySeatClick = () => {
    if (!roomId || !userInfo || !selectedPersona || !roomState) return;

    const myUserKey = userInfo._id.toString();

    // 如果已被占用
    if (roomState.intimacySeat?.persona) {
      const isOccupant = roomState.intimacySeat.userId === myUserKey;
      const isCreator = room?.creatorId === myUserKey;
      const isAdmin = roomState.admins?.includes(selectedPersona._id) || false;

      if (isOccupant) {
        if (window.confirm('您确定要主动离开房主亲密座位吗？')) {
          socketService.emit('voice:seat:leave-intimacy', { roomId, userId: userInfo._id, personaId: selectedPersona._id });
          socketService.emit('voice:chat:send', {
            roomId,
            sender: '系统',
            content: `角色「${selectedPersona.displayName}」离开了亲密座位`,
            isSystem: true
          });
        }
      } else if (isCreator || isAdmin) {
        if (window.confirm(`确定要将「${roomState.intimacySeat.persona.displayName}」抱下亲密座位吗？`)) {
          socketService.emit('voice:seat:leave-intimacy', { roomId, userId: userInfo._id, personaId: selectedPersona._id });
          socketService.emit('voice:chat:send', {
            roomId,
            sender: '系统',
            content: `管理员将「${roomState.intimacySeat.persona.displayName}」抱下了亲密座位`,
            isSystem: true
          });
        }
      } else {
        toast.success(`该特座正由「${roomState.intimacySeat.persona.displayName}」陪同房主中 💖`);
      }
      return;
    }

    // 空闲时申请上座
    if (window.confirm('该特等麦位是房主的专属亲密座位（情侣座），将向房主/房管提交上麦申请，是否申请上座？')) {
      socketService.emit('voice:seat:apply-intimacy', {
        roomId,
        personaId: selectedPersona._id,
        userId: userInfo._id
      });
      socketService.emit('voice:chat:send', {
        roomId,
        sender: '系统',
        content: `角色「${selectedPersona.displayName || selectedPersona.name}」向房主提交了亲密座上麦申请...`,
        isSystem: true
      });
      toast.success('申请已提交，等待审核');
    }
  };

  if (loading || !room || !roomState) {
    return (
      <div className="min-h-screen text-white bg-black flex flex-col items-center justify-center gap-3">
        <RefreshCw className="w-8 h-8 text-violet-500 animate-spin" />
        <p className="text-zinc-400 text-sm">正在打通星波语音轨道...</p>
      </div>
    );
  }

  // 检查当前用户选中的活跃角色是否已经在麦位上 (支持房主大座)
  const myUserKey = userInfo?._id.toString();
  const isDynamicHostOnSeat = roomState.hostSeat?.persona && roomState.hostSeat.persona._id === selectedPersona?._id;
  const isIntimacyOnSeat = roomState.intimacySeat?.persona && roomState.intimacySeat.persona._id === selectedPersona?._id;
  
  const mySeat = roomState.seats.find(s => s.persona && s.persona._id === selectedPersona?._id) || 
                 (isDynamicHostOnSeat ? { 
                   index: -1, 
                   persona: roomState.hostSeat.persona, 
                   muted: roomState.hostSeat.muted, 
                   isLocked: false, 
                   isMutedByHost: false, 
                   userId: roomState.hostSeat.userId 
                 } : null) ||
                 (isIntimacyOnSeat ? {
                   index: 'intimacy',
                   persona: roomState.intimacySeat.persona,
                   muted: roomState.intimacySeat.muted,
                   isLocked: false,
                   isMutedByHost: false,
                   userId: roomState.intimacySeat.userId
                 } : null);

  const isCreator = room?.creatorId === myUserKey;
  const isAdmin = roomState?.admins?.includes(selectedPersona?._id || '') || false;
  const canManage = isCreator || isAdmin;

  const isCurrentPersonaApplyingForIntimacy = selectedPersona && 
    (roomState.intimacySeatApplicants || []).some(a => a.personaId === selectedPersona._id);

  return (
    <div className="min-h-screen text-white bg-zinc-950 flex flex-col relative overflow-hidden h-screen select-none">
      {/* 临时的“已切换至 [角色名]”全局通知 */}
      {showSwitchNotification && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 bg-gradient-to-r from-violet-600 to-fuchsia-600 px-6 py-2.5 rounded-full shadow-2xl border border-white/20 text-xs font-bold flex items-center gap-2 animate-bounce">
          <Sparkles className="w-4 h-4 text-yellow-300 animate-spin" />
          <span>已切换至「{showSwitchNotification}」, 原麦克风已安全互斥静音</span>
        </div>
      )}

      {/* 梦幻银河星河背景层 */}
      <div className="absolute inset-0 z-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-violet-950/45 via-zinc-950 to-black pointer-events-none" />
      <div className="absolute top-0 right-0 w-[400px] h-[400px] rounded-full bg-pink-500/10 blur-[100px] pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-[500px] h-[500px] rounded-full bg-violet-600/10 blur-[120px] pointer-events-none" />

      {/* 顶部导航与状态栏 */}
      <header className="relative z-10 backdrop-blur-md bg-black/20 border-b border-white/5 px-4 py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-violet-600 to-fuchsia-600 p-0.5 flex items-center justify-center">
            <div className="w-full h-full rounded-full bg-zinc-900 flex items-center justify-center text-xs font-bold text-violet-300">
              🎙️
            </div>
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold truncate max-w-[150px] sm:max-w-xs">{room.name}</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-zinc-400">语音房</span>
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-[10px] text-zinc-500">ID: {room._id.slice(-4)}</span>
              <span className="w-1 h-1 rounded-full bg-zinc-600" />
              <span className="text-[10px] text-violet-400 flex items-center gap-0.5">
                <Users className="w-2.5 h-2.5" />
                <span>{roomState.members.length} 人在房</span>
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* 房主/房管手册按钮 */}
          {canManage && (
            <button
              onClick={() => setIsHostManualOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 active:scale-95 text-xs text-violet-300 border border-violet-500/20 font-medium flex items-center gap-1 transition-all cursor-pointer"
            >
              <Crown className="w-3.5 h-3.5 text-yellow-500" />
              <span>{isCreator ? '房主管理' : '房管管理'}</span>
            </button>
          )}

          {/* 退出按钮 */}
          <button
            onClick={() => navigate('/voice-rooms')}
            className="p-2 rounded-xl hover:bg-white/5 active:bg-white/10 text-zinc-400 hover:text-white transition-colors flex items-center justify-center cursor-pointer"
          >
            <PhoneOff className="w-5 h-5 text-red-400" />
          </button>
        </div>
      </header>

      {/* 主体布局：上方座位表，下方听众与聊天框 */}
      <div className="flex-1 overflow-y-auto px-4 py-6 relative z-10 space-y-6 flex flex-col max-w-4xl mx-auto w-full">
        
        {/* 顶部控制面板组：左侧星波轨道，右侧麦克风受控角色 */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* 语音连接状态与详细日志 (可折叠) */}
          <div className="bg-zinc-900/40 backdrop-blur-md rounded-xl border border-white/5 p-3 space-y-2 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${
                    voiceStateName === '已连接' ? 'bg-emerald-500 animate-pulse' : 'bg-violet-500 animate-pulse'
                  }`} />
                  <span className="text-xs text-zinc-400 font-medium">星波语音轨道状态：</span>
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                    voiceStateName === '已连接' 
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                      : voiceStateName === '连接失败'
                        ? 'bg-red-500/10 text-red-400 border border-red-500/20'
                        : voiceStateName === '网络重连中...'
                          ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20 animate-pulse'
                          : 'bg-violet-500/10 text-violet-400 border border-violet-500/20'
                  }`}>
                    {voiceStateName}
                  </span>
                  {agoraUid && (
                    <span className="text-[10px] text-zinc-500 font-mono">UID: {agoraUid}</span>
                  )}
                </div>
                <button 
                  onClick={() => setIsLogOpen(!isLogOpen)}
                  className="text-[11px] text-zinc-500 hover:text-zinc-300 flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <span>{isLogOpen ? '收起详细日志 ▴' : '展开连接日志 ▾'}</span>
                </button>
              </div>
              
              {voiceConnectionError && (
                <p className="text-[11px] text-red-400/80 bg-red-950/20 px-2 py-1 rounded border border-red-900/30">
                  错误提示: {voiceConnectionError}
                </p>
              )}
            </div>

            {isLogOpen && (
              <div className="bg-black/40 rounded-lg p-2 max-h-[140px] overflow-y-auto font-mono text-[10px] text-zinc-400 space-y-1 scrollbar-thin scrollbar-thumb-zinc-800 mt-2">
                {voiceLogs.length === 0 ? (
                  <p className="text-zinc-600 italic">暂无轨道日志...</p>
                ) : (
                  voiceLogs.map((log, lIdx) => (
                    <div key={lIdx} className="leading-relaxed border-b border-white/[0.02] pb-0.5 last:border-0">{log}</div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* 麦克风受控角色状态面板 */}
          <div className="bg-zinc-900/40 backdrop-blur-md rounded-xl border border-white/5 p-3 flex flex-col justify-between space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-400 font-medium">当前麦克风受控角色：</span>
              {mySeat ? (
                <button
                  onClick={() => handleToggleMute(mySeat.index, mySeat.muted)}
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 cursor-pointer transition-all active:scale-95 border ${
                    mySeat.muted
                      ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-400 border-zinc-700/50'
                      : 'bg-green-500/20 hover:bg-green-500/30 text-green-400 border-green-500/30 shadow-lg shadow-green-500/5'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${mySeat.muted ? 'bg-zinc-500' : 'bg-green-400 animate-ping'}`} />
                  <span>{mySeat.muted ? '点击开麦 🎙️' : '点击静音 🔇'}</span>
                </button>
              ) : (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-500 border border-zinc-700/30">
                  旁听模式 (未上麦)
                </span>
              )}
            </div>

            <div 
              onClick={() => {
                setIsSwitchPersonaModalOpen(true);
                toast('🔮 已呼唤您的角色投影矩阵！', { icon: '✨', duration: 1500 });
              }}
              className="flex items-center justify-between p-2 rounded-lg bg-black/20 hover:bg-black/40 border border-white/5 transition-all cursor-pointer group active:scale-[0.98]"
            >
              <div className="flex items-center gap-2.5">
                <div className="relative">
                  {/* 如果开麦中，头像外圈有呼吸光晕 */}
                  {mySeat && !mySeat.muted && (
                    <div className="absolute -inset-1 rounded-full bg-green-500/30 blur-sm animate-pulse animate-duration-1000" />
                  )}
                  <div className="w-10 h-10 relative z-10 flex items-center justify-center">
                    <AvatarFrame
                      avatarUrl={(mySeat?.persona || selectedPersona)?.avatar || ''}
                      frameName={getFrameNameFromUrl((mySeat?.persona || selectedPersona)?.avatarFrame)}
                      size="sm"
                    />
                  </div>
                  {/* 角色的麦克风悬浮标 */}
                  <div className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center border text-[8px] z-20 ${
                    mySeat && !mySeat.muted 
                      ? 'bg-green-600 border-green-500 text-white animate-bounce' 
                      : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                  }`}>
                    {mySeat && !mySeat.muted ? <Mic className="w-2.5 h-2.5" /> : <MicOff className="w-2.5 h-2.5" />}
                  </div>
                </div>

                <div className="text-left">
                  <p className="text-xs font-bold text-zinc-200 flex items-center gap-1 group-hover:text-violet-400 transition-colors">
                    <span>{(mySeat?.persona || selectedPersona)?.displayName || (mySeat?.persona || selectedPersona)?.name}</span>
                    <span className="text-[9px] text-zinc-500 font-mono">#{(mySeat?.persona || selectedPersona)?.sameNameNumber}</span>
                  </p>
                  <p className="text-[10px] text-zinc-500">{(mySeat?.persona || selectedPersona)?.title || '🌱 初入万物'}</p>
                </div>
              </div>

              <div className="flex flex-col items-end gap-1">
                <span className="text-[9px] text-zinc-500 group-hover:text-zinc-400 transition-colors">点击切换角色 ⇄</span>
                <span className="text-[9px] bg-white/5 px-1.5 py-0.5 rounded text-zinc-400">
                  {mySeat ? `在麦：${mySeat.index === -1 ? '房主大座' : mySeat.index === 'intimacy' ? '亲密座位' : `${(mySeat.index as number) + 1}号麦`}` : '旁听席'}
                </span>
              </div>
            </div>
          </div>
        </div>
        
        {/* 1. 房主大座 / 亲密座位 */}
        <div className="flex items-center justify-center gap-8 md:gap-16">
          {/* 房主大座 */}
          <div className="flex flex-col items-center">
            <div className="relative group">
              {/* 炫彩发光底座圈 */}
              <div className={`absolute inset-0 rounded-full bg-gradient-to-tr from-violet-600 to-fuchsia-600 ${roomState.hostSeat?.persona && !roomState.hostSeat.muted ? 'animate-pulse blur-lg opacity-60' : 'blur-md opacity-30'} group-hover:opacity-50 transition-all duration-300`} />
              <div className={`relative w-20 h-20 rounded-full p-1 bg-gradient-to-tr ${roomState.hostSeat?.persona && !roomState.hostSeat.muted ? 'from-green-500 via-violet-600 to-fuchsia-600 ring-4 ring-green-500/30' : 'from-yellow-500 via-violet-600 to-fuchsia-600'} flex items-center justify-center`}>
                <AvatarFrame
                  avatarUrl={roomState.hostSeat?.persona?.avatar || room.creatorAvatar || ''}
                  frameName={getFrameNameFromUrl(roomState.hostSeat?.persona?.avatarFrame || room.creatorAvatarFrame)}
                  size="lg"
                />
                <div className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center shadow-md z-20">
                  <Crown className="w-3.5 h-3.5 text-yellow-500" />
                </div>

                {/* 房主自己的麦克风图标/静音状态 */}
                {roomState.hostSeat?.persona && (
                  <div 
                    onClick={(e) => {
                      e.stopPropagation();
                      if (room.creatorId === myUserKey) {
                        handleToggleMute(-1, roomState.hostSeat.muted);
                      }
                    }}
                    className={`absolute -bottom-1 -left-1 w-6 h-6 rounded-full flex items-center justify-center border shadow-md transition-all active:scale-95 cursor-pointer ${
                      room.creatorId === myUserKey ? 'hover:scale-110' : ''
                    } ${
                      roomState.hostSeat.muted 
                        ? 'bg-zinc-900 border-zinc-700 text-zinc-400' 
                        : 'bg-green-600 border-green-500 text-white'
                    }`}
                    title={room.creatorId === myUserKey ? (roomState.hostSeat.muted ? '点击开麦' : '点击关麦') : undefined}
                  >
                    {roomState.hostSeat.muted ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                  </div>
                )}
              </div>
            </div>
            <p className="text-xs text-zinc-400 mt-2 flex items-center gap-1">
              <span className="text-yellow-500">★</span>
              <span className="font-semibold text-zinc-300">
                房主：{roomState.hostSeat?.persona?.displayName || room.creatorName}
              </span>
            </p>
          </div>

          {/* 房主亲密座位 */}
          {roomState.intimacySeatEnabled && (
            <div className="flex flex-col items-center">
              <div 
                onClick={handleIntimacySeatClick}
                className="relative group cursor-pointer"
              >
                <div className={`absolute inset-0 rounded-full bg-gradient-to-tr from-pink-500 to-rose-500 ${roomState.intimacySeat?.persona && !roomState.intimacySeat.muted ? 'animate-pulse blur-lg opacity-60' : 'blur-md opacity-30'} group-hover:opacity-50 transition-all duration-300`} />
                <div className={`relative w-20 h-20 rounded-full p-1 bg-gradient-to-tr ${roomState.intimacySeat?.persona && !roomState.intimacySeat.muted ? 'from-green-400 via-pink-500 to-rose-500 ring-4 ring-green-500/30' : 'from-pink-500 to-rose-500'} flex items-center justify-center`}>
                  {roomState.intimacySeat?.persona ? (
                    <AvatarFrame
                      avatarUrl={roomState.intimacySeat.persona.avatar || ''}
                      frameName={getFrameNameFromUrl(roomState.intimacySeat.persona.avatarFrame)}
                      size="lg"
                    />
                  ) : isCurrentPersonaApplyingForIntimacy ? (
                    <div className="w-full h-full rounded-full bg-zinc-950 flex flex-col items-center justify-center text-pink-400 text-xs font-bold border border-pink-500/30 relative overflow-hidden">
                      <div className="absolute inset-0 bg-pink-500/10 animate-pulse" />
                      <Sparkles className="w-4 h-4 text-pink-400 animate-spin mb-1 z-10" />
                      <span className="animate-pulse text-[9px] font-bold tracking-tight text-pink-300 z-10">申请中...</span>
                    </div>
                  ) : (
                    <div className="w-full h-full rounded-full bg-zinc-900 flex flex-col items-center justify-center text-pink-400 text-xs font-bold border border-pink-500/20 hover:border-pink-500/40 hover:bg-zinc-800 transition-all duration-300">
                      <span className="text-xl animate-bounce">💖</span>
                      <span>申请上座</span>
                    </div>
                  )}
                  <div className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center shadow-md">
                    <span className="text-xs">👩‍❤️‍👨</span>
                  </div>

                  {/* 麦克风图标 */}
                  {roomState.intimacySeat?.persona && (
                    <div 
                      onClick={(e) => {
                        e.stopPropagation();
                        const isOccupant = roomState.intimacySeat?.userId === userInfo?._id.toString();
                        if (isOccupant) {
                          handleToggleMute('intimacy', roomState.intimacySeat.muted);
                        } else {
                          toast.error('只有亲密座位上的角色可以控制自己的麦克风');
                        }
                      }}
                      className={`absolute -bottom-1 -left-1 w-6 h-6 rounded-full flex items-center justify-center border shadow-md transition-all active:scale-95 cursor-pointer hover:scale-110 ${
                        roomState.intimacySeat.muted 
                          ? 'bg-zinc-900 border-zinc-700 text-zinc-400' 
                          : 'bg-green-600 border-green-500 text-white'
                      }`}
                    >
                      {roomState.intimacySeat.muted ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                    </div>
                  )}
                </div>
              </div>
              <p className="text-xs text-zinc-400 mt-2 flex items-center gap-1">
                <span className="text-pink-500">♥</span>
                <span className="font-semibold text-pink-300">
                  {roomState.intimacySeat?.persona ? `亲密密友：${roomState.intimacySeat.persona.displayName}` : '房主亲密座位'}
                </span>
              </p>
            </div>
          )}
        </div>

        {/* 2. 8个多麦座位网格 (Bento 格式) */}
        <div className="space-y-3">
          <h3 className="text-xs text-zinc-500 uppercase tracking-widest font-semibold flex items-center gap-1.5 px-1">
            <Grid className="w-3.5 h-3.5" />
            <span>声波麦位 (1-8号麦)</span>
          </h3>
          
          <div className="grid grid-cols-4 gap-3">
            {roomState.seats.map((seat, idx) => {
              const isOccupied = !!seat.persona;
              const isMe = isOccupied && seat.userId === myUserKey;
              
              return (
                <div 
                  key={idx}
                  onClick={() => handleSeatClick(idx, seat)}
                  className={`relative flex flex-col items-center justify-center p-3 rounded-xl border transition-all duration-300 ${
                    isMe 
                      ? 'bg-violet-600/10 border-violet-500/40 shadow-lg shadow-violet-500/5' 
                      : isOccupied
                        ? 'bg-white/[0.02] border-white/5 hover:border-white/10'
                        : seat.isLocked
                          ? 'bg-zinc-950/50 border-zinc-900 opacity-60'
                          : 'bg-black/20 border-dashed border-white/10 hover:border-white/20 hover:bg-black/30 cursor-pointer'
                  }`}
                >
                  <div className="relative">
                    {/* 头像圈 */}
                    <div className={`w-12 h-12 rounded-full flex items-center justify-center transition-all ${
                      isMe 
                        ? 'p-0.5 bg-gradient-to-tr from-violet-500 to-fuchsia-500' 
                        : isOccupied
                          ? 'p-0.5 bg-white/10'
                          : 'bg-zinc-900 border border-zinc-800 text-zinc-600'
                    }`}>
                      {isOccupied ? (
                        <AvatarFrame
                          avatarUrl={seat.persona?.avatar || ''}
                          frameName={getFrameNameFromUrl(seat.persona?.avatarFrame)}
                          size="md"
                        />
                      ) : seat.isLocked ? (
                        <Lock className="w-4 h-4 text-zinc-600" />
                      ) : (
                        <div className="w-full h-full rounded-full bg-zinc-900/40 flex items-center justify-center text-zinc-500">
                          🛋️
                        </div>
                      )}
                    </div>

                    {/* 下麦/开麦/锁麦 各种 Badge 徽章叠加 */}
                    {isOccupied && (
                      <div className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full flex items-center justify-center border shadow-md ${
                        seat.muted 
                          ? 'bg-zinc-900 border-zinc-700 text-zinc-400' 
                          : 'bg-green-600 border-green-500 text-white animate-pulse'
                      }`}>
                        {seat.muted ? <MicOff className="w-2.5 h-2.5" /> : <Mic className="w-2.5 h-2.5" />}
                      </div>
                    )}
                  </div>

                  {/* 名字和麦号 */}
                  <div className="mt-2 text-center w-full">
                    <p className="text-[10px] text-zinc-500 font-semibold">{idx + 1}号麦位</p>
                    <p className={`text-[11px] font-medium truncate mt-0.5 max-w-[80px] ${isMe ? 'text-violet-300 font-bold' : isOccupied ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {isOccupied ? seat.persona?.displayName : seat.isLocked ? '已锁麦' : '点击上麦'}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 3. 在线听众/Audience */}
        <div className="space-y-3">
          <h3 className="text-xs text-zinc-500 uppercase tracking-widest font-semibold flex items-center gap-1.5 px-1">
            <Users className="w-3.5 h-3.5" />
            <span>听众席 ({roomState.members.length} 人)</span>
          </h3>

          <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
            {roomState.members.map((member, i) => {
              const isMemberCreator = member.userId === room.creatorId;
              const isMemberAdmin = roomState.admins?.includes(member._id);
              return (
                <div 
                  key={i}
                  className="flex flex-col items-center shrink-0 relative group"
                >
                  <div className="w-9 h-9 rounded-full relative flex items-center justify-center">
                    <AvatarFrame
                      avatarUrl={member.avatar || ''}
                      frameName={getFrameNameFromUrl(member.avatarFrame)}
                      size="sm"
                    />
                    {isMemberCreator ? (
                      <div className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-yellow-500 rounded-full border border-zinc-950 flex items-center justify-center text-[8px] text-zinc-950 font-bold" title="房主">
                        ★
                      </div>
                    ) : isMemberAdmin ? (
                      <div className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-amber-500 rounded-full border border-zinc-950 flex items-center justify-center text-[8px] text-zinc-950 font-bold" title="房管">
                        管
                      </div>
                    ) : member.userId === myUserKey ? (
                      <div className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-violet-500 rounded-full border border-zinc-950 flex items-center justify-center text-[8px] text-white">
                        我
                      </div>
                    ) : null}
                  </div>
                  <span className="text-[9px] text-zinc-400 mt-1 truncate max-w-[45px] text-center">
                    {member.displayName}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* 4. 房间实况 / 聊天记录 */}
        <div className="flex-1 min-h-[140px] rounded-2xl bg-black/30 border border-white/5 flex flex-col overflow-hidden">
          {/* 实况顶栏 */}
          <div className="px-4 py-2 border-b border-white/5 bg-white/[0.01] flex items-center justify-between">
            <span className="text-[10px] text-zinc-500 font-bold flex items-center gap-1">
              <Compass className="w-3.5 h-3.5" />
              <span>声波实况日志</span>
            </span>
            <span className="text-[8px] text-zinc-600">实时滚动</span>
          </div>

          {/* 消息滚动区 */}
          <div className="flex-1 overflow-y-auto p-4 space-y-2 text-xs">
            {chatMessages.map((msg, idx) => (
              <div key={idx} className="leading-relaxed">
                {msg.isSystem ? (
                  <span className="text-violet-400 italic">📢 {msg.content}</span>
                ) : (
                  <>
                    <span className="text-fuchsia-400 font-semibold">{msg.sender}：</span>
                    <span className="text-zinc-300">{msg.content}</span>
                  </>
                )}
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          {/* 简易文字输入 */}
          <form onSubmit={handleSendTextMessage} className="p-2 border-t border-white/5 bg-black/25 flex gap-2">
            <input 
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="打字跟麦上角色交流聊天..."
              className="flex-1 bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-xs outline-none focus:border-violet-500/50 transition-all text-white"
            />
            <button 
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 font-medium text-xs cursor-pointer"
            >
              发送
            </button>
          </form>
        </div>
      </div>

      {/* 底部控制栏 */}
      <footer className="relative z-10 backdrop-blur-md bg-black/40 border-t border-white/5 px-4 py-4 shrink-0 flex items-center justify-between">
        {/* 进房角色切换按钮 */}
        <div 
          onClick={() => setIsSwitchPersonaModalOpen(true)}
          className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs transition-colors cursor-pointer active:scale-95"
        >
          <div className="w-7 h-7 flex items-center justify-center">
            <AvatarFrame
              avatarUrl={selectedPersona?.avatar || ''}
              frameName={getFrameNameFromUrl(selectedPersona?.avatarFrame || selectedPersona?.equipped?.avatarFrame)}
              size="sm"
            />
          </div>
          <div className="text-left">
            <p className="text-[9px] text-zinc-500">当前角色</p>
            <p className="text-xs font-bold text-zinc-300 flex items-center gap-0.5">
              <span>{selectedPersona?.displayName || selectedPersona?.name}</span>
              <span className="text-[10px] text-zinc-500">#{selectedPersona?.sameNameNumber}</span>
            </p>
          </div>
        </div>

        {/* 中间操作：麦克风控制 + 下麦 */}
        <div className="flex items-center gap-3">
          {mySeat ? (
            <>
              {/* 开麦 / 关麦 */}
              <button
                onClick={() => handleToggleMute(mySeat.index, mySeat.muted)}
                className={`w-12 h-12 rounded-full flex items-center justify-center shadow-lg transition-all active:scale-95 cursor-pointer ${
                  mySeat.muted 
                    ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-400' 
                    : 'bg-green-600 hover:bg-green-500 text-white ring-4 ring-green-500/20'
                }`}
                title={mySeat.muted ? '开麦' : '静音'}
              >
                {mySeat.muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              {/* 下麦按钮 */}
              {!(room?.creatorId === myUserKey && mySeat.index === 0) && (
                <button
                  onClick={() => socketService.emit('voice:seat:leave', { roomId, seatIndex: mySeat.index })}
                  className="px-4 py-2 bg-red-600/25 hover:bg-red-600/35 border border-red-500/20 text-red-200 text-xs font-bold rounded-xl active:scale-95 transition-all cursor-pointer"
                >
                  下麦
                </button>
              )}
            </>
          ) : (
            <div className="text-xs text-zinc-500 font-medium">
              点击空闲坐麦即可上台开麦说话
            </div>
          )}
        </div>

        {/* 快捷操作：送礼 / 拍拍 */}
        <div className="flex items-center gap-2">
          <button 
            onClick={() => toast.success('🎁 赠送全麦角色鲜花！声波热度 +10')}
            className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 active:scale-95 border border-white/5 transition-all flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
            title="送礼"
          >
            <Gift className="w-4 h-4 text-violet-400" />
          </button>
        </div>
      </footer>

      {/* 弹窗 A: 切换/加入多重角色 (难度设计：加入多角色但上座限一) */}
      {isSwitchPersonaModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-white/10 overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-white/5 flex items-center justify-between bg-black/20">
              <h2 className="text-sm font-bold text-zinc-200 flex items-center gap-1">
                <Sparkles className="w-4 h-4 text-violet-400" />
                <span>投射多重角色进入房间</span>
              </h2>
              <button 
                onClick={() => setIsSwitchPersonaModalOpen(false)}
                className="text-zinc-500 hover:text-white transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-4 max-h-[300px] overflow-y-auto space-y-2">
              <p className="text-[10px] text-zinc-500 leading-normal pb-2">
                * 您可以投射多个自己拥有的角色一起进入语音房间的旁听席。
                但为了公平，同时只能有<b>一个角色</b>申请到麦位上发言。
              </p>

              {allMyPersonas.map((persona) => {
                const isCurrentJoined = selectedPersona?._id === persona._id;
                return (
                  <div
                    key={persona._id}
                    onClick={() => handleSwitchPersona(persona)}
                    className={`flex items-center justify-between p-3 rounded-xl border transition-all cursor-pointer ${
                      isCurrentJoined 
                        ? 'border-violet-500 bg-violet-600/10' 
                        : 'border-white/5 bg-white/[0.01] hover:border-white/10 hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 flex items-center justify-center">
                        <AvatarFrame
                          avatarUrl={persona.avatar || ''}
                          frameName={getFrameNameFromUrl(persona.avatarFrame || persona.equipped?.avatarFrame)}
                          size="sm"
                        />
                      </div>
                      <div className="text-left">
                        <p className="text-xs font-bold text-zinc-200">
                          {persona.displayName || persona.name}
                        </p>
                        <p className="text-[10px] text-zinc-500">{persona.title || '🌱 初入万物'}</p>
                      </div>
                    </div>
                    {isCurrentJoined && (
                      <span className="text-[10px] text-violet-400 font-bold bg-violet-500/10 px-2 py-0.5 rounded-full border border-violet-500/20">
                        当前活跃
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="p-4 bg-black/10 border-t border-white/5 flex justify-end">
              <button
                onClick={() => setIsSwitchPersonaModalOpen(false)}
                className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold rounded-lg cursor-pointer"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 弹窗 B: 房主/房管手册 / 麦位实时管理控制面板 */}
      {isHostManualOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md rounded-2xl bg-zinc-900 border border-white/10 overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-white/5 flex items-center justify-between bg-black/20">
              <h2 className="text-sm font-bold text-zinc-200 flex items-center gap-1">
                <Crown className="w-4 h-4 text-yellow-500" />
                <span>{isCreator ? '房主控制手册' : '房管管理手册'}</span>
              </h2>
              <button 
                onClick={() => setIsHostManualOpen(false)}
                className="text-zinc-500 hover:text-white transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[450px] overflow-y-auto scrollbar-thin">
              {/* 仅房主可见：开启/关闭 亲密特等座 */}
              {isCreator && (
                <div className="p-3.5 bg-pink-950/20 rounded-xl border border-pink-500/10 flex items-center justify-between text-xs">
                  <div className="space-y-0.5">
                    <p className="font-bold text-pink-300 flex items-center gap-1">
                      <span>👩‍❤️‍👨 房主亲密座位（情侣专属）</span>
                    </p>
                    <p className="text-[10px] text-zinc-500">开启后，在房主座位旁会增加一个圆形的密友席位</p>
                  </div>
                  <button
                    onClick={() => {
                      socketService.emit('voice:toggle-intimacy-seat', {
                        roomId,
                        enabled: !roomState.intimacySeatEnabled
                      });
                      toast.success(!roomState.intimacySeatEnabled ? '💖 已开启情侣专属座位' : '💔 已关闭专属座位');
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all active:scale-95 cursor-pointer ${
                      roomState.intimacySeatEnabled 
                        ? 'bg-pink-600 hover:bg-pink-500 text-white' 
                        : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {roomState.intimacySeatEnabled ? '已开启' : '去开启'}
                  </button>
                </div>
              )}

              {/* 亲密座位实时管理 (仅在启用时可见) */}
              {roomState.intimacySeatEnabled && (
                <div className="p-4 bg-gradient-to-r from-pink-950/20 to-rose-950/20 rounded-2xl border border-pink-500/10 space-y-4 shadow-xl">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-pink-300 flex items-center gap-1.5">
                      <span>👩‍❤️‍👨 亲密座位实时状态</span>
                    </p>
                    {roomState.intimacySeat?.persona ? (
                      <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${
                        roomState.intimacySeat.muted 
                          ? 'bg-zinc-850 text-zinc-400 border-zinc-700/50' 
                          : 'bg-green-500/10 text-green-400 border-green-500/20 animate-pulse'
                      }`}>
                        {roomState.intimacySeat.muted ? '🔇 麦克风已关' : '🎙️ 麦克风已开'}
                      </span>
                    ) : (
                      <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-500 border border-zinc-700/30">
                        空闲中
                      </span>
                    )}
                  </div>

                  {/* 美观的圆形交互 UI */}
                  <div className="flex justify-center py-2">
                    <div 
                      onClick={() => {
                        if (!roomState.intimacySeat?.persona) return;
                        if (window.confirm(`确定要将「${roomState.intimacySeat.persona.displayName}」抱下亲密座位吗？`)) {
                          socketService.emit('voice:seat:leave-intimacy', { 
                            roomId, 
                            userId: userInfo?._id, 
                            personaId: selectedPersona?._id 
                          });
                          socketService.emit('voice:chat:send', {
                            roomId,
                            sender: '系统',
                            content: `管理员将「${roomState.intimacySeat.persona.displayName}」抱下了亲密座位`,
                            isSystem: true
                          });
                          toast.success(`已将「${roomState.intimacySeat.persona.displayName}」抱下麦`);
                        }
                      }}
                      className="group relative cursor-pointer flex flex-col items-center"
                    >
                      {/* 外层炫彩发光底座圈 - 半透明、hover 缩放及高亮 */}
                      <div className={`absolute -inset-1 rounded-full bg-gradient-to-tr from-pink-500 to-rose-500 opacity-20 blur-md transition-all duration-300 group-hover:opacity-40 group-hover:scale-110 ${roomState.intimacySeat?.persona && !roomState.intimacySeat.muted ? 'animate-pulse' : ''}`} />
                      
                      <div className="relative w-16 h-16 rounded-full p-0.5 bg-gradient-to-tr from-pink-500/30 to-rose-500/30 border border-white/10 group-hover:border-pink-400/50 shadow-lg shadow-pink-500/5 transition-all duration-300 flex items-center justify-center">
                        {roomState.intimacySeat?.persona ? (
                          <AvatarFrame
                            avatarUrl={roomState.intimacySeat.persona.avatar || ''}
                            frameName={getFrameNameFromUrl(roomState.intimacySeat.persona.avatarFrame)}
                            size="md"
                          />
                        ) : (
                          <div className="w-full h-full rounded-full bg-zinc-950 flex flex-col items-center justify-center text-pink-400/40 group-hover:text-pink-400/80 transition-colors">
                            <span className="text-xl animate-bounce">💖</span>
                            <span className="text-[9px] font-bold">席位空闲</span>
                          </div>
                        )}
                        
                        {/* 亲密标识 */}
                        {roomState.intimacySeat?.persona && (
                          <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-zinc-900 border border-pink-500/30 flex items-center justify-center text-[10px] shadow-lg">
                            👩‍❤️‍👨
                          </div>
                        )}
                      </div>

                      {roomState.intimacySeat?.persona && (
                        <div className="mt-2 text-center">
                          <p className="text-xs font-bold text-zinc-200 group-hover:text-pink-300 transition-colors">
                            {roomState.intimacySeat.persona.displayName}
                          </p>
                          <p className="text-[9px] text-rose-400/70 group-hover:text-rose-400 transition-colors font-medium">
                            点击可强行抱下麦 ⬇️
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 亲密座位申请人列表 (房主与房管均可审批) */}
                  <div className="space-y-2 pt-2 border-t border-white/5">
                    <p className="text-xs text-zinc-400 font-bold flex items-center gap-1">
                      <span className="text-pink-500 animate-pulse">💌</span>
                      <span>亲密上麦申请 ({(roomState.intimacySeatApplicants || []).length})</span>
                    </p>
                    {(roomState.intimacySeatApplicants || []).length === 0 ? (
                      <p className="text-[10px] text-zinc-600 italic px-1 py-1">当前没有角色提交上座申请...</p>
                    ) : (
                      <div className="space-y-2 max-h-[160px] overflow-y-auto scrollbar-thin">
                        {(roomState.intimacySeatApplicants || []).map((applicant) => {
                          const applicantPersona = applicant.persona;
                          if (!applicantPersona) return null;
                          return (
                            <div key={applicant.personaId} className="flex items-center justify-between p-2 rounded-xl bg-black/30 border border-white/5 hover:border-pink-500/10 transition-all duration-300 text-xs">
                              <div className="flex items-center gap-2">
                                <div className="w-8 h-8 flex items-center justify-center">
                                  <AvatarFrame
                                    avatarUrl={applicantPersona.avatar || ''}
                                    frameName={getFrameNameFromUrl(applicantPersona.avatarFrame || (applicantPersona as any).equipped?.avatarFrame)}
                                    size="sm"
                                  />
                                </div>
                                <div>
                                  <span className="font-bold text-zinc-200">{applicantPersona.displayName}</span>
                                  <span className="text-[9px] text-zinc-500 font-mono"> #{applicantPersona.sameNameNumber}</span>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  onClick={() => {
                                    socketService.emit('voice:seat:approve-intimacy', {
                                      roomId,
                                      applicantPersonaId: applicant.personaId,
                                      approved: true,
                                      userId: userInfo?._id,
                                      personaId: selectedPersona?._id
                                    });
                                    toast.success(`已同意「${applicantPersona.displayName}」登上亲密座 🎉`);
                                  }}
                                  className="px-2.5 py-1 bg-gradient-to-r from-green-600 to-emerald-600 text-white font-bold text-[10px] rounded-lg shadow-lg hover:from-green-500 hover:to-emerald-500 hover:scale-105 active:scale-95 transition-all cursor-pointer border border-green-500/20"
                                >
                                  同意上座
                                </button>
                                <button
                                  onClick={() => {
                                    socketService.emit('voice:seat:approve-intimacy', {
                                      roomId,
                                      applicantPersonaId: applicant.personaId,
                                      approved: false,
                                      userId: userInfo?._id,
                                      personaId: selectedPersona?._id
                                    });
                                    toast.error(`已驳回「${applicantPersona.displayName}」的申请`);
                                  }}
                                  className="px-2.5 py-1 bg-zinc-800 hover:bg-zinc-750 text-zinc-400 hover:text-white font-bold text-[10px] rounded-lg hover:scale-105 active:scale-95 transition-all cursor-pointer border border-white/5"
                                >
                                  驳回
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 仅房主可见：指定房管列表 (最多5个) */}
              {isCreator && (
                <div className="space-y-2 pt-2 border-t border-white/5">
                  <p className="text-xs text-zinc-500 font-bold">👥 房间管理员设置 (房管限5个)：</p>
                  <div className="space-y-1 max-h-[140px] overflow-y-auto scrollbar-thin">
                    {roomState.members
                      .filter(m => m.userId !== room.creatorId) // 过滤掉房主本人
                      .map((member) => {
                        const isManager = roomState.admins?.includes(member._id) || false;
                        return (
                          <div key={member._id} className="flex items-center justify-between p-2 rounded-lg bg-black/20 border border-white/5 text-xs">
                            <div className="flex items-center gap-2">
                              <div className="w-6 h-6 flex items-center justify-center">
                                <AvatarFrame
                                  avatarUrl={member.avatar || ''}
                                  frameName={getFrameNameFromUrl(member.avatarFrame)}
                                  size="sm"
                                />
                              </div>
                              <span className="font-medium text-zinc-300">{member.displayName}</span>
                            </div>
                            <button
                              onClick={() => {
                                socketService.emit('voice:admin:toggle', {
                                  roomId,
                                  personaId: member._id,
                                  add: !isManager
                                });
                                toast.success(isManager ? `已取消「${member.displayName}」的房管权限` : `已成功授权「${member.displayName}」为房管`);
                              }}
                              className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                                isManager 
                                  ? 'bg-amber-600/20 text-amber-300 border border-amber-500/30' 
                                  : 'bg-zinc-800 text-zinc-400 hover:text-white'
                              }`}
                            >
                              {isManager ? '撤销房管' : '设为房管'}
                            </button>
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* 锁麦所有人 / 解锁所有人 */}
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/5">
                <button
                  onClick={() => {
                    roomState.seats.forEach((_, idx) => handleHostControl(idx, 'lock', true));
                    toast.success('已锁闭所有标准麦位');
                  }}
                  className="p-2.5 bg-zinc-800 hover:bg-zinc-700 border border-white/5 text-xs text-zinc-300 rounded-xl transition-all cursor-pointer font-semibold"
                >
                  🔒 一键全锁麦位
                </button>
                <button
                  onClick={() => {
                    roomState.seats.forEach((_, idx) => handleHostControl(idx, 'lock', false));
                    toast.success('已解除全标准麦位锁定');
                  }}
                  className="p-2.5 bg-zinc-800 hover:bg-zinc-700 border border-white/5 text-xs text-zinc-300 rounded-xl transition-all cursor-pointer font-semibold"
                >
                  🔓 一键全开麦位
                </button>
              </div>

              {/* 按麦位精细控制 */}
              <div className="space-y-3 pt-2 border-t border-white/5">
                <p className="text-xs text-zinc-500 font-bold">按麦位精细控制：</p>
                {roomState.seats.map((seat, idx) => (
                  <div 
                    key={idx}
                    className="flex items-center justify-between p-3 rounded-xl bg-black/25 border border-white/5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-zinc-800 flex items-center justify-center text-[10px] text-zinc-400 font-bold">
                        {idx + 1}
                      </span>
                      <span className="font-medium">
                        {seat.persona ? `${seat.persona.displayName} (#${seat.persona.sameNameNumber})` : '空闲 / 未上麦'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleHostControl(idx, 'lock', !seat.isLocked)}
                        className={`px-2 py-1 rounded text-[10px] cursor-pointer font-medium transition-colors ${
                          seat.isLocked ? 'bg-red-500/20 text-red-300 border border-red-500/30' : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {seat.isLocked ? '已锁麦' : '锁定'}
                      </button>

                      {seat.persona && (
                        <>
                          <button
                            onClick={() => handleHostControl(idx, 'mute', !seat.isMutedByHost)}
                            className={`px-2 py-1 rounded text-[10px] cursor-pointer font-medium transition-colors ${
                              seat.isMutedByHost ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30' : 'bg-zinc-800 text-zinc-400'
                            }`}
                          >
                            {seat.isMutedByHost ? '已禁言' : '禁言'}
                          </button>

                          <button
                            onClick={() => handleHostControl(idx, 'kick')}
                            className="px-2 py-1 rounded text-[10px] cursor-pointer font-medium bg-zinc-800 hover:bg-red-600/20 hover:text-red-300 hover:border hover:border-red-500/20 text-zinc-400 transition-colors"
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

            <div className="p-4 bg-black/20 border-t border-white/5 flex items-center justify-between">
              {isCreator ? (
                <button
                  onClick={handleCloseRoom}
                  className="px-3.5 py-2 bg-red-600/20 hover:bg-red-600/30 border border-red-500/20 text-red-200 text-xs font-bold rounded-lg transition-colors cursor-pointer"
                >
                  ⚠️ 彻底关闭房间
                </button>
              ) : (
                <div className="text-[10px] text-zinc-500 italic">房管不具备解散房间权限</div>
              )}
              <button
                onClick={() => setIsHostManualOpen(false)}
                className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold rounded-lg cursor-pointer"
              >
                退出控制
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VoiceRoomDetail;
