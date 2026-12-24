import type { Prisma } from '../../generated/prisma/client';

export function developmentValuation() {
  return (
    process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test'
  );
}

// PostgreSQL resets this transaction-local flag before the connection is reused.
export async function enableCostSnapshots(tx: Prisma.TransactionClient) {
  if (developmentValuation())
    await tx.$executeRaw`SET LOCAL salon.development_valuation = 'on'`;
}
