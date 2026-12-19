import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { map } from 'rxjs';
function jsonNumbers(value: unknown): unknown {
  if (typeof value === 'bigint') {
    const number = Number(value);
    if (!Number.isSafeInteger(number)) throw new Error('Unsafe JSON integer');
    return number;
  }
  if (Array.isArray(value)) return value.map(jsonNumbers);
  if (
    value &&
    typeof value === 'object' &&
    !(value instanceof Date) &&
    !(value instanceof StreamableFile)
  )
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, jsonNumbers(item)]),
    );
  return value;
}
@Injectable()
export class BigIntInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler) {
    return next.handle().pipe(map(jsonNumbers));
  }
}
