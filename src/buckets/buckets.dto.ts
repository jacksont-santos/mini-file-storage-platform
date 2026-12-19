import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';

export class CreateBucketDto {
  @ApiProperty({
    example: 'profile-images',
    minLength: 3,
    maxLength: 63,
    pattern: '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$',
  })
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, {
    message:
      'name must contain 3-63 lowercase letters, digits or hyphens, and start and end with a letter or digit',
  })
  name!: string;
}
