import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);
  catch(error: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request>();
    // An interrupted client has no response channel left to receive an error.
    if (response.destroyed) return;
    const status = error instanceof HttpException ? error.getStatus() : 500;
    if (status === 416 && error instanceof HttpException) {
      const body = error.getResponse();
      if (typeof body === 'object' && 'size' in body)
        response.setHeader('Content-Range', `bytes */${body.size}`);
      response.setHeader('Accept-Ranges', 'bytes');
    }
    let message: string | string[] = 'Internal server error';
    if (status < 500 && error instanceof HttpException) {
      const body = error.getResponse();
      if (typeof body === 'string') message = body;
      else if (
        'message' in body &&
        (typeof body.message === 'string' ||
          (Array.isArray(body.message) &&
            body.message.every((item: unknown) => typeof item === 'string')))
      )
        message = body.message;
    }
    if (status >= 500)
      this.logger.error(
        error instanceof Error ? error.stack : 'Unknown internal error',
      );
    if (response.headersSent) {
      response.destroy();
      return;
    }
    response.status(status).json({
      statusCode: status,
      message,
      path: request.path,
      timestamp: new Date().toISOString(),
    });
  }
}
