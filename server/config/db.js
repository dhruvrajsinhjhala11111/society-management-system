const mongoose = require('mongoose');

let mongod = null;

const connectDB = async () => {
  const isProduction = process.env.NODE_ENV === 'production';
  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/society_management';
  const isAtlas = uri.includes('mongodb+srv://');

  // In-memory MongoDB is only permitted outside production.
  // In production a missing/unreachable MONGO_URI must fail startup — never serve an ephemeral DB.
  if (isProduction && !process.env.MONGO_URI) {
    throw new Error('MONGO_URI is required in production. In-memory MongoDB fallback is disabled.');
  }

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

  // Production must never fall back to an ephemeral DB. In dev/test, an
  // unreachable configured URI falls through to the local/in-memory fallback.
  if (isProduction) {
    console.error(`❌ MongoDB connection failed after ${attempts} attempts: ${lastError.message}`);
    process.exit(1);
  }

  console.log(`⚠️ MongoDB at ${uri} was not reachable (${lastError.message}).`);
  console.log(`⚡ Initializing embedded in-memory MongoDB server (non-production only)...`);
  try {
    // Lazy-loaded: devDependency only, never present in production installs
    const { MongoMemoryServer } = require('mongodb-memory-server');
    mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 120000 } });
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
