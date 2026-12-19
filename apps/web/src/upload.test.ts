import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, uploadBytes } from './api';
import { uploadVideo } from './upload';

vi.mock('./api', async () => {
  const original = await vi.importActual<typeof import('./api')>('./api');
  return { ...original, api: vi.fn(), uploadBytes: vi.fn() };
});
const mockApi = vi.mocked(api);
const mockBytes = vi.mocked(uploadBytes);
const config = {
  maxFileSize: 100 * 1024 ** 2,
  minPartSize: 5 * 1024 ** 2,
  maxPartSize: 64 * 1024 ** 2,
  maxParts: 10000,
  parallelism: 3,
};
const object = {
  id: 'object',
  bucketId: 'bucket',
  key: 'videos/a #.mp4',
  originalName: 'a.mp4',
  contentType: 'video/mp4',
  size: 20 * 1024 ** 2,
  createdAt: '2026-09-24',
};
const file = (size: number) =>
  new File([new Uint8Array(size)], 'a.mp4', { type: 'video/mp4' });

describe('video upload coordination', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockBytes.mockResolvedValue();
  });
  it('streams a small file without a multipart session and waits for metadata', async () => {
    mockApi.mockResolvedValueOnce(config).mockResolvedValueOnce(object);
    const report = vi.fn();
    await expect(
      uploadVideo(file(100), 'bucket', object.key, report),
    ).resolves.toEqual(object);
    expect(mockBytes.mock.calls[0]?.[0]).toContain(
      '/buckets/bucket/objects?key=videos%2Fa+%23.mp4',
    );
    expect(mockApi.mock.calls.map((call) => call[0])).toEqual([
      '/client/config',
      '/buckets/bucket/objects/by-key?key=videos%2Fa+%23.mp4',
    ]);
    expect(report).toHaveBeenLastCalledWith({
      status: 'Completed',
      loaded: 100,
    });
  });
  it('bounds parallel parts, aggregates byte progress, and completes only after all acknowledgements', async () => {
    mockApi
      .mockResolvedValueOnce(config)
      .mockResolvedValueOnce({ id: 'session' })
      .mockResolvedValueOnce(object);
    let active = 0;
    let peak = 0;
    mockBytes.mockImplementation(async (_path, body, progress) => {
      active++;
      peak = Math.max(peak, active);
      progress(body.size);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active--;
    });
    const report = vi.fn();
    await uploadVideo(file(40 * 1024 ** 2), 'bucket', object.key, report);
    expect(peak).toBe(3);
    expect(mockBytes).toHaveBeenCalledTimes(5);
    expect(mockBytes.mock.calls.map((call) => call[1].size)).toEqual(
      Array(5).fill(8 * 1024 ** 2),
    );
    expect(mockApi).toHaveBeenLastCalledWith(
      '/multipart-uploads/session/complete',
      { method: 'POST' },
    );
    expect(report).toHaveBeenLastCalledWith({
      status: 'Completed',
      loaded: 40 * 1024 ** 2,
      session: 'session',
    });
  });
  it('waits for in-flight parts and aborts after a part failure, without completing', async () => {
    let active = 0;
    mockApi.mockImplementation(async (path) => {
      if (path === '/client/config') return config;
      if (path.endsWith('/multipart-uploads')) return { id: 'session' };
      expect(active).toBe(0);
      return undefined;
    });
    mockBytes.mockImplementation(async (path) => {
      active++;
      await new Promise((resolve) => setTimeout(resolve, 2));
      active--;
      if (path.endsWith('/1')) throw new Error('part failed');
    });
    await expect(
      uploadVideo(file(40 * 1024 ** 2), 'bucket', object.key, vi.fn()),
    ).rejects.toThrow('part failed');
    expect(mockBytes).toHaveBeenCalledTimes(3);
    expect(mockApi).toHaveBeenLastCalledWith('/multipart-uploads/session', {
      method: 'DELETE',
    });
  });
  it('preserves the completion ID when acknowledgement is lost', async () => {
    mockApi
      .mockResolvedValueOnce(config)
      .mockResolvedValueOnce({ id: 'session' })
      .mockRejectedValueOnce(new Error('offline'));
    await expect(
      uploadVideo(file(20 * 1024 ** 2), 'bucket', object.key, vi.fn()),
    ).rejects.toThrow('Retry completion for session session');
    expect(
      mockApi.mock.calls.some((call) => call[1]?.method === 'DELETE'),
    ).toBe(false);
  });
});
