import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { VideosService } from './videos.service';
import { VideosController } from './videos.controller';
@Module({
  imports: [StorageModule],
  providers: [VideosService],
  controllers: [VideosController],
  exports: [VideosService],
})
export class VideosModule {}
