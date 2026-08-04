const mongoose = require('mongoose');
const ShopItem = require('../models/ShopItem');
require('dotenv').config();

const items = [
  // 头像框
  { name: '金色传说', type: 'avatarFrame', price: 200, rarity: 'legendary', image: '/frames/gold.png', description: '金色的华丽边框' },
  { name: '星辰之环', type: 'avatarFrame', price: 100, rarity: 'epic', image: '/frames/star.png', description: '星辰环绕的边框' },
  { name: '樱花边框', type: 'avatarFrame', price: 50, rarity: 'rare', image: '/frames/sakura.png', description: '粉色樱花边框' },
  { name: '简约边框', type: 'avatarFrame', price: 20, rarity: 'common', image: '/frames/simple.png', description: '简约风格边框' },
  
  // 戒指
  { name: '永恒钻戒', type: 'ring', price: 500, rarity: 'legendary', image: '/rings/diamond.png', description: '闪耀的钻石戒指' },
  { name: '银月之戒', type: 'ring', price: 150, rarity: 'epic', image: '/rings/silver.png', description: '月光般闪耀的银戒' },
  { name: '情侣对戒', type: 'ring', price: 80, rarity: 'rare', image: '/rings/couple.png', description: '情侣款戒指' },
  { name: '铜质戒指', type: 'ring', price: 30, rarity: 'common', image: '/rings/copper.png', description: '简单的铜戒指' },
  
  // 关系卡
  { name: '羁绊之证', type: 'relationshipCard', price: 300, rarity: 'legendary', image: '/cards/bond.png', description: '证明深厚羁绊的卡片' },
  { name: '友谊卡片', type: 'relationshipCard', price: 100, rarity: 'rare', image: '/cards/friend.png', description: '见证友谊的卡片' },
  
  // 婚礼专属婚戒
  { name: '草莓藤蔓戒指', type: 'wedding_ring', price: 520, rarity: 'rare', image: 'https://images.unsplash.com/photo-1605100804763-247f67b3557e?w=200&q=80', description: '清甜草莓与嫩绿藤蔓交织的浪漫信物' },
  { name: '星海永恒钻戒', type: 'wedding_ring', price: 1314, rarity: 'epic', image: 'https://images.unsplash.com/photo-1598560917505-59a3ad559071?w=200&q=80', description: '蕴藏浩瀚星辰之光的永恒钻戒' },
  { name: '世纪真爱之冠戒指', type: 'wedding_ring', price: 5200, rarity: 'legendary', image: 'https://images.unsplash.com/photo-1603561591411-07134e71a2a9?w=200&q=80', description: '至高无上的真爱皇冠，万物为证' },

  // 婚礼主题场地
  { name: '梦幻粉色圣殿', type: 'wedding_venue', price: 0, rarity: 'common', image: 'https://images.unsplash.com/photo-1519741497674-611481863552?w=400&q=80', description: '粉色浪漫玫瑰与神圣白金拱门（默认场地）' },
  { name: '星空海滩教堂', type: 'wedding_venue', price: 999, rarity: 'epic', image: 'https://images.unsplash.com/photo-1544077960-604201fe74bc?w=400&q=80', description: '海浪声声与浩瀚星空流星雨交相辉映' },
  { name: '皇家玫瑰庄园', type: 'wedding_venue', price: 1999, rarity: 'legendary', image: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=400&q=80', description: '繁花似锦的皇家庄园与红毯金殿' },
];

async function initShop() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to MongoDB');
    
    for (const item of items) {
      const existing = await ShopItem.findOne({ name: item.name });
      if (!existing) {
        await ShopItem.create(item);
        console.log(`Added: ${item.name}`);
      }
    }
    
    console.log('Shop initialization complete!');
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

initShop();