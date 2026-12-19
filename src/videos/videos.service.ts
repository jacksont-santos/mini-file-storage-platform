import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { STORAGE_PROVIDER, StorageProvider } from '../storage/storage.provider';
import { hlsKey } from './profiles';

@Injectable()
export class VideosService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}
  async status(objectId: string) {
    const object = await this.prisma.storageObject.findUnique({
      where: { id: objectId },
      include: { videoProcessing: true },
    });
    if (!object) throw new NotFoundException('Object not found');
    if (!object.videoProcessing)
      return { objectId, status: 'NOT_SCHEDULED', renditions: [] };
    const { artifacts: _artifacts, ...result } = object.videoProcessing;
    return {
      ...result,
      masterUrl:
        result.status === 'COMPLETED'
          ? `/videos/${objectId}/hls/master.m3u8`
          : null,
    };
  }
  // Existing V3 videos can explicitly enter the pipeline without being uploaded again.
  async schedule(objectId: string) {
    const object = await this.prisma.storageObject.findUnique({
      where: { id: objectId },
    });
    if (!object) throw new NotFoundException('Object not found');
    if (!object.contentType.toLowerCase().startsWith('video/'))
      throw new ConflictException('Object is not a video');
    await this.prisma.videoProcessing.upsert({
      where: { objectId },
      create: { objectId },
      update: {},
    });
    return this.status(objectId);
  }
  async artifact(objectId: string, path: string) {
    let key: string;
    try {
      key = hlsKey(objectId, path);
    } catch {
      throw new NotFoundException('HLS artifact not found');
    }
    const record = await this.prisma.videoProcessing.findUnique({
      where: { objectId },
    });
    if (
      !record ||
      record.status !== 'COMPLETED' ||
      !(record.artifacts as string[]).includes(path)
    )
      throw new NotFoundException('HLS artifact not available');
    const info = await this.storage.stat(key);
    if (!info) throw new NotFoundException('HLS artifact missing');
    return {
      stream: await this.storage.download(key),
      size: info.size,
      contentType: path.endsWith('.m3u8')
        ? 'application/vnd.apple.mpegurl'
        : 'video/mp2t',
    };
  }
  async deleteArtifacts(objectId: string) {
    const record = await this.prisma.videoProcessing.findUnique({
      where: { objectId },
    });
    if (!record) return;
    if (record.status === 'PENDING' || record.status === 'PROCESSING')
      throw new ConflictException(
        'Video processing is active; wait for completion before deleting',
      );
    for (const path of record.artifacts as string[])
      await this.storage.delete(hlsKey(objectId, path));
  }
}
