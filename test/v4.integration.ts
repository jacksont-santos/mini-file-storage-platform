import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  STORAGE_PROVIDER,
  StorageProvider,
} from '../src/storage/storage.provider';

// Requires the independent Docker worker + Redis; these tests never invoke the processor directly.
describe('V4 upload → BullMQ worker → FFmpeg → HLS → HTTP', () => {
  let app: INestApplication;
  let bucket: string;
  const objects: string[] = [];
  beforeAll(async () => {
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    configureApp(app);
    await app.init();
    bucket = (
      await request(app.getHttpServer())
        .post('/buckets')
        .send({ name: `v4-${randomUUID()}` })
        .expect(201)
    ).body.id;
  });
  afterAll(async () => {
    if (!app) return;
    const prisma = app.get(PrismaService),
      storage = app.get<StorageProvider>(STORAGE_PROVIDER);
    try {
      for (const id of objects) {
        const object = await prisma.storageObject.findUnique({
          where: { id },
          include: { videoProcessing: true },
        });
        if (!object) continue;
        for (const path of (object.videoProcessing?.artifacts ||
          []) as string[])
          await storage.delete(`videos/${id}/${path}`);
        await storage.delete(object.storageKey);
        await prisma.storageObject.delete({ where: { id } });
      }
      if (bucket) {
        await prisma.multipartUpload.deleteMany({
          where: { bucketId: bucket },
        });
        await prisma.bucket.delete({ where: { id: bucket } });
      }
    } finally {
      await app.close();
    }
  });
  async function terminal(id: string) {
    const deadline = Date.now() + 110000;
    while (Date.now() < deadline) {
      const response = await request(app.getHttpServer())
        .get(`/objects/${id}/video-processing`)
        .expect(200);
      if (['COMPLETED', 'FAILED'].includes(response.body.status))
        return response.body;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error(
      'Worker did not finish; run docker compose up -d --build worker redis',
    );
  }
  it('transcodes streamed 720p with audio, publishes three levels and preserves Range', async () => {
    const bytes = await readFile(join(__dirname, 'fixtures/v4-720.mp4'));
    const result = await request(app.getHttpServer())
      .put(`/buckets/${bucket}/objects`)
      .query({
        key: '720.mp4',
        contentType: 'video/mp4',
        originalName: '720.mp4',
      })
      .set('Content-Type', 'application/octet-stream')
      .send(bytes)
      .expect(200);
    const id = result.body.id;
    objects.push(id);
    const status = await terminal(id);
    expect(status.status).toBe('COMPLETED');
    expect(status.renditions.map((r: any) => r.name)).toEqual([
      '360p',
      '480p',
      '720p',
    ]);
    expect(status.metadata).toMatchObject({
      width: 1280,
      height: 720,
      audioCodec: 'aac',
    });
    const master = await request(app.getHttpServer())
      .get(status.masterUrl)
      .expect(200)
      .expect('Content-Type', /mpegurl/);
    expect(master.text).toContain('720p/playlist.m3u8');
    for (const rendition of status.renditions) {
      const base = `/videos/${id}/hls/${rendition.name}`;
      const playlist = await request(app.getHttpServer())
        .get(`${base}/playlist.m3u8`)
        .expect(200);
      expect(playlist.text).toContain('#EXT-X-ENDLIST');
      const segments = playlist.text
        .split('\n')
        .filter((line: string) => line.endsWith('.ts'));
      expect(segments.length).toBeGreaterThanOrEqual(2);
      const segment = await request(app.getHttpServer())
        .get(`${base}/${segments[0]}`)
        .set('Origin', 'http://127.0.0.1:5173')
        .expect(200)
        .expect('Content-Type', /video\/mp2t/)
        .expect('Access-Control-Allow-Origin', 'http://127.0.0.1:5173');
      expect(Number(segment.headers['content-length'])).toBeGreaterThan(0);
    }
    await request(app.getHttpServer())
      .get(`/videos/${id}/hls/unknown.ts`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/buckets/${bucket}/objects/${id}/download`)
      .set('Range', 'bytes=0-15')
      .expect(206);
    await request(app.getHttpServer())
      .delete(`/buckets/${bucket}/objects/${id}`)
      .expect(204);
    await request(app.getHttpServer()).get(status.masterUrl).expect(404);
  }, 120000);
  it('multipart completion schedules once, handles silent 480p without upscale', async () => {
    const bytes = await readFile(join(__dirname, 'fixtures/v4-480-silent.mp4'));
    const started = await request(app.getHttpServer())
      .post(`/buckets/${bucket}/multipart-uploads`)
      .send({
        key: '480.mp4',
        originalName: '480.mp4',
        contentType: 'video/mp4',
        expectedParts: 1,
      })
      .expect(201);
    const id = started.body.id;
    await request(app.getHttpServer())
      .put(`/multipart-uploads/${id}/parts/1`)
      .set('Content-Type', 'application/octet-stream')
      .send(bytes)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/multipart-uploads/${id}/complete`)
      .expect(200);
    objects.push(id);
    await request(app.getHttpServer())
      .post(`/multipart-uploads/${id}/complete`)
      .expect(200);
    const status = await terminal(id);
    expect(status.status).toBe('COMPLETED');
    expect(status.metadata.audioCodec).toBeNull();
    expect(status.renditions.map((r: any) => r.name)).toEqual(['360p', '480p']);
    await app.get(PrismaService).multipartUpload.delete({ where: { id } });
  }, 120000);
  it('bounded form upload schedules invalid video and reaches FAILED after retries', async () => {
    const result = await request(app.getHttpServer())
      .post(`/buckets/${bucket}/objects`)
      .field('key', 'bad.mp4')
      .attach('file', Buffer.from('invalid video'), {
        filename: 'bad.mp4',
        contentType: 'video/mp4',
      })
      .expect(201);
    const id = result.body.id;
    objects.push(id);
    const status = await terminal(id);
    expect(status.status).toBe('FAILED');
    expect(status.attempts).toBe(3);
    expect(status.error).toMatch(/ffprobe/);
    await request(app.getHttpServer())
      .get(`/videos/${id}/hls/master.m3u8`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/buckets/${bucket}/objects/${id}/download`)
      .expect(200);
  }, 120000);
});
