import { VideosService } from '../videos/videos.service';
import { videoProcessingData } from '../videos/profiles';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  HttpException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { BucketsService } from '../buckets/buckets.service';
import { isDatabaseError } from '../common/database-error';
import { PrismaService } from '../prisma/prisma.service';
import { STORAGE_PROVIDER, StorageProvider } from '../storage/storage.provider';
import { parseRange } from '../common/stream-utils';

export interface UploadFile {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
  size: number;
}
@Injectable()
export class ObjectsService {
  private readonly logger = new Logger(ObjectsService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly buckets: BucketsService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    private readonly videos?: VideosService,
  ) {}
  async upload(
    bucketId: string,
    requestedKey: string | undefined,
    file: UploadFile,
  ) {
    await this.buckets.get(bucketId);
    const id = randomUUID();
    const key = requestedKey ?? id;
    if (
      await this.prisma.storageObject.findUnique({
        where: { bucketId_key: { bucketId, key } },
      })
    )
      throw new ConflictException('Object key already exists in this bucket');
    const storageKey = `${bucketId}/${id}`;
    const data = {
      id,
      bucketId,
      key,
      originalName: file.originalname,
      contentType: file.mimetype || 'application/octet-stream',
      size: file.buffer.length,
      storageKey,
      checksum: createHash('sha256').update(file.buffer).digest('hex'),
    };
    await this.storage.upload(storageKey, file.buffer, data.contentType);
    try {
      return await this.prisma.storageObject.create({
        data: { ...data, ...videoProcessingData(data.contentType) },
      });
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
  async list(
    bucketId: string,
    query: {
      page: number;
      limit: number;
      prefix?: string;
      mediaType?: 'video';
    },
  ) {
    await this.buckets.get(bucketId);
    const where: Prisma.StorageObjectWhereInput = {
      bucketId,
      ...(query.mediaType === 'video'
        ? {
            contentType: {
              startsWith: 'video/',
              mode: Prisma.QueryMode.insensitive,
            },
          }
        : {}),
      ...(query.prefix !== undefined
        ? { key: { startsWith: query.prefix.replace(/[\\%_]/g, '\\$&') } }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction(
      [
        this.prisma.storageObject.findMany({
          where,
          skip: (query.page - 1) * query.limit,
          take: query.limit,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        this.prisma.storageObject.count({ where }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    };
  }
  async get(bucketId: string, id: string) {
    const object = await this.prisma.storageObject.findFirst({
      where: { id, bucketId },
    });
    if (!object) throw new NotFoundException('Object not found in this bucket');
    return object;
  }
  async getByKey(bucketId: string, key: string) {
    await this.buckets.get(bucketId);
    const object = await this.prisma.storageObject.findUnique({
      where: { bucketId_key: { bucketId, key } },
    });
    if (!object) throw new NotFoundException('Object not found in this bucket');
    return object;
  }
  async download(
    bucketId: string,
    id: string,
    rangeHeader?: string,
    onMetadata?: (key: string) => void,
  ) {
    const metadata = await this.get(bucketId, id);
    onMetadata?.(metadata.key);
    let range;
    try {
      range = parseRange(rangeHeader, Number(metadata.size));
    } catch {
      throw new HttpException(
        { message: 'Range not satisfiable', size: Number(metadata.size) },
        416,
      );
    }
    return {
      metadata,
      range,
      stream: range
        ? await this.storage.range(
            metadata.storageKey,
            range.start,
            range.end - range.start + 1,
          )
        : await this.storage.download(metadata.storageKey),
    };
  }
  async delete(bucketId: string, id: string): Promise<void> {
    const object = await this.get(bucketId, id);
    await this.videos?.deleteArtifacts(id);
    // MinIO removal is idempotent: retry can finish metadata deletion after a DB outage.
    await this.storage.delete(object.storageKey);
    try {
      await this.prisma.storageObject.delete({ where: { id } });
    } catch (error) {
      if (!isDatabaseError(error, 'P2025')) throw error;
    }
  }
}
