import { Readable } from 'node:stream';
import { Client } from 'minio';
import { validateEnvironment } from '../src/config/environment';
import { MinioStorageProvider } from '../src/storage/minio-storage.provider';

jest.mock('minio', () => ({ Client: jest.fn() }));
describe('MinioStorageProvider', () => {
  const client = {
    bucketExists: jest.fn(),
    makeBucket: jest.fn(),
    putObject: jest.fn(),
    getObject: jest.fn(),
    removeObject: jest.fn(),
  };
  let provider: MinioStorageProvider;
  beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(Client).mockImplementation(() => client as unknown as Client);
    provider = new MinioStorageProvider(
      validateEnvironment({
        DATABASE_URL: 'postgresql://u:p@localhost/db',
        MINIO_ACCESS_KEY: 'access',
        MINIO_SECRET_KEY: 'secret-password',
      }),
    );
  });
  it('creates the physical bucket if missing', async () => {
    client.bucketExists.mockResolvedValue(false);
    await provider.onModuleInit();
    expect(client.makeBucket).toHaveBeenCalledWith('mini-s3-objects');
  });
  it('keeps an existing bucket', async () => {
    client.bucketExists.mockResolvedValue(true);
    await provider.onModuleInit();
    expect(client.makeBucket).not.toHaveBeenCalled();
  });
  it('tolerates concurrent initialization by the same owner', async () => {
    client.bucketExists.mockResolvedValue(false);
    client.makeBucket.mockRejectedValue({ code: 'BucketAlreadyOwnedByYou' });
    await expect(provider.onModuleInit()).resolves.toBeUndefined();
  });
  it('fails startup on other storage errors', async () => {
    client.bucketExists.mockResolvedValue(false);
    client.makeBucket.mockRejectedValue(new Error('access denied'));
    await expect(provider.onModuleInit()).rejects.toThrow('access denied');
  });
  it('uploads with size and content type', async () => {
    const data = Buffer.from('hello');
    await provider.upload('b/o', data, 'text/plain');
    expect(client.putObject).toHaveBeenCalledWith(
      'mini-s3-objects',
      'b/o',
      data,
      5,
      { 'Content-Type': 'text/plain' },
    );
  });
  it('returns the download stream', async () => {
    const stream = Readable.from('hello');
    client.getObject.mockResolvedValue(stream);
    expect(await provider.download('b/o')).toBe(stream);
  });
  it('deletes from the configured physical bucket', async () => {
    await provider.delete('b/o');
    expect(client.removeObject).toHaveBeenCalledWith('mini-s3-objects', 'b/o');
  });
});
