import { applyDecorators } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { ErrorResponse } from './api-dtos';
export function ApiErrors(...statuses: number[]) {
  const labels: Record<number, string> = {
    400: 'Invalid request',
    404: 'Resource not found',
    409: 'Resource conflict',
    413: 'File exceeds upload limit',
    415: 'Expected multipart/form-data',
    500: 'Internal server error',
  };
  return applyDecorators(
    ...statuses.map((status) =>
      ApiResponse({ status, description: labels[status], type: ErrorResponse }),
    ),
  );
}
