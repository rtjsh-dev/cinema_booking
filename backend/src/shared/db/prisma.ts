import { PrismaPg } from '@prisma/adapter-pg';
import { type Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { config } from '../config/config.js';

const adapter = new PrismaPg({
  connectionString: config.DATABASE_URL,
  max: config.DATABASE_POOL_SIZE,
  // Fail fast instead of queueing forever when the database is struggling.
  connectionTimeoutMillis: 5_000,
  statement_timeout: 10_000,
  idle_in_transaction_session_timeout: 15_000,
});

export const prisma = new PrismaClient({ adapter });
export type Tx = Prisma.TransactionClient;
