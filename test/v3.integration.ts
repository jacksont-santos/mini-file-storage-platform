import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';

describe('V3 video discovery and native download diagnostics with real storage', () => {
  let app: INestApplication;
  let bucket: string;
  const created: string[] = [];
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    bucket = (
      await request(app.getHttpServer())
        .post('/buckets')
        .send({ name: `v3-${randomUUID()}` })
        .expect(201)
    ).body.id;
  });
  afterAll(async () => {
    for (const id of created) {
      // Fake video bytes now enter V4; allow the worker's bounded retries to finish.
      const deadline = Date.now() + 30000;
      let response;
      do {
        response = await request(app.getHttpServer()).delete(
          `/buckets/${bucket}/objects/${id}`,
        );
        if (response.status !== 409) break;
        await new Promise((resolve) => setTimeout(resolve, 500));
      } while (Date.now() < deadline);
      expect(response.status).toBe(204);
    }
    if (bucket)
      await request(app.getHttpServer())
        .delete(`/buckets/${bucket}`)
        .expect(204);
    await app?.close();
  }, 70000);
  it('uploads typed objects, filters before pagination, resolves a special key and observes real 206/416 responses', async () => {
    for (const [key, contentType] of [
      ['note.txt', 'text/plain'],
      ['vídeos/a #?%2F.mp4', 'video/mp4'],
      ['second.webm', 'video/webm'],
    ]) {
      const response = await request(app.getHttpServer())
        .put(`/buckets/${bucket}/objects`)
        .query({ key, contentType, originalName: 'test' })
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('0123456789'))
        .expect(200);
      created.push(response.body.id);
    }
    const page = await request(app.getHttpServer())
      .get(`/buckets/${bucket}/objects?mediaType=video&limit=1&page=2`)
      .expect(200);
    expect(page.body.total).toBe(2);
    expect(page.body.totalPages).toBe(2);
    expect(page.body.items).toHaveLength(1);
    expect(page.body.items[0].contentType).toBe('video/webm');
    const found = await request(app.getHttpServer())
      .get(`/buckets/${bucket}/objects/by-key`)
      .query({ key: 'vídeos/a #?%2F.mp4' })
      .expect(200);
    expect(found.body.id).toBe(created[1]);
    const session = randomUUID();
    const url = `/buckets/${bucket}/objects/${found.body.id}/download?diagnosticSession=${session}`;
    const partial = await request(app.getHttpServer())
      .get(url)
      .set('Range', 'bytes=2-5')
      .set('Origin', 'http://127.0.0.1:5173')
      .expect(206)
      .expect('Content-Range', 'bytes 2-5/10')
      .expect('Access-Control-Allow-Origin', 'http://127.0.0.1:5173');
    expect(partial.body).toEqual(Buffer.from('2345'));
    await request(app.getHttpServer())
      .get(url)
      .set('Range', 'bytes=100-')
      .expect(416);
    const logs = await request(app.getHttpServer())
      .get('/diagnostics/stream-requests')
      .query({ bucket, objectId: found.body.id, session })
      .expect(200);
    expect(
      logs.body.map((row: { statusCode: number }) => row.statusCode),
    ).toEqual([416, 206]);
    expect(logs.body[1]).toMatchObject({
      objectKey: 'vídeos/a #?%2F.mp4',
      range: 'bytes=2-5',
      contentRange: 'bytes 2-5/10',
      contentLength: 4,
      bytesWritten: 4,
      state: 'completed',
    });
  });
});
