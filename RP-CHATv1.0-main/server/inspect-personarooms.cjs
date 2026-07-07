// inspect-personarooms.cjs
const mongoose = require('mongoose');
require('dotenv').config();

async function inspect() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connected to MongoDB Atlas!');
    
    const db = mongoose.connection.db;

    const user = await db.collection('users').findOne({ email: 'zhoyilee@gmail.com' });
    if (!user) {
      console.log('❌ User not found!');
      return;
    }

    const personas = await db.collection('personas').find({ userId: user._id }).toArray();
    const personaIds = personas.map(p => p._id);

    console.log('\n🎭 User Personas:', personas.map(p => ({ _id: p._id, name: p.name })));

    console.log('\n🚪 --- PERSONA-ROOM LINKS ---');
    const links = await db.collection('personarooms').find({
      $or: [
        { personaId: { $in: personaIds } },
        { userId: user._id }
      ]
    }).toArray();
    
    console.log(`Total links found for user or their personas: ${links.length}`);
    console.log(JSON.stringify(links, null, 2));

    console.log('\n💬 --- ALL ROOMS ---');
    const rooms = await db.collection('rooms').find({}).toArray();
    console.log(rooms.map(r => ({ _id: r._id, name: r.name, createdBy: r.createdBy, creatorUserId: r.creatorUserId })));

  } catch (err) {
    console.error('❌ Inspect failed:', err);
  } finally {
    await mongoose.disconnect();
    process.exit();
  }
}

inspect();
