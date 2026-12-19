import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createHash } from 'node:crypto';
import { HashingStream, parseRange } from '../src/common/stream-utils';
import { StreamingService } from '../src/objects/streaming.service';
import { ObjectsService } from '../src/objects/objects.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { BucketsService } from '../src/buckets/buckets.service';
import { StorageProvider } from '../src/storage/storage.provider';
import { validateEnvironment } from '../src/config/environment';

const env = validateEnvironment({
  DATABASE_URL: 'postgresql://a:b@localhost/db',
  MINIO_ACCESS_KEY: 'abc',
  MINIO_SECRET_KEY: 'abcdefgh',
});
const digest = (data: string) =>
  createHash('sha256').update(data).digest('hex');
const sink = () =>
  new Writable({
    write(_chunk, _enc, cb) {
      cb();
    },
  });
function setup() {
  const db = {
    storageObject: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation(({ data }) => data),
      findFirst: jest.fn().mockResolvedValue({ storageKey: 'key', size: 100n }),
    },
  };
  const buckets = { get: jest.fn() };
  const storage = {
    uploadStream: jest.fn(async (_key: string, stream: Readable) => {
      await pipeline(stream, sink());
    }),
    delete: jest.fn(),
    range: jest.fn().mockResolvedValue(Readable.from('x')),
    download: jest.fn(),
  };
  return {
    db,
    storage,
    service: new StreamingService(
      db as unknown as PrismaService,
      buckets as unknown as BucketsService,
      storage as unknown as StorageProvider,
      env,
    ),
    objects: new ObjectsService(
      db as unknown as PrismaService,
      buckets as unknown as BucketsService,
      storage as unknown as StorageProvider,
    ),
  };
}
describe('stream integrity and bounded flow', () => {
  it('hashes incrementally, including empty streams', async () => {
    for (const data of ['', 'hello']) {
      const hash = new HashingStream(100);
      await pipeline(
        Readable.from([...data].map((c) => Buffer.from(c))),
        hash,
        sink(),
      );
      expect(hash.checksum).toBe(digest(data));
      expect(hash.bytes).toBe(data.length);
    }
  });
  it.each([
    [2, undefined, undefined, 'size limit'],
    [100, 7, undefined, 'Content-Length'],
    [100, 5, '0'.repeat(64), 'SHA-256'],
  ] as const)(
    'rejects limit/length/checksum mismatch',
    async (limit, size, checksum, message) => {
      await expect(
        pipeline(
          Readable.from([Buffer.from('hello')]),
          new HashingStream(limit, size, checksum),
          sink(),
        ),
      ).rejects.toThrow(message);
    },
  );
  it('backpressures a fast producer behind a slow consumer', async () => {
    let produced = 0;
    let consumed = 0;
    let lead = 0;
    const source = new Readable({
      highWaterMark: 16384,
      read() {
        if (produced === 128) return this.push(null);
        produced++;
        lead = Math.max(lead, produced - consumed);
        this.push(Buffer.alloc(16384));
      },
    });
    await pipeline(
      source,
      new HashingStream(4 * 1024 * 1024),
      new Writable({
        highWaterMark: 16384,
        write(_chunk, _enc, cb) {
          setTimeout(() => {
            consumed++;
            cb();
          }, 1);
        },
      }),
    );
    expect(lead).toBeLessThan(16);
    expect(consumed).toBe(128);
  });
  it('stores metadata only after stream/checksum/storage success', async () => {
    const { service, db } = setup();
    const result = await service.upload(
      'bucket',
      { key: 'a', originalName: 'a', contentType: 'text/plain' },
      Readable.from([Buffer.from('hello')]),
      5,
      digest('hello'),
    );
    expect(result).toMatchObject({ checksum: digest('hello'), size: 5 });
    expect(db.storageObject.create).toHaveBeenCalledTimes(1);
  });
  it.each(['source', 'storage', 'database', 'checksum'])(
    'compensates %s failure without a valid object',
    async (kind) => {
      const { service, db, storage } = setup();
      const source =
        kind === 'source'
          ? new Readable({
              read() {
                this.destroy(new Error('source failed'));
              },
            })
          : Readable.from([Buffer.from('hello')]);
      if (kind === 'storage')
        storage.uploadStream.mockRejectedValue(new Error('storage failed'));
      if (kind === 'database')
        db.storageObject.create.mockRejectedValue(new Error('database failed'));
      await expect(
        service.upload(
          'bucket',
          { key: 'a', originalName: 'a', contentType: 'text/plain' },
          source,
          5,
          kind === 'checksum' ? '0'.repeat(64) : undefined,
        ),
      ).rejects.toThrow();
      expect(storage.delete).toHaveBeenCalledTimes(1);
      if (kind !== 'database')
        expect(db.storageObject.create).not.toHaveBeenCalled();
    },
  );
});
describe('single byte ranges', () => {
  it.each([
    ['bytes=0-9', 0, 9],
    ['bytes=90-', 90, 99],
    ['bytes=90-999', 90, 99],
  ])('parses %s', (header, start, end) => {
    expect(parseRange(header as string, 100)).toEqual({ start, end });
  });
  it.each([
    'bytes=100-',
    'bytes=9-2',
    'bytes=-5',
    'bytes=0-1,3-4',
    'items=0-1',
    'bytes=9007199254740992-',
  ])('rejects %s', (header) => expect(() => parseRange(header, 100)).toThrow());
  it('rejects any range on an empty object', () =>
    expect(() => parseRange('bytes=0-', 0)).toThrow());
  it('requests only the selected interval from storage', async () => {
    const { objects, storage } = setup();
    await objects.download('bucket', 'id', 'bytes=10-29');
    expect(storage.range).toHaveBeenCalledWith('key', 10, 20);
    expect(storage.download).not.toHaveBeenCalled();
    await expect(
      objects.download('bucket', 'id', 'bytes=100-'),
    ).rejects.toMatchObject({ status: 416 });
  });
});
