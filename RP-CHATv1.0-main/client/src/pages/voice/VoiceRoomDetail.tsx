import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAppData } from '../../contexts/AppDataContext';
import { voiceApi, type VoiceRoom, type Persona } from '../../services/api';
import { agoraService } from '../../services/agoraService';
import { socketService } from '../../services/socket';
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
  index: number;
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
}

export const VoiceRoomDetail: React.FC = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const { currentPersona, userInfo, personas: allMyPersonas } = useAppData();
  
  const [room, setRoom] = useState<VoiceRoom | null>(null);
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [agoraAppId, setAgoraAppId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  
  // 选中的进房角色
  const [selectedPersona, setSelectedPersona] = useState<Persona | null>(currentPersona);
  
  // 保持 selectedPersona 与异步加载的 currentPersona 同步
  useEffect(() => {
    if (currentPersona && !selectedPersona) {
      setSelectedPersona(currentPersona);
    }
  }, [currentPersona, selectedPersona]);
  const [isSwitchPersonaModalOpen, setIsSwitchPersonaModalOpen] = useState(false);
  const [isHostManualOpen, setIsHostManualOpen] = useState(false);
  
  // 文字聊天与系统日志
  const [chatMessages, setChatMessages] = useState<Array<{ sender: string; content: string; isSystem?: boolean }>>([]);
  const [chatInput, setChatInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const activePersonaRef = useRef<Persona | null>(null);
  useEffect(() => {
    activePersonaRef.current = selectedPersona;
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

  // 3. 核心：Socket.IO 实级状态接收 与 Agora 加载/更新逻辑
  useEffect(() => {
    if (!roomId || !userInfo || !selectedPersona) return;

    // A. 注册 Socket 监听
    const handleVoiceState = (state: RoomState) => {
      console.log('📡 [VoiceRoom] 收到语音房状态更新:', state);
      setRoomState(state);
      
      // 检查我们自己的上麦状态，并对 Agora 做出响应
      const myUserKey = userInfo._id.toString();
      const mySeat = state.seats.find(s => s.persona && s.userId === myUserKey);
      
      if (mySeat) {
        // 如果我们在麦上
        console.log(`🎙️ [VoiceRoom] 检测到当前用户在麦位 ${mySeat.index} 上`);
        
        // 执行开麦
        agoraService.publishMicrophone().then(success => {
          if (success) {
            // 根据服务器状态执行静音控制
            agoraService.setMute(mySeat.muted);
          }
        });
      } else {
        // 如果我们不在麦上，确保麦克风已彻底释放
        agoraService.unpublishMicrophone();
      }
    };

    const handleVoiceError = (err: { message: string }) => {
      toast.error(err.message || '操作失败');
    };

    const handleRoomClosed = () => {
      toast('🔒 房主关闭了房间，正在退出...', { icon: '🚪' });
      navigate('/voice-rooms');
    };

    socketService.on('voice:state', handleVoiceState);
    socketService.on('voice:error', handleVoiceError);
    socketService.on('voice:room-closed', handleRoomClosed);

    // B. 初始化 Agora 并加入频道（观众身份）
    const joinVoice = async () => {
      let currentAppId = agoraAppId;
      let appToken = null;
      
      // 1. 生成唯一的、不冲突的整型 UID，融合当前用户 ID 与随机偏移，防范多标签页、重连 UID_CONFLICT 报错
      const userHash = stringToUint32(userInfo?._id || '') % 500000;
      const randOffset = Math.floor(Math.random() * 500000);
      const numericUid = (userHash + randOffset + 1) >>> 0;
      const agoraUidStr = numericUid.toString();
      
      try {
        // 获取包含动态 Token 的语音配置
        const config = await voiceApi.getConfig(roomId, agoraUidStr);
        appToken = config.token;
        currentAppId = agoraAppId || config.appId;
        
        if (!currentAppId) {
          console.warn('[VoiceRoom] 未能获取有效的 Agora AppID，跳过语音连接，进入文字交互模式');
          return;
        }

        // 3. 初始化 Agora
        await agoraService.init(currentAppId);
        
        // 4. 作为观众加入频道 (传入整型 UID，避免 Agora String UID 警告)
        const joined = await agoraService.joinChannel(currentAppId, roomId, appToken, numericUid);
        if (!joined) {
          console.warn('[VoiceRoom] Agora 语音频道加入失败，降级为文字模式');
          toast('🔊 语音连接失败，已自动切换到【文字互动模式】。若需要语音，请检查后台 Agora 证书配置。', { icon: '⚠️', duration: 6000 });
        }
      } catch (err) {
        console.error('[VoiceRoom] 初始化 Agora 失败:', err);
        toast('🔊 语音服务初始化失败，已自动切换到【文字互动模式】。若需要语音，请检查后台 Agora 证书配置。', { icon: '⚠️', duration: 6000 });
      }

      // 无论 Agora 成功与否，必须进行 Socket.IO 连接，保证用户能进房进行文字交互与查看麦位状态
      try {
        socketService.emit('voice:join', {
          roomId,
          personaId: selectedPersona._id,
          userId: userInfo._id
        });
        
        // 请求最新状态
        socketService.emit('voice:get-state', { roomId });
        
        setChatMessages(prev => [...prev, {
          sender: '系统',
          content: `角色「${selectedPersona.displayName || selectedPersona.name}」已加入语音房`,
          isSystem: true
        }]);
      } catch (socketErr) {
        console.error('[VoiceRoom] Socket 进房指令发送失败:', socketErr);
        toast.error('连接服务器失败，请稍后重试');
      }
    };

    joinVoice();

    // C. 卸载清理（完全释放资源，彻底关闭麦克风，防止幽灵麦）
    return () => {
      console.log('🧹 [VoiceRoom] 离开房间，开始资源大扫除...');
      
      const currentPers = activePersonaRef.current;
      if (currentPers) {
        socketService.emit('voice:leave', {
          roomId,
          personaId: currentPers._id
        });
      }
      
      socketService.off('voice:state', handleVoiceState);
      socketService.off('voice:error', handleVoiceError);
      socketService.off('voice:room-closed', handleRoomClosed);
      
      // 完全离开 Agora 语音道，关闭硬件指示器
      agoraService.leaveChannel();
    };
  }, [roomId, agoraAppId, userInfo, selectedPersona, navigate]);

  // 4. 选择不同的角色进房
  const handleSwitchPersona = (persona: Persona) => {
    if (!roomId || !userInfo) return;
    
    // 如果该角色已经加入房间了，只需在前端切换活跃选择，不需要重复 join 
    setSelectedPersona(persona);
    setIsSwitchPersonaModalOpen(false);

    // 发送 join 确保服务器也记录该角色已进房
    socketService.emit('voice:join', {
      roomId,
      personaId: persona._id,
      userId: userInfo._id
    });
    
    setChatMessages(prev => [...prev, {
      sender: '系统',
      content: `角色「${persona.displayName || persona.name}」已进房，可在下方随时切换您的坐麦人选`,
      isSystem: true
    }]);
    
    toast.success(`已加入并切换到角色: ${persona.displayName || persona.name}`);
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
        socketService.emit('voice:seat:leave', { roomId, seatIndex });
        setChatMessages(prev => [...prev, {
          sender: '系统',
          content: `角色「${seat.persona?.displayName}」主动离开了麦位`,
          isSystem: true
        }]);
      } else {
        // 别人占领了
        if (room?.creatorId === myUserKey) {
          // 如果我是房主，点击可以抱别人下座
          setIsHostManualOpen(true);
        } else {
          toast.success(`这是「${seat.persona.displayName}」的麦位`);
        }
      }
      return;
    }

    // 情况 C：麦位是空的，我们申请坐下 (上座)
    // 我们的 socket 会发送上麦请求，后端会检验我们是否已经在这个房间其他位置上麦
    socketService.emit('voice:seat:sit', {
      roomId,
      seatIndex,
      personaId: selectedPersona._id,
      userId: userInfo._id
    });

    setChatMessages(prev => [...prev, {
      sender: '系统',
      content: `角色「${selectedPersona.displayName || selectedPersona.name}」申请入座 ${seatIndex + 1} 号麦...`,
      isSystem: true
    }]);
  };

  // 6. 开启/关闭麦克风 (只有在麦位上的人可以执行)
  const handleToggleMute = (seatIndex: number, currentMuted: boolean) => {
    if (!roomId) return;
    
    const targetMuted = !currentMuted;
    
    // 如果被房主禁言，不能自行开麦
    const seat = roomState?.seats[seatIndex];
    if (!targetMuted && seat?.isMutedByHost) {
      toast.error('您已被房主静言，请联系房主解禁');
      return;
    }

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
    if (!chatInput.trim() || !selectedPersona) return;
    
    setChatMessages(prev => [...prev, {
      sender: selectedPersona.displayName || selectedPersona.name,
      content: chatInput.trim()
    }]);

    setChatInput('');
  };

  // 8. 房主对手册里的麦位进行管理操作
  const handleHostControl = (seatIndex: number, action: 'lock' | 'mute' | 'kick', value?: boolean) => {
    if (!roomId || !userInfo) return;
    socketService.emit('voice:host:control', {
      roomId,
      seatIndex,
      action,
      value,
      userId: userInfo._id
    });
    toast.success('房主指令已下达');
  };

  // 9. 房主关闭房间
  const handleCloseRoom = () => {
    if (!roomId || !userInfo) return;
    if (window.confirm('确定要关闭此语音房吗？这会断开所有用户的连线。')) {
      socketService.emit('voice:host:close-room', { roomId, userId: userInfo._id });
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

  // 检查当前用户是否已经在麦位上
  const myUserKey = userInfo?._id.toString();
  const mySeat = roomState.seats.find(s => s.persona && s.userId === myUserKey);

  return (
    <div className="min-h-screen text-white bg-zinc-950 flex flex-col relative overflow-hidden h-screen select-none">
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
          {/* 房主手册按钮 */}
          {room.creatorId === myUserKey && (
            <button
              onClick={() => setIsHostManualOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 active:scale-95 text-xs text-violet-300 border border-violet-500/20 font-medium flex items-center gap-1 transition-all cursor-pointer"
            >
              <Crown className="w-3.5 h-3.5" />
              <span>房主管理</span>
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
        
        {/* 1. 房主大座 / 主持座 */}
        <div className="flex flex-col items-center">
          <div className="relative group">
            {/* 炫彩发光底座圈 */}
            <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-violet-600 to-fuchsia-600 animate-pulse blur-md opacity-30 group-hover:opacity-50 transition-opacity" />
            <div className="relative w-20 h-20 rounded-full p-1 bg-gradient-to-tr from-yellow-500 via-violet-600 to-fuchsia-600">
              <img 
                src={room.creatorAvatar || '/default-avatar.png'} 
                alt={room.creatorName}
                className="w-full h-full rounded-full object-cover border border-zinc-950"
              />
              <div className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center shadow-md">
                <Crown className="w-3.5 h-3.5 text-yellow-500" />
              </div>
            </div>
          </div>
          <p className="text-xs text-zinc-400 mt-2 flex items-center gap-1">
            <span className="text-yellow-500">★</span>
            <span className="font-semibold text-zinc-300">房主：{room.creatorName}</span>
          </p>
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
                        <img 
                          src={seat.persona?.avatar || '/default-avatar.png'} 
                          alt={seat.persona?.displayName} 
                          className="w-full h-full rounded-full object-cover"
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
            {roomState.members.map((member, i) => (
              <div 
                key={i}
                className="flex flex-col items-center shrink-0"
              >
                <div className="w-9 h-9 rounded-full p-0.5 bg-white/5 border border-white/10 relative">
                  <img 
                    src={member.avatar || '/default-avatar.png'} 
                    alt={member.displayName}
                    className="w-full h-full rounded-full object-cover"
                  />
                  {member.userId === myUserKey && (
                    <div className="absolute -top-1 -right-1 w-3 h-3 bg-violet-500 rounded-full border border-zinc-950 flex items-center justify-center text-[8px] text-white">
                      我
                    </div>
                  )}
                </div>
                <span className="text-[9px] text-zinc-400 mt-1 truncate max-w-[45px] text-center">
                  {member.displayName}
                </span>
              </div>
            ))}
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
          <img 
            src={selectedPersona?.avatar || '/default-avatar.png'} 
            alt={selectedPersona?.name} 
            className="w-6 h-6 rounded-full object-cover"
          />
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
              <button
                onClick={() => socketService.emit('voice:seat:leave', { roomId, seatIndex: mySeat.index })}
                className="px-4 py-2 bg-red-600/25 hover:bg-red-600/35 border border-red-500/20 text-red-200 text-xs font-bold rounded-xl active:scale-95 transition-all cursor-pointer"
              >
                下麦
              </button>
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
                      <img 
                        src={persona.avatar || '/default-avatar.png'} 
                        alt={persona.name} 
                        className="w-9 h-9 rounded-full object-cover"
                      />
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

      {/* 弹窗 B: 房主手册 / 麦位实时管理控制面板 */}
      {isHostManualOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md rounded-2xl bg-zinc-900 border border-white/10 overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-white/5 flex items-center justify-between bg-black/20">
              <h2 className="text-sm font-bold text-zinc-200 flex items-center gap-1">
                <Crown className="w-4 h-4 text-yellow-500" />
                <span>房主控制手册</span>
              </h2>
              <button 
                onClick={() => setIsHostManualOpen(false)}
                className="text-zinc-500 hover:text-white transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[400px] overflow-y-auto">
              <div className="grid grid-cols-2 gap-2 pb-4 border-b border-white/5">
                <button
                  onClick={() => {
                    // 锁麦所有人
                    roomState.seats.forEach((_, idx) => handleHostControl(idx, 'lock', true));
                    toast.success('已锁闭全麦位');
                  }}
                  className="p-3 bg-zinc-800 hover:bg-zinc-700 border border-white/5 text-xs text-zinc-300 rounded-xl transition-all cursor-pointer font-semibold"
                >
                  🔒 一键全锁麦位
                </button>
                <button
                  onClick={() => {
                    // 解锁所有人
                    roomState.seats.forEach((_, idx) => handleHostControl(idx, 'lock', false));
                    toast.success('已解除全麦位锁定');
                  }}
                  className="p-3 bg-zinc-800 hover:bg-zinc-700 border border-white/5 text-xs text-zinc-300 rounded-xl transition-all cursor-pointer font-semibold"
                >
                  🔓 一键全开麦位
                </button>
              </div>

              <div className="space-y-3">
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
                      {/* 锁麦开关 */}
                      <button
                        onClick={() => handleHostControl(idx, 'lock', !seat.isLocked)}
                        className={`px-2 py-1 rounded text-[10px] cursor-pointer font-medium transition-colors ${
                          seat.isLocked ? 'bg-red-500/20 text-red-300 border border-red-500/30' : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {seat.isLocked ? '已锁麦' : '锁定'}
                      </button>

                      {/* 禁言开关 */}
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
              <button
                onClick={handleCloseRoom}
                className="px-3.5 py-2 bg-red-600/20 hover:bg-red-600/30 border border-red-500/20 text-red-200 text-xs font-bold rounded-lg transition-colors cursor-pointer"
              >
                ⚠️ 彻底关闭房间
              </button>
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
