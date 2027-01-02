import { createHash } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import { prisma, type Tx } from '../../shared/db/prisma.js';
import { AppError } from '../../shared/errors/errors.js';

export interface IdempotentRequest {
  userId: string;
  key: string;
  /** What the request asks for. The same key with a different request is refused. */
  request: unknown;
}

const hashOf = (request: unknown) => createHash('sha256').update(JSON.stringify(request)).digest('hex');

export async function savedResponse<T>(db: Tx, { userId, key, request }: IdempotentRequest): Promise<T | null> {
  const saved = await db.idempotencyKey.findUnique({ where: { userId_key: { userId, key } } });
  if (!saved) return null;
  if (saved.requestHash !== hashOf(request)) {
    throw new AppError(422, 'IDEMPOTENCY_MISMATCH', 'This Idempotency-Key was already used for a different request.');
  }
  return saved.response as T;
}

/** Runs `work` once per key, in one transaction. Repeats get the first response back. */
export function idempotent<T extends Prisma.InputJsonObject>(
  id: IdempotentRequest,
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    // A concurrent duplicate waits on this insert until the first transaction ends.
    const { count } = await tx.idempotencyKey.createMany({
      data: [{ userId: id.userId, key: id.key, requestHash: hashOf(id.request) }],
      skipDuplicates: true,
    });
    if (count === 0) return (await savedResponse<T>(tx, id))!;
    const response = await work(tx);
    await tx.idempotencyKey.update({
      where: { userId_key: { userId: id.userId, key: id.key } },
      data: { response },
    });
    return response;
  });
}
