import {
  api,
  json,
  uploadBytes,
  type Capabilities,
  type VideoObject,
} from './api';
export type UploadStatus =
  'Preparing' | 'Uploading' | 'Completing' | 'Completed' | 'Failed';
export interface UploadProgress {
  status: UploadStatus;
  loaded: number;
  session?: string;
}
export function uploadPlan(size: number, config: Capabilities) {
  if (!Number.isSafeInteger(size) || size <= 0 || size > config.maxFileSize)
    throw new Error('File is empty or exceeds the server file-size limit.');
  const partSize = Math.max(
    config.minPartSize,
    Math.min(8 * 1024 * 1024, config.maxPartSize),
    Math.ceil(size / config.maxParts),
  );
  if (partSize > config.maxPartSize)
    throw new Error('File exceeds the configured multipart capacity.');
  return {
    partSize,
    parts: Math.ceil(size / partSize),
    multipart: size > 16 * 1024 * 1024,
  };
}

export async function uploadVideo(
  file: File,
  bucket: string,
  key: string,
  report: (progress: UploadProgress) => void,
): Promise<VideoObject> {
  report({ status: 'Preparing', loaded: 0 });
  const config = await api<Capabilities>('/client/config');
  const plan = uploadPlan(file.size, config);
  const metadata = { key, originalName: file.name, contentType: file.type };
  const bucketPath = `/buckets/${encodeURIComponent(bucket)}`;
  if (!plan.multipart) {
    report({ status: 'Uploading', loaded: 0 });
    await uploadBytes(
      `${bucketPath}/objects?${new URLSearchParams(metadata)}`,
      file,
      (loaded) => report({ status: 'Uploading', loaded }),
    );
    const object = await api<VideoObject>(
      `${bucketPath}/objects/by-key?${new URLSearchParams({ key })}`,
    );
    report({ status: 'Completed', loaded: file.size });
    return object;
  }
  const session = await api<{ id: string }>(
    `${bucketPath}/multipart-uploads`,
    json({ ...metadata, expectedParts: plan.parts }),
  );
  const loaded = Array<number>(plan.parts).fill(0);
  const update = (status: UploadStatus) =>
    report({
      status,
      loaded: loaded.reduce((sum, bytes) => sum + bytes, 0),
      session: session.id,
    });
  let next = 0;
  let failure: unknown;
  update('Uploading');
  await Promise.all(
    Array.from(
      { length: Math.min(3, Math.max(1, config.parallelism), plan.parts) },
      async () => {
        while (!failure && next < plan.parts) {
          const index = next++;
          try {
            await uploadBytes(
              `/multipart-uploads/${session.id}/parts/${index + 1}`,
              file.slice(
                index * plan.partSize,
                Math.min(file.size, (index + 1) * plan.partSize),
              ),
              (bytes) => {
                loaded[index] = bytes;
                update('Uploading');
              },
            );
          } catch (error) {
            failure = error;
          }
        }
      },
    ),
  );
  if (failure) {
    // Waited for every in-flight part before aborting (V2 uses shared session locks).
    try {
      await api(`/multipart-uploads/${session.id}`, { method: 'DELETE' });
    } catch {
      throw new Error(
        `Upload failed; cleanup could not be confirmed. Pending session: ${session.id}. Retry cleanup in the V2 client/API.`,
      );
    }
    throw failure;
  }
  update('Completing');
  try {
    const object = await api<VideoObject>(
      `/multipart-uploads/${session.id}/complete`,
      { method: 'POST' },
    );
    update('Completed');
    return object;
  } catch (error) {
    // Completion is idempotent. Preserve this ID for retry after an ambiguous network failure.
    throw new Error(
      `${error instanceof Error ? error.message : 'Completion failed'}. Retry completion for session ${session.id} in the V2 client/API.`,
    );
  }
}
