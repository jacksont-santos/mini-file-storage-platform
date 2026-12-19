import { videoProcessingData } from '../videos/profiles';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { BucketsService } from '../buckets/buckets.service';
import { HashingStream } from '../common/stream-utils';
import { isDatabaseError } from '../common/database-error';
import { ENVIRONMENT } from '../config/config.module';
import { Environment } from '../config/environment';
import { PrismaService } from '../prisma/prisma.service';
import { STORAGE_PROVIDER, StorageProvider } from '../storage/storage.provider';

@Injectable()
export class StreamingService {
  private readonly logger = new Logger(StreamingService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly buckets: BucketsService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    @Inject(ENVIRONMENT) private readonly env: Environment,
  ) {}
  async upload(
    bucketId: string,
    input: { key: string; originalName: string; contentType: string },
    source: Readable,
    size?: number,
    checksum?: string,
  ) {
    await this.buckets.get(bucketId);
    if (
      await this.prisma.storageObject.findUnique({
        where: { bucketId_key: { bucketId, key: input.key } },
      })
    )
      throw new ConflictException('Object key already exists in this bucket');
    const id = randomUUID();
    const storageKey = `${bucketId}/${id}`;
    const hash = new HashingStream(this.env.MAX_STREAM_SIZE, size, checksum);
    const timeout = AbortSignal.timeout(this.env.TRANSFER_TIMEOUT_MS);
    const started = Date.now();
    const pumping = pipeline(
      Readable.from(source.iterator({ destroyOnReturn: false })),
      hash,
      { signal: timeout },
    );
    const storing = this.storage
      .uploadStream(storageKey, hash, input.contentType, size)
      .catch((error: unknown) => {
        hash.destroy(
          error instanceof Error ? error : new Error('Storage failed'),
        );
        throw error;
      });
    try {
      // Always settle both arms before compensation: a late write must not recreate an orphan.
      const results = await Promise.allSettled([pumping, storing]);
      const failure = results.find((result) => result.status === 'rejected');
      if (failure?.status === 'rejected') throw failure.reason;
      const object = await this.prisma.storageObject.create({
        data: {
          id,
          bucketId,
          ...input,
          storageKey,
          size: hash.bytes,
          checksum: hash.checksum,
          ...videoProcessingData(input.contentType),
        },
      });
      this.logger.log(
        JSON.stringify({
          event: 'stream-upload',
          objectId: id,
          bytesTransferred: hash.bytes,
          duration: Date.now() - started,
        }),
      );
      return object;
    } catch (error) {
      try {
        await this.storage.delete(storageKey);
      } catch {
        this.logger.error(
          `Upload compensation failed; orphaned storageKey=${storageKey}`,
        );
      }
      if (isDatabaseError(error, 'P2002'))
        throw new ConflictException('Object key already exists in this bucket');
      if (isDatabaseError(error, 'P2003'))
        throw new NotFoundException('Bucket no longer exists');
      throw error;
    }
  }
}
