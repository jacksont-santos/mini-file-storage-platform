# V4 validation

Recorded on 2026-09-25 using the local Node API, Vite frontend and Docker Compose
PostgreSQL, MinIO, Redis and independent video worker. The V4 Prisma migration
was applied to the existing database without replacing its volumes.

## Automated checks

| Command | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm run build` | Passed |
| `npm test` | 8 suites, 114 tests passed |
| `npm run test:integration` | 4 suites, 24 tests passed |
| `npm run web:test` | 12 tests passed |
| `npm run web:build` | Passed, including frontend TypeScript checks |
| `npm run test:client` | 8 tests passed |

The frontend build reports a non-blocking bundle-size warning; hls.js is included
in the main bundle. Code splitting remains a possible optimization.

V4 unit coverage includes profile selection and no upscale, portrait dimensions,
HLS path validation, FFmpeg options, upload outbox creation, retry/final failure,
temporary-file cleanup, completed-job idempotency and artifact serving/deletion.

The real V4 integration suite runs the queue and FFmpeg in the separate worker:

- Raw 720p input with audio produces 360p, 480p and 720p renditions, valid master
  and rendition playlists, accessible segments and expected MIME/CORS headers.
- Multipart silent 480p input produces only 360p and 480p; completion is idempotent.
- Invalid form-upload video reaches FAILED after three attempts and retains its
  original object. Tests check terminal-artifact cleanup and original Range.
- The V1, V2 and V3 integration suites also pass with the worker running.

## Browser and media checks

The retained synthetic demo was uploaded through the API and reached COMPLETED.
The Streaming Lab displayed its duration, H.264/AAC metadata and all three
renditions. In the Codex in-app browser:

- Native HLS loaded the media and reached HAVE_ENOUGH_DATA.
- Selecting the hls.js engine exposed three levels and segment-load diagnostics.
- Selecting 480p loaded level 1 segments and displayed 852 × 480.
- Returning to Auto selected 720p, with the corresponding quality-change event.
- Playback advanced and emitted `ended` at 6.10 seconds.

An independent FFmpeg decode of the master playlist over the API completed with
exit code 0:

```sh
docker compose exec -T worker ffmpeg -hide_banner -loglevel error -i http://host.docker.internal:3000/videos/OBJECT_ID/hls/master.m3u8 -f null -
```

An earlier automation click on the browser's native video button crashed that
browser tab; a fresh tab and keyboard playback completed successfully. Safari,
mobile devices, sustained network throttling and the optional containerized API
profile were not separately exercised. The six-second fixture demonstrates
level loading and playback, not sustained ABR behavior on a changing network.

## Reproduce the demo

With API, storage and worker running, execute `node scripts/v4-demo.cjs`. It
creates or reuses `v4-lab-demo/synthetic-720p.mp4`, waits for processing and prints
the current Lab URL. The result is also saved in `.validation/v4-demo.json`.
The demo is retained for manual exploration.

For a longer ABR check, upload a longer 720p-or-higher video, select the hls.js
engine and Auto, then vary browser network throttling while watching the buffer,
quality-change and segment-load events. Select each manual quality and compare
Original / HTTP Range playback.

## Synthetic fixture regeneration

The fixtures contain generated test patterns and a generated sine wave, with no
third-party media. From the repository root, using a local FFmpeg installation:

```sh
ffmpeg -y -f lavfi -i testsrc2=size=1280x720:rate=24 -f lavfi -i sine=frequency=440:sample_rate=48000 -t 6 -c:v libx264 -preset ultrafast -crf 32 -pix_fmt yuv420p -c:a aac -b:a 96k -movflags +faststart test/fixtures/v4-720.mp4
ffmpeg -y -f lavfi -i testsrc2=size=854x480:rate=24 -t 5 -c:v libx264 -preset ultrafast -crf 32 -pix_fmt yuv420p -an -movflags +faststart test/fixtures/v4-480-silent.mp4
```

The worker Docker image includes both FFmpeg and ffprobe if local binaries are
unavailable. Run only one worker for this educational deployment.
