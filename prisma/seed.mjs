import nextEnv from "@next/env";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

const { loadEnvConfig } = nextEnv;

loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required to seed the database.");
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({
  adapter,
  transactionOptions: {
    maxWait: 5_000,
    timeout: 10_000,
  },
});

const demoUsers = [
  {
    email: "demo1@example.com",
    name: "Demo User 1",
    password: "password1234",
  },
  {
    email: "demo2@example.com",
    name: "Demo User 2",
    password: "password1234",
  },
];

try {
  for (const user of demoUsers) {
    const passwordHash = await hash(user.password, 12);

    await prisma.user.upsert({
      where: { email: user.email },
      update: {
        name: user.name,
        passwordHash,
      },
      create: {
        email: user.email,
        name: user.name,
        passwordHash,
      },
    });
  }

  console.log(`Seeded ${demoUsers.length} demo users.`);
} finally {
  await prisma.$disconnect();
}
