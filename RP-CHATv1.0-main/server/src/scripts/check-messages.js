require('dotenv').config();
const mongoose = require('mongoose');

async function check() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connected to MongoDB successfully.');

    const db = mongoose.connection.db;

    // 1. Get collection stats
    const roomCount = await db.collection('rooms').countDocuments();
    const msgCount = await db.collection('messages').countDocuments();
    const prCount = await db.collection('personarooms').countDocuments();
    const userCount = await db.collection('users').countDocuments();
    const personaCount = await db.collection('personas').countDocuments();

    console.log(`\n📊 Database Stats:`);
    console.log(`  Rooms: ${roomCount}`);
    console.log(`  Messages: ${msgCount}`);
    console.log(`  PersonaRooms: ${prCount}`);
    console.log(`  Users: ${userCount}`);
    console.log(`  Personas: ${personaCount}`);

    // 2. Check some rooms
    const sampleRooms = await db.collection('rooms').find().limit(5).toArray();
    console.log(`\n🏠 Sample Rooms:`);
    for (const r of sampleRooms) {
      console.log(`  - ID: ${r._id} (${r._id.constructor.name}), Name: ${r.name}, Type: ${r.type}`);
    }

    // 3. Check some messages
    const sampleMessages = await db.collection('messages').find().limit(5).toArray();
    console.log(`\n💬 Sample Messages:`);
    for (const m of sampleMessages) {
      console.log(`  - ID: ${m._id}, roomId: ${m.roomId} (${m.roomId ? m.roomId.constructor.name : 'N/A'}), content: ${m.content ? m.content.substring(0, 30) : 'N/A'}`);
    }

    // 4. Check for roomId type issues
    const messagesWithStringRoomId = await db.collection('messages').countDocuments({ roomId: { $type: 'string' } });
    const messagesWithObjectIdRoomId = await db.collection('messages').countDocuments({ roomId: { $type: 'objectId' } });
    console.log(`\n🔍 roomId types in Messages:`);
    console.log(`  String: ${messagesWithStringRoomId}`);
    console.log(`  ObjectId: ${messagesWithObjectIdRoomId}`);

    // 5. Let's find if there are any orphaned messages (where roomId string doesn't match any room _id)
    console.log(`\n🔎 Matching messages to rooms...`);
    const allMessages = await db.collection('messages').find({}, { projection: { roomId: 1 } }).toArray();
    const allRooms = await db.collection('rooms').find({}, { projection: { _id: 1, name: 1 } }).toArray();
    const roomMap = new Map();
    allRooms.forEach(r => {
      roomMap.set(r._id.toString(), r.name);
    });

    let matched = 0;
    let unmatched = 0;
    const unmatchedRooms = new Set();

    allMessages.forEach(m => {
      const rId = m.roomId ? m.roomId.toString() : '';
      if (roomMap.has(rId)) {
        matched++;
      } else {
        unmatched++;
        if (rId) unmatchedRooms.add(rId);
      }
    });

    console.log(`  Matched messages: ${matched}`);
    console.log(`  Unmatched/Orphaned messages: ${unmatched}`);
    if (unmatchedRooms.size > 0) {
      console.log(`  Unmatched Room IDs referenced by messages:`, Array.from(unmatchedRooms));
    }

  } catch (error) {
    console.error('❌ Error:', error);
  } finally {
    await mongoose.disconnect();
    console.log('\n🔌 Disconnected.');
  }
}

check();
