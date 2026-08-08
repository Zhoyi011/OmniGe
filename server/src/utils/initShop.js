// server/src/utils/initShop.js
const ShopItem = require('../models/ShopItem');

const items = [
  // 头像框
  { name: '金色传说', type: 'avatarFrame', price: 200, currency: 'diamonds', rarity: 'legendary', image: '/frames/gold.png', description: '金色的华丽边框' },
  { name: '星辰之环', type: 'avatarFrame', price: 100, currency: 'diamonds', rarity: 'epic', image: '/frames/star.png', description: '星辰环绕的边框' },
  { name: '樱花边框', type: 'avatarFrame', price: 50, currency: 'diamonds', rarity: 'rare', image: '/frames/sakura.png', description: '粉色樱花边框' },
  { name: '简约边框', type: 'avatarFrame', price: 20, currency: 'diamonds', rarity: 'common', image: '/frames/simple.png', description: '简约风格边框' },
  
  // 戒指
  { name: '永恒钻戒', type: 'ring', price: 500, currency: 'diamonds', rarity: 'legendary', image: '/rings/diamond.png', description: '闪耀的钻石戒指' },
  { name: '银月之戒', type: 'ring', price: 150, currency: 'diamonds', rarity: 'epic', image: '/rings/silver.png', description: '月光般闪耀的银戒' },
  { name: '情侣对戒', type: 'ring', price: 80, currency: 'diamonds', rarity: 'rare', image: '/rings/couple.png', description: '情侣款戒指' },
  
  // 关系卡
  { name: '羁绊之证', type: 'relationshipCard', price: 300, currency: 'diamonds', rarity: 'legendary', image: '/cards/bond.png', description: '证明深厚羁绊的卡片' },
  { name: '友谊卡片', type: 'relationshipCard', price: 50, currency: 'diamonds', rarity: 'rare', image: '/cards/friend.png', description: '见证友谊的卡片' },
  
  // 婚礼专属婚戒
  { name: '草莓藤蔓戒指', type: 'wedding_ring', price: 100, currency: 'diamonds', rarity: 'rare', image: 'https://images.unsplash.com/photo-1605100804763-247f67b3557e?w=200&q=80', description: '清甜草莓与嫩绿藤蔓交织的浪漫信物' },
  { name: '星海永恒钻戒', type: 'wedding_ring', price: 50, currency: 'diamonds', rarity: 'epic', image: 'https://images.unsplash.com/photo-1598560917505-59a3ad559071?w=200&q=80', description: '蕴藏浩瀚星辰之光的永恒钻戒' },
  { name: '世纪真爱之冠戒指', type: 'wedding_ring', price: 100, currency: 'diamonds', rarity: 'legendary', image: 'https://images.unsplash.com/photo-1603561591411-07134e71a2a9?w=200&q=80', description: '至高无上的真爱皇冠，万物为证' }
];

async function initShop() {
  try {
    console.log('🛍️ [initShop] 正在检查与播种商城商品...');
    // 清理已废弃的场地主题商品
    await ShopItem.deleteMany({ type: 'wedding_venue' });
    for (const item of items) {
      const existing = await ShopItem.findOne({ name: item.name });
      if (!existing) {
        await ShopItem.create(item);
        console.log(`  ✅ 播种商品成功: ${item.name} (${item.type})`);
      } else {
        await ShopItem.updateOne({ _id: existing._id }, { $set: item });
      }
    }
    console.log('✅ [initShop] 商城初始化完成！');
  } catch (err) {
    console.error('❌ [initShop] 商城初始化出错:', err.message);
  }
}

module.exports = { initShop };
