// Jest setup: test env vars + in-memory MongoDB before any app code loads.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_for_tests_only_32chars';
process.env.JWT_EXPIRE = '1h';
// Disable rate limits in tests by default (auth tests override per-suite)
process.env.RATE_LIMIT_MAX = '10000';
process.env.RATE_LIMIT_AUTH_MAX = '10000';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongod;

beforeAll(async () => {
  // launchTimeout covers first-run mongod binary download on slow connections
  mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 120000 } });
  // mongodb driver >=7.6 loads 'os' via dynamic import(), which Jest's CJS
  // runtime blocks — handshake then lacks client metadata (NODE-7832).
  // Supplying the adapter synchronously fixes it.
  await mongoose.connect(mongod.getUri(), { runtimeAdapters: { os: require('os') } });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

// Clean collections between tests for isolation
const cleanDb = async () => {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
};

global.cleanDb = cleanDb;
