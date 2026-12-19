module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testMatch: ['<rootDir>/test/**/*.integration.ts'],
  testTimeout: 30000,
  setupFiles: ['<rootDir>/test/integration-environment.cjs'],
};
