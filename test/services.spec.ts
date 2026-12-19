import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { BucketsService } from '../src/buckets/buckets.service';
import { ObjectsService } from '../src/objects/objects.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { StorageProvider } from '../src/storage/storage.provider';

const bucket = {
  id: 'b',
  name: 'photos',
  createdAt: new Date(),
  updatedAt: new Date(),
};
const object = {
  id: 'o',
  bucketId: 'b',
  key: 'users/avatar.txt',
  storageKey: 'b/o',
  originalName: 'avatar.txt',
  contentType: 'text/plain',
  size: 5,
  checksum: 'abc',
  createdAt: new Date(),
  updatedAt: new Date(),
};
const dbError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('database failure', {
    code,
    clientVersion: '6.19.3',
  });

function setup() {
  const db = {
    bucket: {
      create: jest.fn().mockResolvedValue(bucket),
      findUnique: jest.fn().mockResolvedValue(bucket),
      findMany: jest.fn().mockResolvedValue([bucket]),
      delete: jest.fn().mockResolvedValue(bucket),
    },
    storageObject: {
      create: jest.fn().mockResolvedValue(object),
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue(object),
      findMany: jest.fn().mockResolvedValue([object]),
      count: jest.fn().mockResolvedValue(1),
      delete: jest.fn().mockResolvedValue(object),
    },
    multipartUpload: { deleteMany: jest.fn() },
    $transaction: jest.fn(),
  };
  db.$transaction.mockImplementation(
    (queries: Promise<unknown>[] | ((tx: unknown) => Promise<unknown>)) =>
      typeof queries === 'function' ? queries(db) : Promise.all(queries),
  );
  const storage: jest.Mocked<StorageProvider> = {
    uploadStream: jest.fn(),
    range: jest.fn(),
    stat: jest.fn(),
    initiate: jest.fn(),
    uploadPart: jest.fn(),
    complete: jest.fn(),
    abort: jest.fn(),
    upload: jest.fn().mockResolvedValue(undefined),
    download: jest.fn().mockResolvedValue(Readable.from('hello')),
    delete: jest.fn().mockResolvedValue(undefined),
  };
  const prisma = db as unknown as PrismaService;
  const buckets = new BucketsService(prisma);
  return {
    db,
    storage,
    buckets,
    objects: new ObjectsService(prisma, buckets, storage),
  };
}

describe('BucketsService', () => {
  it('creates a bucket', async () => {
    const { buckets } = setup();
    expect(await buckets.create({ name: 'photos' })).toEqual(bucket);
  });
  it('rejects duplicate names', async () => {
    const { db, buckets } = setup();
    db.bucket.create.mockRejectedValue(dbError('P2002'));
    await expect(buckets.create({ name: 'photos' })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
  it('gets and lists buckets', async () => {
    const { buckets } = setup();
    expect(await buckets.get('b')).toEqual(bucket);
    expect(await buckets.list()).toEqual([bucket]);
  });
  it('reports missing buckets', async () => {
    const { db, buckets } = setup();
    db.bucket.findUnique.mockResolvedValue(null);
    await expect(buckets.get('b')).rejects.toBeInstanceOf(NotFoundException);
  });
  it('deletes an empty bucket', async () => {
    const { db, buckets } = setup();
    await buckets.delete('b');
    expect(db.bucket.delete).toHaveBeenCalledWith({ where: { id: 'b' } });
  });
  it('uses the foreign key to reject a non-empty bucket, including concurrent uploads', async () => {
    const { db, buckets } = setup();
    db.bucket.delete.mockRejectedValue(dbError('P2003'));
    await expect(buckets.delete('b')).rejects.toBeInstanceOf(ConflictException);
  });
  it('reports a missing bucket on delete', async () => {
    const { db, buckets } = setup();
    db.bucket.delete.mockRejectedValue(dbError('P2025'));
    await expect(buckets.delete('b')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('ObjectsService', () => {
  const file = {
    originalname: 'avatar.txt',
    mimetype: 'text/plain',
    buffer: Buffer.from('hello'),
    size: 5,
  };
  it('uploads bytes and persists SHA-256 metadata with a separate physical key', async () => {
    const { db, storage, objects } = setup();
    await objects.upload('b', 'users/avatar.txt', file);
    expect(storage.upload).toHaveBeenCalledWith(
      expect.stringMatching(/^b\//),
      file.buffer,
      'text/plain',
    );
    expect(db.storageObject.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        bucketId: 'b',
        key: 'users/avatar.txt',
        size: 5,
        checksum: createHash('sha256').update('hello').digest('hex'),
      }),
    });
  });
  it('generates an opaque logical key when omitted', async () => {
    const { db, objects } = setup();
    await objects.upload('b', undefined, file);
    expect(db.storageObject.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        key: expect.stringMatching(/^[0-9a-f-]{36}$/),
      }),
    });
  });
  it('rejects a duplicate key before uploading', async () => {
    const { db, storage, objects } = setup();
    db.storageObject.findUnique.mockResolvedValue(object);
    await expect(objects.upload('b', object.key, file)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(storage.upload).not.toHaveBeenCalled();
  });
  it('does not save metadata when storage fails', async () => {
    const { db, storage, objects } = setup();
    storage.upload.mockRejectedValue(new Error('offline'));
    await expect(objects.upload('b', 'key', file)).rejects.toThrow();
    expect(db.storageObject.create).not.toHaveBeenCalled();
  });
  it.each(['P2002', 'P2003', 'P1001'])(
    'compensates when metadata persistence fails: %s',
    async (code) => {
      const { db, storage, objects } = setup();
      db.storageObject.create.mockRejectedValue(dbError(code));
      await expect(objects.upload('b', 'key', file)).rejects.toThrow();
      expect(storage.delete).toHaveBeenCalledWith(
        storage.upload.mock.calls[0]?.[0],
      );
    },
  );
  it('preserves the original failure if compensation also fails', async () => {
    const { db, storage, objects } = setup();
    db.storageObject.create.mockRejectedValue(dbError('P2002'));
    storage.delete.mockRejectedValue(new Error('offline'));
    await expect(objects.upload('b', 'key', file)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
  it('lists a stable page filtered by prefix', async () => {
    const { db, objects } = setup();
    const result = await objects.list('b', {
      page: 2,
      limit: 10,
      prefix: 'users/',
    });
    expect(db.storageObject.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { bucketId: 'b', key: { startsWith: 'users/' } },
        skip: 10,
        take: 10,
      }),
    );
    expect(result).toMatchObject({
      items: [object],
      total: 1,
      page: 2,
      limit: 10,
    });
  });
  it('escapes SQL wildcard characters in literal prefixes', async () => {
    const { db, objects } = setup();
    await objects.list('b', { page: 1, limit: 20, prefix: 'a_%\\' });
    expect(db.storageObject.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { bucketId: 'b', key: { startsWith: 'a\\_\\%\\\\' } },
      }),
    );
  });
  it('scopes metadata lookup to the requested bucket', async () => {
    const { db, objects } = setup();
    expect(await objects.get('b', 'o')).toEqual(object);
    expect(db.storageObject.findFirst).toHaveBeenCalledWith({
      where: { id: 'o', bucketId: 'b' },
    });
  });
  it('returns 404 for an object in another bucket', async () => {
    const { db, objects } = setup();
    db.storageObject.findFirst.mockResolvedValue(null);
    await expect(objects.get('other', 'o')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
  it('downloads through the provider', async () => {
    const { storage, objects } = setup();
    const result = await objects.download('b', 'o');
    expect(result.metadata).toEqual(object);
    expect(storage.download).toHaveBeenCalledWith('b/o');
  });
  it('removes bytes before metadata', async () => {
    const { db, storage, objects } = setup();
    await objects.delete('b', 'o');
    expect(storage.delete.mock.invocationCallOrder[0]).toBeLessThan(
      db.storageObject.delete.mock.invocationCallOrder[0]!,
    );
  });
  it('keeps metadata if storage deletion fails', async () => {
    const { db, storage, objects } = setup();
    storage.delete.mockRejectedValue(new Error('offline'));
    await expect(objects.delete('b', 'o')).rejects.toThrow();
    expect(db.storageObject.delete).not.toHaveBeenCalled();
  });
});
