import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import { ENVIRONMENT } from '../src/config/config.module';
import { validateEnvironment } from '../src/config/environment';
import { PrismaService } from '../src/prisma/prisma.service';
import { STORAGE_PROVIDER } from '../src/storage/storage.provider';
import { BucketsService } from '../src/buckets/buckets.service';
import { ObjectsService } from '../src/objects/objects.service';

describe('HTTP validation and API contract (mocked services)', () => {
  let app: INestApplication;
  const bucketId = randomUUID();
  const objectId = randomUUID();
  const objects = {
    upload: jest.fn().mockResolvedValue({ id: objectId }),
    list: jest.fn().mockResolvedValue({ items: [], total: 0 }),
    get: jest.fn(),
    delete: jest.fn(),
    download: jest.fn(),
  };
  const buckets = {
    create: jest.fn().mockResolvedValue({ id: bucketId }),
    list: jest.fn().mockResolvedValue([]),
    get: jest.fn(),
    delete: jest.fn(),
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ENVIRONMENT)
      .useValue(
        validateEnvironment({
          DATABASE_URL: 'postgresql://u:p@localhost/db',
          MINIO_ACCESS_KEY: 'access',
          MINIO_SECRET_KEY: 'secret-password',
          MAX_UPLOAD_SIZE: 8,
        }),
      )
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(STORAGE_PROVIDER)
      .useValue({})
      .overrideProvider(BucketsService)
      .useValue(buckets)
      .overrideProvider(ObjectsService)
      .useValue(objects)
      .compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => jest.clearAllMocks());
  it('exposes a minimal liveness response without configuration', async () => {
    const response = await request(app.getHttpServer())
      .get('/health')
      .expect(200);
    expect(response.body).toEqual({ status: 'ok' });
  });
  it('creates a bucket with 201', async () => {
    await request(app.getHttpServer())
      .post('/buckets')
      .send({ name: 'photos' })
      .expect(201);
  });
  it.each(['UPPER', 'a', 'bad name', '-leading', 'trailing-'])(
    'rejects invalid bucket name %s',
    async (name) => {
      await request(app.getHttpServer())
        .post('/buckets')
        .send({ name })
        .expect(400);
      expect(buckets.create).not.toHaveBeenCalled();
    },
  );
  it('rejects unknown body fields', async () => {
    await request(app.getHttpServer())
      .post('/buckets')
      .send({ name: 'photos', force: true })
      .expect(400);
  });
  it('rejects invalid UUIDs', async () => {
    await request(app.getHttpServer()).get('/buckets/not-a-uuid').expect(400);
  });
  it('accepts a file and key', async () => {
    await request(app.getHttpServer())
      .post(`/buckets/${bucketId}/objects`)
      .field('key', 'a/b.txt')
      .attach('file', Buffer.from('hello'), 'a.txt')
      .expect(201);
    expect(objects.upload).toHaveBeenCalledWith(
      bucketId,
      'a/b.txt',
      expect.objectContaining({ size: 5 }),
    );
  });
  it('rejects a missing file', async () => {
    await request(app.getHttpServer())
      .post(`/buckets/${bucketId}/objects`)
      .field('key', 'a')
      .expect(400);
  });
  it('rejects non-multipart uploads with 415', async () => {
    await request(app.getHttpServer())
      .post(`/buckets/${bucketId}/objects`)
      .send({ file: 'hello' })
      .expect(415);
  });
  it('rejects oversized files with 413 before the service runs', async () => {
    await request(app.getHttpServer())
      .post(`/buckets/${bucketId}/objects`)
      .attach('file', Buffer.alloc(9), 'large.txt')
      .expect(413);
    expect(objects.upload).not.toHaveBeenCalled();
  });
  it('rejects duplicate file fields', async () => {
    await request(app.getHttpServer())
      .post(`/buckets/${bucketId}/objects`)
      .attach('file', Buffer.from('a'), 'a.txt')
      .attach('file', Buffer.from('b'), 'b.txt')
      .expect(400);
  });
  it('rejects an empty logical key', async () => {
    await request(app.getHttpServer())
      .post(`/buckets/${bucketId}/objects`)
      .field('key', '')
      .attach('file', Buffer.from('a'), 'a.txt')
      .expect(400);
  });
  it('rejects a key over 1024 UTF-8 bytes before database insertion', async () => {
    await request(app.getHttpServer())
      .post(`/buckets/${bucketId}/objects`)
      .field('key', '界'.repeat(400))
      .attach('file', Buffer.from('a'), 'a.txt')
      .expect(400);
    expect(objects.upload).not.toHaveBeenCalled();
  });
  it.each(['page=0', 'page=1.5', 'limit=101', 'limit=no', 'page=100000000000'])(
    'rejects invalid pagination %s',
    async (query) => {
      await request(app.getHttpServer())
        .get(`/buckets/${bucketId}/objects?${query}`)
        .expect(400);
    },
  );
  it('applies pagination defaults', async () => {
    await request(app.getHttpServer())
      .get(`/buckets/${bucketId}/objects?prefix=a%2F`)
      .expect(200);
    expect(objects.list).toHaveBeenCalledWith(
      bucketId,
      expect.objectContaining({ page: 1, limit: 20, prefix: 'a/' }),
    );
  });
  it('uses attachment headers and returns the original bytes', async () => {
    objects.download.mockResolvedValue({
      metadata: {
        contentType: 'text/plain',
        size: 5,
        originalName: 'hello.txt',
      },
      stream: Readable.from('hello'),
    });
    const response = await request(app.getHttpServer())
      .get(`/buckets/${bucketId}/objects/${objectId}/download`)
      .expect(200);
    expect(response.headers['content-disposition']).toBe(
      'attachment; filename="hello.txt"',
    );
    expect(response.headers['content-length']).toBe('5');
    expect(response.headers['accept-ranges']).toBe('bytes');
    expect(response.text).toBe('hello');
  });
  it('does not disclose internal errors', async () => {
    buckets.list.mockRejectedValueOnce(new Error('secret database password'));
    const response = await request(app.getHttpServer())
      .get('/buckets')
      .expect(500);
    expect(response.body).toMatchObject({
      statusCode: 500,
      message: 'Internal server error',
      path: '/buckets',
    });
    expect(JSON.stringify(response.body)).not.toContain('secret');
  });
  it('does not disclose download stream failures or retain file headers', async () => {
    const stream = new Readable({
      read() {
        this.destroy(new Error('private storage endpoint'));
      },
    });
    objects.download.mockResolvedValue({
      metadata: {
        contentType: 'text/plain',
        size: 1000,
        originalName: 'hello.txt',
      },
      stream,
    });
    const response = await request(app.getHttpServer())
      .get(`/buckets/${bucketId}/objects/${objectId}/download`)
      .expect(500);
    expect(response.body).toMatchObject({
      statusCode: 500,
      message: 'Internal server error',
    });
    expect(response.headers['content-disposition']).toBeUndefined();
    expect(JSON.stringify(response.body)).not.toContain('private');
  });
  it('documents uploads, pagination, and errors in OpenAPI', async () => {
    const response = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);
    expect(
      response.body.paths['/buckets/{bucketId}/objects'].post.requestBody
        .content['multipart/form-data'],
    ).toBeDefined();
    expect(
      response.body.paths['/buckets/{bucketId}/objects'].post.responses['413'],
    ).toBeDefined();
  });
  it('serves Swagger UI', async () => {
    await request(app.getHttpServer())
      .get('/docs/')
      .expect(200)
      .expect(/swagger-ui/);
  });
  it('serves the client and exposes only public upload limits', async () => {
    await request(app.getHttpServer())
      .get('/')
      .expect(302)
      .expect('Location', '/client/');
    await request(app.getHttpServer())
      .get('/client/')
      .expect(200)
      .expect(/Enviar arquivo/);
    await request(app.getHttpServer())
      .get('/client/app.js')
      .expect(200)
      .expect('X-Content-Type-Options', 'nosniff');
    await request(app.getHttpServer()).get('/client/.env').expect(404);
    const response = await request(app.getHttpServer())
      .get('/client/config')
      .expect(200);
    expect(Object.keys(response.body).sort()).toEqual([
      'maxFileSize',
      'maxPartSize',
      'maxParts',
      'minPartSize',
      'parallelism',
    ]);
    expect(response.body.parallelism).toBe(3);
  });
  it('returns an empty 204 for deletion', async () => {
    const response = await request(app.getHttpServer())
      .delete(`/buckets/${bucketId}`)
      .expect(204);
    expect(response.text).toBe('');
  });
});
