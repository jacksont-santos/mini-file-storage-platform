import { Readable } from 'node:stream';
import { MultipartService } from '../src/objects/multipart.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { BucketsService } from '../src/buckets/buckets.service';
import { StorageProvider } from '../src/storage/storage.provider';
import { validateEnvironment } from '../src/config/environment';

const env = validateEnvironment({
  DATABASE_URL: 'postgresql://a:b@localhost/db',
  MINIO_ACCESS_KEY: 'abc',
  MINIO_SECRET_KEY: 'abcdefgh',
});
function setup() {
  const upload = {
    id: 'id',
    bucketId: 'bucket',
    key: 'key',
    storageKey: 'physical',
    storageUploadId: 'provider-id',
    expectedParts: 1,
    status: 'PENDING',
    contentType: 'text/plain',
    originalName: 'file',
  };
  const db = {
    $transaction: jest.fn(),
    $queryRaw: jest.fn().mockResolvedValue([{ locked: true }]),
    multipartUpload: {
      create: jest.fn().mockResolvedValue(upload),
      findUnique: jest.fn().mockResolvedValue(upload),
      update: jest.fn(),
    },
    multipartUploadPart: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
      findMany: jest
        .fn()
        .mockResolvedValue([{ partNumber: 1, size: 2n, etag: 'etag' }]),
      deleteMany: jest.fn(),
    },
    storageObject: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
    },
  };
  db.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) =>
    fn(db),
  );
  const storage = {
    initiate: jest.fn().mockResolvedValue('provider-id'),
    abort: jest.fn(),
    delete: jest.fn(),
    uploadPart: jest
      .fn()
      .mockResolvedValue({ etag: 'etag', size: 2, checksum: 'hash' }),
    complete: jest.fn(),
    stat: jest.fn().mockResolvedValue(null),
    download: jest
      .fn()
      .mockImplementation(() => Readable.from([Buffer.from('ok')])),
  };
  const service = new MultipartService(
    db as unknown as PrismaService,
    { get: jest.fn() } as unknown as BucketsService,
    storage as unknown as StorageProvider,
    env,
  );
  return { db, storage, service, upload };
}
describe('multipart failure boundaries', () => {
  it('compensates an initiation database failure', async () => {
    const { db, storage, service } = setup();
    db.multipartUpload.create.mockRejectedValue(new Error('db failed'));
    await expect(
      service.initiate('bucket', {
        key: 'key',
        contentType: 'text/plain',
        originalName: 'file',
        expectedParts: 1,
      }),
    ).rejects.toThrow('db failed');
    expect(storage.abort).toHaveBeenCalledWith(
      expect.any(String),
      'provider-id',
    );
  });
  it('does not confirm a part after storage failure', async () => {
    const { db, storage, service } = setup();
    storage.uploadPart.mockRejectedValue(new Error('storage failed'));
    await expect(service.part('id', 1, Readable.from('ok'), 2)).rejects.toThrow(
      'storage failed',
    );
    expect(db.multipartUploadPart.create).not.toHaveBeenCalled();
  });
  it('does not publish an object or terminal state after completion failure', async () => {
    const { db, storage, service } = setup();
    storage.complete.mockRejectedValue(new Error('storage failed'));
    await expect(service.complete('id')).rejects.toThrow('storage failed');
    expect(db.storageObject.create).not.toHaveBeenCalled();
    expect(db.multipartUpload.update).not.toHaveBeenCalled();
  });
  it('leaves an abort retryable when storage fails', async () => {
    const { db, storage, service } = setup();
    storage.abort.mockRejectedValue(new Error('storage failed'));
    await expect(service.abort('id')).rejects.toThrow('storage failed');
    expect(db.multipartUpload.update).not.toHaveBeenCalled();
  });
  it('blocks complete/abort while a part operation holds its session lock', async () => {
    const { db, storage, service } = setup();
    db.$queryRaw.mockResolvedValue([{ locked: false }]);
    await expect(service.complete('id')).rejects.toMatchObject({ status: 409 });
    await expect(service.abort('id')).rejects.toMatchObject({ status: 409 });
    expect(storage.complete).not.toHaveBeenCalled();
    expect(storage.abort).not.toHaveBeenCalled();
  });
  it('rejects final checksum mismatch without creating metadata', async () => {
    const { db, service, upload } = setup();
    db.multipartUpload.findUnique.mockResolvedValue({
      ...upload,
      checksum: '0'.repeat(64),
    });
    await expect(service.complete('id')).rejects.toThrow('SHA-256');
    expect(db.storageObject.create).not.toHaveBeenCalled();
  });
});
