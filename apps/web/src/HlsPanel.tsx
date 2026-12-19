import { useEffect, useState } from 'react';
import { api, errorMessage } from './api';

export interface Processing {
  objectId: string;
  status: 'NOT_SCHEDULED' | 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  attempts?: number;
  error?: string;
  metadata?: {
    duration: number;
    width: number;
    height: number;
    videoCodec: string;
    audioCodec: string | null;
    bitrate: number | null;
  };
  renditions: {
    name: string;
    width: number;
    height: number;
    videoBitrate: number;
  }[];
}
export function HlsPanel({
  objectId,
  onReady,
}: {
  objectId: string;
  onReady: (ready: boolean) => void;
}) {
  const [processing, setProcessing] = useState<Processing | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    const poll = async () => {
      try {
        const result = await api<Processing>(
          `/objects/${objectId}/video-processing`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        setProcessing(result);
        setError('');
        onReady(result.status === 'COMPLETED');
        if (result.status !== 'PENDING' && result.status !== 'PROCESSING')
          return;
      } catch (failure) {
        if (controller.signal.aborted) return;
        setError(errorMessage(failure));
      }
      timer = window.setTimeout(poll, 2000);
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [objectId, onReady, revision]);
  return (
    <section className="panel mb-5">
      <div className="panel-heading">
        <h2>Video Processing Pipeline</h2>
        <span className="tag" role="status">
          {processing?.status ?? 'Loading…'}
        </span>
      </div>
      <div className="p-5">
        {processing?.status === 'NOT_SCHEDULED' && (
          <button
            className="secondary-button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api(`/objects/${objectId}/video-processing`, {
                  method: 'POST',
                });
                setRevision((r) => r + 1);
              } catch (failure) {
                setError(errorMessage(failure));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Scheduling…' : 'Generate HLS for this video'}
          </button>
        )}
        {(processing?.status === 'PENDING' ||
          processing?.status === 'PROCESSING') && (
          <p>
            Processing video… Original playback remains available. Attempt{' '}
            {processing.attempts || 0} / 3.
          </p>
        )}
        {processing?.metadata && (
          <p className="mono text-xs muted">
            {processing.metadata.width} × {processing.metadata.height} ·{' '}
            {processing.metadata.duration.toFixed(1)} s ·{' '}
            {processing.metadata.videoCodec} /{' '}
            {processing.metadata.audioCodec || 'no audio'} ·{' '}
            {processing.metadata.bitrate
              ? `${Math.round(processing.metadata.bitrate / 1000)} kbps`
              : 'bitrate unavailable'}
          </p>
        )}
        {!!processing?.renditions.length && (
          <p className="mt-3">
            Processing completed ·{' '}
            {processing.renditions.map((r) => `✓ ${r.name}`).join(' / ')}
          </p>
        )}
        {processing?.error && (
          <p className="error mt-3 break-all">
            {processing.status === 'FAILED'
              ? 'Processing failed'
              : 'Retrying after failure'}
            : {processing.error}
          </p>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
