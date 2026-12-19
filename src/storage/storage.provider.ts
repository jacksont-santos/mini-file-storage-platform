import { Readable } from 'node:stream';

export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');
export interface StorageProvider {
  upload(storageKey: string, data: Buffer, contentType: string): Promise<void>;
  download(storageKey: string): Promise<Readable>;
  delete(storageKey: string): Promise<void>;
  uploadStream(
    storageKey: string,
    data: Readable,
    contentType: string,
    size?: number,
  ): Promise<void>;
  range(storageKey: string, start: number, length: number): Promise<Readable>;
  stat(storageKey: string): Promise<{ size: number } | null>;
  initiate(storageKey: string, contentType: string): Promise<string>;
  uploadPart(
    storageKey: string,
    uploadId: string,
    partNumber: number,
    data: Readable,
    size: number,
    checksum?: string,
  ): Promise<{ etag: string; size: number; checksum: string }>;
  complete(
    storageKey: string,
    uploadId: string,
    parts: { part: number; etag: string }[],
  ): Promise<void>;
  abort(storageKey: string, uploadId: string): Promise<void>;
}
