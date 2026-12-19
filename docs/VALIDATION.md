# V1 validation record

Validated on 2026-09-22 on Windows with Node.js 20.15.0, npm 10.7.0, Docker
Desktop Linux containers, and Docker Compose v5.5.1.

## Results

| Check                                 | Result                                                  |
| ------------------------------------- | ------------------------------------------------------- |
| MinIO source image build              | Passed, official release `RELEASE.2025-10-15T17-29-55Z` |
| PostgreSQL and MinIO health checks    | Both healthy                                            |
| Prisma client generation              | Passed                                                  |
| Initial Prisma migration              | Applied successfully                                    |
| TypeScript strict type check          | Passed                                                  |
| Unit and HTTP contract tests          | 63 passed across 4 suites                               |
| Real infrastructure integration tests | 6 passed                                                |
| Production TypeScript build           | Passed                                                  |
| Unit/HTTP statement coverage          | 93.79%                                                  |
| Unit/HTTP line coverage               | 94.07%                                                  |
| Unit/HTTP branch coverage             | 80.39%                                                  |

Coverage excludes the executable `main.ts` entry point. Integration tests are
run separately and are not included in these coverage percentages.

The compiled API also started successfully. Requests to `/docs/`, `/docs-json`,
and `/buckets` each returned HTTP 200.

## Verified behavior

- Bucket creation, listing, lookup, duplicate names, empty deletion, and rejection
  of non-empty deletion.
- Multipart upload, original file metadata, generated physical storage key,
  PostgreSQL metadata persistence, and actual bytes in MinIO.
- SHA-256 on upload and verification after full download.
- Paginated object listings, literal prefix filtering (including SQL wildcard
  characters), metadata lookup, and bucket isolation.
- Same key allowed in different buckets; duplicate key rejected in one bucket.
- Concurrent duplicate uploads produce one success and one conflict, with only
  one stored binary remaining.
- Oversized upload rejection without metadata and acceptance of empty files.
- Object deletion removes both bytes and metadata, followed by empty bucket
  deletion.
- Swagger UI and the generated OpenAPI document.
- Storage/database failures, upload compensation, compensation failure, and
  errors that do not leak internal details to clients.
- Unicode keys exceeding 1024 UTF-8 bytes are rejected before persistence.
- Download stream errors use a generic error envelope when headers have not yet
  been sent; already-started failed downloads close the connection.

The first configuration/service test run failed before implementation. Two
additional regression tests reproduced oversized Unicode key acceptance and
the framework's default download error disclosure before those behaviors were
fixed. All tests above subsequently passed.

## Local setup notes

Windows rejected binding PostgreSQL to host port 5432. Compose now exposes it on
the configurable `POSTGRES_PORT`, default 15432, and the local `DATABASE_URL`
matches. The internal container port remains 5432.

Local `.env` credentials were randomly generated and are excluded from Git.
Tests create uniquely named fixtures and remove only their own objects/buckets.

## Dependency audit

The installation audit reports **0 high/critical and 4 moderate findings** after
updating Multer to 2.3.0 and Prisma's `deepmerge-ts` dependency to the compatible
8.x release. The overrides are recorded in `package.json` and `package-lock.json`.

The remaining findings are in the MinIO SDK dependency chain:
`decode-uri-component`, `query-string`, `stream-json`, and the resulting MinIO
package advisory. A blanket major-version override is not compatible with this
SDK's CommonJS imports. These remain a known limitation of the requested V1
dependency set. The service binds to loopback and has no authentication; it is a
local learning project, not a public production deployment.

Recheck with `npm audit` when updating dependencies. Audit counts describe this
validation run and may change as new advisories are published.
