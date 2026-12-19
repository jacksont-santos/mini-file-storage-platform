export interface BufferedRange {
  start: number;
  end: number;
}
export function bufferedRanges(ranges: TimeRanges): BufferedRange[] {
  return Array.from({ length: ranges.length }, (_, index) => ({
    start: ranges.start(index),
    end: ranges.end(index),
  }));
}
export function bufferedAhead(ranges: BufferedRange[], time: number): number {
  const current = ranges.find(
    (range) => range.start <= time && time < range.end,
  );
  return current ? current.end - time : 0;
}
export function readyStateName(state: number): string {
  return (
    [
      'HAVE_NOTHING',
      'HAVE_METADATA',
      'HAVE_CURRENT_DATA',
      'HAVE_FUTURE_DATA',
      'HAVE_ENOUGH_DATA',
    ][state] ?? 'UNKNOWN'
  );
}
export function networkStateName(state: number): string {
  return (
    ['NETWORK_EMPTY', 'NETWORK_IDLE', 'NETWORK_LOADING', 'NETWORK_NO_SOURCE'][
      state
    ] ?? 'UNKNOWN'
  );
}
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes === 0) return '0 B';
  const unit = Math.min(
    4,
    Math.max(0, Math.floor(Math.log(bytes) / Math.log(1024))),
  );
  return `${(bytes / 1024 ** unit).toLocaleString('en-US', { maximumFractionDigits: unit ? 2 : 0 })} ${['B', 'KiB', 'MiB', 'GiB', 'TiB'][unit]}`;
}
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  return `${hours ? `${hours}:` : ''}${String(Math.floor(whole / 60) % 60).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
}
export function videoPath(bucket: string, key: string): string {
  return `/videos/${encodeURIComponent(bucket)}/${encodeURIComponent(key)}`;
}
export function parseVideoPath(
  path: string,
): { bucket: string; key: string } | null {
  const match = /^\/videos\/([^/]+)\/([^/]+)$/.exec(path);
  if (!match?.[1] || !match[2]) return null;
  try {
    return {
      bucket: decodeURIComponent(match[1]),
      key: decodeURIComponent(match[2]),
    };
  } catch {
    return null;
  }
}
