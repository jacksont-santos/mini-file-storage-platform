import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UploadObjectDto {
  @ApiPropertyOptional({
    description:
      'Logical key, at most 1024 UTF-8 bytes. Defaults to a generated UUID.',
    example: 'users/123/avatar.jpg',
    maxLength: 1024,
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  @Matches(/^[^\x00-\x1f\x7f]+$/, {
    message: 'key must not contain control characters',
  })
  key?: string;
}
export class ListObjectsDto {
  @ApiPropertyOptional({ enum: ['video'] })
  @IsOptional()
  @IsIn(['video'])
  mediaType?: 'video';
  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 1000000 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000000)
  page = 1;
  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
  @ApiPropertyOptional({
    description: 'Literal, case-sensitive logical key prefix',
    maxLength: 1024,
  })
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  prefix?: string;
}

export class ObjectKeyDto {
  @ApiPropertyOptional({ description: 'Exact logical key' })
  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  key!: string;
}
