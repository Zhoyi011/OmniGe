const VoiceRoom = require('../models/VoiceRoom');
const Persona = require('../models/Persona');
const User = require('../models/User');

// 保存所有语音房的内存状态
// Map of roomId -> { roomId, creatorId, members: Map(personaId -> personaInfo), seats: Array(8) }
const voiceRoomStates = new Map();

// 跟踪每个 socket 连接加入的语音房间和角色，用于断线清理
// Map of socketId -> Set of { roomId, personaId, userId }
const socketConnections = new Map();

// 跟踪空闲房间的定时器，Map of roomId -> Timer
const idleRoomTimers = new Map();

// 周期性清理空闲/僵尸房间 (每分钟运行一次，清理创建2分钟以上且无 socket 活跃的空置房间)
setInterval(async () => {
  try {
    const activeRooms = await VoiceRoom.find({ isActive: true });
    const now = Date.now();
    for (const room of activeRooms) {
      const roomIdStr = room._id.toString();
      const state = voiceRoomStates.get(roomIdStr);
      const memberCount = state ? state.members.size : 0;
      
      if (memberCount === 0) {
        if (!state) {
          // 如果房间不在内存中 (即没有 socket 活跃过它)，且创建时间已经超过 2 分钟
          const createdTime = new Date(room.createdAt).getTime();
          if (now - createdTime > 120000) {
            console.log(`🧹 [VoiceCleanup] 发现未使用的僵尸房间 ${roomIdStr} (创建时间 > 2分钟且无 socket 活跃)，自动设为不活跃...`);
            await VoiceRoom.findByIdAndUpdate(roomIdStr, { isActive: false });
          }
        }
      }
    }
  } catch (err) {
    console.error('❌ [VoiceCleanup] 自动清理僵尸房间失败:', err);
  }
}, 60000);

// 检测并处理语音房空闲状态 (若2分钟内无角色，自动关闭/删除房间)
async function checkRoomIdleState(roomId, io) {
  if (!roomId) return;
  const roomIdStr = roomId.toString();
  const state = voiceRoomStates.get(roomIdStr);
  const memberCount = state ? state.members.size : 0;
  
  if (memberCount === 0) {
    // 房间内没有角色，如果还没启动定时器，则启动
    if (!idleRoomTimers.has(roomIdStr)) {
      console.log(`⏳ [VoiceSocket] 语音房 ${roomIdStr} 目前为空。已启动 2 分钟闲置倒计时，若无角色加入将自动删除...`);
      const timer = setTimeout(async () => {
        try {
          // 2分钟时间到，再次检查人数
          const currentState = voiceRoomStates.get(roomIdStr);
          const currentCount = currentState ? currentState.members.size : 0;
          
          if (currentCount === 0) {
            console.log(`🚨 [VoiceSocket] 语音房 ${roomIdStr} 连续闲置 2 分钟，开始自动关闭并删除该房...`);
            
            // 1. 更新数据库：isActive 设为 false
            await VoiceRoom.findByIdAndUpdate(roomIdStr, { isActive: false });
            
            // 2. 广播给该房间的 sockets (虽然当前没人，但可以确保干净利落的广播)
            io.to(`voice:room:${roomIdStr}`).emit('voice:room-closed', { roomId: roomIdStr, reason: 'idle' });
            
            // 3. 清理内存状态
            voiceRoomStates.delete(roomIdStr);
            idleRoomTimers.delete(roomIdStr);
            
            console.log(`✅ [VoiceSocket] 成功自动删除闲置房间: ${roomIdStr}`);
          } else {
            console.log(`✨ [VoiceSocket] 2 分钟闲置时间到，但检查到有人，不执行删除: ${roomIdStr}`);
          }
        } catch (err) {
          console.error(`❌ [VoiceSocket] 自动删除闲置房间 ${roomIdStr} 失败:`, err);
        }
      }, 120000); // 120,000 毫秒 = 2 分钟
      
      idleRoomTimers.set(roomIdStr, timer);
    }
  } else {
    // 房间里有人，如果有定时器，则取消它
    if (idleRoomTimers.has(roomIdStr)) {
      console.log(`✨ [VoiceSocket] 检查到有角色在房中，已取消语音房 ${roomIdStr} 的 2 分钟闲置自动删除倒计时`);
      clearTimeout(idleRoomTimers.get(roomIdStr));
      idleRoomTimers.delete(roomIdStr);
    }
  }
}

// 获取或初始化语音房状态
async function getRoomState(roomId) {
  let state = voiceRoomStates.get(roomId?.toString());
  if (!state) {
    try {
      const dbRoom = await VoiceRoom.findById(roomId);
      if (!dbRoom) return null;

      const seats = [];
      for (let i = 0; i < 8; i++) {
        seats.push({
          index: i,
          persona: null, // { _id, name, displayName, avatar, sameNameNumber, title }
          userId: null,
          muted: true,
          isLocked: false,
          isMutedByHost: false
        });
      }

      state = {
        roomId: roomId.toString(),
        creatorId: dbRoom.creatorId ? dbRoom.creatorId.toString() : null,
        members: new Map(),
        seats,
        hostSeat: {
          persona: null,
          userId: null,
          muted: true
        },
        intimacySeatEnabled: false,
        intimacySeat: {
          persona: null,
          userId: null,
          muted: true
        },
        intimacySeatApplicants: [], // Array of { personaId, persona, userId }
        admins: [], // Array of personaId (string)
        lastActivityTime: Date.now(),
        inactivityWarned: false
      };
      voiceRoomStates.set(roomId.toString(), state);
    } catch (err) {
      console.error(`[VoiceSocket] 获取房间 ${roomId} 失败:`, err);
      return null;
    }
  }
  return state;
}

// 序列化状态，将 members 的 Map 转换为数组以便传输
function serializeRoomState(state) {
  if (!state) return null;
  return {
    roomId: state.roomId,
    creatorId: state.creatorId,
    members: Array.from(state.members.values()),
    seats: state.seats,
    hostSeat: state.hostSeat,
    intimacySeatEnabled: state.intimacySeatEnabled || false,
    intimacySeat: state.intimacySeat || { persona: null, userId: null, muted: true },
    intimacySeatApplicants: state.intimacySeatApplicants || [],
    admins: state.admins || [],
    lastActivityTime: state.lastActivityTime || Date.now()
  };
}

let inactivityCheckerInitialized = false;

function initializeInactivityChecker(io) {
  if (inactivityCheckerInitialized) return;
  inactivityCheckerInitialized = true;
  
  console.log('⏱️ [VoiceSocket] 初始化 10 分钟闲置及 5 分钟自动警告后台检测机制...');
  
  setInterval(async () => {
    const now = Date.now();
    for (const [roomIdStr, state] of voiceRoomStates.entries()) {
      // 1. 检查当前是否有人在说话（麦克风是否开启）
      let hasVoiceActivity = false;
      if (state.seats && state.seats.some(s => s.persona && !s.muted)) {
        hasVoiceActivity = true;
      }
      if (state.hostSeat && state.hostSeat.persona && !state.hostSeat.muted) {
        hasVoiceActivity = true;
      }
      if (state.intimacySeat && state.intimacySeat.persona && !state.intimacySeat.muted) {
        hasVoiceActivity = true;
      }

      if (hasVoiceActivity) {
        // 如果有人开麦说话，刷新活跃时间
        state.lastActivityTime = now;
        state.inactivityWarned = false;
      } else {
        const inactiveMs = now - (state.lastActivityTime || now);
        
        // 5分钟无任何聊天和语音，发送系统消息提示
        // 5分钟 = 300,000毫秒
        if (inactiveMs >= 300000 && inactiveMs < 600000) {
          if (!state.inactivityWarned) {
            state.inactivityWarned = true;
            console.log(`⚠️ [VoiceInactivity] 语音房 ${roomIdStr} 已连续 5 分钟无任何活动，发送警告提示`);
            io.to(`voice:room:${roomIdStr}`).emit('voice:chat:receive', {
              sender: '系统',
              content: '⚠️ 提示：本房间已连续 5 分钟没有任何语音或聊天互动。若连续 10 分钟无活跃，房间将被系统自动清理回收！',
              isSystem: true,
              timestamp: Date.now()
            });
          }
        }
        
        // 10分钟没有活跃角色，自动关闭并清理
        // 10分钟 = 600,000毫秒
        if (inactiveMs >= 600000) {
          console.log(`🚨 [VoiceInactivity] 语音房 ${roomIdStr} 已连续 10 分钟无任何活动，触发房间清理逻辑...`);
          try {
            await VoiceRoom.findByIdAndUpdate(roomIdStr, { isActive: false });
            io.to(`voice:room:${roomIdStr}`).emit('voice:room-closed', { roomId: roomIdStr, reason: 'inactive' });
            voiceRoomStates.delete(roomIdStr);
          } catch (err) {
            console.error(`❌ [VoiceInactivity] 自动清理空置房间 ${roomIdStr} 失败:`, err);
          }
        }
      }
    }
  }, 10000); // 每 10 秒检测一次，极度精准
}

module.exports = function(io, socket) {
  // 初始化空闲房检测
  initializeInactivityChecker(io);

  // 1. 获取语音房实时状态
  socket.on('voice:get-state', async ({ roomId }) => {
    if (!roomId) return;
    const state = await getRoomState(roomId);
    if (state) {
      socket.emit('voice:state', serializeRoomState(state));
      // 检查空闲状态
      checkRoomIdleState(roomId, io);
    }
  });

  // 2. 角色加入语音房
  socket.on('voice:join', async ({ roomId, personaId, userId }) => {
    if (!roomId || !personaId || !userId) {
      return socket.emit('voice:error', { message: '参数不完整' });
    }

    try {
      const state = await getRoomState(roomId);
      if (!state) {
        return socket.emit('voice:error', { message: '语音房不存在' });
      }

      // 获取角色信息
      const persona = await Persona.findById(personaId).populate('equipped.avatarFrame', 'image name');
      if (!persona) {
        return socket.emit('voice:error', { message: '角色不存在' });
      }

      const personaKey = personaId.toString();
      const userKey = userId.toString();

      // 🚨 限制：每个账号在房间中最多同时加入 5 个角色
      const currentMembers = Array.from(state.members.values());
      const userJoinedCount = currentMembers.filter(m => m.userId === userKey).length;
      if (userJoinedCount >= 5 && !state.members.has(personaKey)) {
        return socket.emit('voice:error', { message: '每个账号在语音房内最多同时进入 5 个角色' });
      }

      // 检查该角色是否已在此房间
      const personaInfo = {
        _id: persona._id.toString(),
        name: persona.name,
        displayName: persona.displayName || persona.name,
        avatar: persona.avatar || '/default-avatar.png',
        avatarFrame: (persona.equipped?.avatarFrame?.image) || '',
        sameNameNumber: persona.sameNameNumber || 1,
        title: persona.title || '🌱 初入万物',
        userId: userKey,
        joinedAt: Date.now()
      };
      state.members.set(personaKey, personaInfo);

      // 🚨 房主自动上座规则：如果加入的用户是房主，且当前大座上没有角色，则自动上座房主特权大座且默认关麦（防止后续切换角色时被覆盖）
      if (state.creatorId && userKey === state.creatorId) {
        if (!state.hostSeat) {
          state.hostSeat = {
            persona: null,
            userId: null,
            muted: true
          };
        }
        if (!state.hostSeat.persona) {
          state.hostSeat.persona = personaInfo;
          state.hostSeat.userId = userKey;
          state.hostSeat.muted = true; // 默认也是关麦状态，遵循“上麦后都是关麦状态”
          console.log(`🎙️ [VoiceSocket] 检测到房主角色「${personaInfo.displayName}」首个加入，自动上座房主特权大座且默认关麦`);
        } else {
          console.log(`🎙️ [VoiceSocket] 检测到房主加入了其他角色「${personaInfo.displayName}」，但保留原房主大座角色`);
        }
      }

      // 跟踪 socket 连接
      socket.join(`voice:room:${roomId}`);
      
      if (!socketConnections.has(socket.id)) {
        socketConnections.set(socket.id, new Set());
      }
      socketConnections.get(socket.id).add({
        roomId: roomId.toString(),
        personaId: personaKey,
        userId: userKey
      });

      console.log(`🎙️ [VoiceSocket] Socket ${socket.id} (用户 ${userId}) 携带角色 ${persona.displayName} (#${persona.sameNameNumber}) 加入房间 ${roomId}`);

      // 广播更新状态
      io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));

      // 取消可能存在的闲置自动删除倒计时
      checkRoomIdleState(roomId, io);
    } catch (error) {
      console.error('[VoiceSocket] 加入语音房失败:', error);
      socket.emit('voice:error', { message: '加入语音房失败' });
    }
  });

  // 3. 角色退出语音房
  socket.on('voice:leave', async ({ roomId, personaId }) => {
    if (!roomId || !personaId) return;

    try {
      const state = voiceRoomStates.get(roomId.toString());
      if (!state) return;

      const personaKey = personaId.toString();
      
      // 如果退出的角色在麦位上，需要下麦
      for (let i = 0; i < state.seats.length; i++) {
        if (state.seats[i].persona && state.seats[i].persona._id === personaKey) {
          state.seats[i].persona = null;
          state.seats[i].userId = null;
          state.seats[i].muted = true;
          state.seats[i].isMutedByHost = false;
        }
      }

      // 如果是房主角色退出，清理房主大座
      if (state.hostSeat && state.hostSeat.persona && state.hostSeat.persona._id === personaKey) {
        state.hostSeat.persona = null;
        state.hostSeat.userId = null;
        state.hostSeat.muted = true;
      }

      // 如果在亲密大座上，下座
      if (state.intimacySeat && state.intimacySeat.persona && state.intimacySeat.persona._id === personaKey) {
        state.intimacySeat.persona = null;
        state.intimacySeat.userId = null;
        state.intimacySeat.muted = true;
      }

      // 从成员中移除
      state.members.delete(personaKey);

      // 清理 socket 跟踪
      const conns = socketConnections.get(socket.id);
      if (conns) {
        for (const conn of conns) {
          if (conn.roomId === roomId.toString() && conn.personaId === personaKey) {
            conns.delete(conn);
            break;
          }
        }
      }

      socket.leave(`voice:room:${roomId}`);
      console.log(`🎙️ [VoiceSocket] 角色 ${personaKey} 离开房间 ${roomId}`);

      // 广播更新状态
      io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));

      // 触发检测：若无人在该语音房则自动删除房间倒计时
      checkRoomIdleState(roomId, io);
    } catch (error) {
      console.error('[VoiceSocket] 退出语音房失败:', error);
    }
  });

  // 4. 上座 (占座)
  socket.on('voice:seat:sit', async ({ roomId, seatIndex, personaId, userId }) => {
    if (!roomId || seatIndex === undefined || !personaId || !userId) {
      return socket.emit('voice:error', { message: '请求参数不完整' });
    }

    try {
      const state = await getRoomState(roomId);
      if (!state) {
        return socket.emit('voice:error', { message: '语音房状态未初始化' });
      }

      const idx = parseInt(seatIndex);
      if (idx < 0 || idx >= state.seats.length) {
        return socket.emit('voice:error', { message: '无效的麦位序号' });
      }

      const targetSeat = state.seats[idx];
      if (targetSeat.isLocked) {
        return socket.emit('voice:error', { message: '该麦位已被锁定' });
      }

      if (targetSeat.persona) {
        return socket.emit('voice:error', { message: '该麦位已被占用' });
      }

      // 🚨 限制：该角色 (personaId) 不能重复上麦
      const personaKey = personaId.toString();
      const alreadySeatedIndex = state.seats.findIndex(s => s.persona && s.persona._id === personaKey);
      if (alreadySeatedIndex !== -1) {
        return socket.emit('voice:error', { 
          message: `该角色已在 ${alreadySeatedIndex + 1} 号麦位上` 
        });
      }

      // 🚨 限制：同一个用户账号在麦位上的角色总数最多为 5 个
      const userKey = userId.toString();
      const userSeatCount = state.seats.filter(s => s.persona && s.userId === userKey).length;
      if (userSeatCount >= 5) {
        return socket.emit('voice:error', {
          message: '每个账号最多同时上麦 5 个角色'
        });
      }

      // 获取角色信息（确保是从当前房间成员中获取，或者从数据库）
      let personaInfo = state.members.get(personaKey);
      
      if (!personaInfo) {
        // 如果不在成员列表中，先去数据库查
        const dbPersona = await Persona.findById(personaId).populate('equipped.avatarFrame', 'image name');
        if (!dbPersona) {
          return socket.emit('voice:error', { message: '角色数据不存在' });
        }
        personaInfo = {
          _id: dbPersona._id.toString(),
          name: dbPersona.name,
          displayName: dbPersona.displayName || dbPersona.name,
          avatar: dbPersona.avatar || '/default-avatar.png',
          avatarFrame: (dbPersona.equipped?.avatarFrame?.image) || '',
          sameNameNumber: dbPersona.sameNameNumber || 1,
          title: dbPersona.title || '🌱 初入万物',
          userId: userKey
        };
        // 顺便加入房间成员
        state.members.set(personaKey, personaInfo);
      }

      // 占座成功
      state.seats[idx].persona = personaInfo;
      state.seats[idx].userId = userKey;
      state.seats[idx].muted = true; // 默认上麦静音，由用户手动开启
      
      console.log(`🎙️ [VoiceSocket] 用户 ${userId} 角色 ${personaInfo.displayName} 坐上 ${idx} 号麦位`);

      // 广播更新
      io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));
    } catch (err) {
      console.error('[VoiceSocket] 上麦失败:', err);
      socket.emit('voice:error', { message: '上麦操作失败' });
    }
  });

  // 5. 下座 (下麦)
  socket.on('voice:seat:leave', async ({ roomId, seatIndex }) => {
    if (!roomId || seatIndex === undefined) return;

    try {
      const state = voiceRoomStates.get(roomId.toString());
      if (!state) return;

      const idx = parseInt(seatIndex);
      if (idx < 0 || idx >= state.seats.length) return;

      const seat = state.seats[idx];
      if (!seat.persona) return;

      console.log(`🎙️ [VoiceSocket] ${idx} 号麦位角色下座`);
      state.seats[idx].persona = null;
      state.seats[idx].userId = null;
      state.seats[idx].muted = true;
      state.seats[idx].isMutedByHost = false;

      io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));
    } catch (err) {
      console.error('[VoiceSocket] 下麦失败:', err);
    }
  });

  // 6. 开麦 / 关麦状态同步
  socket.on('voice:seat:toggle-mute', async ({ roomId, seatIndex, muted }) => {
    if (!roomId || seatIndex === undefined || muted === undefined) return;

    try {
      const state = voiceRoomStates.get(roomId.toString());
      if (!state) return;

      // 标记活跃
      state.lastActivityTime = Date.now();
      state.inactivityWarned = false;

      if (seatIndex === 'intimacy' || seatIndex === -2) {
        // 亲密特座开麦控制
        if (!state.intimacySeat || !state.intimacySeat.persona) return;
        state.intimacySeat.muted = muted;
        console.log(`🎙️ [VoiceSocket] 亲密特等座麦克风状态变为: ${muted ? '静音' : '开麦'}`);

        if (!muted) {
          const seatUserId = state.intimacySeat.userId;
          // 自动静音同用户的其他麦位
          if (state.hostSeat && state.hostSeat.persona && state.hostSeat.userId === seatUserId) {
            state.hostSeat.muted = true;
          }
          state.seats.forEach((s, sIdx) => {
            if (s.persona && s.userId === seatUserId) {
              s.muted = true;
              console.log(`🎙️ [VoiceSocket] 自动静音同用户的其他麦位 ${sIdx} 以防冲突`);
            }
          });
        }
      } else {
        const idx = parseInt(seatIndex);
        
        if (idx === -1) {
          // 房主大座控制
          if (!state.hostSeat || !state.hostSeat.persona) return;
          state.hostSeat.muted = muted;
          console.log(`🎙️ [VoiceSocket] 房主特权大座麦克风状态变为: ${muted ? '静音' : '开麦'}`);

          // 🚨 如果是开麦操作，确保该用户的其他角色都静音！不能同时开启相同账号下不同角色的麦
          if (!muted) {
            const seatUserId = state.hostSeat.userId;
            if (state.intimacySeat && state.intimacySeat.persona && state.intimacySeat.userId === seatUserId) {
              state.intimacySeat.muted = true;
            }
            state.seats.forEach((s, sIdx) => {
              if (s.persona && s.userId === seatUserId) {
                s.muted = true;
                console.log(`🎙️ [VoiceSocket] 自动静音同用户的其他麦位 ${sIdx} 以防冲突`);
              }
            });
          }
        } else {
          if (idx < 0 || idx >= state.seats.length) return;

          const seat = state.seats[idx];
          if (!seat.persona) return;

          // 如果被房主禁言，则不能自己开麦
          if (!muted && seat.isMutedByHost) {
            return socket.emit('voice:error', { message: '您已被房主禁言，无法开启麦克风' });
          }

          seat.muted = muted;
          console.log(`🎙️ [VoiceSocket] 麦位 ${idx} 麦克风状态变为: ${muted ? '静音' : '开麦'}`);

          // 🚨 如果是开麦操作，确保该用户的其他角色都静音！不能同时开启相同账号下不同角色的麦
          if (!muted) {
            const seatUserId = seat.userId;
            if (state.hostSeat && state.hostSeat.persona && state.hostSeat.userId === seatUserId) {
              state.hostSeat.muted = true;
              console.log(`🎙️ [VoiceSocket] 自动静音房主特权大座以防冲突`);
            }
            if (state.intimacySeat && state.intimacySeat.persona && state.intimacySeat.userId === seatUserId) {
              state.intimacySeat.muted = true;
              console.log(`🎙️ [VoiceSocket] 自动静音亲密大座以防冲突`);
            }
            state.seats.forEach((s, sIdx) => {
              if (sIdx !== idx && s.persona && s.userId === seatUserId) {
                s.muted = true;
                console.log(`🎙️ [VoiceSocket] 自动静音同用户的其他麦位 ${sIdx} 以防冲突`);
              }
            });
          }
        }
      }

      io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));
    } catch (err) {
      console.error('[VoiceSocket] 同步麦克风状态失败:', err);
    }
  });

  // 7. 房主/房管管理操作 (锁麦、解除锁定、强制禁言等)
  socket.on('voice:host:control', async ({ roomId, seatIndex, action, value, userId, personaId }) => {
    if (!roomId || seatIndex === undefined || !action || !userId) {
      return socket.emit('voice:error', { message: '请求参数不完整' });
    }

    try {
      const state = voiceRoomStates.get(roomId.toString());
      if (!state) return;

      // 验证是否为房主或者房管
      const isCreator = state.creatorId === userId.toString();
      const isAdmin = state.admins && state.admins.includes(personaId);
      if (!isCreator && !isAdmin) {
        return socket.emit('voice:error', { message: '只有房主或房管可以进行管理操作' });
      }

      const idx = parseInt(seatIndex);
      if (idx < 0 || idx >= state.seats.length) return;

      const seat = state.seats[idx];

      if (action === 'lock') {
        // 锁麦 / 解锁麦位
        seat.isLocked = !!value;
        if (seat.isLocked && seat.persona) {
          // 锁麦时如果有人，强制下座
          seat.persona = null;
          seat.userId = null;
          seat.muted = true;
        }
        console.log(`🎙️ [VoiceSocket] 房主/房管操作麦位 ${idx} 锁麦状态: ${seat.isLocked}`);
      } else if (action === 'mute') {
        // 禁言 / 解禁麦位
        seat.isMutedByHost = !!value;
        if (seat.isMutedByHost) {
          seat.muted = true; // 强制静音
        }
        console.log(`🎙️ [VoiceSocket] 房主/房管操作麦位 ${idx} 禁言状态: ${seat.isMutedByHost}`);
      } else if (action === 'kick') {
        // 抱下麦 (下麦)
        seat.persona = null;
        seat.userId = null;
        seat.muted = true;
        seat.isMutedByHost = false;
        console.log(`🎙️ [VoiceSocket] 房主/房管将麦位 ${idx} 角色抱下麦`);
      }

      io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));
    } catch (err) {
      console.error('[VoiceSocket] 房主控制操作失败:', err);
    }
  });

  // 8. 房主关闭房间
  socket.on('voice:host:close-room', async ({ roomId, userId }) => {
    if (!roomId || !userId) return;

    try {
      const state = voiceRoomStates.get(roomId.toString());
      if (!state) return;

      if (state.creatorId !== userId.toString()) {
        return socket.emit('voice:error', { message: '只有房主可以关闭房间' });
      }

      // 将 isActive 设为 false
      await VoiceRoom.findByIdAndUpdate(roomId, { isActive: false });

      // 通知所有人房间已关闭
      io.to(`voice:room:${roomId}`).emit('voice:room-closed', { roomId });

      // 清理房间状态
      voiceRoomStates.delete(roomId.toString());
      console.log(`🎙️ [VoiceSocket] 房主关闭了语音房 ${roomId}`);
    } catch (err) {
      console.error('[VoiceSocket] 关闭语音房失败:', err);
    }
  });

  // 10. 文字聊天及活动刷新
  socket.on('voice:chat:send', ({ roomId, sender, content, isSystem }) => {
    if (!roomId || !sender || !content) return;
    
    const state = voiceRoomStates.get(roomId.toString());
    if (state) {
      // 刷新活动时间
      state.lastActivityTime = Date.now();
      state.inactivityWarned = false;
      
      // 广播给房间所有人
      io.to(`voice:room:${roomId}`).emit('voice:chat:receive', {
        sender,
        content,
        isSystem,
        timestamp: Date.now()
      });
    }
  });

  // 11. 开启/关闭房主亲密座位
  socket.on('voice:toggle-intimacy-seat', ({ roomId, enabled, userId }) => {
    if (!roomId || !userId) return;
    const state = voiceRoomStates.get(roomId.toString());
    if (state) {
      const isCreator = state.creatorId === userId.toString();
      if (!isCreator) {
        return socket.emit('voice:error', { message: '只有房主可以开启/关闭亲密座' });
      }

      state.intimacySeatEnabled = !!enabled;
      if (!state.intimacySeatEnabled && state.intimacySeat && state.intimacySeat.persona) {
        state.intimacySeat.persona = null;
        state.intimacySeat.userId = null;
        state.intimacySeat.muted = true;
      }

      io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));
    }
  });

  // 12. 申请入座亲密特等座
  socket.on('voice:seat:apply-intimacy', ({ roomId, personaId, userId }) => {
    if (!roomId || !personaId || !userId) return;
    const state = voiceRoomStates.get(roomId.toString());
    if (state) {
      const personaKey = personaId.toString();
      if (state.intimacySeat && state.intimacySeat.persona && state.intimacySeat.persona._id === personaKey) {
        return socket.emit('voice:error', { message: '您已在亲密座上' });
      }

      const alreadyApplied = state.intimacySeatApplicants.some(a => a.personaId === personaKey);
      if (alreadyApplied) {
        return socket.emit('voice:error', { message: '您已经提交了申请，请等待审核' });
      }

      const personaInfo = state.members.get(personaKey);
      if (!personaInfo) return socket.emit('voice:error', { message: '角色数据未找到' });

      state.intimacySeatApplicants.push({
        personaId: personaKey,
        persona: personaInfo,
        userId: userId.toString()
      });

      io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));

      io.to(`voice:room:${roomId}`).emit('voice:chat:receive', {
        sender: '系统',
        content: `💖 角色「${personaInfo.displayName}」提交了入座【房主亲密座位】的申请，等待房主/房管审核...`,
        isSystem: true,
        timestamp: Date.now()
      });
    }
  });

  // 13. 审核亲密大座申请
  socket.on('voice:seat:approve-intimacy', ({ roomId, applicantPersonaId, approved, userId, personaId }) => {
    if (!roomId || !applicantPersonaId || !userId) return;
    const state = voiceRoomStates.get(roomId.toString());
    if (state) {
      const isCreator = state.creatorId === userId.toString();
      const isAdmin = state.admins && state.admins.includes(personaId);
      if (!isCreator && !isAdmin) {
        return socket.emit('voice:error', { message: '只有房主或房管可以处理申请' });
      }

      const appIndex = state.intimacySeatApplicants.findIndex(a => a.personaId === applicantPersonaId);
      if (appIndex === -1) return;

      const applicant = state.intimacySeatApplicants[appIndex];
      state.intimacySeatApplicants.splice(appIndex, 1);

      if (approved) {
        // 如果该角色在普通座位上，下座
        for (let i = 0; i < state.seats.length; i++) {
          if (state.seats[i].persona && state.seats[i].persona._id === applicantPersonaId) {
            state.seats[i].persona = null;
            state.seats[i].userId = null;
            state.seats[i].muted = true;
          }
        }
        if (state.hostSeat && state.hostSeat.persona && state.hostSeat.persona._id === applicantPersonaId) {
          state.hostSeat.persona = null;
          state.hostSeat.userId = null;
          state.hostSeat.muted = true;
        }

        state.intimacySeat = {
          persona: applicant.persona,
          userId: applicant.userId,
          muted: true
        };

        io.to(`voice:room:${roomId}`).emit('voice:chat:receive', {
          sender: '系统',
          content: `🎉 审核通过！角色「${applicant.persona.displayName}」成功坐上了【房主亲密座位】！`,
          isSystem: true,
          timestamp: Date.now()
        });
      } else {
        io.to(`voice:room:${roomId}`).emit('voice:chat:receive', {
          sender: '系统',
          content: `❌ 抱歉，角色「${applicant.persona.displayName}」申请上座亲密座已被拒绝`,
          isSystem: true,
          timestamp: Date.now()
        });
      }

      io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));
    }
  });

  // 14. 离开或抱下亲密座位
  socket.on('voice:seat:leave-intimacy', ({ roomId, userId, personaId }) => {
    if (!roomId) return;
    const state = voiceRoomStates.get(roomId.toString());
    if (state) {
      if (!state.intimacySeat || !state.intimacySeat.persona) return;

      const isOccupant = state.intimacySeat.userId === userId?.toString();
      const isCreator = state.creatorId === userId?.toString();
      const isAdmin = state.admins && state.admins.includes(personaId);

      if (isOccupant || isCreator || isAdmin) {
        const displayName = state.intimacySeat.persona.displayName;
        state.intimacySeat.persona = null;
        state.intimacySeat.userId = null;
        state.intimacySeat.muted = true;

        io.to(`voice:room:${roomId}`).emit('voice:chat:receive', {
          sender: '系统',
          content: isOccupant 
            ? `角色「${displayName}」主动离开了房主亲密座位`
            : `角色「${displayName}」已被抱下房主亲密座位`,
          isSystem: true,
          timestamp: Date.now()
        });

        io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));
      } else {
        socket.emit('voice:error', { message: '无权进行此操作' });
      }
    }
  });

  // 15. 设为房管 / 取消房管
  socket.on('voice:toggle-admin', ({ roomId, targetPersonaId, isAdmin, userId }) => {
    if (!roomId || !targetPersonaId || !userId) return;
    const state = voiceRoomStates.get(roomId.toString());
    if (state) {
      if (state.creatorId !== userId.toString()) {
        return socket.emit('voice:error', { message: '只有房主可以设定房管角色' });
      }

      if (!state.admins) {
        state.admins = [];
      }

      const targetIdStr = targetPersonaId.toString();
      const index = state.admins.indexOf(targetIdStr);

      if (isAdmin) {
        if (state.admins.length >= 5) {
          return socket.emit('voice:error', { message: '房管人数已达上限 (最多 5 个)' });
        }
        if (index === -1) {
          state.admins.push(targetIdStr);
          const targetPersona = state.members.get(targetIdStr);
          const targetName = targetPersona ? targetPersona.displayName : '未登录角色';
          
          io.to(`voice:room:${roomId}`).emit('voice:chat:receive', {
            sender: '系统',
            content: `👑 房主已授权角色「${targetName}」为房管，可协助管理麦位及审核申请`,
            isSystem: true,
            timestamp: Date.now()
          });
        }
      } else {
        if (index !== -1) {
          state.admins.splice(index, 1);
          const targetPersona = state.members.get(targetIdStr);
          const targetName = targetPersona ? targetPersona.displayName : '未登录角色';

          io.to(`voice:room:${roomId}`).emit('voice:chat:receive', {
            sender: '系统',
            content: `👑 房主已撤销角色「${targetName}」的房管权限`,
            isSystem: true,
            timestamp: Date.now()
          });
        }
      }

      io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));
    }
  });

  // 9. 处理断开连接
  socket.on('disconnect', () => {
    const conns = socketConnections.get(socket.id);
    if (!conns) return;

    console.log(`🔌 [VoiceSocket] Socket 断开连接: ${socket.id}，开始清理加入的语音房...`);

    for (const conn of conns) {
      const { roomId, personaId, userId } = conn;
      const state = voiceRoomStates.get(roomId?.toString());
      if (state) {
        // 1. 如果该角色在麦位上，进行下麦
        for (let i = 0; i < state.seats.length; i++) {
          if (state.seats[i].persona && state.seats[i].persona._id === personaId) {
            state.seats[i].persona = null;
            state.seats[i].userId = null;
            state.seats[i].muted = true;
            state.seats[i].isMutedByHost = false;
            console.log(`🧹 [VoiceSocket] 因 Socket 断开，自动将麦位 ${i} 角色 ${personaId} 下麦`);
          }
        }

        // 如果在亲密大座上，下座
        if (state.intimacySeat && state.intimacySeat.persona && state.intimacySeat.persona._id === personaId) {
          state.intimacySeat.persona = null;
          state.intimacySeat.userId = null;
          state.intimacySeat.muted = true;
          console.log(`🧹 [VoiceSocket] 因 Socket 断开，自动将亲密特等座角色 ${personaId} 下座`);
        }

        // 2. 从成员列表中移除
        state.members.delete(personaId);
        console.log(`🧹 [VoiceSocket] 因 Socket 断开，将角色 ${personaId} 移出房间 ${roomId} 成员列表`);

        // 3. 广播更新状态
        io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));

        // 触发检测：若无人在该语音房则自动删除房间倒计时
        checkRoomIdleState(roomId, io);
      }
    }

    // 清空跟踪
    socketConnections.delete(socket.id);
  });
};
