import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { readRealtimeEnv } from "@/lib/env";
import {
  createRealtimeClientSecret,
  RealtimeClientSecretRequestError,
} from "@/lib/realtime/realtime-client-secret";

export const runtime = "nodejs";

const SPIKE_INSTRUCTIONS = [
  "당신은 AI Companion의 Realtime WebRTC spike 검증용 음성 에이전트입니다.",
  "한국어로 짧고 또렷하게 답하세요.",
  "사용자가 '안녕'이라고 하면 한 문장으로 반갑게 인사하세요.",
].join(" ");

type RealtimeClientSecretResponse = Readonly<{
  clientSecret: string;
  expiresAt: number | null;
  model: string;
}>;

type RealtimeClientSecretErrorResponse = Readonly<{
  error: string;
  providerStatus?: number;
  providerError?: string;
}>;

export async function POST(): Promise<
  NextResponse<RealtimeClientSecretResponse | RealtimeClientSecretErrorResponse>
> {
  let env: ReturnType<typeof readRealtimeEnv>;

  try {
    env = readRealtimeEnv();
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        {
          error: "OPENAI_API_KEY is required to create a Realtime client secret.",
        },
        { status: 500 },
      );
    }

    throw error;
  }

  try {
    const clientSecret = await createRealtimeClientSecret({
      apiKey: env.OPENAI_API_KEY,
      instructions: SPIKE_INSTRUCTIONS,
      model: env.OPENAI_REALTIME_MODEL,
      safetyIdentifier: "ai-companion-realtime-spike-local",
    });

    return NextResponse.json({
      clientSecret: clientSecret.clientSecret,
      expiresAt: clientSecret.expiresAt,
      model: clientSecret.model,
    });
  } catch (error) {
    if (error instanceof RealtimeClientSecretRequestError) {
      return NextResponse.json(
        {
          error: "OpenAI Realtime client secret request failed.",
          providerStatus: error.providerStatus,
          ...(error.providerError ? { providerError: error.providerError } : {}),
        },
        { status: 502 },
      );
    }

    throw error;
  }
}
