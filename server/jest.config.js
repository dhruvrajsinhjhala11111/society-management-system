module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/**/*.test.js'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup.js'],
  testTimeout: 120000,
  // Run tests serially — they share one in-memory MongoDB instance
  maxWorkers: 1,
};
