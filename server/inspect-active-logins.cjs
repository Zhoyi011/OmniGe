// inspect-active-logins.cjs
const mongoose = require('mongoose');
require('dotenv').config();

async function inspect() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connected to MongoDB Atlas!');
    
    const db = mongoose.connection.db;

    const users = await db.collection('users').find({}).sort({ lastLogin: -1 }).limit(5).toArray();
    console.log('\n👤 --- TOP 5 RECENT LOGINS ---');
    users.forEach(user => {
      console.log(`- Username: ${user.username}, Email: ${user.email}, ID: ${user._id}, LastLogin: ${user.lastLogin}`);
    });

  } catch (err) {
    console.error('❌ Inspect failed:', err);
  } finally {
    await mongoose.disconnect();
    process.exit();
  }
}

inspect();
