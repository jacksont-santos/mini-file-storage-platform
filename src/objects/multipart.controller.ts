import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { Request } from 'express';
import { ApiErrors } from '../common/api-errors';
import { ObjectResponse } from '../common/api-dtos';
import { validateChecksum, validateMetadata } from '../common/stream-utils';
import { ENVIRONMENT } from '../config/config.module';
import { Environment } from '../config/environment';
import { MultipartService } from './multipart.service';
import {
  StreamMetadataDto,
  transferHeaders,
  drainRejectedRequest,
} from './streaming.controller';

class InitiateDto extends StreamMetadataDto {
  @ApiProperty({
    minimum: 1,
    maximum: 10000,
    description: 'Complete requires every part 1..expectedParts',
  })
  @IsInt()
  @Min(1)
  @Max(10000)
  expectedParts!: number;
  @ApiPropertyOptional({
    description: 'Expected SHA-256 of the entire original file',
  })
  @IsOptional()
  @IsString()
  checksum?: string;
}
class PartResponse {
  @ApiProperty() partNumber!: number;
  @ApiProperty() size!: number;
  @ApiProperty() etag!: string;
  @ApiProperty() checksum!: string;
}
class SessionResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['PENDING', 'COMPLETED', 'ABORTED'] }) status!: string;
  @ApiProperty() expectedParts!: number;
  @ApiProperty() key!: string;
  @ApiPropertyOptional({ type: [PartResponse] }) parts?: PartResponse[];
}
@ApiTags('Multipart object uploads (not multipart/form-data)')
@ApiErrors(400, 404, 409, 413, 500)
@Controller()
export class MultipartController {
  constructor(
    private readonly multipart: MultipartService,
    @Inject(ENVIRONMENT) private readonly env: Environment,
  ) {}
  @Post('buckets/:bucketId/multipart-uploads')
  @ApiCreatedResponse({ type: SessionResponse })
  initiate(
    @Param('bucketId', ParseUUIDPipe) bucketId: string,
    @Body() input: InitiateDto,
  ) {
    validateMetadata(input.key, input.originalName, input.contentType);
    validateChecksum(input.checksum);
    return this.multipart.initiate(bucketId, input);
  }
  @Get('multipart-uploads/:uploadId')
  @ApiOkResponse({
    type: SessionResponse,
    description:
      'Confirmed parts, sorted by number; send only missing parts to resume',
  })
  get(@Param('uploadId', ParseUUIDPipe) id: string) {
    return this.multipart.get(id);
  }
  @Put('multipart-uploads/:uploadId/parts/:partNumber')
  @ApiConsumes('application/octet-stream')
  @ApiBody({ schema: { type: 'string', format: 'binary' } })
  @ApiHeader({ name: 'Content-Length', required: true })
  @ApiHeader({ name: 'X-Checksum-Sha256', required: false })
  @ApiOkResponse({
    type: PartResponse,
    description:
      'Part confirmed. Duplicate/concurrent same-number parts return 409.',
  })
  @ApiErrors(415)
  async part(
    @Param('uploadId', ParseUUIDPipe) id: string,
    @Param('partNumber', ParseIntPipe) part: number,
    @Req() req: Request,
    @Headers('x-checksum-sha256') checksum?: string,
  ) {
    validateChecksum(checksum);
    const size = transferHeaders(req, this.env.MULTIPART_MAX_PART_SIZE, true)!;
    try {
      return await this.multipart.part(id, part, req, size, checksum);
    } catch (error) {
      await drainRejectedRequest(req);
      throw error;
    }
  }
  @Post('multipart-uploads/:uploadId/complete')
  @HttpCode(200)
  @ApiOkResponse({
    type: ObjectResponse,
    description:
      'Idempotent completion; validates all parts and computes full SHA-256 by streaming the assembled object',
  })
  complete(@Param('uploadId', ParseUUIDPipe) id: string) {
    return this.multipart.complete(id);
  }
  @Delete('multipart-uploads/:uploadId')
  @HttpCode(204)
  @ApiNoContentResponse({
    description:
      'Idempotent abort; removes provider parts and uncommitted final bytes',
  })
  abort(@Param('uploadId', ParseUUIDPipe) id: string) {
    return this.multipart.abort(id);
  }
}
