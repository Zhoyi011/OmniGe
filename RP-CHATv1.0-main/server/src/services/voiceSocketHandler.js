const VoiceRoom = require('../models/VoiceRoom');
const Persona = require('../models/Persona');
const User = require('../models/User');

// 保存所有语音房的内存状态
// Map of roomId -> { roomId, creatorId, members: Map(personaId -> personaInfo), seats: Array(8) }
const voiceRoomStates = new Map();

// 跟踪每个 socket 连接加入的语音房间和角色，用于断线清理
// Map of socketId -> Set of { roomId, personaId, userId }
const socketConnections = new Map();

// 获取或初始化语音房状态
async function getRoomState(roomId) {
  let state = voiceRoomStates.get(roomId);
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
        seats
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
    seats: state.seats
  };
}

module.exports = function(io, socket) {
  // 1. 获取语音房实时状态
  socket.on('voice:get-state', async ({ roomId }) => {
    if (!roomId) return;
    const state = await getRoomState(roomId);
    if (state) {
      socket.emit('voice:state', serializeRoomState(state));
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
      const persona = await Persona.findById(personaId);
      if (!persona) {
        return socket.emit('voice:error', { message: '角色不存在' });
      }

      // 检查该角色是否已在此房间
      const personaKey = personaId.toString();
      state.members.set(personaKey, {
        _id: persona._id.toString(),
        name: persona.name,
        displayName: persona.displayName || persona.name,
        avatar: persona.avatar || '/default-avatar.png',
        sameNameNumber: persona.sameNameNumber || 1,
        title: persona.title || '🌱 初入万物',
        userId: userId.toString(),
        joinedAt: Date.now()
      });

      // 跟踪 socket 连接
      socket.join(`voice:room:${roomId}`);
      
      if (!socketConnections.has(socket.id)) {
        socketConnections.set(socket.id, new Set());
      }
      socketConnections.get(socket.id).add({
        roomId: roomId.toString(),
        personaId: personaKey,
        userId: userId.toString()
      });

      console.log(`🎙️ [VoiceSocket] Socket ${socket.id} (用户 ${userId}) 携带角色 ${persona.displayName} (#${persona.sameNameNumber}) 加入房间 ${roomId}`);

      // 广播更新状态
      io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));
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

      // 🚨 关键难点：限制一个用户只能上座一个角色！
      // 检查该用户 (userId) 的任何角色是否已经占用了其他麦位
      const userKey = userId.toString();
      const alreadySeatedIndex = state.seats.findIndex(s => s.persona && s.userId === userKey);
      if (alreadySeatedIndex !== -1) {
        return socket.emit('voice:error', { 
          message: `您已在 ${alreadySeatedIndex + 1} 号麦位上，每位用户限制同时上麦一个角色` 
        });
      }

      // 获取角色信息（确保是从当前房间成员中获取，或者从数据库）
      const personaKey = personaId.toString();
      let personaInfo = state.members.get(personaKey);
      
      if (!personaInfo) {
        // 如果不在成员列表中，先去数据库查
        const dbPersona = await Persona.findById(personaId);
        if (!dbPersona) {
          return socket.emit('voice:error', { message: '角色数据不存在' });
        }
        personaInfo = {
          _id: dbPersona._id.toString(),
          name: dbPersona.name,
          displayName: dbPersona.displayName || dbPersona.name,
          avatar: dbPersona.avatar || '/default-avatar.png',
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

      const idx = parseInt(seatIndex);
      if (idx < 0 || idx >= state.seats.length) return;

      const seat = state.seats[idx];
      if (!seat.persona) return;

      // 如果被房主禁言，则不能自己开麦
      if (!muted && seat.isMutedByHost) {
        return socket.emit('voice:error', { message: '您已被房主禁言，无法开启麦克风' });
      }

      seat.muted = muted;
      console.log(`🎙️ [VoiceSocket] 麦位 ${idx} 麦克风状态变为: ${muted ? '静音' : '开麦'}`);

      io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));
    } catch (err) {
      console.error('[VoiceSocket] 同步麦克风状态失败:', err);
    }
  });

  // 7. 房主管理操作 (锁麦、解除锁定、强制禁言等)
  socket.on('voice:host:control', async ({ roomId, seatIndex, action, value, userId }) => {
    if (!roomId || seatIndex === undefined || !action || !userId) {
      return socket.emit('voice:error', { message: '请求参数不完整' });
    }

    try {
      const state = voiceRoomStates.get(roomId.toString());
      if (!state) return;

      // 验证是否为房主
      if (state.creatorId !== userId.toString()) {
        return socket.emit('voice:error', { message: '只有房主可以进行管理操作' });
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
        console.log(`🎙️ [VoiceSocket] 房主操作麦位 ${idx} 锁麦状态: ${seat.isLocked}`);
      } else if (action === 'mute') {
        // 禁言 / 解禁麦位
        seat.isMutedByHost = !!value;
        if (seat.isMutedByHost) {
          seat.muted = true; // 强制静音
        }
        console.log(`🎙️ [VoiceSocket] 房主操作麦位 ${idx} 禁言状态: ${seat.isMutedByHost}`);
      } else if (action === 'kick') {
        // 抱下麦 (下麦)
        seat.persona = null;
        seat.userId = null;
        seat.muted = true;
        seat.isMutedByHost = false;
        console.log(`🎙️ [VoiceSocket] 房主将麦位 ${idx} 角色抱下麦`);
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

  // 9. 处理断开连接
  socket.on('disconnect', () => {
    const conns = socketConnections.get(socket.id);
    if (!conns) return;

    console.log(`🔌 [VoiceSocket] Socket 断开连接: ${socket.id}，开始清理加入的语音房...`);

    for (const conn of conns) {
      const { roomId, personaId, userId } = conn;
      const state = voiceRoomStates.get(roomId);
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

        // 2. 从成员列表中移除
        state.members.delete(personaId);
        console.log(`🧹 [VoiceSocket] 因 Socket 断开，将角色 ${personaId} 移出房间 ${roomId} 成员列表`);

        // 3. 广播更新状态
        io.to(`voice:room:${roomId}`).emit('voice:state', serializeRoomState(state));
      }
    }

    // 清空跟踪
    socketConnections.delete(socket.id);
  });
};
