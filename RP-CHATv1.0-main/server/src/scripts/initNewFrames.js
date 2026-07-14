// server/src/scripts/initNewFrames.js
const cloudinary = require('cloudinary').v2;
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

// ========== 1. 自动定位头像框文件夹 (优先以 client/public/frames 为源) ==========
const CLIENT_FRAMES_FOLDER = path.join(__dirname, '../../../client/public/frames');
const SERVER_FRAMES_FOLDER = path.join(__dirname, '../public/frames'); // 备用

let FRAMES_FOLDER = CLIENT_FRAMES_FOLDER;
if (!fs.existsSync(FRAMES_FOLDER)) {
  if (fs.existsSync(SERVER_FRAMES_FOLDER)) {
    FRAMES_FOLDER = SERVER_FRAMES_FOLDER;
  } else {
    // 如果都不存在，在 client 端创建
    fs.mkdirSync(CLIENT_FRAMES_FOLDER, { recursive: true });
    FRAMES_FOLDER = CLIENT_FRAMES_FOLDER;
  }
}

console.log(`📂 头像框扫描源文件夹: ${FRAMES_FOLDER}`);

// ========== 2. 精美的名字与属性配置映射表 (对于新加的，如果没有配也会自动生成精美信息) ==========
const frameMetaPresets = {
  'demon': { displayName: '恶化羽', price: 300, rarity: 'legendary', description: '暗黑恶化羽毛边框，高贵与深邃的化身' },
  'star': { displayName: '星辰之环', price: 100, rarity: 'epic', description: '星辰环绕的梦幻边框，繁星见证你的闪耀' },
  'star1': { displayName: '星澜之冕', price: 150, rarity: 'epic', description: '幽蓝星澜，如星空般静谧而高雅' },
  'purple': { displayName: '紫缎星轨', price: 300, rarity: 'legendary', description: '紫色缎面星轨边框，高贵至臻，尊享荣耀' },
  'cat': { displayName: '猫咪头像框', price: 50, rarity: 'rare', description: '可爱的萌猫头像框，喵声唤醒心动' },
  'sakura': { displayName: '樱花边框', price: 80, rarity: 'rare', description: '粉色樱花飞舞的温馨边框，春风化雨' },
  'simple': { displayName: '简约边框', price: 20, rarity: 'common', description: '简约线条边框，回归纯粹自我' },
  'gold': { displayName: '金色传说', price: 250, rarity: 'legendary', description: '璀璨的黄金铸造，代表至高无上的传说' },
};

// ========== 3. Cloudinary 智能配置 ==========
const isCloudinaryConfigured = process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET;
if (isCloudinaryConfigured) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
  });
  console.log('☁️ Cloudinary 已检测并配置完毕');
} else {
  console.log('⚠️ 未检测到完整的 Cloudinary 环境变量 (将直接使用本地相对路径 /frames/xxx.png 注册商品)');
}

// ========== 4. MongoDB 智能连接 ==========
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/rp-chat';
console.log(`🔗 正在连接数据库: ${MONGODB_URI}`);

// ========== 5. 导入或定义 ShopItem Schema ==========
let ShopItem;
try {
  ShopItem = require('../models/ShopItem');
} catch (e) {
  // 如果在独立运行脚本时引入失败，使用本地声明的 Schema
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

// ========== 6. 辅助函数：上传到 Cloudinary ==========
async function uploadToCloudinary(localPath, publicId) {
  if (!isCloudinaryConfigured) return null;
  try {
    const result = await cloudinary.uploader.upload(localPath, {
      folder: 'rp-chat-frames',
      public_id: publicId,
      overwrite: true,
      resource_type: 'image'
    });
    console.log(`  ✅ Cloudinary 上传成功: ${result.secure_url}`);
    return result.secure_url;
  } catch (error) {
    console.error(`  ❌ Cloudinary 上传发生错误 (${publicId}):`, error.message);
    return null;
  }
}

// ========== 7. 辅助函数：保存/更新商品到数据库 ==========
async function saveToShop(displayName, imageUrl, price, rarity, description) {
  try {
    // 默认守护值等于价格
    const guardValue = price;

    const itemData = {
      name: displayName,
      type: 'avatarFrame',
      price,
      currency: 'diamonds',
      rarity,
      image: imageUrl,
      previewImage: imageUrl,
      description,
      isGiftable: true,
      guardValue,
      isActive: true
    };

    const existing = await ShopItem.findOne({ name: displayName, type: 'avatarFrame' });
    if (existing) {
      await ShopItem.updateOne({ _id: existing._id }, { $set: itemData });
      console.log(`  📝 数据库已存在 -> 更新头像框: "${displayName}"`);
    } else {
      await ShopItem.create(itemData);
      console.log(`  ➕ 数据库不存在 -> 新增头像框: "${displayName}" (售价 ${price} 钻石, 稀有度 ${rarity})`);
    }
    return true;
  } catch (error) {
    console.error(`  ❌ 写入数据库错误 (${displayName}):`, error.message);
    return false;
  }
}

// ========== 8. 主流程 ==========
async function main() {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log('✅ MongoDB 数据库连接成功\n');

    // 读取文件夹中所有 .png 图片
    const files = fs.readdirSync(FRAMES_FOLDER);
    const pngFiles = files.filter(file => file.toLowerCase().endsWith('.png'));

    if (pngFiles.length === 0) {
      console.log('⚠️ 未在文件夹中发现任何 .png 头像框图片，请放置图片后再试。');
      process.exit(0);
    }

    console.log(`🔍 扫描到共 ${pngFiles.length} 个本地头像框文件:`);
    console.log(pngFiles.map(f => ` - ${f}`).join('\n') + '\n');

    let successCount = 0;

    for (const file of pngFiles) {
      const ext = path.extname(file);
      const baseName = path.basename(file, ext); // 例如 demon, star1
      const localPath = path.join(FRAMES_FOLDER, file);

      // 获取或自适应生成头像框的基本信息
      const preset = frameMetaPresets[baseName.toLowerCase()] || {};
      
      const displayName = preset.displayName || `${baseName.charAt(0).toUpperCase() + baseName.slice(1)} 边框`;
      const price = preset.price || 150; // 默认 150 钻石
      const rarity = preset.rarity || 'epic'; // 默认 史诗 级别
      const description = preset.description || `高品质限定版「${displayName}」头像框，完美衬托个性魅力`;

      console.log(`🚀 正在同步: [${baseName}] -> "${displayName}"`);

      let imageUrl = null;

      // 如果有 Cloudinary，尝试上传
      if (isCloudinaryConfigured) {
        imageUrl = await uploadToCloudinary(localPath, baseName);
      }

      // 如果没有 Cloudinary 或是上传失败，回退到本地相对路径
      if (!imageUrl) {
        // 在前端，如果用本地相对路径，它的 URL 可以直接是 '/frames/文件名.png' 或者是精简名字
        imageUrl = `/frames/${file}`;
        console.log(`  ℹ️ 已采用本地回退相对路径: ${imageUrl}`);
      }

      // 同步到商店数据库
      const saved = await saveToShop(displayName, imageUrl, price, rarity, description);
      if (saved) successCount++;

      console.log('------------------------------------------');
    }

    console.log(`\n🎉 同步完成！成功将 ${successCount}/${pngFiles.length} 个头像框同步到商店数据库。`);
    process.exit(0);
  } catch (error) {
    console.error('❌ 执行同步过程中发生严重错误:', error);
    process.exit(1);
  }
}

main();
