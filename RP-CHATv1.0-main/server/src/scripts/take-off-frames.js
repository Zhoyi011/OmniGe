// server/src/scripts/take-off-frames.js
require('dotenv').config();
const mongoose = require('mongoose');
const Persona = require('../models/Persona');
const User = require('../models/User');

async function run() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connected to MongoDB');
    
    // 1. Take off avatarFrame from all personas
    const pResult = await Persona.updateMany(
      {},
      { $set: { 'equipped.avatarFrame': null } }
    );
    console.log(`✅ Cleared avatarFrame for ${pResult.modifiedCount} personas`);
    
    // 2. Take off avatarFrame from all users
    const uResult = await User.updateMany(
      {},
      { $set: { 'equippedItems.avatarFrame': '' } }
    );
    console.log(`✅ Cleared equippedItems.avatarFrame for ${uResult.modifiedCount} users`);
    
    await mongoose.disconnect();
    console.log('🔌 DB connection closed');
  } catch (err) {
    console.error('❌ Error executing take-off-frames:', err);
  }
}

run();
