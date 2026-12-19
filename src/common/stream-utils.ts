import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Transform, TransformCallback } from 'node:stream';

/** Bounded Transform: hashing never retains preceding chunks. */
export class HashingStream extends Transform {
  bytes = 0;
  checksum = '';
  private readonly hash = createHash('sha256');
  constructor(
    private readonly limit: number,
    private readonly expectedSize?: number,
    private readonly expectedChecksum?: string,
  ) {
    super();
  }
  _transform(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: TransformCallback,
  ) {
    this.bytes += chunk.length;
    if (this.bytes > this.limit)
      return callback(
        new PayloadTooLargeException('Transfer exceeds configured size limit'),
      );
    this.hash.update(chunk);
    callback(null, chunk);
  }
  _flush(callback: TransformCallback) {
    this.checksum = this.hash.digest('hex');
    if (this.expectedSize !== undefined && this.bytes !== this.expectedSize)
      return callback(new BadRequestException('Content-Length mismatch'));
    if (this.expectedChecksum && this.checksum !== this.expectedChecksum)
      return callback(new BadRequestException('SHA-256 mismatch'));
    callback();
  }
}

export function validateChecksum(value?: string) {
  if (value !== undefined && !/^[a-f0-9]{64}$/.test(value))
    throw new BadRequestException('Checksum must be lowercase SHA-256 hex');
}
export function validateMetadata(key: string, name: string, type: string) {
  if (!key || Buffer.byteLength(key) > 1024 || /[\x00-\x1f\x7f]/.test(key))
    throw new BadRequestException('Invalid object key');
  if (!name || name.length > 255 || /[\x00-\x1f\x7f]/.test(name))
    throw new BadRequestException('Invalid original filename');
  if (
    !type ||
    type.length > 255 ||
    !/^[\w!#$&^.+-]+\/[\w!#$&^.+-]+(?:;[^\r\n]*)?$/.test(type)
  )
    throw new BadRequestException('Invalid content type');
}

export function parseRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | undefined {
  if (header === undefined) return undefined;
  const match = /^bytes=(\d+)-(\d*)$/.exec(header);
  if (!match) throw new Error('Invalid range');
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : size - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start >= size ||
    end < start
  )
    throw new Error('Unsatisfiable range');
  return { start, end: Math.min(end, size - 1) };
}
