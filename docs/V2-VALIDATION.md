# V2 validation — 2026-09-23

## Baseline and migration

Before implementation, V1 passed 63 unit/HTTP tests, 6 real PostgreSQL/MinIO
integration tests and TypeScript build. The existing development process was
temporarily stopped to release the Prisma DLL on Windows. Prisma Client 6.19.3
was regenerated and the additive `20260923000100_v2` migration was applied to
the existing database without resets. Existing V1 data was preserved.

## Commands

```sh
npm run typecheck
npm test
npm run test:integration
npm run build
npm run test:large -- 512
```

Final typecheck and build passed. All 90 unit/HTTP tests and 20 integration tests
passed (6 V1 + 14 V2).

The unit suite contains 90 tests covering V1 compatibility, incremental hashing,
backpressure under a slow Writable, transfer limits and declared-size checks,
source/storage/database failures, compensation, Range parsing and provider
selection, multipart failures, locks and full checksum mismatch. The integration
suite checks real PostgreSQL and MinIO: V1 lifecycle, raw and chunked transfer,
200/206/416 headers and bytes, parallel/out-of-order/duplicate parts, partial
status/resume, idempotent completion/abort, actual client disconnections, recovery
after native composition without database commit, and OpenAPI/Swagger.

V1 tests that intentionally asserted the old Range behavior were updated to the
new contract: full download still returns 200 without Range; valid Range now
returns 206 and downloads advertise Accept-Ranges. The database assertion now
expects BIGINT while HTTP size values remain JSON numbers.

## Large-file experiment

Executed against real local Docker PostgreSQL and MinIO with an isolated built
API process and the repository's `scripts/large-file-check.cjs` harness:

| Measurement                             | Result                                                             |
| --------------------------------------- | ------------------------------------------------------------------ |
| Generated file                          | 512 MiB / 536,870,912 bytes                                        |
| SHA-256                                 | `15a1868c12cc53951e182344277447cd0979536badcc512ad24c67e9b2d4f3dd` |
| Raw streaming upload                    | 33.395 s                                                           |
| Full streaming download                 | 8.325 s                                                            |
| Multipart + completion + final download | 48.716 s                                                           |
| Parts                                   | 16 × 32 MiB                                                        |
| Parallel part requests                  | 3                                                                  |
| API baseline RSS                        | 90.7 MiB                                                           |
| API peak RSS                            | 162.4 MiB                                                          |
| RSS increase                            | 71.7 MiB                                                           |
| Range check                             | 206; bytes 0–999/536870912; exactly 1000 bytes                     |
| Integrity                               | Original, raw object and assembled multipart SHA-256 all matched   |

Memory was sampled every 50 ms via IPC from the API process, separate from the
client/file generator. This is an observed local run, not proof of constant RSS
under arbitrary concurrency; allocator/SDK buffers and active request count
affect memory. The 512 MiB file did not require a corresponding 512 MiB RAM
increase. Temporary files, both final objects, session history and the test
bucket were removed after success. No 1 GiB or 2 GiB run was required or claimed;
the documented harness supports those sizes for future experiments.

## Explicit tradeoffs and limitations

- Native multipart parts are temporarily spooled to disk for a digest before
  signed HTTP transmission. Normal success/error cleans them; a process crash
  can leave temporary directories requiring manual review.
- True full-object SHA-256 requires one streaming read after native composition.
- Completed parts are immutable; duplicate number returns 409. GET status allows
  clients to distinguish already confirmed parts after ambiguous network errors.
- Shared/exclusive PostgreSQL advisory locks support multiple API processes but
  hold a database connection per active operation. There is no worker or lease.
- Failed completion can leave an uncommitted MinIO object. Complete retries
  recover it; abort removes it. No valid StorageObject is published prematurely.
- Simple-upload compensation remains best effort; crashes and ambiguous database
  acknowledgements still need manual reconciliation. Abandoned native uploads
  have manual cleanup instructions, without a scheduler.
- Single start/end and open-ended byte ranges only; suffix/multiple ranges and
  conditional If-Range are not implemented.
- Local unauthenticated API; no React/video/HLS/auth/production additions.

For V3: React Video Client, HTML5 Video, visual seeking, buffer visualization,
network visualization and Streaming Lab.
