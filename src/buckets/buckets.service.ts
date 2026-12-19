import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { isDatabaseError } from '../common/database-error';

@Injectable()
export class BucketsService {
  constructor(private readonly prisma: PrismaService) {}
  async create(input: { name: string }) {
    try {
      return await this.prisma.bucket.create({ data: input });
    } catch (error) {
      if (isDatabaseError(error, 'P2002'))
        throw new ConflictException('Bucket name already exists');
      throw error;
    }
  }
  list() {
    return this.prisma.bucket.findMany({
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }
  async get(id: string) {
    const bucket = await this.prisma.bucket.findUnique({ where: { id } });
    if (!bucket) throw new NotFoundException('Bucket not found');
    return bucket;
  }
  async delete(id: string): Promise<void> {
    // The restrictive foreign key makes this atomic with concurrent object creation.
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.multipartUpload.deleteMany({
          where: { bucketId: id, status: { in: ['COMPLETED', 'ABORTED'] } },
        });
        await tx.bucket.delete({ where: { id } });
      });
    } catch (error) {
      if (isDatabaseError(error, 'P2003'))
        throw new ConflictException('Bucket is not empty');
      if (isDatabaseError(error, 'P2025'))
        throw new NotFoundException('Bucket not found');
      throw error;
    }
  }
}
