import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

// Liveness only. Startup already connects to PostgreSQL and checks the MinIO bucket.
@ApiTags('Health')
@Controller('health')
export class HealthController {
  @Get()
  get() {
    return { status: 'ok' };
  }
}
