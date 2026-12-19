import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { Client } from 'minio';
import { ENVIRONMENT } from '../config/config.module';
import { Environment } from '../config/environment';
import { StorageProvider } from './storage.provider';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HashingStream } from '../common/stream-utils';

@Injectable()
export class MinioStorageProvider implements StorageProvider, OnModuleInit {
  private readonly client: Client;
  constructor(@Inject(ENVIRONMENT) private readonly environment: Environment) {
    this.client = new Client({
      endPoint: environment.MINIO_ENDPOINT,
      port: environment.MINIO_PORT,
      useSSL: environment.MINIO_USE_SSL,
      accessKey: environment.MINIO_ACCESS_KEY,
      secretKey: environment.MINIO_SECRET_KEY,
      partSize: 8 * 1024 * 1024,
      // A consumed stream cannot be replayed by the SDK's automatic retry.
      retryOptions: { maximumRetryCount: 0 },
    });
  }
  async onModuleInit(): Promise<void> {
    const bucket = this.environment.MINIO_BUCKET;
    if (!(await this.client.bucketExists(bucket))) {
      try {
        await this.client.makeBucket(bucket);
      } catch (error) {
        if (!(
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'BucketAlreadyOwnedByYou'
        ))
          throw error;
      }
    }
  }
  async upload(
    storageKey: string,
    data: Buffer,
    contentType: string,
  ): Promise<void> {
    await this.client.putObject(
      this.environment.MINIO_BUCKET,
      storageKey,
      data,
      data.length,
      { 'Content-Type': contentType },
    );
  }
  download(storageKey: string) {
    return this.client.getObject(this.environment.MINIO_BUCKET, storageKey);
  }
  async uploadStream(
    storageKey: string,
    data: Readable,
    contentType: string,
    size?: number,
  ) {
    await this.client.putObject(
      this.environment.MINIO_BUCKET,
      storageKey,
      data,
      size,
      { 'Content-Type': contentType },
    );
  }
  range(storageKey: string, start: number, length: number) {
    return this.client.getPartialObject(
      this.environment.MINIO_BUCKET,
      storageKey,
      start,
      length,
    );
  }
  async stat(storageKey: string) {
    try {
      return await this.client.statObject(
        this.environment.MINIO_BUCKET,
        storageKey,
      );
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        ['NotFound', 'NoSuchKey'].includes(String(error.code))
      )
        return null;
      throw error;
    }
  }
  initiate(storageKey: string, contentType: string) {
    return this.client.initiateNewMultipartUpload(
      this.environment.MINIO_BUCKET,
      storageKey,
      { 'Content-Type': contentType },
    );
  }
  async uploadPart(
    storageKey: string,
    uploadId: string,
    partNumber: number,
    data: Readable,
    size: number,
    checksum?: string,
  ) {
    // HTTP SigV4 requires the payload digest before transmission. Spool one
    // bounded part to disk, then send a signed file stream (never a whole Buffer).
    const directory = await mkdtemp(join(tmpdir(), 'mini-s3-part-'));
    const path = join(directory, 'part');
    const hash = new HashingStream(
      this.environment.MULTIPART_MAX_PART_SIZE,
      size,
      checksum,
    );
    try {
      await pipeline(data, hash, createWriteStream(path, { flags: 'wx' }));
      const stream = createReadStream(path);
      try {
        // Isolated use of MinIO 8.0.7's typed low-level API; covered by real integration tests.
        const response = await this.client.makeRequestStreamAsync(
          {
            method: 'PUT',
            bucketName: this.environment.MINIO_BUCKET,
            objectName: storageKey,
            query: `uploadId=${encodeURIComponent(uploadId)}&partNumber=${partNumber}`,
            headers: { 'Content-Length': String(hash.bytes) },
          },
          stream,
          this.client.enableSHA256 ? hash.checksum : '',
          [200],
          '',
        );
        const etag = String(response.headers.etag ?? '').replace(/"/g, '');
        for await (const _chunk of response) {
          /* drain response */
        }
        if (!etag) throw new Error('Missing multipart ETag');
        return { etag, size: hash.bytes, checksum: hash.checksum };
      } finally {
        stream.destroy();
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
  async complete(
    storageKey: string,
    uploadId: string,
    parts: { part: number; etag: string }[],
  ) {
    await this.client.completeMultipartUpload(
      this.environment.MINIO_BUCKET,
      storageKey,
      uploadId,
      parts,
    );
  }
  async abort(storageKey: string, uploadId: string) {
    try {
      await this.client.abortMultipartUpload(
        this.environment.MINIO_BUCKET,
        storageKey,
        uploadId,
      );
    } catch (error) {
      if (!(
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'NoSuchUpload'
      ))
        throw error;
    }
  }
  async delete(storageKey: string): Promise<void> {
    await this.client.removeObject(this.environment.MINIO_BUCKET, storageKey);
  }
}
