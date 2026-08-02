require('dotenv').config();
const mongoose = require('mongoose');
require('../models/User');
require('../models/Persona');
require('../models/ShopItem');
const Message = require('../models/Message');

async function test() {
  await mongoose.connect(process.env.MONGODB_URI);
  const count = await Message.countDocuments({ roomId: '6a0057a75c8a0067cc170e10' });
  console.log('Total messages in 测试群1.0:', count);
  
  const msgs = await Message.find({ roomId: '6a0057a75c8a0067cc170e10' })
    .sort({ createdAt: -1 })
    .limit(20)
    .populate('personaId');

  msgs.forEach(m => {
    console.log(`- [${m.createdAt.toISOString()}] MsgID: ${m._id} Content: "${m.content.substring(0, 40)}" Sender: ${m.personaId ? (m.personaId.displayName || m.personaId.name) : 'no persona'}`);
  });
  
  await mongoose.disconnect();
}
test();
