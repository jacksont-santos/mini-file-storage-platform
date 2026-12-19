import { Prisma } from '@prisma/client';
export function isDatabaseError(error: unknown, code: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === code
  );
}
