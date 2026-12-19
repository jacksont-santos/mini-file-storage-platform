import { Module } from '@nestjs/common';
import { STORAGE_PROVIDER } from './storage.provider';
import { MinioStorageProvider } from './minio-storage.provider';
@Module({
  providers: [{ provide: STORAGE_PROVIDER, useClass: MinioStorageProvider }],
  exports: [STORAGE_PROVIDER],
})
export class StorageModule {}
