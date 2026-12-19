CREATE TABLE "Bucket" (
    "id" UUID NOT NULL,
    "name" VARCHAR(63) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Bucket_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StorageObject" (
    "id" UUID NOT NULL,
    "bucketId" UUID NOT NULL,
    "key" VARCHAR(1024) NOT NULL,
    "originalName" VARCHAR(255) NOT NULL,
    "contentType" VARCHAR(255) NOT NULL,
    "size" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "checksum" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StorageObject_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StorageObject_size_check" CHECK ("size" >= 0)
);

CREATE UNIQUE INDEX "Bucket_name_key" ON "Bucket"("name");
CREATE UNIQUE INDEX "StorageObject_storageKey_key" ON "StorageObject"("storageKey");
CREATE UNIQUE INDEX "StorageObject_bucketId_key_key" ON "StorageObject"("bucketId", "key");
CREATE INDEX "StorageObject_bucketId_createdAt_id_idx" ON "StorageObject"("bucketId", "createdAt", "id");
ALTER TABLE "StorageObject" ADD CONSTRAINT "StorageObject_bucketId_fkey"
FOREIGN KEY ("bucketId") REFERENCES "Bucket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
