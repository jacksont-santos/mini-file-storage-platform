import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

export interface StreamRequest {
  id: string;
  timestamp: string;
  bucket: string;
  objectId: string;
  objectKey?: string;
  session?: string;
  method: string;
  range?: string;
  statusCode?: number;
  contentRange?: string;
  contentLength?: number;
  bytesWritten: number;
  durationMs: number;
  state: 'pending' | 'streaming' | 'completed' | 'interrupted';
}

@Injectable()
export class DiagnosticsService {
  static readonly capacity = 500;
  static readonly retentionMs = 15 * 60 * 1000;
  private entries: StreamRequest[] = [];

  start(
    input: Pick<
      StreamRequest,
      'bucket' | 'objectId' | 'method' | 'range' | 'session'
    >,
  ) {
    this.prune();
    const entry: StreamRequest = {
      ...input,
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      bytesWritten: 0,
      durationMs: 0,
      state: 'pending',
    };
    this.entries.push(entry);
    if (this.entries.length > DiagnosticsService.capacity) this.entries.shift();
    return entry;
  }

  list(filter: {
    bucket?: string;
    objectId?: string;
    session?: string;
    limit?: number;
  }) {
    this.prune();
    return this.entries
      .filter(
        (entry) =>
          (!filter.bucket || entry.bucket === filter.bucket) &&
          (!filter.objectId || entry.objectId === filter.objectId) &&
          (!filter.session || entry.session === filter.session),
      )
      .slice(-(filter.limit ?? 100))
      .reverse()
      .map((entry) => ({
        ...entry,
        durationMs:
          entry.state === 'pending' || entry.state === 'streaming'
            ? Math.max(0, Date.now() - Date.parse(entry.timestamp))
            : entry.durationMs,
      }));
  }

  private prune() {
    const cutoff = Date.now() - DiagnosticsService.retentionMs;
    this.entries = this.entries.filter(
      (entry) => Date.parse(entry.timestamp) >= cutoff,
    );
  }
}
