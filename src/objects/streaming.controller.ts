import {
  BadRequestException,
  Controller,
  Headers,
  Inject,
  Param,
  ParseUUIDPipe,
  PayloadTooLargeException,
  Put,
  Query,
  Req,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiHeader,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { Request } from 'express';
import { finished } from 'node:stream/promises';
import { ApiErrors } from '../common/api-errors';
import { ObjectResponse } from '../common/api-dtos';
import { validateChecksum, validateMetadata } from '../common/stream-utils';
import { ENVIRONMENT } from '../config/config.module';
import { Environment } from '../config/environment';
import { StreamingService } from './streaming.service';

export class StreamMetadataDto {
  @ApiProperty() @IsString() key!: string;
  @ApiPropertyOptional({ default: 'file' })
  @IsOptional()
  @IsString()
  originalName = 'file';
  @ApiPropertyOptional({ default: 'application/octet-stream' })
  @IsOptional()
  @IsString()
  contentType = 'application/octet-stream';
}
export function transferHeaders(req: Request, max: number, required = false) {
  if (
    req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !==
    'application/octet-stream'
  )
    throw new UnsupportedMediaTypeException(
      'Send raw bytes as application/octet-stream',
    );
  const raw = req.headers['content-length'];
  if (
    (required && raw === undefined) ||
    (raw !== undefined &&
      (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))))
  )
    throw new BadRequestException('Valid Content-Length is required');
  const size = raw === undefined ? undefined : Number(raw);
  if (size !== undefined && size > max)
    throw new PayloadTooLargeException(
      'Transfer exceeds configured size limit',
    );
  return size;
}
export async function drainRejectedRequest(req: Request) {
  // Finish receiving bounded part bodies before replying, so clients still
  // writing a rejected duplicate receive 409 instead of a connection reset.
  if (!req.destroyed) {
    req.resume();
    await finished(req, { cleanup: true }).catch(() => undefined);
  }
}
@ApiTags('Streaming')
@Controller('buckets/:bucketId/objects')
export class StreamingController {
  constructor(
    private readonly streaming: StreamingService,
    @Inject(ENVIRONMENT) private readonly env: Environment,
  ) {}
  @Put()
  @ApiConsumes('application/octet-stream')
  @ApiBody({ schema: { type: 'string', format: 'binary' } })
  @ApiHeader({
    name: 'X-Checksum-Sha256',
    required: false,
    description: 'Expected lowercase SHA-256',
  })
  @ApiOkResponse({ type: ObjectResponse, description: 'Raw streaming upload' })
  @ApiErrors(400, 404, 409, 413, 415, 500)
  async upload(
    @Param('bucketId', ParseUUIDPipe) bucketId: string,
    @Query() input: StreamMetadataDto,
    @Req() req: Request,
    @Headers('x-checksum-sha256') checksum?: string,
  ) {
    validateMetadata(input.key, input.originalName, input.contentType);
    validateChecksum(checksum);
    const size = transferHeaders(req, this.env.MAX_STREAM_SIZE);
    try {
      return await this.streaming.upload(bucketId, input, req, size, checksum);
    } catch (error) {
      await drainRejectedRequest(req);
      throw error;
    }
  }
}
