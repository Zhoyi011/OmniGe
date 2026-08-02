/**
 * MongoDB 索引优化调整脚本
 * 调整并建立包括钻石、邀请码、推荐码在内的关键字段的高效索引，清除旧的潜在冲突索引
 * 运行: node src/scripts/adjust-indexes.js
 */

require('dotenv').config();
const mongoose = require('mongoose');

async function adjustIndexes() {
  console.log('\n🔍 开始分析与调整 MongoDB 数据库索引...\n');
  
  if (!process.env.MONGODB_URI) {
    console.error('❌ 错误: 未能在环境变量中找到 MONGODB_URI');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log('✅ 数据库连接成功\n');

  const db = mongoose.connection.db;

  // Helper helper to safely drop indexes
  async function safeDropIndex(collectionName, indexName) {
    try {
      await db.collection(collectionName).dropIndex(indexName);
      console.log(`  🗑️ 成功删除 ${collectionName} 的索引: ${indexName}`);
    } catch (err) {
      // Index doesn't exist, which is fine
    }
  }

  // Helper helper to list indexes
  async function logIndexes(collectionName) {
    try {
      const indexes = await db.collection(collectionName).indexes();
      console.log(`📋 当前 ${collectionName} 的索引:`, indexes.map(i => i.name).join(', '));
    } catch (err) {
      console.log(`⚠️ 无法获取 ${collectionName} 的索引信息:`, err.message);
    }
  }

  // ==========================================
  // 1. 用户集合 (users) 索引优化
  // ==========================================
  console.log('--- [1/4] 优化 users 集合索引 ---');
  await logIndexes('users');

  // 由于可能存在旧的、非 sparse (稀疏) 的 myReferralCode 唯一索引，
  // 导致多用户在 myReferralCode 为空或 null 时发生唯一键冲突 (duplicate key error)。
  // 我们必须要清理并重建为 sparse。
  const userIndexes = await db.collection('users').indexes().catch(() => []);
  for (const idx of userIndexes) {
    if (idx.name.includes('myReferralCode') && (!idx.sparse || idx.name !== 'myReferralCode_1_sparse')) {
      console.log(`  发现需要重构的旧推荐码索引: ${idx.name}`);
      await safeDropIndex('users', idx.name);
    }
    // 同时也清理可能存在的旧的、非稀疏的 inviteCode 索引（如果有唯一性限制）
    if (idx.name.includes('inviteCode') && idx.unique) {
      console.log(`  发现多余的唯一型邀请码索引: ${idx.name}，正在清理...`);
      await safeDropIndex('users', idx.name);
    }
  }

  // 创建唯一、稀疏的 myReferralCode 索引，允许空值，但有值时不能重复
  try {
    await db.collection('users').createIndex(
      { myReferralCode: 1 },
      { unique: true, sparse: true, name: 'myReferralCode_1_sparse' }
    );
    console.log('  ✅ 成功建立 unique & sparse 的 myReferralCode 推荐码索引');
  } catch (err) {
    console.error('  ❌ 建立 myReferralCode 索引失败:', err.message);
  }

  // 确保 referredBy 的查询速度（用于级联追溯和业绩查询）
  try {
    await db.collection('users').createIndex({ referredBy: 1 }, { name: 'referredBy_1' });
    console.log('  ✅ 成功建立 referredBy 外键非唯一普通查询索引');
  } catch (err) {
    console.error('  ❌ 建立 referredBy 索引失败:', err.message);
  }

  // 确保钻石和等级相关查询（如排行榜）的速度
  try {
    await db.collection('users').createIndex({ diamonds: -1 }, { name: 'diamonds_desc' });
    await db.collection('users').createIndex({ paidDiamonds: -1, freeDiamonds: -1 }, { name: 'split_diamonds_desc' });
    console.log('  ✅ 成功建立钻石和财富值降序索引');
  } catch (err) {
    console.error('  ❌ 建立钻石排行榜索引失败:', err.message);
  }


  // ==========================================
  // 2. 邀请码集合 (invitecodes) 索引优化
  // ==========================================
  console.log('\n--- [2/4] 优化 invitecodes 集合索引 ---');
  await logIndexes('invitecodes');
  
  try {
    // 强制建立 code 唯一索引
    await db.collection('invitecodes').createIndex({ code: 1 }, { unique: true, name: 'code_unique' });
    console.log('  ✅ 成功建立 code 唯一索引');
  } catch (err) {
    console.error('  ❌ 建立 code 唯一索引失败:', err.message);
  }


  // ==========================================
  // 3. 交易记录集合 (transactionrecords) 索引优化
  // ==========================================
  console.log('\n--- [3/4] 优化 transactionrecords 集合索引 ---');
  await logIndexes('transactionrecords').catch(() => {});

  try {
    // 按用户、类型、时间段进行高速追溯
    await db.collection('transactionrecords').createIndex(
      { userId: 1, createdAt: -1 },
      { name: 'userId_1_createdAt_minus1' }
    );
    console.log('  ✅ 成功建立 userId 联合 createdAt 的历史流水分页索引');
  } catch (err) {
    console.error('  ❌ 建立交易账单流水索引失败:', err.message);
  }


  // ==========================================
  // 4. 好友关系集合 (friends) 索引优化
  // ==========================================
  console.log('\n--- [4/4] 优化 friends 集合索引 ---');
  await logIndexes('friends');

  try {
    // 防止重复的好友记录，加速双向好友关系查询
    await db.collection('friends').createIndex(
      { userId: 1, friendPersonaId: 1 },
      { unique: true, name: 'userId_friendPersonaId_unique' }
    );
    console.log('  ✅ 成功建立 userId + friendPersonaId 的联合唯一排重索引');
  } catch (err) {
    // 如果存在历史重复关系，创建唯一索引会失败。此时作为降级，建立普通非唯一索引
    console.warn('  ⚠️ 联合唯一索引创建失败(可能存在历史重复好友记录)，正在创建非唯一联合索引作为备份...');
    await db.collection('friends').createIndex(
      { userId: 1, friendPersonaId: 1 },
      { name: 'userId_friendPersonaId_index' }
    );
    console.log('  ✅ 成功建立非唯一的联合好友关系索引');
  }

  console.log('\n🎉 所有核心 MongoDB 索引分析和调整完成！数据库性能已得到保障！\n');
  await mongoose.disconnect();
}

adjustIndexes().catch(err => {
  console.error('❌ 执行索引调整脚本过程中发生致命错误:', err);
});
