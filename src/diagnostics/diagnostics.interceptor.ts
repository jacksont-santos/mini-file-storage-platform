import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { DiagnosticsService } from './diagnostics.service';

@Injectable()
export class DiagnosticsInterceptor implements NestInterceptor {
  constructor(private readonly diagnostics: DiagnosticsService) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const session = req.query.diagnosticSession;
    const entry = this.diagnostics.start({
      bucket: String(req.params.bucketId),
      objectId: String(req.params.objectId),
      method: req.method,
      range: req.headers.range?.slice(0, 2048),
      session:
        typeof session === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(session)
          ? session
          : undefined,
    });
    // Only this response is instrumented. Forward original arguments and return
    // values unchanged, including write()'s backpressure signal.
    const write = res.write;
    const end = res.end;
    const writeHead = res.writeHead;
    const count = (chunk: unknown, encoding: unknown) => {
      if (typeof chunk === 'string')
        entry.bytesWritten += Buffer.byteLength(
          chunk,
          typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8',
        );
      else if (chunk instanceof Uint8Array)
        entry.bytesWritten += chunk.byteLength;
    };
    const headers = () => {
      if (!res.headersSent) return;
      entry.statusCode = res.statusCode;
      entry.objectKey = res.locals.streamingObjectKey;
      const range = res.getHeader('Content-Range');
      const length = res.getHeader('Content-Length');
      entry.contentRange = range === undefined ? undefined : String(range);
      entry.contentLength = length === undefined ? undefined : Number(length);
    };
    res.writeHead = function (
      this: Response,
      ...args: Parameters<Response['writeHead']>
    ) {
      const result = writeHead.apply(this, args);
      headers();
      entry.state = 'streaming';
      return result;
    } as Response['writeHead'];
    res.write = function (
      this: Response,
      ...args: Parameters<Response['write']>
    ) {
      count(args[0], args[1]);
      return write.apply(this, args);
    } as Response['write'];
    res.end = function (this: Response, ...args: Parameters<Response['end']>) {
      count(args[0], args[1]);
      return end.apply(this, args);
    } as Response['end'];
    const finish = () => {
      headers();
      entry.durationMs = Math.max(0, Date.now() - Date.parse(entry.timestamp));
      entry.state = res.writableFinished ? 'completed' : 'interrupted';
      res.off('finish', finish);
      res.off('close', finish);
      res.write = write;
      res.end = end;
      res.writeHead = writeHead;
    };
    res.once('finish', finish);
    res.once('close', finish);
    return next.handle();
  }
}
