ALTER TABLE "StorageObject" ALTER COLUMN "size" TYPE BIGINT;
CREATE TYPE "UploadStatus" AS ENUM ('PENDING', 'COMPLETED', 'ABORTED');
CREATE TABLE "MultipartUpload" (
  "id" UUID PRIMARY KEY,
  "bucketId" UUID NOT NULL REFERENCES "Bucket"("id") ON DELETE RESTRICT,
  "key" VARCHAR(1024) NOT NULL,
  "storageKey" TEXT NOT NULL UNIQUE,
  "storageUploadId" TEXT NOT NULL,
  "status" "UploadStatus" NOT NULL DEFAULT 'PENDING',
  "contentType" VARCHAR(255) NOT NULL,
  "originalName" VARCHAR(255) NOT NULL,
  "expectedParts" INTEGER NOT NULL CHECK ("expectedParts" BETWEEN 1 AND 10000),
  "checksum" CHAR(64),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "completedAt" TIMESTAMP(3)
);
CREATE INDEX "MultipartUpload_bucketId_status_createdAt_idx" ON "MultipartUpload"("bucketId", "status", "createdAt");
CREATE TABLE "MultipartUploadPart" (
  "uploadId" UUID NOT NULL REFERENCES "MultipartUpload"("id") ON DELETE CASCADE,
  "partNumber" INTEGER NOT NULL CHECK ("partNumber" BETWEEN 1 AND 10000),
  "size" BIGINT NOT NULL CHECK ("size" > 0),
  "etag" TEXT NOT NULL,
  "checksum" CHAR(64) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("uploadId", "partNumber")
);
