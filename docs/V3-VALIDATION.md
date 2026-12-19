# V3 validation — 2026-09-24

## Delivered

- Independent React/TypeScript strict/Vite/Tailwind frontend in `apps/web`.
- Paginated video-only library, bucket selection/creation, exact logical-key routes.
- Native HTML5 video connected directly to the existing download endpoint.
- Player Diagnostics, Buffer Timeline, Network Monitor and bounded Player Events.
- Small raw streaming upload and large parallel multipart upload using V2 APIs.
- Bounded in-memory server observations, per-player session filtering and CORS.
- Updated README and public configuration examples. No V3 schema migration.

## Automated checks

| Check | Result |
| --- | --- |
| `npm test` | 102 passed in 7 suites |
| `npm run test:integration` | 21 passed in 3 suites, real PostgreSQL and MinIO |
| `npm run test:client` | 8 existing V2 transfer tests passed |
| `npm run web:test` | 12 passed in 2 suites |
| `npm run typecheck` | Passed |
| `npm run build` | Passed |
| `npm run web:build` | Passed (strict TypeScript + Vite production bundle) |

Total: **143 passing tests**. Node 20.15.0; Vite 6.4.3; Vitest 3.2.7.
Windows sandbox process restrictions required permission to run Vite/esbuild
and Node's client test worker outside the sandbox. These were environment
restrictions, not ignored test failures.

New backend checks cover 200/206/416, exact request Range and response
Content-Range/Content-Length, actual response byte counts, errors, in-flight
requests, client disconnect, capacity/age eviction, session filters, query
validation, CORS, special-character key lookup and filtering before pagination.
The V3 real-storage test uploads typed objects, checks video-only pagination,
resolves a Unicode key and verifies downloaded range bytes and diagnostic logs.

Frontend tests cover TimeRanges extraction, contiguous buffered-ahead calculation,
all ready/network states, byte/duration formatting, encoded key round trips,
multipart planning, bounded parallelism, part failure cleanup and ambiguous
completion handling. Existing V1/V2 suites remain passing; the OpenAPI version
assertion now expects 3.0.0 while retaining the V2 endpoint assertions.

## Browser verification

Verified against the running local API and Docker infrastructure:

1. Library displayed the existing video and its original metadata.
2. The native player loaded a 66,840,485-byte MP4 directly from the API.
3. With preload metadata, the observed buffer initially covered about 2.4 seconds.
4. Seeking using the native progress control triggered `seeking`, fresh 206
   requests and a separate buffered interval near the end of the 19.87-second
   video. The Network Monitor showed Range, Content-Range, announced length,
   written bytes, duration and interrupted responses.
5. Created a temporary validation bucket through the UI and uploaded a local
   copy of that video (63.74 MiB) with multipart and visible byte progress.
6. The logical key `vídeos/teste #1?%2F.mp4` appeared correctly in the library;
   its encoded Watch link resolved and opened the uploaded video.
7. Stored size and SHA-256 matched the original:
   `1219ec512443761d680c86f4c85b8f30c3309dcd7e0621013a2c00d2189e3f03`.
8. Played the uploaded video to the end: `play`, `playing`, progressing current
   time, then `ended` at 19.87 seconds, paused true and seeking false.
9. Inspected the layout at desktop and narrow in-app browser widths. The lab
   stacks vertically at narrow widths; request tables scroll horizontally.

The embedded browser crashed once during rapid native seek/control interaction.
A fresh tab recovered; the subsequent upload, encoded navigation and complete
playback succeeded. This was a browser-renderer failure, not a caught media error;
its cause was not established. No claim is made of cross-browser coverage.

Validation-created object, bucket and local media copy were removed after testing.
The user's original bucket/video were preserved. API, frontend and Docker services
were left running.

## Intentional limits

- Progressive HTTP Range playback only; codec support belongs to the browser.
  No FFmpeg, HLS/DASH, transcoding or adaptive quality was added.
- Buffering and request frequency are browser-dependent. A buffered seek can
  issue no new request. Server-written bytes are not browser receipt acknowledgements.
- Global diagnostic history retains at most 500 records for 15 minutes and is
  lost on restart. Event history retains the last 150 events.
- V3 upload state is not persisted across page closure; ambiguous completion IDs
  are shown for API retry. The existing V2 client's resume workflow is unchanged.
- No production deployment, authentication or multi-instance diagnostics store.
