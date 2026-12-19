// Never silently inherit the application's .env for tests that write/delete objects.
process.env.DOTENV_CONFIG_PATH = process.env.DOTENV_CONFIG_PATH || '.env.test';
require('dotenv').config({ path: process.env.DOTENV_CONFIG_PATH });
if (process.env.NODE_ENV !== 'test' || process.env.INTEGRATION_TESTS !== '1') {
  throw new Error(
    'Integration tests require NODE_ENV=test and INTEGRATION_TESTS=1 with disposable services. Use compose.test.yaml or .env.test.',
  );
}
