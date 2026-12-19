import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './common/configure-app';
import { ENVIRONMENT } from './config/config.module';
import { Environment } from './config/environment';
import { logLevels } from './config/runtime';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const environment = app.get<Environment>(ENVIRONMENT);
  app.useLogger(logLevels(environment));
  configureApp(app);
  app.enableShutdownHooks();
  await app.listen(environment.PORT, environment.HOST);
  Logger.log(
    `Mini S3 API listening on ${environment.HOST}:${environment.PORT} (${environment.NODE_ENV})`,
    'Bootstrap',
  );
}
void bootstrap().catch((error: unknown) => {
  Logger.error(
    error instanceof Error ? error.message : 'Startup failed',
    undefined,
    'Bootstrap',
  );
  process.exitCode = 1;
});
