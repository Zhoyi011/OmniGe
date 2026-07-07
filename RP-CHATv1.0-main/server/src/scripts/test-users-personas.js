require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const Persona = require('../models/Persona');
const PersonaRoom = require('../models/PersonaRoom');
const Room = require('../models/Room');

async function test() {
  await mongoose.connect(process.env.MONGODB_URI);
  console.log('✅ Connected.');

  const allUsers = await User.find().lean();
  console.log(`\n--- ALL USERS (${allUsers.length}) ---`);
  for (const u of allUsers) {
    const personas = await Persona.find({ userId: u._id }).lean();
    console.log(`User: ${u.email || u.username} (ID: ${u._id})`);
    for (const p of personas) {
      const prs = await PersonaRoom.find({ personaId: p._id }).populate('roomId').lean();
      console.log(`  - Persona: "${p.displayName || p.name}" (ID: ${p._id}, Status: ${p.status})`);
      for (const pr of prs) {
        if (pr.roomId) {
          console.log(`    * In Room: "${pr.roomId.name}" (ID: ${pr.roomId._id}, Role: ${pr.role})`);
        } else {
          console.log(`    * In Room: [Orphaned/Deleted Room ID: ${pr.roomId}]`);
        }
      }
    }
  }

  await mongoose.disconnect();
}
test();
