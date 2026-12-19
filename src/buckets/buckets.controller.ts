import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { BucketResponse } from '../common/api-dtos';
import { ApiErrors } from '../common/api-errors';
import { CreateBucketDto } from './buckets.dto';
import { BucketsService } from './buckets.service';

@ApiTags('Buckets')
@ApiErrors(400, 500)
@Controller('buckets')
export class BucketsController {
  constructor(private readonly buckets: BucketsService) {}
  @Post()
  @ApiCreatedResponse({ type: BucketResponse })
  @ApiErrors(409)
  create(@Body() body: CreateBucketDto) {
    return this.buckets.create(body);
  }
  @Get()
  @ApiOkResponse({ type: [BucketResponse] })
  list() {
    return this.buckets.list();
  }
  @Get(':bucketId')
  @ApiOkResponse({ type: BucketResponse })
  @ApiErrors(404)
  get(@Param('bucketId', ParseUUIDPipe) bucketId: string) {
    return this.buckets.get(bucketId);
  }
  @Delete(':bucketId')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Empty bucket deleted' })
  @ApiErrors(404, 409)
  delete(@Param('bucketId', ParseUUIDPipe) bucketId: string) {
    return this.buckets.delete(bucketId);
  }
}
