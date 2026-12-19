import 'reflect-metadata';
import { Module, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Queue, Worker } from 'bullmq';
import { ConfigModule, ENVIRONMENT } from './config/config.module';
import { Environment } from './config/environment';
import { logLevels, redisConnection } from './config/runtime';
import { PrismaModule } from './prisma/prisma.module';
import { PrismaService } from './prisma/prisma.service';
import { StorageModule } from './storage/storage.module';
import { STORAGE_PROVIDER, StorageProvider } from './storage/storage.provider';
import { VideoProcessor } from './videos/video-processor';

@Module({ imports: [ConfigModule, PrismaModule, StorageModule] })
class WorkerModule {}
async function main() {
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    bufferLogs: true,
  });
  const environment = app.get<Environment>(ENVIRONMENT);
  app.useLogger(logLevels(environment));
  const prisma = app.get(PrismaService);
  const logger = new Logger('VideoWorker');
  const connection = redisConnection(environment.REDIS_URL);
  const queue = new Queue('video-processing', { connection });
  const processor = new VideoProcessor(
    prisma,
    app.get<StorageProvider>(STORAGE_PROVIDER),
  );
  const worker = new Worker(
    'video-processing',
    (job) =>
      processor.process(
        job.data.objectId,
        job.id!,
        job.attemptsMade + 1,
        job.opts.attempts || 3,
      ),
    {
      connection,
      concurrency: 1,
      maxStalledCount: 1,
    },
  );
  worker.on('error', (error) => logger.error(error.message));
  queue.on('error', (error) => logger.error(error.message));
  let stopping = false;
  let timer: NodeJS.Timeout | undefined;
  let dispatching: Promise<void>;
  // Database outbox dispatch also reconciles jobs that exhausted stalled recovery.
  const dispatch = async () => {
    try {
      const records = await prisma.videoProcessing.findMany({
        where: { status: { in: ['PENDING', 'PROCESSING'] } },
        orderBy: { createdAt: 'asc' },
      });
      for (const record of records) {
        if (stopping) break;
        const job = await queue.getJob(record.objectId);
        if (!job) {
          await queue.add(
            'transcode',
            { objectId: record.objectId },
            {
              jobId: record.objectId,
              attempts: 3,
              backoff: { type: 'exponential', delay: 5000 },
              removeOnComplete: { age: 86400 },
              removeOnFail: { age: 604800 },
            },
          );
        } else if ((await job.getState()) === 'failed') {
          await prisma.videoProcessing.updateMany({
            where: {
              objectId: record.objectId,
              status: { in: ['PENDING', 'PROCESSING'] },
            },
            data: {
              status: 'FAILED',
              error: job.failedReason,
              completedAt: new Date(),
            },
          });
        }
      }
    } catch (error) {
      logger.error(error);
    } finally {
      if (!stopping)
        timer = setTimeout(() => {
          dispatching = dispatch();
        }, 3000);
    }
  };
  dispatching = dispatch();
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    clearTimeout(timer);
    await dispatching;
    await worker.close();
    await queue.close();
    await app.close();
  };
  process.on('SIGTERM', () => {
    void shutdown();
  });
  process.on('SIGINT', () => {
    void shutdown();
  });
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
