// test-db.cjs
const mongoose = require('mongoose');
require('dotenv').config();

console.log('🔗 Connection String:', process.env.MONGODB_URI ? process.env.MONGODB_URI.replace(/:([^:@]+)@/, ':***@') : 'undefined');

async function test() {
  try {
    await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 5000
    });
    console.log('✅ Successfully connected to MongoDB Atlas!');
    
    const db = mongoose.connection.db;
    const collections = await db.listCollections().toArray();
    console.log('📂 Collections in database:');
    for (let col of collections) {
      const count = await db.collection(col.name).countDocuments();
      console.log(`  - ${col.name}: ${count} documents`);
    }
  } catch (err) {
    console.error('❌ Connection failed:', err);
  } finally {
    await mongoose.disconnect();
    process.exit();
  }
}

test();
