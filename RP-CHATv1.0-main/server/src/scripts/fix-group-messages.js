/**
 * 修复群组消息不可见/未引索问题
 * 将 messages 集合中所有 String 类型的 roomId 转换为 ObjectId 类型
 * 运行方式: node src/scripts/fix-group-messages.js
 */

require('dotenv').config();
const mongoose = require('mongoose');

async function run() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ 已成功连接到 MongoDB');

    const db = mongoose.connection.db;

    // 1. 查询所有 roomId 还是 String 类型的消息
    const stringMessages = await db.collection('messages').find({ roomId: { $type: 'string' } }).toArray();
    console.log(`📊 找到 ${stringMessages.length} 条 String 类型 roomId 的消息`);

    let fixedCount = 0;
    for (const msg of stringMessages) {
      if (mongoose.Types.ObjectId.isValid(msg.roomId)) {
        const objId = new mongoose.Types.ObjectId(msg.roomId);
        await db.collection('messages').updateOne(
          { _id: msg._id },
          { $set: { roomId: objId } }
        );
        fixedCount++;
      } else {
        console.warn(`⚠️ 消息 ID ${msg._id} 具有无效的 roomId: "${msg.roomId}"，跳过转换。`);
      }
    }

    console.log(`\n🎉 转换完成！已修复 ${fixedCount} 条消息的 roomId 字段为 ObjectId 类型。`);

    // 2. 检查最终状态
    const remainingString = await db.collection('messages').countDocuments({ roomId: { $type: 'string' } });
    const objectIdCount = await db.collection('messages').countDocuments({ roomId: { $type: 'objectId' } });
    console.log(`\n🔍 最终统计:`);
    console.log(`  String 类型 roomId 消息数: ${remainingString}`);
    console.log(`  ObjectId 类型 roomId 消息数: ${objectIdCount}`);

  } catch (error) {
    console.error('❌ 执行出错:', error);
  } finally {
    await mongoose.disconnect();
    console.log('🔌 数据库连接已关闭');
  }
}

run();
