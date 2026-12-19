import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { AddressInfo } from 'node:net';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  STORAGE_PROVIDER,
  StorageProvider,
} from '../src/storage/storage.provider';

const digest = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
describe('V2 real streaming, range and multipart', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: StorageProvider;
  let bucketId: string;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    storage = app.get(STORAGE_PROVIDER);
    bucketId = (
      await request(app.getHttpServer())
        .post('/buckets')
        .send({ name: `v2-${randomUUID()}` })
        .expect(201)
    ).body.id;
  });
  afterAll(async () => {
    if (bucketId) {
      for (const upload of await prisma.multipartUpload.findMany({
        where: { bucketId },
      })) {
        await storage.abort(upload.storageKey, upload.storageUploadId);
        await storage.delete(upload.storageKey);
      }
      for (const object of await prisma.storageObject.findMany({
        where: { bucketId },
      }))
        await storage.delete(object.storageKey);
      await prisma.multipartUpload.deleteMany({ where: { bucketId } });
      await prisma.storageObject.deleteMany({ where: { bucketId } });
      await prisma.bucket.delete({ where: { id: bucketId } });
    }
    await app?.close();
  });
  const initiate = async (expectedParts = 1, checksum?: string) =>
    (
      await request(app.getHttpServer())
        .post(`/buckets/${bucketId}/multipart-uploads`)
        .send({
          key: randomUUID(),
          originalName: 'test.txt',
          contentType: 'text/plain',
          expectedParts,
          checksum,
        })
        .expect(201)
    ).body.id as string;
  const part = (id: string, number: number, data: Buffer) =>
    request(app.getHttpServer())
      .put(`/multipart-uploads/${id}/parts/${number}`)
      .set('Content-Type', 'application/octet-stream')
      .set('X-Checksum-Sha256', digest(data))
      .send(data);
  it('streams upload/download, validates checksum and serves only requested ranges', async () => {
    const data = Buffer.from('0123456789abcdef');
    const object = (
      await request(app.getHttpServer())
        .put(`/buckets/${bucketId}/objects`)
        .query({
          key: randomUUID(),
          originalName: 'test.txt',
          contentType: 'text/plain',
        })
        .set('Content-Type', 'application/octet-stream')
        .set('X-Checksum-Sha256', digest(data))
        .send(data)
        .expect(200)
    ).body;
    expect(object.checksum).toBe(digest(data));
    expect(object.size).toBe(data.length);
    const url = `/buckets/${bucketId}/objects/${object.id}/download`;
    const full = await request(app.getHttpServer())
      .get(url)
      .expect(200)
      .expect('Accept-Ranges', 'bytes');
    expect(full.text).toBe(data.toString());
    for (const [range, text, contentRange] of [
      ['bytes=2-5', '2345', 'bytes 2-5/16'],
      ['bytes=12-', 'cdef', 'bytes 12-15/16'],
      ['bytes=12-999', 'cdef', 'bytes 12-15/16'],
    ]) {
      const response = await request(app.getHttpServer())
        .get(url)
        .set('Range', range!)
        .expect(206)
        .expect('Content-Range', contentRange!)
        .expect('Content-Length', '4');
      expect(response.text).toBe(text);
    }
    for (const range of ['bytes=99-', 'bytes=5-2', 'bytes=-2', 'bytes=0-1,3-4'])
      await request(app.getHttpServer())
        .get(url)
        .set('Range', range)
        .expect(416)
        .expect('Content-Range', 'bytes */16');
  });
  it('rejects checksum mismatch and does not publish metadata', async () => {
    const key = randomUUID();
    await request(app.getHttpServer())
      .put(`/buckets/${bucketId}/objects`)
      .query({ key })
      .set('Content-Type', 'application/octet-stream')
      .set('X-Checksum-Sha256', '0'.repeat(64))
      .send(Buffer.from('bad'))
      .expect(400);
    expect(
      await prisma.storageObject.findUnique({
        where: { bucketId_key: { bucketId, key } },
      }),
    ).toBeNull();
  });
  it('accepts unknown-length chunked streaming without buffering the request', async () => {
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const response = await new Promise<{ status: number; body: string }>(
      (resolve, reject) => {
        const req = httpRequest(
          {
            hostname: '127.0.0.1',
            port,
            path: `/buckets/${bucketId}/objects?key=${randomUUID()}`,
            method: 'PUT',
            headers: { 'Content-Type': 'application/octet-stream' },
          },
          (res) => {
            let body = '';
            res.on('data', (chunk) => (body += chunk));
            res.on('end', () => resolve({ status: res.statusCode!, body }));
          },
        );
        req.on('error', reject);
        req.write('chunk1');
        req.end('chunk2');
      },
    );
    expect(response.status).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({
      size: 12,
      checksum: digest(Buffer.from('chunk1chunk2')),
    });
  });
  it('supports out-of-order parallel parts, resume, immutable duplicates and idempotent completion', async () => {
    const first = Buffer.alloc(5 * 1024 * 1024, 65);
    const second = Buffer.alloc(5 * 1024 * 1024, 66);
    const last = Buffer.from('last');
    const checksum = createHash('sha256')
      .update(first)
      .update(second)
      .update(last)
      .digest('hex');
    const id = await initiate(3, checksum);
    await part(id, 3, last).expect(200);
    await request(app.getHttpServer())
      .post(`/multipart-uploads/${id}/complete`)
      .expect(400);
    const partial = await request(app.getHttpServer())
      .get(`/multipart-uploads/${id}`)
      .expect(200);
    expect(
      partial.body.parts.map((p: { partNumber: number }) => p.partNumber),
    ).toEqual([3]);
    expect(partial.body.storageUploadId).toBeUndefined();
    const results = await Promise.all([
      part(id, 2, second),
      part(id, 1, first),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    await part(id, 1, first).expect(409);
    const object = (
      await request(app.getHttpServer())
        .post(`/multipart-uploads/${id}/complete`)
        .expect(200)
    ).body;
    expect(object.checksum).toBe(checksum);
    expect(object.size).toBe(first.length + second.length + last.length);
    const hash = createHash('sha256');
    for await (const chunk of await storage.download(object.storageKey))
      hash.update(chunk);
    expect(hash.digest('hex')).toBe(checksum);
    await request(app.getHttpServer())
      .post(`/multipart-uploads/${id}/complete`)
      .expect(200);
    await part(id, 2, second).expect(409);
    await request(app.getHttpServer())
      .delete(`/multipart-uploads/${id}`)
      .expect(409);
  });
  it('one winner for concurrent same-number parts', async () => {
    const id = await initiate();
    const bytes = Buffer.from('same');
    const results = await Promise.all([part(id, 1, bytes), part(id, 1, bytes)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await prisma.multipartUploadPart.count({ where: { uploadId: id } }),
    ).toBe(1);
  });
  it('aborts, clears parts, rejects completion and handles missing/invalid part numbers', async () => {
    const id = await initiate();
    await part(id, 0, Buffer.from('bad')).expect(400);
    await part(id, 2, Buffer.from('bad')).expect(400);
    await part(randomUUID(), 1, Buffer.from('missing')).expect(404);
    await part(id, 1, Buffer.from('ok')).expect(200);
    await request(app.getHttpServer())
      .delete(`/multipart-uploads/${id}`)
      .expect(204);
    await request(app.getHttpServer())
      .delete(`/multipart-uploads/${id}`)
      .expect(204);
    await request(app.getHttpServer())
      .post(`/multipart-uploads/${id}/complete`)
      .expect(409);
    await part(id, 1, Buffer.from('bad')).expect(409);
    const state = (
      await request(app.getHttpServer())
        .get(`/multipart-uploads/${id}`)
        .expect(200)
    ).body;
    expect(state).toMatchObject({ status: 'ABORTED', parts: [] });
  });
  it('rejects corrupted parts and allows retry of unconfirmed part', async () => {
    const id = await initiate();
    await request(app.getHttpServer())
      .put(`/multipart-uploads/${id}/parts/1`)
      .set('Content-Type', 'application/octet-stream')
      .set('X-Checksum-Sha256', '0'.repeat(64))
      .send(Buffer.from('bad'))
      .expect(400);
    expect(
      await prisma.multipartUploadPart.count({ where: { uploadId: id } }),
    ).toBe(0);
    await part(id, 1, Buffer.from('good')).expect(200);
    await request(app.getHttpServer())
      .post(`/multipart-uploads/${id}/complete`)
      .expect(200);
  });
  it('recovers completion after MinIO succeeded but the database was not committed', async () => {
    const id = await initiate();
    await part(id, 1, Buffer.from('recover')).expect(200);
    const upload = await prisma.multipartUpload.findUniqueOrThrow({
      where: { id },
      include: { parts: true },
    });
    await storage.complete(
      upload.storageKey,
      upload.storageUploadId,
      upload.parts.map((p) => ({ part: p.partNumber, etag: p.etag })),
    );
    const object = (
      await request(app.getHttpServer())
        .post(`/multipart-uploads/${id}/complete`)
        .expect(200)
    ).body;
    expect(object.checksum).toBe(digest(Buffer.from('recover')));
  });
  it('does not persist metadata for an interrupted raw request', async () => {
    const key = randomUUID();
    const port = (app.getHttpServer().address() as AddressInfo).port;
    await new Promise<void>((resolve) => {
      const req = httpRequest({
        hostname: '127.0.0.1',
        port,
        path: `/buckets/${bucketId}/objects?key=${key}`,
        method: 'PUT',
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': '1048576',
        },
      });
      req.on('error', () => resolve());
      req.write(Buffer.alloc(32768));
      setTimeout(() => req.destroy(), 100);
    });
    // Wait until the failed request's stream/storage arms have settled.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(
      await prisma.storageObject.findUnique({
        where: { bucketId_key: { bucketId, key } },
      }),
    ).toBeNull();
  });
  it('exposes all V2 operations in OpenAPI', async () => {
    const spec = (
      await request(app.getHttpServer()).get('/docs-json').expect(200)
    ).body;
    expect(spec.info.version).toBe('4.0.0');
    expect(spec.paths['/buckets/{bucketId}/objects'].put).toBeDefined();
    expect(
      spec.paths['/multipart-uploads/{uploadId}/complete'].post,
    ).toBeDefined();
    expect(
      spec.paths['/buckets/{bucketId}/objects/{objectId}/download'].get
        .responses['206'],
    ).toBeDefined();
  });
  it('rejects complete and abort under a real concurrent shared database lock', async () => {
    const id = await initiate();
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_try_advisory_xact_lock_shared(hashtextextended(${`upload:${id}`}, 0)) AS locked`;
      await request(app.getHttpServer())
        .post(`/multipart-uploads/${id}/complete`)
        .expect(409);
      await request(app.getHttpServer())
        .delete(`/multipart-uploads/${id}`)
        .expect(409);
    });
    await request(app.getHttpServer())
      .delete(`/multipart-uploads/${id}`)
      .expect(204);
  });
  it('resumes an actually interrupted part without publishing partial metadata', async () => {
    const id = await initiate();
    const port = (app.getHttpServer().address() as AddressInfo).port;
    await new Promise<void>((resolve) => {
      const req = httpRequest({
        hostname: '127.0.0.1',
        port,
        path: `/multipart-uploads/${id}/parts/1`,
        method: 'PUT',
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': '1048576',
        },
      });
      req.on('error', () => resolve());
      req.write(Buffer.alloc(32768));
      setTimeout(() => req.destroy(), 100);
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const state = (
      await request(app.getHttpServer())
        .get(`/multipart-uploads/${id}`)
        .expect(200)
    ).body;
    expect(state.parts).toEqual([]);
    await part(id, 1, Buffer.from('resumed')).expect(200);
    const object = (
      await request(app.getHttpServer())
        .post(`/multipart-uploads/${id}/complete`)
        .expect(200)
    ).body;
    expect(object.checksum).toBe(digest(Buffer.from('resumed')));
  });
  it('keeps a wrong full checksum invisible and allows abort cleanup', async () => {
    const id = await initiate(1, '0'.repeat(64));
    await part(id, 1, Buffer.from('wrong-full')).expect(200);
    await request(app.getHttpServer())
      .post(`/multipart-uploads/${id}/complete`)
      .expect(400);
    expect(await prisma.storageObject.findUnique({ where: { id } })).toBeNull();
    await request(app.getHttpServer())
      .delete(`/multipart-uploads/${id}`)
      .expect(204);
    const upload = await prisma.multipartUpload.findUniqueOrThrow({
      where: { id },
    });
    expect(await storage.stat(upload.storageKey)).toBeNull();
  });
  it('handles an empty raw object and rejects its range', async () => {
    const object = (
      await request(app.getHttpServer())
        .put(`/buckets/${bucketId}/objects`)
        .query({ key: randomUUID() })
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.alloc(0))
        .expect(200)
    ).body;
    expect(object.size).toBe(0);
    expect(object.checksum).toBe(digest(Buffer.alloc(0)));
    await request(app.getHttpServer())
      .get(`/buckets/${bucketId}/objects/${object.id}/download`)
      .expect(200)
      .expect('Content-Length', '0');
    await request(app.getHttpServer())
      .get(`/buckets/${bucketId}/objects/${object.id}/download`)
      .set('Range', 'bytes=0-')
      .expect(416)
      .expect('Content-Range', 'bytes */0');
  });
});
