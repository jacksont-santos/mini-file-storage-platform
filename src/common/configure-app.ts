import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { HttpExceptionFilter } from './http-exception.filter';
import { BigIntInterceptor } from './bigint.interceptor';
import express from 'express';
import { join } from 'node:path';
import { ENVIRONMENT } from '../config/config.module';
import { Environment } from '../config/environment';

export function configureApp(app: INestApplication): void {
  const env = app.get<Environment>(ENVIRONMENT);
  app.enableCors({
    origin: env.WEB_ORIGINS.split(',').map((origin) => origin.trim()),
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Range', 'X-Checksum-Sha256'],
    exposedHeaders: [
      'Accept-Ranges',
      'Content-Range',
      'Content-Length',
      'Content-Type',
    ],
  });
  app.use(
    '/client',
    express.static(join(__dirname, '../../client'), {
      dotfiles: 'deny',
      setHeaders(response) {
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.setHeader(
          'Content-Security-Policy',
          "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        );
      },
    }),
  );
  app.useGlobalInterceptors(new BigIntInterceptor());
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  const config = new DocumentBuilder()
    .setTitle('Mini S3')
    .setDescription(
      'V4: asynchronous FFmpeg processing, HLS renditions and adaptive playback. V1–V3 uploads, HTTP Range, diagnostics and resumable multipart remain available. Local development only; no authentication.',
    )
    .setVersion('4.0.0')
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
}
