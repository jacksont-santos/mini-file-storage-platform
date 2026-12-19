import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
  ApiHeader,
  ApiResponse,
} from '@nestjs/swagger';
import contentDisposition from 'content-disposition';
import { Response } from 'express';
import { ObjectPageResponse, ObjectResponse } from '../common/api-dtos';
import { ApiErrors } from '../common/api-errors';
import { MultipartGuard } from './multipart.guard';
import { ListObjectsDto, UploadObjectDto, ObjectKeyDto } from './objects.dto';
import { ObjectsService } from './objects.service';
import { DiagnosticsInterceptor } from '../diagnostics/diagnostics.interceptor';

@ApiTags('Objects')
@ApiErrors(400, 404, 500)
@Controller('buckets/:bucketId/objects')
export class ObjectsController {
  constructor(private readonly objects: ObjectsService) {}
  @Post()
  @UseGuards(MultipartGuard)
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        key: {
          type: 'string',
          minLength: 1,
          maxLength: 1024,
          description:
            'Optional logical key, at most 1024 UTF-8 bytes; defaults to a generated UUID',
        },
      },
    },
  })
  @ApiCreatedResponse({ type: ObjectResponse })
  @ApiErrors(409, 413, 415)
  upload(
    @Param('bucketId', ParseUUIDPipe) bucketId: string,
    @Body() body: UploadObjectDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('A file is required');
    if (body.key !== undefined && Buffer.byteLength(body.key, 'utf8') > 1024)
      throw new BadRequestException('key must not exceed 1024 UTF-8 bytes');
    if (
      file.originalname.length > 255 ||
      /[\x00-\x1f\x7f]/.test(file.originalname)
    )
      throw new BadRequestException('Invalid original filename');
    if (file.mimetype.length > 255)
      throw new BadRequestException('Content-Type is too long');
    return this.objects.upload(bucketId, body.key, file);
  }
  @Get()
  @ApiOkResponse({ type: ObjectPageResponse })
  list(
    @Param('bucketId', ParseUUIDPipe) bucketId: string,
    @Query() query: ListObjectsDto,
  ) {
    return this.objects.list(bucketId, query);
  }
  @Get('by-key')
  @ApiOkResponse({ type: ObjectResponse })
  getByKey(
    @Param('bucketId', ParseUUIDPipe) bucketId: string,
    @Query() query: ObjectKeyDto,
  ) {
    return this.objects.getByKey(bucketId, query.key);
  }
  @Get(':objectId')
  @ApiOkResponse({ type: ObjectResponse })
  get(
    @Param('bucketId', ParseUUIDPipe) bucketId: string,
    @Param('objectId', ParseUUIDPipe) objectId: string,
  ) {
    return this.objects.get(bucketId, objectId);
  }
  @Get(':objectId/download')
  @UseInterceptors(DiagnosticsInterceptor)
  @ApiHeader({
    name: 'Range',
    required: false,
    description:
      'Single bytes=start-end or bytes=start-; suffix/multiple ranges return 416',
  })
  @ApiResponse({
    status: 206,
    description:
      'Partial content; Content-Range and Content-Length describe the selected bytes',
  })
  @ApiResponse({
    status: 416,
    description: 'Invalid range; Content-Range: bytes */TOTAL',
  })
  @ApiOkResponse({
    description:
      'Complete file streamed as an attachment. Accept-Ranges: bytes.',
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
    headers: {
      'Content-Type': { schema: { type: 'string' } },
      'Content-Length': { schema: { type: 'integer' } },
      'Content-Disposition': { schema: { type: 'string' } },
    },
  })
  async download(
    @Param('bucketId', ParseUUIDPipe) bucketId: string,
    @Param('objectId', ParseUUIDPipe) objectId: string,
    @Res({ passthrough: true }) response: Response,
    @Headers('range') rangeHeader?: string,
  ) {
    const { metadata, stream, range } = await this.objects.download(
      bucketId,
      objectId,
      rangeHeader,
      (key) => {
        response.locals.streamingObjectKey = key;
      },
    );
    response.setHeader('Accept-Ranges', 'bytes');
    if (range) {
      response.status(206);
      response.setHeader(
        'Content-Range',
        `bytes ${range.start}-${range.end}/${metadata.size}`,
      );
    }
    const disconnect = () => stream.destroy();
    response.once('close', disconnect);
    stream.once('end', () => response.off('close', disconnect));
    stream.once('error', () => response.off('close', disconnect));
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(stream, {
      type: metadata.contentType,
      length: range ? range.end - range.start + 1 : Number(metadata.size),
      disposition: contentDisposition(metadata.originalName),
    }).setErrorHandler(() => {
      if (response.destroyed) return;
      if (response.headersSent) {
        response.destroy();
        return;
      }
      response.removeHeader('Content-Length');
      response.removeHeader('Content-Disposition');
      response.status(500).type('application/json').json({
        statusCode: 500,
        message: 'Internal server error',
        path: response.req.path,
        timestamp: new Date().toISOString(),
      });
    });
  }
  @Delete(':objectId')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Object bytes and metadata deleted' })
  delete(
    @Param('bucketId', ParseUUIDPipe) bucketId: string,
    @Param('objectId', ParseUUIDPipe) objectId: string,
  ) {
    return this.objects.delete(bucketId, objectId);
  }
}
