import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { StorageObject } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { Client } from 'minio';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import { ENVIRONMENT } from '../src/config/config.module';
import { validateEnvironment } from '../src/config/environment';
import { PrismaService } from '../src/prisma/prisma.service';

describe('real PostgreSQL + MinIO integration', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let minio: Client;
  const buckets: string[] = [];
  const environment = validateEnvironment({
    ...process.env,
    MAX_UPLOAD_SIZE: 1024,
  });
  const prefix = `test-${randomUUID()}`;
  async function createBucket(suffix: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/buckets')
      .send({ name: `${prefix}-${suffix}` })
      .expect(201);
    const id = String(response.body.id);
    buckets.push(id);
    return id;
  }
  async function upload(
    bucketId: string,
    key: string,
    bytes = Buffer.from('hello object storage'),
  ): Promise<StorageObject> {
    const response = await request(app.getHttpServer())
      .post(`/buckets/${bucketId}/objects`)
      .field('key', key)
      .attach('file', bytes, {
        filename: 'hello.txt',
        contentType: 'text/plain',
      })
      .expect(201);
    return response.body as StorageObject;
  }
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ENVIRONMENT)
      .useValue(environment)
      .compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    minio = new Client({
      endPoint: environment.MINIO_ENDPOINT,
      port: environment.MINIO_PORT,
      useSSL: environment.MINIO_USE_SSL,
      accessKey: environment.MINIO_ACCESS_KEY,
      secretKey: environment.MINIO_SECRET_KEY,
    });
  });
  afterAll(async () => {
    // Only delete fixtures created by this run; never reset a developer database.
    if (prisma && minio) {
      for (const bucketId of buckets) {
        for (const object of await prisma.storageObject.findMany({
          where: { bucketId },
        }))
          await minio.removeObject(environment.MINIO_BUCKET, object.storageKey);
        await prisma.storageObject.deleteMany({ where: { bucketId } });
        await prisma.bucket.deleteMany({ where: { id: bucketId } });
      }
    }
    await app?.close();
  });
  it('completes the full bucket/upload/query/download/delete lifecycle', async () => {
    const bucketId = await createBucket('lifecycle');
    await request(app.getHttpServer())
      .post('/buckets')
      .send({ name: `${prefix}-lifecycle` })
      .expect(409);
    const bucketList = await request(app.getHttpServer())
      .get('/buckets')
      .expect(200);
    expect(bucketList.body).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: bucketId })]),
    );
    await request(app.getHttpServer()).get(`/buckets/${bucketId}`).expect(200);
    const data = Buffer.from('hello object storage');
    const object = await upload(bucketId, 'users/123/hello.txt', data);
    const checksum = createHash('sha256').update(data).digest('hex');
    expect(object.checksum).toBe(checksum);
    expect(
      await prisma.storageObject.findUnique({ where: { id: object.id } }),
    ).toMatchObject({ bucketId, checksum, size: BigInt(data.length) });
    expect(
      await minio.statObject(environment.MINIO_BUCKET, object.storageKey),
    ).toMatchObject({ size: data.length });
    const storedStream = await minio.getObject(
      environment.MINIO_BUCKET,
      object.storageKey,
    );
    const chunks: Buffer[] = [];
    for await (const chunk of storedStream)
      chunks.push(Buffer.from(chunk as Uint8Array));
    expect(Buffer.concat(chunks)).toEqual(data);
    await request(app.getHttpServer())
      .delete(`/buckets/${bucketId}`)
      .expect(409);
    await request(app.getHttpServer())
      .post(`/buckets/${bucketId}/objects`)
      .field('key', object.key)
      .attach('file', data, 'hello.txt')
      .expect(409);
    const list = await request(app.getHttpServer())
      .get(`/buckets/${bucketId}/objects?prefix=users%2F123%2F&limit=1&page=1`)
      .expect(200);
    expect(list.body).toMatchObject({
      total: 1,
      page: 1,
      limit: 1,
      items: [expect.objectContaining({ id: object.id })],
    });
    const secondPage = await request(app.getHttpServer())
      .get(`/buckets/${bucketId}/objects?limit=1&page=2`)
      .expect(200);
    expect(secondPage.body.items).toEqual([]);
    const metadata = await request(app.getHttpServer())
      .get(`/buckets/${bucketId}/objects/${object.id}`)
      .expect(200);
    expect(metadata.body.checksum).toBe(checksum);
    const download = await request(app.getHttpServer())
      .get(`/buckets/${bucketId}/objects/${object.id}/download`)
      .expect(200);
    expect(createHash('sha256').update(download.text).digest('hex')).toBe(
      checksum,
    );
    await request(app.getHttpServer())
      .delete(`/buckets/${bucketId}/objects/${object.id}`)
      .expect(204);
    expect(
      await prisma.storageObject.findUnique({ where: { id: object.id } }),
    ).toBeNull();
    await expect(
      minio.statObject(environment.MINIO_BUCKET, object.storageKey),
    ).rejects.toMatchObject({ code: 'NotFound' });
    await request(app.getHttpServer())
      .delete(`/buckets/${bucketId}`)
      .expect(204);
    await request(app.getHttpServer()).get(`/buckets/${bucketId}`).expect(404);
  });
  it('allows the same logical key in different buckets and enforces bucket isolation', async () => {
    const first = await createBucket('first');
    const second = await createBucket('second');
    const one = await upload(first, 'same.txt');
    const two = await upload(second, 'same.txt');
    expect(one.storageKey).not.toBe(two.storageKey);
    for (const suffix of ['', '/download'])
      await request(app.getHttpServer())
        .get(`/buckets/${second}/objects/${one.id}${suffix}`)
        .expect(404);
    await request(app.getHttpServer())
      .delete(`/buckets/${second}/objects/${one.id}`)
      .expect(404);
  });
  it('filters literal wildcard prefixes without matching unrelated keys', async () => {
    const bucketId = await createBucket('prefix');
    for (const key of ['a_%/one', 'a_%/two', 'abc/three', 'a\\/four'])
      await upload(bucketId, key);
    const result = await request(app.getHttpServer())
      .get(`/buckets/${bucketId}/objects`)
      .query({ prefix: 'a_%/' })
      .expect(200);
    expect(result.body.total).toBe(2);
    const backslash = await request(app.getHttpServer())
      .get(`/buckets/${bucketId}/objects`)
      .query({ prefix: 'a\\/' })
      .expect(200);
    expect(backslash.body.total).toBe(1);
  });
  it('rejects oversized uploads without metadata and accepts empty files', async () => {
    const bucketId = await createBucket('limits');
    await request(app.getHttpServer())
      .post(`/buckets/${bucketId}/objects`)
      .attach('file', Buffer.alloc(1025), 'too-large.bin')
      .expect(413);
    expect(await prisma.storageObject.count({ where: { bucketId } })).toBe(0);
    const empty = await upload(bucketId, 'empty.txt', Buffer.alloc(0));
    expect(empty.size).toBe(0);
    await request(app.getHttpServer())
      .get(`/buckets/${bucketId}/objects/${empty.id}/download`)
      .expect(200)
      .expect('Content-Length', '0');
  });
  it('resolves concurrent duplicate uploads with one winner and no orphaned binary', async () => {
    const bucketId = await createBucket('race');
    const responses = await Promise.all(
      [1, 2].map(() =>
        request(app.getHttpServer())
          .post(`/buckets/${bucketId}/objects`)
          .field('key', 'race.txt')
          .attach('file', Buffer.from('race'), 'race.txt'),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    expect(await prisma.storageObject.count({ where: { bucketId } })).toBe(1);
    const keys: string[] = [];
    for await (const item of minio.listObjectsV2(
      environment.MINIO_BUCKET,
      `${bucketId}/`,
      true,
    ))
      keys.push(String((item as { name: string }).name));
    expect(keys).toHaveLength(1);
  });
  it('serves OpenAPI and Swagger against the real application', async () => {
    await request(app.getHttpServer()).get('/docs-json').expect(200);
    await request(app.getHttpServer()).get('/docs/').expect(200);
  });
});
