import { spawn } from 'node:child_process';
import { Rendition, VideoMetadata } from './profiles';

// Argument arrays (no shell), bounded output and timeout keep media inputs isolated.
export function runMediaTool(
  binary: string,
  args: string[],
  timeout: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '',
      stderr = '',
      timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeout);
    child.stdout.on('data', (chunk: Buffer) => {
      stdout = (stdout + chunk.toString()).slice(-262144);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-8192);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && !timedOut) resolve(stdout);
      else
        reject(
          new Error(
            `${binary}: ${timedOut ? 'processing timeout' : `exit ${code}`} ${stderr}`,
          ),
        );
    });
  });
}
export async function probeVideo(
  input: string,
  timeout: number,
): Promise<VideoMetadata> {
  const raw = JSON.parse(
    await runMediaTool(
      process.env.FFPROBE_PATH || 'ffprobe',
      [
        '-v',
        'error',
        '-protocol_whitelist',
        'file,pipe',
        '-show_streams',
        '-show_format',
        '-of',
        'json',
        input,
      ],
      timeout,
    ),
  );
  const video = raw.streams?.find(
    (s: any) => s.codec_type === 'video' && !s.disposition?.attached_pic,
  );
  const audio = raw.streams?.find((s: any) => s.codec_type === 'audio');
  const duration = Number(raw.format?.duration || video?.duration);
  if (
    !video ||
    !(video.width >= 2) ||
    !(video.height >= 2) ||
    !Number.isFinite(duration) ||
    duration <= 0
  )
    throw new Error('Input does not contain a valid finite video');
  // FFmpeg autorotates by default. Store display dimensions to avoid rotated upscale.
  const rotation = Number(
    video.side_data_list?.find((s: any) => s.rotation !== undefined)
      ?.rotation ||
      video.tags?.rotate ||
      0,
  );
  const rotated = Math.abs(rotation % 180) === 90;
  return {
    duration,
    width: rotated ? video.height : video.width,
    height: rotated ? video.width : video.height,
    videoCodec: video.codec_name,
    audioCodec: audio?.codec_name || null,
    bitrate: Number(raw.format?.bit_rate) || null,
  };
}
export function transcodeArgs(
  input: string,
  output: string,
  profile: Rendition,
): string[] {
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-y',
    '-protocol_whitelist',
    'file,pipe',
    '-i',
    input,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-sn',
    '-dn',
    '-vf',
    `scale=${profile.width}:${profile.height},setsar=1`,
    '-c:v',
    profile.codec,
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-threads',
    '2',
    '-b:v',
    String(profile.videoBitrate),
    '-maxrate',
    String(Math.round(profile.videoBitrate * 1.1)),
    '-bufsize',
    String(profile.videoBitrate * 2),
    // Closed GOPs and common keyframe times permit safe ABR switches at segment boundaries.
    '-flags',
    '+cgop',
    '-sc_threshold',
    '0',
    '-force_key_frames',
    'expr:gte(t,n_forced*4)',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ac',
    '2',
    '-ar',
    '48000',
    '-f',
    'hls',
    '-hls_time',
    '4',
    '-hls_playlist_type',
    'vod',
    '-hls_list_size',
    '0',
    '-hls_flags',
    'independent_segments',
    '-hls_segment_filename',
    `${output}/segment%05d.ts`,
    `${output}/playlist.m3u8`,
  ];
}
