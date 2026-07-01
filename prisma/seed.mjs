import { randomUUID } from "node:crypto";

import nextEnv from "@next/env";
import { hash } from "bcryptjs";
import pg from "pg";

const { loadEnvConfig } = nextEnv;
const { Client } = pg;

loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required to seed the database.");
}

const client = new Client({ connectionString });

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
  await client.connect();

  for (const user of demoUsers) {
    const passwordHash = await hash(user.password, 12);

    await client.query(
      `
        INSERT INTO users (id, email, name, password_hash, created_at, updated_at)
        VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON CONFLICT (email) DO UPDATE SET
          name = EXCLUDED.name,
          password_hash = EXCLUDED.password_hash,
          updated_at = CURRENT_TIMESTAMP
      `,
      [randomUUID(), user.email, user.name, passwordHash],
    );
  }

  console.log(`Seeded ${demoUsers.length} demo users.`);
} finally {
  await client.end();
}
