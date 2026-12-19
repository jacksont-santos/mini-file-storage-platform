import { describe, expect, it } from 'vitest';
import {
  bufferedAhead,
  bufferedRanges,
  formatBytes,
  formatDuration,
  networkStateName,
  parseVideoPath,
  readyStateName,
  videoPath,
} from './media';
import { uploadPlan } from './upload';

describe('media diagnostics', () => {
  it('copies all native TimeRanges, including empty buffers', () => {
    const ranges = {
      length: 2,
      start: (i: number) => [0, 50][i]!,
      end: (i: number) => [10, 80][i]!,
    };
    expect(bufferedRanges(ranges)).toEqual([
      { start: 0, end: 10 },
      { start: 50, end: 80 },
    ]);
    expect(bufferedRanges({ ...ranges, length: 0 })).toEqual([]);
  });
  it('counts only the contiguous buffer containing the current position', () => {
    const ranges = [
      { start: 0, end: 10 },
      { start: 50, end: 80 },
    ];
    expect(bufferedAhead(ranges, 5)).toBe(5);
    expect(bufferedAhead(ranges, 10)).toBe(0);
    expect(bufferedAhead(ranges, 30)).toBe(0);
    expect(bufferedAhead(ranges, 50)).toBe(30);
    expect(bufferedAhead([], 0)).toBe(0);
  });
  it('maps all native media states with a safe fallback', () => {
    expect([0, 1, 2, 3, 4].map(readyStateName)).toEqual([
      'HAVE_NOTHING',
      'HAVE_METADATA',
      'HAVE_CURRENT_DATA',
      'HAVE_FUTURE_DATA',
      'HAVE_ENOUGH_DATA',
    ]);
    expect([0, 1, 2, 3].map(networkStateName)).toEqual([
      'NETWORK_EMPTY',
      'NETWORK_IDLE',
      'NETWORK_LOADING',
      'NETWORK_NO_SOURCE',
    ]);
    expect(readyStateName(9)).toBe('UNKNOWN');
    expect(networkStateName(-1)).toBe('UNKNOWN');
  });
  it('formats bytes using explicit binary units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KiB');
    expect(formatBytes(1024 ** 3)).toBe('1 GiB');
    expect(formatBytes(-1)).toBe('—');
    expect(formatBytes(NaN)).toBe('—');
  });
  it('formats duration, hour boundaries and unavailable metadata', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(65.8)).toBe('01:05');
    expect(formatDuration(3600)).toBe('1:00:00');
    expect(formatDuration(3661)).toBe('1:01:01');
    expect(formatDuration(NaN)).toBe('—');
    expect(formatDuration(Infinity)).toBe('—');
  });
  it('round-trips nested, Unicode and reserved object-key characters exactly once', () => {
    const key = 'videos/ação #1?%2F &.mp4';
    const path = videoPath('bucket', key);
    expect(parseVideoPath(path)).toEqual({ bucket: 'bucket', key });
    expect(parseVideoPath('/videos')).toBeNull();
    expect(parseVideoPath('/videos/a/%E0')).toBeNull();
  });
});

describe('upload planning', () => {
  const config = {
    maxFileSize: 10 * 1024 ** 3,
    minPartSize: 5 * 1024 ** 2,
    maxPartSize: 64 * 1024 ** 2,
    maxParts: 10000,
    parallelism: 3,
  };
  it('selects raw streaming for small files and multipart for large files', () => {
    expect(uploadPlan(1024, config).multipart).toBe(false);
    expect(uploadPlan(17 * 1024 ** 2, config)).toEqual({
      multipart: true,
      parts: 3,
      partSize: 8 * 1024 ** 2,
    });
  });
  it('respects min/max sizes and part-count limits', () => {
    const limited = { ...config, maxParts: 2 };
    expect(uploadPlan(100 * 1024 ** 2, limited).partSize).toBe(50 * 1024 ** 2);
    expect(() => uploadPlan(200 * 1024 ** 2, limited)).toThrow('capacity');
    expect(() => uploadPlan(0, config)).toThrow();
    expect(() => uploadPlan(config.maxFileSize + 1, config)).toThrow();
  });
});
