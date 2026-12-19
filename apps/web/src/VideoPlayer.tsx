import Hls from 'hls.js';
import { HlsPanel } from './HlsPanel';
import { useEffect, useRef, useState } from 'react';
import {
  API,
  api,
  errorMessage,
  type StreamRequest,
  type VideoObject,
} from './api';
import {
  bufferedAhead,
  bufferedRanges,
  formatBytes,
  formatDuration,
  networkStateName,
  readyStateName,
  type BufferedRange,
} from './media';

interface Snapshot {
  time: number;
  duration: number;
  ranges: BufferedRange[];
  ready: number;
  network: number;
  rate: number;
  paused: boolean;
  seeking: boolean;
}
const initial: Snapshot = {
  time: 0,
  duration: NaN,
  ranges: [],
  ready: 0,
  network: 0,
  rate: 1,
  paused: true,
  seeking: false,
};
const events = [
  'loadstart',
  'loadedmetadata',
  'loadeddata',
  'canplay',
  'canplaythrough',
  'play',
  'playing',
  'pause',
  'waiting',
  'stalled',
  'seeking',
  'seeked',
  'progress',
  'ended',
  'error',
  'ratechange',
  'emptied',
] as const;
const mediaErrors: Record<number, string> = {
  1: 'Playback was interrupted. Reload the player to try again.',
  2: 'The video connection failed. Check the API connection and reload.',
  3: 'The browser could not decode this video. Its codec may be unsupported or the file may be damaged.',
  4: 'Video unavailable or format unsupported. Check the object and use a browser-compatible MP4 or WebM.',
};

export function VideoPlayer({ object }: { object: VideoObject }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [hlsReady, setHlsReady] = useState(false);
  const [mode, setMode] = useState<'hls' | 'original'>('hls');
  const [engine, setEngine] = useState<'auto' | 'hlsjs'>('auto');
  const hlsRef = useRef<Hls | null>(null);
  const [levels, setLevels] = useState<
    { height: number; width: number; bitrate: number }[]
  >([]);
  const [level, setLevel] = useState(-1);
  const [quality, setQuality] = useState(-1);
  const [nativeHls, setNativeHls] = useState(false);
  const [hlsEvents, setHlsEvents] = useState<{ time: number; name: string }[]>(
    [],
  );
  const useHls = hlsReady && mode === 'hls';
  const [session] = useState(() => crypto.randomUUID());
  const [snapshot, setSnapshot] = useState(initial);
  const [history, setHistory] = useState<
    { id: number; time: string; name: string; position: number }[]
  >([]);
  const sequence = useRef(0);
  const [playError, setPlayError] = useState('');
  const [requests, setRequests] = useState<StreamRequest[]>([]);
  const [networkError, setNetworkError] = useState('');
  const [lastPoll, setLastPoll] = useState('');
  const url = `${API}/buckets/${encodeURIComponent(object.bucketId)}/objects/${encodeURIComponent(object.id)}/download?diagnosticSession=${session}`;

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const read = () =>
      setSnapshot({
        time: video.currentTime,
        duration: video.duration,
        ranges: bufferedRanges(video.buffered),
        ready: video.readyState,
        network: video.networkState,
        rate: video.playbackRate,
        paused: video.paused,
        seeking: video.seeking,
      });
    const record = (event: Event) => {
      read();
      setHistory((previous) =>
        [
          {
            id: ++sequence.current,
            time: new Date().toLocaleTimeString(),
            name: event.type,
            position: video.currentTime,
          },
          ...previous,
        ].slice(0, 150),
      );
      if (event.type === 'error')
        setPlayError(mediaErrors[video.error?.code ?? 4] ?? 'Playback failed.');
    };
    events.forEach((name) => video.addEventListener(name, record));
    video.addEventListener('timeupdate', read);
    video.addEventListener('durationchange', read);
    const timer = window.setInterval(read, 250);
    // The browser owns playback requests and seeking; no fetch/blob playback path.
    setPlayError('');
    setLevels([]);
    setLevel(-1);
    setQuality(-1);
    setNativeHls(false);
    setHlsEvents([]);
    const recordHls = (name: string) =>
      setHlsEvents((previous) =>
        [{ time: video.currentTime, name }, ...previous].slice(0, 150),
      );
    if (useHls) {
      const master =
        API + '/videos/' + encodeURIComponent(object.id) + '/hls/master.m3u8';
      if (
        engine === 'auto' &&
        video.canPlayType('application/vnd.apple.mpegurl')
      ) {
        setNativeHls(true);
        video.src = master;
        recordHls('Native HLS: browser controls ABR');
      } else if (Hls.isSupported()) {
        const hls = new Hls();
        hlsRef.current = hls;
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          setLevels(
            hls.levels.map((l) => ({
              height: l.height,
              width: l.width,
              bitrate: l.bitrate,
            })),
          );
          recordHls('Manifest loaded: ' + hls.levels.length + ' levels');
        });
        hls.on(Hls.Events.LEVEL_SWITCHED, (_, data) => {
          setLevel(data.level);
          recordHls(
            'Quality changed → ' +
              hls.levels[data.level]?.height +
              'p (level ' +
              data.level +
              ')',
          );
        });
        hls.on(Hls.Events.FRAG_LOADED, (_, data) =>
          recordHls(
            'Segment loaded: ' + data.frag.sn + ' / level ' + data.frag.level,
          ),
        );
        hls.on(Hls.Events.ERROR, (_, data) => {
          recordHls(data.details);
          if (data.fatal) {
            setPlayError(
              'HLS playback failed: ' +
                data.details +
                '. Reload the player to retry.',
            );
            hls.destroy();
            hlsRef.current = null;
          }
        });
        hls.loadSource(master);
        hls.attachMedia(video);
      } else
        setPlayError(
          'This browser does not support HLS. Select Original / Range.',
        );
    } else video.src = url;
    return () => {
      hlsRef.current?.destroy();
      hlsRef.current = null;
      clearInterval(timer);
      events.forEach((name) => video.removeEventListener(name, record));
      video.removeEventListener('timeupdate', read);
      video.removeEventListener('durationchange', read);
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [url, useHls, object.id, engine]);

  useEffect(() => {
    if (useHls) return;
    const controller = new AbortController();
    let timer: number | undefined;
    const poll = async () => {
      try {
        const rows = await api<StreamRequest[]>(
          `/diagnostics/stream-requests?${new URLSearchParams({ bucket: object.bucketId, objectId: object.id, session, limit: '500' })}`,
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) {
          setRequests(rows);
          setNetworkError('');
          setLastPoll(new Date().toLocaleTimeString());
        }
      } catch (error) {
        if (!controller.signal.aborted) setNetworkError(errorMessage(error));
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(poll, 1000);
      }
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [object.bucketId, object.id, session, useHls]);

  const ahead = bufferedAhead(snapshot.ranges, snapshot.time);
  const duration =
    Number.isFinite(snapshot.duration) && snapshot.duration > 0
      ? snapshot.duration
      : 0;
  const percent = (time: number) =>
    duration ? Math.max(0, Math.min(100, (time / duration) * 100)) : 0;
  const bytes = requests.reduce((sum, row) => sum + row.bytesWritten, 0);
  const diagnostics: [string, string][] = [
    ['Current Time', `${snapshot.time.toFixed(2)} s`],
    ['Duration', formatDuration(snapshot.duration)],
    ['Buffered Ahead', `${ahead.toFixed(2)} s`],
    ['Ready State', readyStateName(snapshot.ready)],
    ['Network State', networkStateName(snapshot.network)],
    ['Playback Rate', `${snapshot.rate}×`],
    ['Paused', String(snapshot.paused)],
    ['Seeking', String(snapshot.seeking)],
  ];
  return (
    <>
      <HlsPanel objectId={object.id} onReady={setHlsReady} />
      <section className="panel mb-5 p-5">
        <label className="field">
          Playback mode
          <select
            value={mode}
            onChange={(event) =>
              setMode(event.target.value as 'hls' | 'original')
            }
          >
            <option value="hls">
              HLS / Adaptive Bitrate
              {!hlsReady ? ' (waiting for processing)' : ''}
            </option>
            <option value="original">Original / HTTP Range</option>
          </select>
        </label>
        {useHls && (
          <>
            {Hls.isSupported() && (
              <label className="field mt-3">
                HLS engine
                <select
                  value={engine}
                  onChange={(event) =>
                    setEngine(event.target.value as 'auto' | 'hlsjs')
                  }
                >
                  <option value="auto">
                    Browser default (native when available)
                  </option>
                  <option value="hlsjs">
                    hls.js · quality controls and ABR diagnostics
                  </option>
                </select>
              </label>
            )}
            <label className="field mt-3">
              Quality
              <select
                value={quality}
                disabled={nativeHls || !levels.length}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setQuality(next);
                  if (hlsRef.current) hlsRef.current.currentLevel = next;
                }}
              >
                <option value={-1}>Auto</option>
                {levels.map((l, i) => (
                  <option key={i} value={i}>
                    {l.height}p · {Math.round(l.bitrate / 1000)} kbps
                  </option>
                ))}
              </select>
            </label>
            <p className="mono mt-3">
              {nativeHls
                ? 'Native HLS: quality selection and level telemetry are controlled by the browser.'
                : 'Current quality: ' +
                  (levels[level]
                    ? levels[level]!.width +
                      ' × ' +
                      levels[level]!.height +
                      ' · ' +
                      Math.round(levels[level]!.bitrate / 1000) +
                      ' kbps'
                    : 'Waiting…') +
                  ' · Available levels: ' +
                  levels.length}
            </p>
          </>
        )}
      </section>
      <div className="lab-grid">
        <section className="panel player-panel">
          <div className="panel-heading">
            <h2>Video Player</h2>
            <span className="tag">
              {useHls
                ? nativeHls
                  ? 'NATIVE HLS'
                  : 'HLS.JS / ABR'
                : 'HTML5 / RANGE'}
            </span>
          </div>
          <div className="video-stage">
            <video
              ref={ref}
              controls
              preload="metadata"
              crossOrigin="anonymous"
              aria-label={object.originalName}
            />
          </div>
          {playError && (
            <p className="error m-4" role="alert">
              {playError}
            </p>
          )}
          <div className="player-footer">
            <span className="live-dot" />
            {snapshot.seeking
              ? 'Seeking'
              : snapshot.paused
                ? 'Ready when you are'
                : 'Playing'}
            <span className="ml-auto mono">
              {formatDuration(snapshot.time)} /{' '}
              {formatDuration(snapshot.duration)}
            </span>
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading">
            <h2>Player Diagnostics</h2>
            <span className="live-label">LIVE</span>
          </div>
          <dl className="diagnostics">
            {diagnostics.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <section className="panel mt-5">
        <div className="panel-heading">
          <h2>Buffer Timeline</h2>
          <span className="muted">
            {snapshot.ranges.length} buffered range
            {snapshot.ranges.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="p-5">
          <div
            className="buffer-track"
            role="img"
            aria-label={`Position ${snapshot.time.toFixed(1)} seconds. Buffered ranges: ${snapshot.ranges.map((range) => `${range.start.toFixed(1)} to ${range.end.toFixed(1)} seconds`).join(', ') || 'none'}`}
          >
            {snapshot.ranges.map((range, index) => (
              <span
                className="buffer-segment"
                key={index}
                style={{
                  left: `${percent(range.start)}%`,
                  width: `${percent(range.end) - percent(range.start)}%`,
                }}
              />
            ))}
            <span
              className="buffer-played"
              style={{ width: `${percent(snapshot.time)}%` }}
            />
            <span
              className="buffer-position"
              style={{ left: `${percent(snapshot.time)}%` }}
            />
          </div>
          <div className="flex justify-between mono text-xs mt-3 muted">
            <span>00:00</span>
            <span>{formatDuration(snapshot.duration)}</span>
          </div>
          <div className="buffer-legend">
            <span>
              <i className="legend-green" />
              Buffered
            </span>
            <span>
              <i className="legend-position" />
              Current position
            </span>
            <span>
              <i className="legend-empty" />
              Not buffered
            </span>
          </div>
          <p className="mono text-xs muted mt-3 break-all">
            Buffered Ranges ·{' '}
            {snapshot.ranges
              .map(
                (range) =>
                  `[${range.start.toFixed(2)}s – ${range.end.toFixed(2)}s]`,
              )
              .join('  ') || 'Waiting for video data'}
          </p>
        </div>
      </section>
      {!useHls && (
        <section className="panel mt-5">
          <div className="panel-heading">
            <div>
              <h2>Network Monitor</h2>
              <p className="muted text-xs mt-1">
                Server observations · polling every second
                {lastPoll ? ` · updated ${lastPoll}` : ''}
              </p>
            </div>
            <span className="tag">{requests.length} REQUESTS</span>
          </div>
          <div className="network-summary">
            <strong>{formatBytes(bytes)}</strong>
            <span>body bytes written by API in retained requests</span>
            <span className="ml-auto">
              {requests.filter((row) => row.statusCode === 206).length} partial
              responses
            </span>
          </div>
          {networkError && (
            <p className="error m-4" role="alert">
              Monitor unavailable: {networkError} Playback can continue;
              retrying automatically.
            </p>
          )}
          <div className="table-scroll">
            <table className="network-table">
              <thead>
                <tr>
                  {[
                    'Time / Method',
                    'Status',
                    'Range requested',
                    'Content-Range',
                    'Content-Length',
                    'Written',
                    'Duration',
                    'State',
                  ].map((title) => (
                    <th key={title}>{title}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {requests.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <span>
                        {new Date(row.timestamp).toLocaleTimeString()}
                      </span>
                      <small>{row.method}</small>
                    </td>
                    <td>
                      <span
                        className={`status-code ${row.statusCode === 206 ? 'partial' : ''}`}
                      >
                        {row.statusCode ?? '…'}
                      </span>
                    </td>
                    <td>{row.range ?? 'No Range'}</td>
                    <td>{row.contentRange ?? '—'}</td>
                    <td>
                      {row.contentLength === undefined
                        ? '—'
                        : `${row.contentLength.toLocaleString()} B`}
                    </td>
                    <td>{formatBytes(row.bytesWritten)}</td>
                    <td>{row.durationMs.toLocaleString()} ms</td>
                    <td>{row.state}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!requests.length && (
            <p className="empty-inline">
              Waiting for the browser to request video data.
            </p>
          )}
          <p className="panel-note">
            Last 500 requests, retained for 15 minutes. Written bytes are
            measured at the server, not browser acknowledgements. Seeking may
            interrupt a request; cached seeks may need no new request.
          </p>
        </section>
      )}
      {useHls && (
        <section className="panel mt-5">
          <div className="panel-heading">
            <h2>HLS events / Quality changes</h2>
            <span className="tag">LIVE</span>
          </div>
          <div className="p-5 max-h-80 overflow-auto">
            {hlsEvents.map((event, index) => (
              <p className="mono text-xs mb-2" key={index}>
                {formatDuration(event.time)} → {event.name}
              </p>
            ))}
          </div>
        </section>
      )}
      <section className="panel mt-5">
        <div className="panel-heading">
          <h2>Player Events</h2>
          <button className="text-button" onClick={() => setHistory([])}>
            Clear events
          </button>
        </div>
        <div className="event-log" aria-label="Recent player events">
          {history.length ? (
            history.map((event) => (
              <div key={event.id}>
                <time>{event.time}</time>
                <span
                  className={
                    ['seeking', 'seeked', 'waiting', 'error'].includes(
                      event.name,
                    )
                      ? 'event-highlight'
                      : ''
                  }
                >
                  {event.name}
                </span>
                <span className="ml-auto muted">
                  {event.position.toFixed(2)} s
                </span>
              </div>
            ))
          ) : (
            <p className="muted">No player events yet.</p>
          )}
        </div>
        <p className="panel-note">
          Newest first · last 150 events. Use the native video timeline to
          explore seeking.
        </p>
      </section>
    </>
  );
}
