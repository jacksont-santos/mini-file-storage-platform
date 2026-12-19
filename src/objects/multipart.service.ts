import { videoProcessingData } from '../videos/profiles';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { BucketsService } from '../buckets/buckets.service';
import { HashingStream } from '../common/stream-utils';
import { isDatabaseError } from '../common/database-error';
import { ENVIRONMENT } from '../config/config.module';
import { Environment } from '../config/environment';
import { PrismaService } from '../prisma/prisma.service';
import { STORAGE_PROVIDER, StorageProvider } from '../storage/storage.provider';

@Injectable()
export class MultipartService {
  private readonly logger = new Logger(MultipartService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly buckets: BucketsService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    @Inject(ENVIRONMENT) private readonly env: Environment,
  ) {}
  async initiate(
    bucketId: string,
    input: {
      key: string;
      originalName: string;
      contentType: string;
      expectedParts: number;
      checksum?: string;
    },
  ) {
    await this.buckets.get(bucketId);
    if (input.expectedParts > this.env.MULTIPART_MAX_PARTS)
      throw new BadRequestException('Too many parts');
    if (
      await this.prisma.storageObject.findUnique({
        where: { bucketId_key: { bucketId, key: input.key } },
      })
    )
      throw new ConflictException('Object key already exists');
    const id = randomUUID();
    const storageKey = `${bucketId}/${id}`;
    const storageUploadId = await this.storage.initiate(
      storageKey,
      input.contentType,
    );
    try {
      const upload = await this.prisma.multipartUpload.create({
        data: { id, bucketId, storageKey, storageUploadId, ...input },
      });
      return this.publicSession(upload);
    } catch (error) {
      try {
        await this.storage.abort(storageKey, storageUploadId);
      } catch {
        this.logger.error(
          `Initiate compensation failed; storageKey=${storageKey} storageUploadId=${storageUploadId}`,
        );
      }
      if (isDatabaseError(error, 'P2003'))
        throw new NotFoundException('Bucket no longer exists');
      throw error;
    }
  }
  private publicSession<
    T extends { storageUploadId: string; storageKey: string },
  >(upload: T) {
    const {
      storageUploadId: _providerId,
      storageKey: _storageKey,
      ...result
    } = upload;
    return result;
  }
  async get(id: string) {
    const upload = await this.prisma.multipartUpload.findUnique({
      where: { id },
      include: { parts: { orderBy: { partNumber: 'asc' } } },
    });
    if (!upload) throw new NotFoundException('Multipart upload not found');
    return this.publicSession(upload);
  }
  private async lock(tx: Prisma.TransactionClient, id: string, shared = false) {
    const rows = shared
      ? await tx.$queryRaw<
          { locked: boolean }[]
        >`SELECT pg_try_advisory_xact_lock_shared(hashtextextended(${`upload:${id}`}, 0)) AS locked`
      : await tx.$queryRaw<
          { locked: boolean }[]
        >`SELECT pg_try_advisory_xact_lock(hashtextextended(${`upload:${id}`}, 0)) AS locked`;
    if (!rows[0]?.locked)
      throw new ConflictException(
        'Upload is busy; retry after the active operation',
      );
    const upload = await tx.multipartUpload.findUnique({ where: { id } });
    if (!upload) throw new NotFoundException('Multipart upload not found');
    return upload;
  }
  async part(
    id: string,
    partNumber: number,
    source: Readable,
    size: number,
    checksum?: string,
  ) {
    if (
      !Number.isInteger(partNumber) ||
      partNumber < 1 ||
      partNumber > this.env.MULTIPART_MAX_PARTS
    )
      throw new BadRequestException('Invalid part number');
    if (size <= 0) throw new BadRequestException('Parts must not be empty');
    if (size > this.env.MULTIPART_MAX_PART_SIZE)
      throw new PayloadTooLargeException('Part exceeds maximum size');
    return this.prisma.$transaction(
      async (tx) => {
        const upload = await this.lock(tx, id, true);
        if (upload.status !== 'PENDING')
          throw new ConflictException('Upload is not pending');
        if (partNumber > upload.expectedParts)
          throw new BadRequestException('Part exceeds expectedParts');
        if (
          partNumber < upload.expectedParts &&
          size < this.env.MULTIPART_MIN_PART_SIZE
        )
          throw new BadRequestException(
            'Non-final part is smaller than minimum',
          );
        // Different parts hold shared session locks. Same-number requests compete
        // for this exclusive transaction lock across all API processes.
        const rows = await tx.$queryRaw<
          { locked: boolean }[]
        >`SELECT pg_try_advisory_xact_lock(hashtextextended(${`part:${id}:${partNumber}`}, 0)) AS locked`;
        if (!rows[0]?.locked)
          throw new ConflictException('Part is being uploaded');
        if (
          await tx.multipartUploadPart.findUnique({
            where: { uploadId_partNumber: { uploadId: id, partNumber } },
          })
        )
          throw new ConflictException(
            'Part already confirmed; inspect upload status',
          );
        const stream = Readable.from(
          source.iterator({ destroyOnReturn: false }),
        );
        const timer = setTimeout(
          () => stream.destroy(new Error('Part transfer timeout')),
          this.env.TRANSFER_TIMEOUT_MS,
        );
        const started = Date.now();
        try {
          const result = await this.storage.uploadPart(
            upload.storageKey,
            upload.storageUploadId,
            partNumber,
            stream,
            size,
            checksum,
          );
          const part = await tx.multipartUploadPart.create({
            data: { uploadId: id, partNumber, ...result },
          });
          this.logger.log(
            JSON.stringify({
              event: 'multipart-part',
              uploadId: id,
              partNumber,
              bytesTransferred: result.size,
              duration: Date.now() - started,
            }),
          );
          return part;
        } finally {
          clearTimeout(timer);
          stream.destroy();
        }
      },
      { timeout: this.env.TRANSFER_TIMEOUT_MS + 60000, maxWait: 5000 },
    );
  }
  async complete(id: string) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const upload = await this.lock(tx, id);
          if (upload.status === 'COMPLETED') {
            const object = await tx.storageObject.findUnique({ where: { id } });
            if (!object)
              throw new NotFoundException('Completed object has been deleted');
            return object;
          }
          if (upload.status !== 'PENDING')
            throw new ConflictException('Upload is not pending');
          const parts = await tx.multipartUploadPart.findMany({
            where: { uploadId: id },
            orderBy: { partNumber: 'asc' },
          });
          if (
            parts.length !== upload.expectedParts ||
            parts.some((part, index) => part.partNumber !== index + 1)
          )
            throw new BadRequestException('Missing parts');
          const size = parts.reduce((sum, part) => sum + Number(part.size), 0);
          if (size > this.env.MAX_STREAM_SIZE)
            throw new PayloadTooLargeException('Object exceeds maximum size');
          if (
            await tx.storageObject.findUnique({
              where: {
                bucketId_key: { bucketId: upload.bucketId, key: upload.key },
              },
            })
          )
            throw new ConflictException('Object key already exists');
          // Recovery: a previous completion may have reached MinIO before the DB
          // failed. Its unique storageKey is immutable under the session lock.
          if (!(await this.storage.stat(upload.storageKey)))
            await this.storage.complete(
              upload.storageKey,
              upload.storageUploadId,
              parts.map((part) => ({ part: part.partNumber, etag: part.etag })),
            );
          const hash = new HashingStream(
            this.env.MAX_STREAM_SIZE,
            size,
            upload.checksum ?? undefined,
          );
          await pipeline(
            await this.storage.download(upload.storageKey),
            hash,
            new Writable({
              write(_chunk, _encoding, callback) {
                callback();
              },
            }),
            { signal: AbortSignal.timeout(this.env.TRANSFER_TIMEOUT_MS) },
          );
          const object = await tx.storageObject.create({
            data: {
              id,
              bucketId: upload.bucketId,
              key: upload.key,
              storageKey: upload.storageKey,
              contentType: upload.contentType,
              originalName: upload.originalName,
              size,
              checksum: hash.checksum,
              ...videoProcessingData(upload.contentType),
            },
          });
          await tx.multipartUpload.update({
            where: { id },
            data: { status: 'COMPLETED', completedAt: new Date() },
          });
          return object;
        },
        { timeout: this.env.TRANSFER_TIMEOUT_MS + 60000, maxWait: 5000 },
      );
    } catch (error) {
      if (isDatabaseError(error, 'P2002'))
        throw new ConflictException('Object key already exists');
      throw error;
    }
  }
  async abort(id: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const upload = await this.lock(tx, id);
        if (upload.status === 'COMPLETED')
          throw new ConflictException('Upload is completed');
        if (upload.status === 'ABORTED') return;
        await this.storage.abort(upload.storageKey, upload.storageUploadId);
        // Also removes a final binary left by a failed complete/database commit.
        await this.storage.delete(upload.storageKey);
        await tx.multipartUploadPart.deleteMany({ where: { uploadId: id } });
        await tx.multipartUpload.update({
          where: { id },
          data: { status: 'ABORTED' },
        });
      },
      { timeout: this.env.TRANSFER_TIMEOUT_MS + 60000, maxWait: 5000 },
    );
  }
}
