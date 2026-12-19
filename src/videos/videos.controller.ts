import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { VideosService } from './videos.service';

@ApiTags('Video processing / HLS')
@Controller()
export class VideosController {
  constructor(private readonly videos: VideosService) {}
  @Get('objects/:id/video-processing')
  @ApiOperation({
    summary: 'Processing state, source metadata and available renditions',
  })
  status(@Param('id', ParseUUIDPipe) id: string) {
    return this.videos.status(id);
  }
  @Post('objects/:id/video-processing')
  @ApiOperation({ summary: 'Schedule an existing video (idempotent)' })
  schedule(@Param('id', ParseUUIDPipe) id: string) {
    return this.videos.schedule(id);
  }
  @Get('videos/:id/hls/*path')
  @ApiProduces('application/vnd.apple.mpegurl', 'video/mp2t')
  async artifact(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('path') path: string | string[],
    @Res() response: Response,
  ) {
    const artifact = await this.videos.artifact(
      id,
      Array.isArray(path) ? path.join('/') : path,
    );
    response.setHeader('Content-Type', artifact.contentType);
    response.setHeader('Content-Length', artifact.size);
    response.setHeader('Cache-Control', 'no-cache');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      await pipeline(artifact.stream, response);
    } catch {
      response.destroy();
    }
  }
}
