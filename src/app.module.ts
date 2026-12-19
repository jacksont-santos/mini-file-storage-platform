import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module';
import { PrismaModule } from './prisma/prisma.module';
import { BucketsModule } from './buckets/buckets.module';
import { ObjectsModule } from './objects/objects.module';
import { ClientController } from './client/client.controller';
import { HealthController } from './health/health.controller';
@Module({
  imports: [ConfigModule, PrismaModule, BucketsModule, ObjectsModule],
  controllers: [ClientController, HealthController],
})
export class AppModule {}
