// server/src/scripts/syncDirectFrames.js
const mongoose = require('mongoose');
require('dotenv').config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/rp-chat';
console.log(`🔗 Connecting to MongoDB: ${MONGODB_URI}`);

// Define ShopItem Schema fallback
let ShopItem;
try {
  ShopItem = require('../models/ShopItem');
} catch (e) {
  const shopItemSchema = new mongoose.Schema({
    name: { type: String, required: true },
    type: { type: String, required: true },
    price: { type: Number, required: true },
    currency: { type: String, default: 'diamonds' },
    rarity: { type: String, default: 'common' },
    image: { type: String, default: '' },
    previewImage: { type: String, default: '' },
    description: { type: String, default: '' },
    isGiftable: { type: Boolean, default: true },
    guardValue: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    createdAt: { type: Date, default: Date.now }
  });
  ShopItem = mongoose.model('ShopItem', shopItemSchema);
}

const customFrames = [
  {
    name: '小猫头像框',
    type: 'avatarFrame',
    price: 300,
    currency: 'diamonds',
    rarity: 'epic',
    image: 'https://res.cloudinary.com/dz8luzlsg/image/upload/v1784024102/IMG_2659_qfxcil.png',
    previewImage: 'https://res.cloudinary.com/dz8luzlsg/image/upload/v1784024102/IMG_2659_qfxcil.png',
    description: '超萌限定「小猫头像框」，精细适配 4000x4000 超高分辨率，软萌可爱的小猫在框边守护，陪伴你每一次聊天瞬间！',
    isGiftable: true,
    guardValue: 300,
    isActive: true
  },
  {
    name: '元老权威',
    type: 'avatarFrame',
    price: 1000,
    currency: 'diamonds',
    rarity: 'legendary',
    image: 'https://res.cloudinary.com/dz8luzlsg/image/upload/v1779520053/cat_svf77h.png',
    previewImage: 'https://res.cloudinary.com/dz8luzlsg/image/upload/v1779520053/cat_svf77h.png',
    description: '至臻限定「元老权威」头像框，适配 2000x2000 高分辨率，尊享璀璨华丽设计，象征不可动摇的极高资历与岁月荣耀，尽显领袖尊贵身份！',
    isGiftable: true,
    guardValue: 1000,
    isActive: true
  }
];

async function main() {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log('✅ Connected to MongoDB successfully.');

    // We can clean existing obsolete frames, or just upsert these specific items.
    // Since the user requested "现在先把所有的头像框全部删除" earlier and then add these two, 
    // let's clear all existing avatarFrame items first to keep the shop absolutely pristine and well-organized!
    const clearResult = await ShopItem.deleteMany({ type: 'avatarFrame' });
    console.log(`🧹 Cleared ${clearResult.deletedCount} old avatar frames from the shop database.`);

    for (const frame of customFrames) {
      const item = await ShopItem.create(frame);
      console.log(`➕ Successfully registered frame: "${item.name}" (Price: ${item.price} diamonds, Rarity: ${item.rarity})`);
    }

    console.log('\n🎉 Direct Cloudinary Avatar Frames synchronization complete!');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error syncing custom Cloudinary frames:', error);
    process.exit(1);
  }
}

main();
