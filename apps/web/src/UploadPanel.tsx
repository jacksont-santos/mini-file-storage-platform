import { useEffect, useState, type FormEvent } from 'react';
import { errorMessage, type VideoObject } from './api';
import { formatBytes, videoPath } from './media';
import { uploadVideo, type UploadProgress } from './upload';

export function UploadPanel({
  bucket,
  onBusy,
  onUploaded,
}: {
  bucket: string;
  onBusy: (busy: boolean) => void;
  onUploaded: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [key, setKey] = useState('');
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<VideoObject | null>(null);
  const busy =
    !!progress &&
    ['Preparing', 'Uploading', 'Completing'].includes(progress.status);
  useEffect(() => {
    if (!busy) return;
    const prevent = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', prevent);
    return () => window.removeEventListener('beforeunload', prevent);
  }, [busy]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file || !bucket || busy) return;
    if (!file.type.toLowerCase().startsWith('video/')) {
      setError(
        'Select a video file with a video MIME type (for example MP4 or WebM).',
      );
      return;
    }
    if (
      !key ||
      new TextEncoder().encode(key).length > 1024 ||
      /[\x00-\x1f\x7f]/.test(key)
    ) {
      setError(
        'Object key must contain 1–1024 UTF-8 bytes without control characters.',
      );
      return;
    }
    onBusy(true);
    setError('');
    setResult(null);
    try {
      setResult(await uploadVideo(file, bucket, key, setProgress));
      onUploaded();
    } catch (failure) {
      setError(errorMessage(failure));
      setProgress((previous) => ({
        status: 'Failed',
        loaded: previous?.loaded ?? 0,
        session: previous?.session,
      }));
    } finally {
      onBusy(false);
    }
  };
  const percent = file?.size
    ? Math.min(100, ((progress?.loaded ?? 0) / file.size) * 100)
    : 0;
  return (
    <section className="panel upload-panel">
      <div className="panel-heading">
        <h2>Upload a video</h2>
        <span className="tag">V2 TRANSFERS</span>
      </div>
      <form className="p-5" onSubmit={(event) => void submit(event)}>
        <label className="file-picker">
          <span className="upload-symbol">↑</span>
          <strong>Choose a video</strong>
          <span className="muted text-xs">
            MP4, WebM or another video format
          </span>
          <input
            type="file"
            accept="video/*"
            disabled={busy || !bucket}
            onChange={(event) => {
              const selected = event.target.files?.[0] ?? null;
              setFile(selected);
              setKey(selected?.name ?? '');
              setProgress(null);
              setResult(null);
              setError('');
            }}
          />
        </label>
        {file && (
          <p className="file-detail">
            <strong>{file.name}</strong>
            <span>{formatBytes(file.size)}</span>
          </p>
        )}
        <label className="field mt-4">
          Object key
          <input
            required
            value={key}
            disabled={busy || !bucket}
            placeholder="videos/my-video.mp4"
            onChange={(event) => setKey(event.target.value)}
          />
        </label>
        <p className="muted text-xs mt-3 leading-relaxed">
          Files above 16 MiB use parallel multipart upload. Smaller files use
          the existing raw streaming upload.
        </p>
        <button
          className="primary-button w-full mt-5"
          disabled={busy || !file || !bucket}
          type="submit"
        >
          {busy ? `${progress.status}…` : 'Upload video'}
          <span>↑</span>
        </button>
        {progress && (
          <div className="mt-4" aria-live="polite">
            <div className="flex justify-between text-xs">
              <strong>{progress.status}</strong>
              <span>{percent.toFixed(1)}%</span>
            </div>
            <progress
              className="upload-progress"
              max={100}
              value={percent}
              aria-label="Upload progress"
            />
            <p className="mono text-xs muted">
              {formatBytes(progress.loaded)} / {formatBytes(file?.size ?? 0)}
            </p>
            {progress.status === 'Completing' && (
              <p className="text-xs muted mt-2">
                Verifying checksum and finalizing storage…
              </p>
            )}
          </div>
        )}
        {error && (
          <p className="error mt-4" role="alert">
            {error}
          </p>
        )}
        {result && (
          <a
            className="success-link"
            href={videoPath(result.bucketId, result.key)}
          >
            Upload complete · Open Streaming Lab ↗
          </a>
        )}
      </form>
    </section>
  );
}
