import { LogLevel } from '@nestjs/common';
import { Environment } from './environment';

export function logLevels(environment: Environment): LogLevel[] {
  const level =
    environment.LOG_LEVEL ??
    (environment.NODE_ENV === 'production' ? 'log' : 'debug');
  const levels: LogLevel[] = ['error', 'warn', 'log', 'debug'];
  return levels.slice(0, levels.indexOf(level) + 1);
}

export function redisConnection(value: string) {
  const url = new URL(value);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: Number(url.pathname.slice(1) || 0),
    maxRetriesPerRequest: null,
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
  };
}
