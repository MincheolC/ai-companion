import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

import { readDatabaseEnv } from "@/lib/env";

declare global {
  var aiCompanionPrisma: PrismaClient | undefined;
}

function createPrismaClient(): PrismaClient {
  const { DATABASE_URL } = readDatabaseEnv();
  const adapter = new PrismaPg({ connectionString: DATABASE_URL });

  return new PrismaClient({
    adapter,
    transactionOptions: {
      maxWait: 5_000,
      timeout: 10_000,
    },
  });
}

export const prisma = globalThis.aiCompanionPrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.aiCompanionPrisma = prisma;
}
