import { Logger } from '@nestjs/common';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { PrismaService } from '../prisma/prisma.service';
import { StorageProvider } from '../storage/storage.provider';
import { hlsKey, masterPlaylist, selectProfiles } from './profiles';
import { probeVideo, runMediaTool, transcodeArgs } from './ffmpeg';

export class VideoProcessor {
  private readonly logger = new Logger(VideoProcessor.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageProvider,
    private readonly timeout = 3600000,
  ) {}
  async process(
    objectId: string,
    jobId: string,
    attempt: number,
    maxAttempts: number,
  ) {
    const record = await this.prisma.videoProcessing.findUnique({
      where: { objectId },
      include: { object: true },
    });
    if (!record || record.status === 'COMPLETED') return;
    const started = Date.now();
    const log = (event: string, extra = {}) =>
      this.logger.log(
        JSON.stringify({
          event,
          objectId,
          jobId,
          duration: Date.now() - started,
          ...extra,
        }),
      );
    // A single worker owns this path. Reusing it clears leftovers after a process crash.
    const directory = join(tmpdir(), 'mini-s3-video', objectId);
    const uploaded: string[] = Array.isArray(record.artifacts)
      ? (record.artifacts as string[])
      : [];
    try {
      await this.prisma.videoProcessing.update({
        where: { objectId },
        data: {
          status: 'PROCESSING',
          startedAt: new Date(),
          completedAt: null,
          error: null,
          attempts: attempt,
        },
      });
      log('video.processing.started');
      await rm(directory, { recursive: true, force: true });
      await mkdir(directory, { recursive: true });
      // Persisted artifact inventory allows cleanup/retry after a worker restart.
      for (const path of uploaded)
        await this.storage.delete(hlsKey(objectId, path));
      uploaded.length = 0;
      const input = join(directory, 'original');
      await pipeline(
        await this.storage.download(record.object.storageKey),
        createWriteStream(input),
        { signal: AbortSignal.timeout(this.timeout) },
      );
      const metadata = await probeVideo(input, Math.min(this.timeout, 60000));
      await this.prisma.videoProcessing.update({
        where: { objectId },
        data: { metadata: { ...metadata }, artifacts: [], renditions: [] },
      });
      log('video.metadata.extracted', metadata);
      const renditions = selectProfiles(metadata);
      for (const rendition of renditions) {
        const output = join(directory, rendition.name);
        await mkdir(output);
        log('video.rendition.started', { rendition: rendition.name });
        await runMediaTool(
          process.env.FFMPEG_PATH || 'ffmpeg',
          transcodeArgs(input, output, rendition),
          this.timeout,
        );
        log('video.rendition.completed', { rendition: rendition.name });
        for (const file of await readdir(output))
          uploaded.push(`${rendition.name}/${file}`);
      }
      await writeFile(
        join(directory, 'master.m3u8'),
        masterPlaylist(renditions, Boolean(metadata.audioCodec)),
      );
      uploaded.push('master.m3u8');
      // Record the full cleanup inventory before the first upload. Master is published last.
      await this.prisma.videoProcessing.update({
        where: { objectId },
        data: { artifacts: uploaded },
      });
      for (const path of uploaded) {
        await this.storage.uploadStream(
          hlsKey(objectId, path),
          createReadStream(join(directory, path)),
          path.endsWith('.m3u8')
            ? 'application/vnd.apple.mpegurl'
            : 'video/mp2t',
        );
      }
      log('video.hls.generated');
      await this.prisma.videoProcessing.update({
        where: { objectId },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          error: null,
          renditions: renditions.map((r) => ({ ...r })),
        },
      });
      log('video.processing.completed', { renditions: renditions.length });
    } catch (error) {
      const message = (
        error instanceof Error ? error.message : String(error)
      ).slice(-8192);
      await this.prisma.videoProcessing.updateMany({
        where: { objectId },
        data: {
          status: attempt >= maxAttempts ? 'FAILED' : 'PENDING',
          error: message,
          completedAt: attempt >= maxAttempts ? new Date() : null,
        },
      });
      log('video.processing.failed', { error: message, attempt });
      // Best effort, with inventory retained for recovery if storage is unavailable.
      for (const path of uploaded)
        await this.storage
          .delete(hlsKey(objectId, path))
          .catch(() => undefined);
      throw error;
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
