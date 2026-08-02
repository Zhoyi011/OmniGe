require('dotenv').config();
const mongoose = require('mongoose');
require('../models/User');
require('../models/Persona');
require('../models/ShopItem');
require('../models/UserEmoji');
const Message = require('../models/Message');

async function test() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connected to MongoDB.');

    // Let's get a random user ID
    const db = mongoose.connection.db;
    const user = await db.collection('users').findOne({});
    if (!user) {
      console.error('No users found in database!');
      return;
    }
    const userId = user._id.toString();
    console.log('Using userId:', userId);

    const roomId = '6a0057a75c8a0067cc170e10'; // 测试群1.0
    const limit = 50;
    const before = null;

    let queryCondition = { roomId };
    if (before) {
      queryCondition.createdAt = { $lt: new Date(before) };
    }

    console.log('Query condition:', queryCondition);

    let rawMessages = await Message.find(queryCondition)
      .populate({
        path: 'personaId',
        populate: {
          path: 'equipped.avatarFrame',
          model: 'ShopItem',
          select: 'image name'
        }
      })
      .populate('replyTo', 'content isRecalled isDeleted')
      .sort({ createdAt: -1 })
      .limit(limit + 1);

    console.log(`Fetched ${rawMessages.length} raw messages from DB.`);

    let hasMore = rawMessages.length > limit;
    if (hasMore) {
      rawMessages = rawMessages.slice(0, limit);
    }

    rawMessages = rawMessages.reverse();

    const filteredMessages = rawMessages.filter(msg => {
      if (msg.isDeleted && msg.deletedBy === userId) {
        return false;
      }
      return true;
    });

    console.log(`Filtered messages count: ${filteredMessages.length}`);

    const safeMessages = filteredMessages.map(msg => {
      let replyToData = null;
      if (msg.replyTo) {
        const replyIsHidden = msg.replyTo.isDeleted || msg.replyTo.isRecalled;
        replyToData = {
          _id: msg.replyTo._id,
          content: replyIsHidden ? '[消息已不可见]' : msg.replyTo.content,
          isRecalled: msg.replyTo.isRecalled || false,
          isDeleted: msg.replyTo.isDeleted || false
        };
      }

      const persona = msg.personaId;
      const senderName = persona ? (persona.displayName || persona.name) : '用户';

      let avatarFrameUrl = null;
      if (persona && persona.equipped && persona.equipped.avatarFrame) {
        avatarFrameUrl = persona.equipped.avatarFrame.image;
      }

      return {
        _id: msg._id,
        content: msg.isRecalled ? `${senderName} 撤回了一条消息` : msg.content,
        isAction: msg.isAction || false,
        isPat: msg.isPat || false,
        isRecalled: msg.isRecalled || false,
        isDeleted: msg.isDeleted || false,
        createdAt: msg.createdAt,
        roomId: msg.roomId,
        replyTo: replyToData,
        isAudio: msg.isAudio || false,
        audioUrl: msg.audioUrl || null,
        audioDuration: msg.audioDuration || null,
        isEmoji: msg.isEmoji || false,
        emojiId: msg.emojiId || null,
        emojiUrl: msg.emojiUrl || null,
        personaId: persona ? {
          _id: persona._id,
          name: persona.name,
          displayName: persona.displayName,
          avatar: persona.avatar,
          sameNameNumber: persona.sameNameNumber,
          avatarFrame: avatarFrameUrl,
          equipped: persona.equipped ? {
            avatarFrame: avatarFrameUrl
          } : null,
          level: persona.level || 1,
          title: persona.title || '🌱 初入万物',
        } : null,
        userId: { _id: userId }
      };
    });

    console.log(`Successfully mapped ${safeMessages.length} messages.`);
    if (safeMessages.length > 0) {
      console.log('Sample mapped message:', JSON.stringify(safeMessages[safeMessages.length - 1], null, 2));
    }

  } catch (error) {
    console.error('❌ Error during test:', error);
  } finally {
    await mongoose.disconnect();
    console.log('\nDisconnected.');
  }
}

test();
