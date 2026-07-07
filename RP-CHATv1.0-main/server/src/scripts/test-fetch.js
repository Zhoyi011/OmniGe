require('dotenv').config();
const mongoose = require('mongoose');

// Register all models first to prevent MissingSchemaError
require('../models/User');
require('../models/Persona');
require('../models/ShopItem');
require('../models/UserEmoji');
const Room = require('../models/Room');
const Message = require('../models/Message');

async function run() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connected to MongoDB.');

    // Let's find rooms first
    const rooms = await Room.find().lean();
    console.log(`\nFound ${rooms.length} rooms:`);

    for (const room of rooms) {
      console.log(`Room: ${room.name} (ID: ${room._id})`);
      
      // Let's count messages for this room using Mongoose
      const countMongoose = await Message.countDocuments({ roomId: room._id });
      console.log(`  - Mongoose messages count (by ObjectId): ${countMongoose}`);

      const countMongooseStr = await Message.countDocuments({ roomId: room._id.toString() });
      console.log(`  - Mongoose messages count (by String): ${countMongooseStr}`);

      // Let's find some messages using Message.find
      const sampleMsgs = await Message.find({ roomId: room._id })
        .populate({
          path: 'personaId',
          populate: {
            path: 'equipped.avatarFrame',
            model: 'ShopItem',
            select: 'image name'
          }
        })
        .limit(3);

      console.log(`  - Populate test sample messages:`);
      sampleMsgs.forEach(m => {
        console.log(`    * Msg ID: ${m._id}, Content: ${m.content}, Persona: ${m.personaId ? (m.personaId.displayName || m.personaId.name) : 'null'}`);
      });
    }

  } catch (error) {
    console.error('❌ Error during test-fetch:', error);
  } finally {
    await mongoose.disconnect();
    console.log('\nDisconnected.');
  }
}

run();
