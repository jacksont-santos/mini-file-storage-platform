CREATE TYPE "VideoProcessingStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');
CREATE TABLE "VideoProcessing" (
  "objectId" UUID NOT NULL PRIMARY KEY,
  "status" "VideoProcessingStatus" NOT NULL DEFAULT 'PENDING',
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "error" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "metadata" JSONB,
  "renditions" JSONB NOT NULL DEFAULT '[]',
  "artifacts" JSONB NOT NULL DEFAULT '[]',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VideoProcessing_objectId_fkey" FOREIGN KEY ("objectId") REFERENCES "StorageObject"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "VideoProcessing_status_createdAt_idx" ON "VideoProcessing"("status", "createdAt");
