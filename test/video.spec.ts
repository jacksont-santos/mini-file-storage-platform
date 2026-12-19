import { Readable } from 'node:stream';
import {
  hlsKey,
  masterPlaylist,
  selectProfiles,
  videoProcessingData,
  VideoMetadata,
} from '../src/videos/profiles';
import { transcodeArgs } from '../src/videos/ffmpeg';
import { VideoProcessor } from '../src/videos/video-processor';
import { VideosService } from '../src/videos/videos.service';
const source: VideoMetadata = {
  width: 1280,
  height: 720,
  duration: 5,
  videoCodec: 'h264',
  audioCodec: null,
  bitrate: null,
};
describe('V4 profiles and HLS', () => {
  it.each([
    [720, ['360p', '480p', '720p']],
    [480, ['360p', '480p']],
    [360, ['360p']],
    [240, ['source']],
  ])('selects profiles for %ip without upscale', (height, names) => {
    const selected = selectProfiles({
      ...source,
      height: Number(height),
      width: (Number(height) * 16) / 9,
    });
    expect(selected.map((r) => r.name)).toEqual(names);
    expect(
      selected.every(
        (r) =>
          r.height <= Number(height) &&
          r.width <= (Number(height) * 16) / 9 &&
          r.height % 2 === 0 &&
          r.width % 2 === 0,
      ),
    ).toBe(true);
  });
  it('keeps portrait aspect ratio', () => {
    expect(
      selectProfiles({ ...source, width: 480, height: 853 })[2],
    ).toMatchObject({ width: 404, height: 720 });
  });
  it('rejects traversal and serves only known artifact shapes', () => {
    expect(hlsKey('id', '360p/segment00001.ts')).toBe(
      'videos/id/360p/segment00001.ts',
    );
    for (const path of [
      '../original',
      '/master.m3u8',
      '360p/../master.m3u8',
      '360p\\playlist.m3u8',
    ])
      expect(() => hlsKey('id', path)).toThrow();
  });
  it('creates a relative master and aligned VOD segments', () => {
    const profiles = selectProfiles(source);
    expect(masterPlaylist(profiles, false)).toContain(
      'RESOLUTION=1280x720\n720p/playlist.m3u8',
    );
    expect(transcodeArgs('input', 'output', profiles[0]!)).toEqual(
      expect.arrayContaining([
        '-force_key_frames',
        'expr:gte(t,n_forced*4)',
        '-hls_playlist_type',
        'vod',
        '-map',
        '0:a:0?',
      ]),
    );
  });
  it('atomically schedules video uploads only', () => {
    expect(videoProcessingData('video/mp4')).toEqual({
      videoProcessing: { create: {} },
    });
    expect(videoProcessingData('text/plain')).toEqual({});
  });
});
describe('V4 failure lifecycle', () => {
  it.each([
    [1, 'PENDING'],
    [3, 'FAILED'],
  ])(
    'records state after attempt %i and cleans temporary files',
    async (attempt, status) => {
      const id = '00000000-0000-4000-8000-000000000001';
      const prisma = {
        videoProcessing: {
          findUnique: jest
            .fn()
            .mockResolvedValue({
              status: 'PENDING',
              object: { storageKey: 'original' },
              artifacts: [],
            }),
          update: jest.fn(),
          updateMany: jest.fn(),
        },
      };
      const storage = {
        download: jest.fn().mockRejectedValue(new Error('Storage unavailable')),
        delete: jest.fn(),
      };
      const processor = new VideoProcessor(prisma as any, storage as any);
      await expect(
        processor.process(id, id, Number(attempt), 3),
      ).rejects.toThrow('Storage unavailable');
      expect(prisma.videoProcessing.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status,
            error: 'Storage unavailable',
          }),
        }),
      );
      const { access } = await import('node:fs/promises');
      const { join } = await import('node:path');
      const { tmpdir } = await import('node:os');
      await expect(
        access(join(tmpdir(), 'mini-s3-video', id)),
      ).rejects.toThrow();
    },
  );
  it('does not reprocess completed jobs', async () => {
    const prisma = {
      videoProcessing: {
        findUnique: jest.fn().mockResolvedValue({ status: 'COMPLETED' }),
        update: jest.fn(),
      },
    };
    await new VideoProcessor(prisma as any, {} as any).process(
      'id',
      'id',
      1,
      3,
    );
    expect(prisma.videoProcessing.update).not.toHaveBeenCalled();
  });
  it('gates publication and deletion while processing', async () => {
    const prisma = {
      videoProcessing: {
        findUnique: jest
          .fn()
          .mockResolvedValue({
            status: 'PROCESSING',
            artifacts: ['master.m3u8'],
          }),
      },
    };
    const storage = {
      download: jest.fn().mockResolvedValue(Readable.from('test')),
    };
    const service = new VideosService(prisma as any, storage as any);
    await expect(service.artifact('id', 'master.m3u8')).rejects.toThrow(
      'not available',
    );
    await expect(service.deleteArtifacts('id')).rejects.toThrow('active');
    expect(storage.download).not.toHaveBeenCalled();
  });
});
