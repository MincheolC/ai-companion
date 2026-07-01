import { z } from "zod";

export const serverEnvSchema = z.object({
  DATABASE_URL: z.string().url(),
  AUTH_SECRET: z.string().min(32),
  AUTH_URL: z.string().url(),
  OPENAI_API_KEY: z.string().min(1),
  OPENAI_REALTIME_MODEL: z.string().default("gpt-realtime-2"),
});

export const realtimeEnvSchema = z.object({
  OPENAI_API_KEY: z.string().min(1),
  OPENAI_REALTIME_MODEL: z.string().default("gpt-realtime-2"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type RealtimeEnv = z.infer<typeof realtimeEnvSchema>;

export function readServerEnv(rawEnv: NodeJS.ProcessEnv = process.env): ServerEnv {
  return serverEnvSchema.parse(rawEnv);
}

export function readRealtimeEnv(rawEnv: NodeJS.ProcessEnv = process.env): RealtimeEnv {
  return realtimeEnvSchema.parse(rawEnv);
}
