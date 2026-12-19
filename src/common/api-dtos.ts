import { ApiProperty } from '@nestjs/swagger';

export class BucketResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'profile-images' }) name!: string;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: Date;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: Date;
}
export class ObjectResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) bucketId!: string;
  @ApiProperty({ example: 'users/123/avatar.jpg' }) key!: string;
  @ApiProperty({ example: 'avatar.jpg' }) originalName!: string;
  @ApiProperty({ example: 'image/jpeg' }) contentType!: string;
  @ApiProperty({ description: 'File size in bytes', example: 1024 })
  size!: number;
  @ApiProperty({
    description: 'Internal physical key: bucket UUID/object UUID',
  })
  storageKey!: string;
  @ApiProperty({
    description: 'Hex-encoded SHA-256',
    minLength: 64,
    maxLength: 64,
  })
  checksum!: string;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: Date;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: Date;
}
export class ObjectPageResponse {
  @ApiProperty({ type: [ObjectResponse] }) items!: ObjectResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() totalPages!: number;
}
export class ErrorResponse {
  @ApiProperty() statusCode!: number;
  @ApiProperty({
    oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
  })
  message!: string | string[];
  @ApiProperty() path!: string;
  @ApiProperty({ format: 'date-time' }) timestamp!: string;
}
