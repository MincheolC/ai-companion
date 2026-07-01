import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { readRealtimeEnv } from "@/lib/env";

export const runtime = "nodejs";

const OPENAI_REALTIME_CLIENT_SECRETS_URL =
  "https://api.openai.com/v1/realtime/client_secrets";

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

const MAX_PROVIDER_ERROR_LENGTH = 1200;
const POTENTIAL_SECRET_PATTERN = /\b(?:sk-[A-Za-z0-9_-]{8,}|ek_[A-Za-z0-9_-]{8,})\b/g;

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

  const providerResponse = await fetch(OPENAI_REALTIME_CLIENT_SECRETS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
      "OpenAI-Safety-Identifier": "ai-companion-realtime-spike-local",
    },
    body: JSON.stringify({
      session: {
        type: "realtime",
        model: env.OPENAI_REALTIME_MODEL,
        output_modalities: ["audio"],
        audio: {
          input: {
            turn_detection: {
              type: "semantic_vad",
            },
            transcription: {
              model: "gpt-4o-transcribe",
            },
          },
          output: {
            voice: "marin",
          },
        },
        instructions: SPIKE_INSTRUCTIONS,
      },
    }),
    cache: "no-store",
  });

  if (!providerResponse.ok) {
    const providerError = await readProviderError(providerResponse);

    return NextResponse.json(
      {
        error: "OpenAI Realtime client secret request failed.",
        providerStatus: providerResponse.status,
        ...(providerError ? { providerError } : {}),
      },
      { status: 502 },
    );
  }

  const payload: unknown = await providerResponse.json();
  const clientSecret = readClientSecretValue(payload);

  if (!clientSecret) {
    return NextResponse.json(
      {
        error: "OpenAI Realtime client secret response did not include a usable secret.",
      },
      { status: 502 },
    );
  }

  return NextResponse.json({
    clientSecret,
    expiresAt: readClientSecretExpiresAt(payload),
    model: env.OPENAI_REALTIME_MODEL,
  });
}

function readClientSecretValue(payload: unknown): string | null {
  if (!isRecord(payload)) {
    return null;
  }

  if (typeof payload.value === "string") {
    return payload.value;
  }

  if (isRecord(payload.client_secret) && typeof payload.client_secret.value === "string") {
    return payload.client_secret.value;
  }

  return null;
}

function readClientSecretExpiresAt(payload: unknown): number | null {
  if (!isRecord(payload)) {
    return null;
  }

  if (typeof payload.expires_at === "number") {
    return payload.expires_at;
  }

  if (isRecord(payload.client_secret) && typeof payload.client_secret.expires_at === "number") {
    return payload.client_secret.expires_at;
  }

  return null;
}

async function readProviderError(response: Response): Promise<string | undefined> {
  const text = await response.text();

  if (!text.trim()) {
    return undefined;
  }

  try {
    const payload: unknown = JSON.parse(text);
    const message = readProviderErrorMessage(payload);

    if (message) {
      return truncateProviderError(redactPotentialSecrets(message));
    }
  } catch {
    return truncateProviderError(redactPotentialSecrets(text.trim()));
  }

  return truncateProviderError(redactPotentialSecrets(text.trim()));
}

function readProviderErrorMessage(payload: unknown): string | null {
  if (!isRecord(payload)) {
    return null;
  }

  const error = payload.error;

  if (typeof error === "string") {
    return error;
  }

  if (isRecord(error)) {
    const message = typeof error.message === "string" ? error.message : null;
    const type = typeof error.type === "string" ? error.type : null;
    const param = typeof error.param === "string" ? error.param : null;
    const code = typeof error.code === "string" ? error.code : null;
    const parts = [
      message,
      type ? `type=${type}` : null,
      param ? `param=${param}` : null,
      code ? `code=${code}` : null,
    ].filter((part): part is string => Boolean(part));

    return parts.length > 0 ? parts.join(" ") : null;
  }

  return null;
}

function redactPotentialSecrets(value: string): string {
  return value.replaceAll(POTENTIAL_SECRET_PATTERN, "[redacted]");
}

function truncateProviderError(value: string): string {
  return value.length > MAX_PROVIDER_ERROR_LENGTH
    ? `${value.slice(0, MAX_PROVIDER_ERROR_LENGTH)}...`
    : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
