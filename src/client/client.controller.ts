import { Controller, Get, Inject, Redirect } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { ENVIRONMENT } from '../config/config.module';
import { Environment } from '../config/environment';

@ApiExcludeController()
@Controller()
export class ClientController {
  constructor(@Inject(ENVIRONMENT) private readonly env: Environment) {}

  @Get()
  @Redirect('/client/', 302)
  index() {}

  @Get('client/config')
  config() {
    // Public capabilities only. Never serialize the environment object.
    return {
      maxFileSize: this.env.MAX_STREAM_SIZE,
      minPartSize: this.env.MULTIPART_MIN_PART_SIZE,
      maxPartSize: this.env.MULTIPART_MAX_PART_SIZE,
      maxParts: this.env.MULTIPART_MAX_PARTS,
      parallelism: 3,
    };
  }
}
