// server/src/utils/newbie-channel.js
const mongoose = require('mongoose');

/**
 * 确保 "新手频道" 存在，并将所有已批准的角色加入该频道。
 */
async function ensureNewbieChannel() {
  try {
    const Room = mongoose.model('Room');
    const Persona = mongoose.model('Persona');
    const PersonaRoom = mongoose.model('PersonaRoom');
    const User = mongoose.model('User');

    // 1. 查找或创建系统管理员用户
    let systemUser = await User.findOne({ role: { $in: ['owner', 'super_admin', 'admin'] } });
    if (!systemUser) {
      systemUser = await User.findOne({ username: 'system_admin' });
    }
    if (!systemUser) {
      systemUser = new User({
        username: 'system_admin',
        email: 'system@wanwuge.com',
        role: 'owner',
        onboarded: true,
        displayName: '系统管理员'
      });
      await systemUser.save();
      console.log('✨ [NewbieChannel] 已创建默认系统管理员用户');
    }

    // 2. 查找或创建系统管家角色
    let systemPersona = await Persona.findOne({ name: '万物阁管家', status: 'approved' });
    if (!systemPersona) {
      systemPersona = new Persona({
        name: '万物阁管家',
        displayName: '万物阁管家',
        description: '我是万物阁的系统管家，欢迎大家来到万物阁！有什么问题都可以向我提问哦～',
        avatar: '/frames/default.png',
        userId: systemUser._id,
        createdBy: systemUser._id,
        status: 'approved',
        sameNameNumber: 1
      });
      await systemPersona.save();
      console.log('✨ [NewbieChannel] 已创建默认系统管家角色');
    }

    // 3. 查找或创建 "新手频道"
    let newbieRoom = await Room.findOne({ name: '新手频道' });
    if (!newbieRoom) {
      newbieRoom = new Room({
        name: '新手频道',
        description: '📢 官方新手频道。所有新玩家/新角色默认加入，在这里你可以和大家一起畅聊、提问、交流！(可退出)',
        announcement: '欢迎各位萌新来到万物阁！遵守社区规则，祝你玩得愉快！',
        createdBy: systemPersona._id,
        creatorUserId: systemUser._id,
        isPublic: true,
        requireApproval: false
      });
      await newbieRoom.save();
      
      // 让系统管家作为群主
      await PersonaRoom.findOneAndUpdate(
        { personaId: systemPersona._id, roomId: newbieRoom._id },
        {
          personaId: systemPersona._id,
          roomId: newbieRoom._id,
          userId: systemUser._id,
          role: 'owner',
          joinedAt: new Date()
        },
        { upsert: true, new: true }
      );
      console.log('✨ [NewbieChannel] 已成功创建 "新手频道" 聊天室');
    }

    // 4. 将所有现有的已批准角色（包括不同的编号）加入新手频道
    const approvedPersonas = await Persona.find({ status: 'approved' });
    let joinedCount = 0;

    for (const persona of approvedPersonas) {
      // 检查是否已经在群里
      const inRoom = await PersonaRoom.findOne({ personaId: persona._id, roomId: newbieRoom._id });
      if (!inRoom) {
        await PersonaRoom.create({
          personaId: persona._id,
          roomId: newbieRoom._id,
          userId: persona.userId,
          role: persona._id.toString() === systemPersona._id.toString() ? 'owner' : 'member',
          joinedAt: new Date()
        });
        joinedCount++;
      }
    }

    if (joinedCount > 0) {
      console.log(`✅ [NewbieChannel] 已将 ${joinedCount} 个现有角色自动加入 "新手频道"`);
    } else {
      console.log('ℹ️ [NewbieChannel] 所有现有角色均已在 "新手频道" 中');
    }

    return newbieRoom;
  } catch (error) {
    console.error('❌ [NewbieChannel] 初始化/维护新手频道失败:', error);
  }
}

/**
 * 将指定角色加入新手频道
 * @param {ObjectId|string} personaId 
 * @param {ObjectId|string} userId 
 */
async function joinPersonaToNewbieChannel(personaId, userId) {
  try {
    const Room = mongoose.model('Room');
    const PersonaRoom = mongoose.model('PersonaRoom');

    const newbieRoom = await Room.findOne({ name: '新手频道' });
    if (!newbieRoom) {
      console.warn('⚠️ [NewbieChannel] 新手频道不存在，正在确保创建...');
      const createdRoom = await ensureNewbieChannel();
      if (!createdRoom) return;
    }

    const roomId = newbieRoom ? newbieRoom._id : (await Room.findOne({ name: '新手频道' }))._id;

    // 检查是否已加入
    const existing = await PersonaRoom.findOne({ personaId, roomId });
    if (!existing) {
      await PersonaRoom.create({
        personaId,
        roomId,
        userId,
        role: 'member',
        joinedAt: new Date()
      });
      console.log(`✅ [NewbieChannel] 已成功将角色 ${personaId} 自动加入新手频道`);
    }
  } catch (error) {
    console.error(`❌ [NewbieChannel] 将角色 ${personaId} 加入新手频道失败:`, error);
  }
}

module.exports = {
  ensureNewbieChannel,
  joinPersonaToNewbieChannel
};
