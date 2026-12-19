import { useCallback, useEffect, useState, type MouseEvent } from 'react';
import {
  api,
  errorMessage,
  json,
  type Bucket,
  type ObjectPage,
  type VideoObject,
} from './api';
import { formatBytes, parseVideoPath, videoPath } from './media';
import { UploadPanel } from './UploadPanel';
import { VideoPlayer } from './VideoPlayer';

function Library({
  busy,
  setBusy,
}: {
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const [buckets, setBuckets] = useState<Bucket[]>([]);
  const [bucket, setBucket] = useState('');
  const [bucketError, setBucketError] = useState('');
  const [bucketLoading, setBucketLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ObjectPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setBucketLoading(true);
    api<Bucket[]>('/buckets', { signal: controller.signal })
      .then((rows) => {
        if (controller.signal.aborted) return;
        setBuckets(rows);
        setBucket((previous) =>
          rows.some((row) => row.id === previous)
            ? previous
            : (rows[0]?.id ?? ''),
        );
        setBucketError('');
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setBucketError(errorMessage(failure));
      })
      .finally(() => {
        if (!controller.signal.aborted) setBucketLoading(false);
      });
    return () => controller.abort();
  }, [reload]);
  useEffect(() => {
    if (!bucket) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setData(null);
    api<ObjectPage>(
      `/buckets/${bucket}/objects?mediaType=video&page=${page}&limit=10`,
      { signal: controller.signal },
    )
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(errorMessage(failure));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [bucket, page, reload]);
  const refresh = useCallback(() => setReload((previous) => previous + 1), []);
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">YOUR OBJECT STORAGE, IN MOTION</p>
          <h1>
            Video library<span>.</span>
          </h1>
          <p className="subtitle">
            Store a video. Press play. See what happens underneath.
          </p>
        </div>
        <span className="version-pill">V4 / ADAPTIVE STREAMING</span>
      </div>
      <div className="intro-strip">
        <span className="intro-icon">↗</span>
        <div>
          <strong>A closer look at every byte.</strong>
          <p>
            Open a video to inspect its qualities, buffer and playback events.
          </p>
        </div>
        <span className="mono text-xs ml-auto hidden lg:block">
          UPLOAD → HLS → PLAY
        </span>
      </div>
      <div className="library-grid">
        <div>
          <section className="panel">
            <div className="panel-heading flex-wrap gap-3">
              <h2>
                Stored videos{' '}
                <span className="count">{data?.total ?? '—'}</span>
              </h2>
              <button
                className="text-button"
                disabled={busy || loading || bucketLoading}
                onClick={refresh}
              >
                ↻ Refresh
              </button>
            </div>
            <div className="library-toolbar">
              <label className="field grow">
                Bucket
                <select
                  value={bucket}
                  disabled={busy || bucketLoading}
                  onChange={(event) => {
                    setBucket(event.target.value);
                    setPage(1);
                  }}
                >
                  {!buckets.length && (
                    <option value="">
                      {bucketLoading ? 'Loading buckets…' : 'No buckets yet'}
                    </option>
                  )}
                  {buckets.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <span className="tag mb-1">VIDEO/* ONLY</span>
            </div>
            {bucketError && (
              <p className="error m-5" role="alert">
                {bucketError}
              </p>
            )}
            {error && (
              <p className="error m-5" role="alert">
                {error}
              </p>
            )}
            {loading || bucketLoading ? (
              <p className="empty-inline" role="status">
                Loading library…
              </p>
            ) : data?.items.length ? (
              <div className="table-scroll">
                <table className="library-table">
                  <thead>
                    <tr>
                      <th>Video / Object key</th>
                      <th>Size / MIME type</th>
                      <th>Created</th>
                      <th>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((object) => (
                      <tr key={object.id}>
                        <td>
                          <div className="video-name">
                            <span className="video-icon">▷</span>
                            <div>
                              <strong>{object.originalName}</strong>
                              <small className="mono">{object.key}</small>
                            </div>
                          </div>
                        </td>
                        <td>
                          {formatBytes(object.size)}
                          <small>{object.contentType}</small>
                        </td>
                        <td>
                          {new Date(object.createdAt).toLocaleDateString()}
                          <small>
                            {new Date(object.createdAt).toLocaleTimeString()}
                          </small>
                        </td>
                        <td>
                          <a
                            className="watch-link"
                            aria-disabled={busy}
                            href={videoPath(bucket, object.key)}
                          >
                            Watch ↗
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              !error &&
              !bucketError && (
                <div className="empty-state">
                  <span>▷</span>
                  <h3>
                    {bucket
                      ? 'Your next experiment starts here'
                      : 'Create your first bucket'}
                  </h3>
                  <p>
                    {bucket
                      ? 'Upload a video to explore playback, buffering and Range requests.'
                      : 'A bucket keeps your videos together. Create one below, then upload a video.'}
                  </p>
                </div>
              )
            )}
            <div className="pagination">
              <span>
                {data?.total ?? 0} videos · page {page} of{' '}
                {Math.max(1, data?.totalPages ?? 0)}
              </span>
              <div>
                <button
                  disabled={busy || loading || page <= 1}
                  onClick={() => setPage((previous) => previous - 1)}
                >
                  ← Previous
                </button>
                <button
                  disabled={busy || loading || page >= (data?.totalPages ?? 0)}
                  onClick={() => setPage((previous) => previous + 1)}
                >
                  Next →
                </button>
              </div>
            </div>
          </section>
          <form
            className="create-bucket"
            onSubmit={async (event) => {
              event.preventDefault();
              setCreating(true);
              setBucketError('');
              try {
                const created = await api<Bucket>(
                  '/buckets',
                  json({ name: newName }),
                );
                setBucket(created.id);
                setPage(1);
                setNewName('');
                refresh();
              } catch (failure) {
                setBucketError(errorMessage(failure));
              } finally {
                setCreating(false);
              }
            }}
          >
            <label htmlFor="bucket-name">New bucket</label>
            <input
              id="bucket-name"
              required
              minLength={3}
              maxLength={63}
              pattern="[a-z0-9][a-z0-9-]+[a-z0-9]"
              placeholder="e.g. video-experiments"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              disabled={busy || creating}
            />
            <button className="secondary-button" disabled={busy || creating}>
              {creating ? 'Creating…' : '+ Create'}
            </button>
          </form>
        </div>
        <UploadPanel bucket={bucket} onBusy={setBusy} onUploaded={refresh} />
      </div>
      <div className="explain-grid">
        <div>
          <span>01 / UPLOAD</span>
          <h3>Bring your own footage</h3>
          <p>
            Small files stream directly. Large files transfer in parallel parts.
          </p>
        </div>
        <div>
          <span>02 / WATCH</span>
          <h3>Find the right quality</h3>
          <p>Compare adaptive playback with the original video.</p>
        </div>
        <div>
          <span>03 / EXPLORE</span>
          <h3>Make the invisible visible</h3>
          <p>
            Switch quality and follow the buffer, events and network activity.
          </p>
        </div>
      </div>
    </>
  );
}

function Lab({ bucket, objectKey }: { bucket: string; objectKey: string }) {
  const [object, setObject] = useState<VideoObject | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setObject(null);
    setError('');
    api<VideoObject>(
      `/buckets/${encodeURIComponent(bucket)}/objects/by-key?${new URLSearchParams({ key: objectKey })}`,
      { signal: controller.signal },
    )
      .then((result) => {
        if (!result.contentType.toLowerCase().startsWith('video/'))
          throw new Error(
            'This object is not a video. Select a video from the library.',
          );
        if (!controller.signal.aborted) setObject(result);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(errorMessage(failure));
      });
    return () => controller.abort();
  }, [bucket, objectKey, reload]);
  return (
    <>
      <a className="back-link" href="/videos">
        ← Video library
      </a>
      <div className="page-heading lab-heading">
        <div>
          <p className="eyebrow">STREAMING LAB</p>
          <h1 className="video-title">
            {object?.originalName ?? 'Inspect a stream'}
            <span>.</span>
          </h1>
          <p className="subtitle mono break-all">
            {objectKey}
            {object
              ? ` · ${formatBytes(object.size)} · ${object.contentType}`
              : ''}
          </p>
        </div>
        <button
          className="secondary-button"
          onClick={() => setReload((previous) => previous + 1)}
        >
          ↻ Reload player
        </button>
      </div>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : object ? (
        <VideoPlayer key={`${object.id}-${reload}`} object={object} />
      ) : (
        <p className="empty-inline" role="status">
          Loading video metadata…
        </p>
      )}
    </>
  );
}

export function App() {
  const [path, setPath] = useState(window.location.pathname);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const pop = () => {
      if (busy) {
        history.pushState(null, '', '/videos');
        return;
      }
      setPath(window.location.pathname);
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, [busy]);
  const navigate = (event: MouseEvent<HTMLDivElement>) => {
    const anchor = (event.target as HTMLElement).closest('a');
    if (
      !anchor ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      anchor.target ||
      anchor.origin !== location.origin
    )
      return;
    event.preventDefault();
    if (busy) return;
    history.pushState(null, '', anchor.href);
    setPath(location.pathname);
    window.scrollTo(0, 0);
  };
  const route = parseVideoPath(path);
  return (
    <div className="app-shell" onClick={navigate}>
      <header className="topbar">
        <a className="brand" href="/videos">
          <span className="brand-mark">
            m<span>3</span>
          </span>
          mini s3
          <span className="brand-divider" />{' '}
          <span className="brand-sub">Streaming Lab</span>
        </a>
        <span className="topbar-meta">
          <span className="live-dot" /> LOCAL WORKSPACE
        </span>
      </header>
      <div className="workspace">
        <aside className="sidebar">
          <p className="sidebar-label">WORKSPACE</p>
          <a className={`nav-item ${!route ? 'active' : ''}`} href="/videos">
            <span>▤</span> Video library
          </a>
          <div className={`nav-item ${route ? 'active' : 'muted'}`}>
            <span>◉</span> Streaming Lab
          </div>
          <div className="sidebar-note">
            <span className="tag">HLS / ABR / RANGE</span>
            <p>
              Understand the stream.
              <br />
              One request at a time.
            </p>
            <div className="tiny-bars">▂ ▅ ▃ ▇ ▄ ▆ ▂ ▅</div>
          </div>
          <span className="sidebar-version">MINI S3 · VERSION 4.0</span>
        </aside>
        <main>
          {busy && (
            <p className="upload-notice" role="status">
              Upload in progress. Keep this page open until completion.
            </p>
          )}
          {route ? (
            <Lab key={path} bucket={route.bucket} objectKey={route.key} />
          ) : path === '/' || path === '/videos' || path === '/videos/' ? (
            <Library busy={busy} setBusy={setBusy} />
          ) : (
            <div className="empty-state">
              <h1>Page not found</h1>
              <a href="/videos">Return to video library →</a>
            </div>
          )}
          <footer>
            MINI S3 <span>Adaptive video streaming · Built to be explored</span>
            <span>REACT / NESTJS / MINIO</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
