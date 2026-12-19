import { z } from 'zod';

const port = z.coerce.number().int().min(1).max(65535);
const schema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  LOG_LEVEL: z.enum(['debug', 'log', 'warn', 'error']).optional(),
  REDIS_URL: z
    .string()
    .url()
    .default('redis://127.0.0.1:16379')
    .refine((value) => {
      const url = new URL(value);
      return (
        ['redis:', 'rediss:'].includes(url.protocol) &&
        /^\/(\d+)?$/.test(url.pathname || '/') &&
        !url.search &&
        !url.hash
      );
    }, 'Must be a redis:// or rediss:// URL with an optional numeric database'),
  DATABASE_URL: z
    .string()
    .url()
    .refine(
      (value) => /^postgres(ql)?:\/\//.test(value),
      'Must be a PostgreSQL URL',
    ),
  PORT: port.default(3000),
  HOST: z.enum(['127.0.0.1', '0.0.0.0']).default('127.0.0.1'),
  WEB_ORIGINS: z
    .string()
    .default('http://127.0.0.1:5173,http://localhost:5173'),
  MAX_STREAM_SIZE: z.coerce
    .number()
    .int()
    .min(1)
    .max(5497558138880)
    .default(10737418240),
  MULTIPART_MIN_PART_SIZE: z.coerce
    .number()
    .int()
    .min(5242880)
    .max(5368709120)
    .default(5242880),
  MULTIPART_MAX_PART_SIZE: z.coerce
    .number()
    .int()
    .min(5242880)
    .max(5368709120)
    .default(67108864),
  MULTIPART_MAX_PARTS: z.coerce.number().int().min(1).max(10000).default(10000),
  TRANSFER_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(3600000)
    .default(1800000),
  MINIO_ENDPOINT: z.string().min(1).default('127.0.0.1'),
  MINIO_PORT: port.default(9000),
  MINIO_ACCESS_KEY: z.string().min(3),
  MINIO_SECRET_KEY: z.string().min(8),
  MINIO_USE_SSL: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  MINIO_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/)
    .default('mini-s3-objects'),
  MAX_UPLOAD_SIZE: z.coerce
    .number()
    .int()
    .min(1)
    .max(104857600)
    .default(10485760),
});

export type Environment = z.infer<typeof schema>;
export function validateEnvironment(
  input: Record<string, unknown>,
): Environment {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new Error(
      `Invalid environment: ${result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
    );
  }
  if (result.data.MULTIPART_MIN_PART_SIZE > result.data.MULTIPART_MAX_PART_SIZE)
    throw new Error('Invalid environment: multipart minimum exceeds maximum');
  const origins = result.data.WEB_ORIGINS.split(',').map((value) =>
    value.trim(),
  );
  if (
    origins.some((value) => {
      try {
        const url = new URL(value);
        return (
          !['http:', 'https:'].includes(url.protocol) || url.origin !== value
        );
      } catch {
        return true;
      }
    })
  )
    throw new Error(
      'Invalid environment: WEB_ORIGINS must contain comma-separated HTTP origins',
    );
  if (result.data.NODE_ENV === 'production') {
    for (const name of [
      'WEB_ORIGINS',
      'MINIO_ENDPOINT',
      'REDIS_URL',
    ] as const) {
      if (!input[name])
        throw new Error(
          `Invalid environment: ${name} must be explicit in production`,
        );
    }
  }
  return result.data;
}
