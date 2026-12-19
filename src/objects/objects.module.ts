import { VideosModule } from '../videos/videos.module';
import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { BucketsModule } from '../buckets/buckets.module';
import { ENVIRONMENT } from '../config/config.module';
import { Environment } from '../config/environment';
import { StorageModule } from '../storage/storage.module';
import { ObjectsController } from './objects.controller';
import { ObjectsService } from './objects.service';
import { StreamingController } from './streaming.controller';
import { StreamingService } from './streaming.service';
import { MultipartController } from './multipart.controller';
import { MultipartService } from './multipart.service';
import { DiagnosticsModule } from '../diagnostics/diagnostics.module';
@Module({
  imports: [
    VideosModule,
    DiagnosticsModule,
    BucketsModule,
    StorageModule,
    MulterModule.registerAsync({
      inject: [ENVIRONMENT],
      useFactory: (environment: Environment) => ({
        limits: {
          fileSize: environment.MAX_UPLOAD_SIZE,
          files: 1,
          fields: 1,
          parts: 3,
          fieldSize: 4096,
        },
      }),
    }),
  ],
  controllers: [ObjectsController, StreamingController, MultipartController],
  providers: [ObjectsService, StreamingService, MultipartService],
})
export class ObjectsModule {}
