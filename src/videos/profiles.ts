export interface VideoMetadata {
  duration: number;
  width: number;
  height: number;
  videoCodec: string;
  audioCodec: string | null;
  bitrate: number | null;
}
export const profiles = [
  { name: '360p', height: 360, videoBitrate: 800000, codec: 'libx264' },
  { name: '480p', height: 480, videoBitrate: 1400000, codec: 'libx264' },
  { name: '720p', height: 720, videoBitrate: 2800000, codec: 'libx264' },
];
export function selectProfiles(metadata: VideoMetadata) {
  const selected = profiles.filter(
    (profile) => profile.height <= metadata.height,
  );
  // Even small sources get a playable rendition, without enlarging either axis.
  if (!selected.length)
    selected.push({
      ...profiles[0]!,
      name: 'source',
      height: Math.floor(metadata.height / 2) * 2,
    });
  return selected.map((profile) => ({
    ...profile,
    width: Math.max(
      2,
      Math.floor((metadata.width * profile.height) / metadata.height / 2) * 2,
    ),
  }));
}
export type Rendition = ReturnType<typeof selectProfiles>[number];
export function hlsKey(objectId: string, path: string) {
  if (
    !/^(master\.m3u8|(?:360p|480p|720p|source)\/(?:playlist\.m3u8|segment\d+\.ts))$/.test(
      path,
    )
  )
    throw new Error('Invalid HLS artifact path');
  return `videos/${objectId}/${path}`;
}
export function masterPlaylist(renditions: Rendition[], audio: boolean) {
  return [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-INDEPENDENT-SEGMENTS',
    ...renditions.flatMap((r) => [
      `#EXT-X-STREAM-INF:BANDWIDTH=${Math.ceil((r.videoBitrate * 1.1 + (audio ? 128000 : 0)) * 1.15)},RESOLUTION=${r.width}x${r.height}`,
      `${r.name}/playlist.m3u8`,
    ]),
    '',
  ].join('\n');
}
// Nested create is an atomic outbox: an upload and its pending work commit together.
export const videoProcessingData = (contentType: string) =>
  contentType.toLowerCase().startsWith('video/')
    ? { videoProcessing: { create: {} } }
    : {};
