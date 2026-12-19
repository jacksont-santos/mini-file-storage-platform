export const API = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? 'http://127.0.0.1:3000' : '/api')
).replace(/\/$/, '');
export interface Bucket {
  id: string;
  name: string;
}
export interface VideoObject {
  id: string;
  bucketId: string;
  key: string;
  originalName: string;
  contentType: string;
  size: number;
  createdAt: string;
}
export interface ObjectPage {
  items: VideoObject[];
  total: number;
  totalPages: number;
}
export interface Capabilities {
  maxFileSize: number;
  minPartSize: number;
  maxPartSize: number;
  maxParts: number;
  parallelism: number;
}
export interface StreamRequest {
  id: string;
  timestamp: string;
  method: string;
  range?: string;
  statusCode?: number;
  contentRange?: string;
  contentLength?: number;
  bytesWritten: number;
  durationMs: number;
  state: 'pending' | 'streaming' | 'completed' | 'interrupted';
}
export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, options);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError')
      throw error;
    throw new Error(
      'Cannot reach the API. Check the backend connection and CORS configuration.',
    );
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      message?: string | string[];
    } | null;
    throw new Error(
      `${response.status} · ${Array.isArray(body?.message) ? body.message.join('; ') : body?.message || response.statusText}`,
    );
  }
  return response.status === 204
    ? (undefined as T)
    : (response.json() as Promise<T>);
}
export function json(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}
export const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : 'Something went wrong. Please try again.';

export function uploadBytes(
  path: string,
  bytes: Blob,
  onProgress: (loaded: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `${API}${path}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.timeout = 30 * 60 * 1000;
    xhr.upload.onprogress = (event) =>
      onProgress(Math.min(event.loaded, bytes.size));
    xhr.onerror = () =>
      reject(
        new Error('Upload connection failed. Check the API and try again.'),
      );
    xhr.ontimeout = () => reject(new Error('Upload timed out.'));
    xhr.onabort = () => reject(new Error('Upload interrupted.'));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(bytes.size);
        resolve();
      } else {
        let detail = xhr.statusText;
        try {
          detail = JSON.parse(xhr.responseText).message || detail;
        } catch {
          /* non-JSON proxy error */
        }
        reject(new Error(`${xhr.status} · ${detail}`));
      }
    };
    xhr.send(bytes);
  });
}
