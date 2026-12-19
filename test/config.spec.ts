import { validateEnvironment } from '../src/config/environment';
import { logLevels, redisConnection } from '../src/config/runtime';

const valid = {
  DATABASE_URL: 'postgresql://user:password@localhost:5432/mini_s3',
  MINIO_ACCESS_KEY: 'local-access',
  MINIO_SECRET_KEY: 'local-secret-password',
};

describe('environment validation', () => {
  it('provides bounded development defaults', () => {
    expect(validateEnvironment(valid)).toMatchObject({
      MAX_UPLOAD_SIZE: 10485760,
      MINIO_USE_SSL: false,
      PORT: 3000,
    });
  });
  it('parses false without truthiness coercion', () => {
    expect(
      validateEnvironment({ ...valid, MINIO_USE_SSL: 'false' }).MINIO_USE_SSL,
    ).toBe(false);
  });
  it.each([
    { MINIO_USE_SSL: 'yes' },
    { MAX_UPLOAD_SIZE: '0' },
    { PORT: '99999' },
    { DATABASE_URL: 'https://example.com' },
  ])('rejects invalid configuration %j', (value) => {
    expect(() => validateEnvironment({ ...valid, ...value })).toThrow();
  });
  it('rejects missing credentials', () => {
    expect(() => validateEnvironment({})).toThrow();
  });
  it.each([
    '*',
    'https://example.com/path',
    'https://user:secret@example.com',
    'null',
  ])('rejects unsafe or malformed CORS origin %s', (WEB_ORIGINS) => {
    expect(() => validateEnvironment({ ...valid, WEB_ORIGINS })).toThrow(
      /WEB_ORIGINS/,
    );
  });
  it.each([
    'http://redis:6379',
    'redis://redis/abc',
    'redis://redis/0?tls=false',
  ])('rejects invalid Redis URL %s', (REDIS_URL) => {
    expect(() => validateEnvironment({ ...valid, REDIS_URL })).toThrow(
      /REDIS_URL/,
    );
  });
  it('requires explicit production endpoints and origins', () => {
    const production = {
      ...valid,
      NODE_ENV: 'production',
      WEB_ORIGINS: 'https://storage.example.com',
      MINIO_ENDPOINT: 'objects.example.com',
      REDIS_URL: 'rediss://redis.example.com:6379/0',
    };
    expect(validateEnvironment(production).NODE_ENV).toBe('production');
    for (const name of ['WEB_ORIGINS', 'MINIO_ENDPOINT', 'REDIS_URL']) {
      expect(() =>
        validateEnvironment({ ...production, [name]: undefined }),
      ).toThrow(name);
    }
  });
  it('sets log verbosity independently of environment defaults', () => {
    expect(logLevels(validateEnvironment(valid))).toContain('debug');
    expect(
      logLevels(validateEnvironment({ ...valid, LOG_LEVEL: 'warn' })),
    ).toEqual(['error', 'warn']);
  });
  it('decodes Redis credentials and preserves TLS and database selection', () => {
    expect(
      redisConnection('rediss://app:p%40ss%3Aword@cache.example.com:6380/2'),
    ).toMatchObject({
      host: 'cache.example.com',
      port: 6380,
      username: 'app',
      password: 'p@ss:word',
      db: 2,
      tls: {},
    });
  });
});
