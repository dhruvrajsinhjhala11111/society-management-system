const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongod = null;

const connectDB = async () => {
  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/society_management';
  const isAtlas = uri.includes('mongodb+srv://');

  // Atlas clusters can be briefly flaky; retry a few times before giving up
  const attempts = isAtlas ? 4 : 1;
  let lastError = null;
  for (let i = 1; i <= attempts; i++) {
    try {
      const conn = await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 20000,
      });
      console.log(`✅ MongoDB Connected Successfully to host: ${conn.connection.host} (db: ${conn.connection.name})`);
      return conn;
    } catch (error) {
      lastError = error;
      console.log(`⚠️ MongoDB connection attempt ${i}/${attempts} failed: ${error.message}`);
      if (i < attempts) await new Promise((r) => setTimeout(r, 3000));
    }
  }

  // Never silently fall back to an ephemeral in-memory DB when Atlas is configured
  if (isAtlas) {
    console.error(`❌ MongoDB Atlas connection failed after ${attempts} attempts: ${lastError.message}`);
    process.exit(1);
  }

  console.log(`⚠️ Local MongoDB at ${uri} was not reachable (${lastError.message}).`);
  console.log(`⚡ Initializing embedded in-memory MongoDB server...`);
  try {
    mongod = await MongoMemoryServer.create();
    const memUri = mongod.getUri();
    const conn = await mongoose.connect(memUri);
    console.log(`✅ In-Memory MongoDB Connected at ${memUri}`);
    return conn;
  } catch (memError) {
    console.error(`❌ Fatal MongoDB Error: ${memError.message}`);
    process.exit(1);
  }
};

module.exports = connectDB;
