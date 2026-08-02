// inspect-data.cjs
const mongoose = require('mongoose');
require('dotenv').config();

async function inspect() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connected to MongoDB Atlas!');
    
    const db = mongoose.connection.db;

    // 1. Inspect User
    console.log('\n👤 --- USER PROFILE ---');
    const user = await db.collection('users').findOne({ email: 'zhoyilee@gmail.com' });
    if (user) {
      console.log('Found user:', {
        _id: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
        firebaseUid: user.firebaseUid
      });
    } else {
      console.log('❌ User zhoyilee@gmail.com not found in Atlas!');
    }

    // 2. Inspect Rooms
    console.log('\n💬 --- ROOMS ---');
    const rooms = await db.collection('rooms').find({}).toArray();
    console.log(`Total rooms in Atlas: ${rooms.length}`);
    rooms.forEach(r => {
      console.log(`- Room ID: ${r._id}, Name: ${r.name}, Creator/Owner: ${r.creator || r.owner || r.userId}`);
    });

    // 3. Inspect Personas
    console.log('\n🎭 --- PERSONAS ---');
    const personas = await db.collection('personas').find({}).toArray();
    console.log(`Total personas in Atlas: ${personas.length}`);
    personas.forEach(p => {
      console.log(`- Persona ID: ${p._id}, Name: ${p.name}, Owner: ${p.owner || p.userId || p.creator}`);
    });

    // 4. Inspect AI Personas
    console.log('\n🤖 --- AI PERSONAS ---');
    const aiPersonas = await db.collection('aipersonas').find({}).toArray();
    console.log(`Total aiPersonas in Atlas: ${aiPersonas.length}`);
    aiPersonas.forEach(p => {
      console.log(`- AI Persona ID: ${p._id}, Name: ${p.name}, Owner: ${p.owner || p.userId || p.creator}`);
    });

  } catch (err) {
    console.error('❌ Inspect failed:', err);
  } finally {
    await mongoose.disconnect();
    process.exit();
  }
}

inspect();
