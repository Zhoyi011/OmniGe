const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const WeddingSchema = new Schema({
  groom: { type: Schema.Types.ObjectId, ref: 'User', required: true }, // 新郎
  bride: { type: Schema.Types.ObjectId, ref: 'User', required: true }, // 新娘
  roomId: { type: Schema.Types.ObjectId, ref: 'Room' }, // 专属婚礼房间
  title: { type: String, default: '盛大世纪婚礼' },
  weddingTitle: { type: String, default: '盛大世纪婚礼' },
  themeColor: { type: String, default: '#ec4899' }, // 婚礼主题配色 (默认粉色)
  bgmUrl: { type: String, default: 'https://cdn.pixabay.com/download/audio/2022/05/27/audio_1808fbf07a.mp3' },
  
  groomConfirmed: { type: Boolean, default: false }, // 新郎是否确认就绪
  brideConfirmed: { type: Boolean, default: false }, // 新娘是否确认就绪
  vows: { type: String, default: '无论贫穷富贵，生老病死，我都将执子之手，与子偕老。' },
  customVows: { type: String, default: '无论贫穷富贵，生老病死，我都将执子之手，与子偕老。' },
  scheduledTime: { type: Date, default: Date.now },
  venueTheme: { type: String, default: '梦幻粉色圣殿' },
  ringType: { type: String, default: '草莓藤蔓戒指' },
  
  photos: [{
    url: { type: String, required: true },
    caption: { type: String, default: '' },
    likes: { type: Number, default: 0 }
  }], // 甜蜜相册
  
  guestBook: [{
    name: { type: String, required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User' },
    signatureImg: { type: String, default: '' }, // 手写 Base64 或 图片链接
    message: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now }
  }], // 手写签到簿记录

  status: { 
    type: String, 
    enum: ['preparing', 'ongoing', 'completed'], 
    default: 'preparing' 
  },
  
  ceremonyStage: { 
    type: String, 
    enum: ['waiting_for_couple', 'welcome', 'vows', 'rings', 'candy_drop', 'afterparty'], 
    default: 'waiting_for_couple' 
  },
  
  blessings: [{
    user: { type: Schema.Types.ObjectId, ref: 'User' },
    userName: { type: String, default: '热心嘉宾' },
    userAvatar: { type: String, default: '' },
    message: { type: String, default: '祝新人白头偕老，永结同心！' },
    giftType: { type: String, default: 'blessing' }, // blessing, flower, ring, diamond
    createdAt: { type: Date, default: Date.now }
  }],
  
  candyPool: {
    totalCount: { type: Number, default: 0 },
    remainingDiamonds: { type: Number, default: 0 },
    claimedUsers: [{
      user: { type: Schema.Types.ObjectId, ref: 'User' },
      amount: { type: Number, default: 0 },
      claimedAt: { type: Date, default: Date.now }
    }]
  },
  
  candyDropCount: { type: Number, default: 0 },
  weddingDate: { type: Date, default: Date.now }
}, {
  timestamps: true
});

module.exports = mongoose.model('Wedding', WeddingSchema);
