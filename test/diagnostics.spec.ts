import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { get as httpGet } from 'node:http';
import { AddressInfo } from 'node:net';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import { ENVIRONMENT } from '../src/config/config.module';
import { validateEnvironment } from '../src/config/environment';
import { DiagnosticsService } from '../src/diagnostics/diagnostics.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { STORAGE_PROVIDER } from '../src/storage/storage.provider';

describe('bounded streaming history', () => {
  afterEach(() => jest.useRealTimers());
  it('evicts old entries by capacity and age, and returns copies', () => {
    jest.useFakeTimers();
    const service = new DiagnosticsService();
    const first = service.start({ bucket: 'a', objectId: 'b', method: 'GET' });
    for (let index = 0; index < 500; index++)
      service.start({ bucket: 'a', objectId: 'b', method: 'GET' });
    const rows = service.list({ limit: 500 });
    expect(rows).toHaveLength(500);
    expect(rows.some((row) => row.id === first.id)).toBe(false);
    rows[0]!.bytesWritten = 300;
    expect(service.list({})[0]!.bytesWritten).toBe(0);
    jest.advanceTimersByTime(DiagnosticsService.retentionMs + 1);
    expect(service.list({})).toEqual([]);
  });
  it('filters sessions and scopes by bucket/object', () => {
    const service = new DiagnosticsService();
    service.start({
      bucket: 'a',
      objectId: 'b',
      method: 'GET',
      session: 'one',
    });
    service.start({
      bucket: 'a',
      objectId: 'b',
      method: 'GET',
      session: 'two',
    });
    expect(
      service.list({ bucket: 'a', objectId: 'b', session: 'one' }),
    ).toHaveLength(1);
    expect(service.list({ bucket: 'different' })).toEqual([]);
  });
});

describe('streaming diagnostics HTTP contract', () => {
  let app: INestApplication;
  const bucketId = randomUUID();
  const objectId = randomUUID();
  const object = {
    id: objectId,
    bucketId,
    key: 'videos/ação #1?%.mp4',
    originalName: 'test.mp4',
    size: 10n,
    contentType: 'video/mp4',
    storageKey: 'storage',
  };
  const db = {
    bucket: { findUnique: jest.fn() },
    storageObject: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const storage = { download: jest.fn(), range: jest.fn() };
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ENVIRONMENT)
      .useValue(
        validateEnvironment({
          DATABASE_URL: 'postgresql://u:p@localhost/db',
          MINIO_ACCESS_KEY: 'access',
          MINIO_SECRET_KEY: 'secret-password',
        }),
      )
      .overrideProvider(PrismaService)
      .useValue(db)
      .overrideProvider(STORAGE_PROVIDER)
      .useValue(storage)
      .compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
  });
  beforeEach(() => {
    jest.clearAllMocks();
    db.bucket.findUnique.mockResolvedValue({ id: bucketId });
    db.storageObject.findFirst.mockResolvedValue(object);
    db.storageObject.findUnique.mockResolvedValue(object);
    db.storageObject.findMany.mockResolvedValue([object]);
    db.storageObject.count.mockResolvedValue(1);
    db.$transaction.mockImplementation((queries: Promise<unknown>[]) =>
      Promise.all(queries),
    );
    storage.download.mockImplementation(() =>
      Readable.from(Buffer.from('0123456789')),
    );
    storage.range.mockImplementation(
      (_key: string, start: number, length: number) =>
        Readable.from(
          Buffer.from('0123456789').subarray(start, start + length),
        ),
    );
  });
  afterAll(async () => {
    await app.close();
  });
  const download = `/buckets/${bucketId}/objects/${objectId}/download`;
  it.each([
    [undefined, 200, undefined, 10],
    ['bytes=2-5', 206, 'bytes 2-5/10', 4],
    ['bytes=100-', 416, 'bytes */10', undefined],
  ])(
    'records Range %s, actual status and response headers',
    async (range, status, contentRange, length) => {
      const session = randomUUID();
      const call = request(app.getHttpServer()).get(
        `${download}?diagnosticSession=${session}`,
      );
      if (range) call.set('Range', range);
      const response = await call.expect(status as number);
      const logs = await request(app.getHttpServer())
        .get(`/diagnostics/stream-requests?session=${session}`)
        .expect(200)
        .expect('Cache-Control', 'no-store');
      expect(logs.body).toHaveLength(1);
      expect(logs.body[0]).toMatchObject({
        bucket: bucketId,
        objectId,
        objectKey: object.key,
        method: 'GET',
        statusCode: status,
        state: 'completed',
        bytesWritten: Number(response.headers['content-length']),
      });
      expect(logs.body[0].range).toBe(range);
      expect(logs.body[0].contentRange).toBe(contentRange);
      expect(logs.body[0].contentLength).toBe(
        Number(response.headers['content-length']),
      );
      if (length) expect(logs.body[0].bytesWritten).toBe(length);
      expect(logs.body[0].durationMs).toBeGreaterThanOrEqual(0);
      expect(Date.parse(logs.body[0].timestamp)).not.toBeNaN();
    },
  );
  it('records not-found and stream errors with the status actually sent', async () => {
    const session = randomUUID();
    db.storageObject.findFirst.mockResolvedValueOnce(null);
    await request(app.getHttpServer())
      .get(`${download}?diagnosticSession=${session}`)
      .expect(404);
    storage.download.mockImplementationOnce(
      () =>
        new Readable({
          read() {
            this.destroy(new Error('private'));
          },
        }),
    );
    await request(app.getHttpServer())
      .get(`${download}?diagnosticSession=${session}`)
      .expect(500);
    const logs = await request(app.getHttpServer())
      .get(`/diagnostics/stream-requests?session=${session}`)
      .expect(200);
    expect(
      logs.body.map((row: { statusCode: number }) => row.statusCode),
    ).toEqual([500, 404]);
  });
  it('validates filters and does not record diagnostic polling', async () => {
    await request(app.getHttpServer())
      .get('/diagnostics/stream-requests?limit=501')
      .expect(400);
    await request(app.getHttpServer())
      .get('/diagnostics/stream-requests?bucket=invalid')
      .expect(400);
    const response = await request(app.getHttpServer())
      .get('/diagnostics/stream-requests?session=unused')
      .expect(200);
    expect(response.body).toEqual([]);
  });
  it('exposes active requests and records disconnection without claiming full delivery', async () => {
    const session = randomUUID();
    const size = 8 * 1024 * 1024;
    db.storageObject.findFirst.mockResolvedValueOnce({
      ...object,
      size: BigInt(size),
    });
    storage.download.mockImplementationOnce(() =>
      Readable.from(
        (async function* () {
          for (let index = 0; index < 128; index++) {
            yield Buffer.alloc(65536);
            await new Promise((resolve) => setTimeout(resolve, 5));
          }
        })(),
      ),
    );
    const address = app.getHttpServer().address() as AddressInfo;
    await new Promise<void>((resolve, reject) => {
      const call = httpGet(
        `http://127.0.0.1:${address.port}${download}?diagnosticSession=${session}`,
        (response) => {
          response.once('data', () => {
            const active = app.get(DiagnosticsService).list({ session })[0]!;
            expect(active.state).toBe('streaming');
            expect(active.statusCode).toBe(200);
            expect(active.bytesWritten).toBeGreaterThan(0);
            call.destroy();
            resolve();
          });
        },
      );
      call.on('error', (error) => {
        if (error.message !== 'socket hang up') reject(error);
      });
    });
    for (let attempt = 0; attempt < 50; attempt++) {
      if (
        app.get(DiagnosticsService).list({ session })[0]?.state ===
        'interrupted'
      )
        break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const row = app.get(DiagnosticsService).list({ session })[0]!;
    expect(row.state).toBe('interrupted');
    expect(row.contentLength).toBe(size);
    expect(row.bytesWritten).toBeLessThan(size);
  });
  it('allows the web origin, exposes Range headers even on 416 and handles preflight', async () => {
    await request(app.getHttpServer())
      .options(download)
      .set('Origin', 'http://127.0.0.1:5173')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'Range')
      .expect(204)
      .expect('Access-Control-Allow-Origin', 'http://127.0.0.1:5173');
    const response = await request(app.getHttpServer())
      .get(download)
      .set('Origin', 'http://127.0.0.1:5173')
      .set('Range', 'bytes=100-')
      .expect(416);
    expect(response.headers['access-control-expose-headers']).toContain(
      'Content-Range',
    );
  });
  it('resolves an exact key without treating special characters as path separators', async () => {
    const response = await request(app.getHttpServer())
      .get(`/buckets/${bucketId}/objects/by-key`)
      .query({ key: object.key })
      .expect(200);
    expect(response.body.key).toBe(object.key);
    expect(db.storageObject.findUnique).toHaveBeenCalledWith({
      where: { bucketId_key: { bucketId, key: object.key } },
    });
  });
  it('filters video MIME types before pagination and counting', async () => {
    await request(app.getHttpServer())
      .get(`/buckets/${bucketId}/objects?mediaType=video&page=2&limit=10`)
      .expect(200);
    const where = {
      bucketId,
      contentType: { startsWith: 'video/', mode: 'insensitive' },
    };
    expect(db.storageObject.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where, skip: 10, take: 10 }),
    );
    expect(db.storageObject.count).toHaveBeenCalledWith({ where });
  });
});
