import { Controller, Get, Header, Module, Query } from '@nestjs/common';
import { ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
import { DiagnosticsService } from './diagnostics.service';
import { DiagnosticsInterceptor } from './diagnostics.interceptor';

class DiagnosticsQuery {
  @ApiPropertyOptional() @IsOptional() @IsUUID() bucket?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() objectId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^[a-zA-Z0-9-]{1,80}$/)
  session?: string;
  @ApiPropertyOptional({ default: 100, maximum: 500 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit = 100;
}

@ApiTags('Streaming diagnostics')
@Controller('diagnostics')
export class DiagnosticsController {
  constructor(private readonly diagnostics: DiagnosticsService) {}
  @Get('stream-requests')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'Recent stream requests, newest first; bounded in-memory history, reset on restart',
  })
  list(@Query() query: DiagnosticsQuery) {
    return this.diagnostics.list(query);
  }
}

@Module({
  controllers: [DiagnosticsController],
  providers: [DiagnosticsService, DiagnosticsInterceptor],
  exports: [DiagnosticsService, DiagnosticsInterceptor],
})
export class DiagnosticsModule {}
