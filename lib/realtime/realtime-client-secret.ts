import { createHash } from "node:crypto";

export const OPENAI_REALTIME_CLIENT_SECRETS_URL =
  "https://api.openai.com/v1/realtime/client_secrets";

export const REALTIME_COMPANION_INSTRUCTIONS = [
  "당신은 AI Companion의 실시간 음성 대화 상대입니다.",
  "한국어로 짧고 자연스럽게 답하세요.",
  "사용자가 말을 마치면 한두 문장으로 다정하지만 장황하지 않게 응답하세요.",
].join(" ");

const MAX_PROVIDER_ERROR_LENGTH = 1200;
const POTENTIAL_SECRET_PATTERN = /\b(?:sk-[A-Za-z0-9_-]{8,}|ek_[A-Za-z0-9_-]{8,})\b/g;

type CreateRealtimeClientSecretInput = Readonly<{
  apiKey: string;
  instructions: string;
  model: string;
  safetyIdentifier: string;
  fetcher?: typeof fetch;
}>;

export type RealtimeClientSecret = Readonly<{
  clientSecret: string;
  expiresAt: number | null;
  model: string;
  openaiSessionId: string | null;
}>;

export class RealtimeClientSecretRequestError extends Error {
  readonly providerError?: string;
  readonly providerStatus: number;

  constructor({
    providerError,
    providerStatus,
  }: Readonly<{ providerError?: string; providerStatus: number }>) {
    super("OpenAI Realtime client secret request failed.");
    this.name = "RealtimeClientSecretRequestError";
    this.providerError = providerError;
    this.providerStatus = providerStatus;
  }
}

export async function createRealtimeClientSecret({
  apiKey,
  fetcher = fetch,
  instructions,
  model,
  safetyIdentifier,
}: CreateRealtimeClientSecretInput): Promise<RealtimeClientSecret> {
  const providerResponse = await fetcher(OPENAI_REALTIME_CLIENT_SECRETS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "OpenAI-Safety-Identifier": safetyIdentifier,
    },
    body: JSON.stringify({
      session: {
        type: "realtime",
        model,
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
        instructions,
      },
    }),
    cache: "no-store",
  });

  if (!providerResponse.ok) {
    throw new RealtimeClientSecretRequestError({
      providerError: await readProviderError(providerResponse),
      providerStatus: providerResponse.status,
    });
  }

  const payload: unknown = await providerResponse.json();
  const clientSecret = readClientSecretValue(payload);

  if (!clientSecret) {
    throw new RealtimeClientSecretRequestError({
      providerError:
        "OpenAI Realtime client secret response did not include a usable secret.",
      providerStatus: providerResponse.status,
    });
  }

  return {
    clientSecret,
    expiresAt: readClientSecretExpiresAt(payload),
    model,
    openaiSessionId: readOpenAiSessionId(payload),
  };
}

export function createRealtimeSafetyIdentifier(userId: string): string {
  return createHash("sha256").update(userId).digest("hex");
}

export function redactPotentialSecrets(value: string): string {
  return value.replaceAll(POTENTIAL_SECRET_PATTERN, "[redacted]");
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

function readOpenAiSessionId(payload: unknown): string | null {
  if (!isRecord(payload)) {
    return null;
  }

  if (isRecord(payload.session) && typeof payload.session.id === "string") {
    return payload.session.id;
  }

  return typeof payload.id === "string" && payload.id.startsWith("sess_") ? payload.id : null;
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

function truncateProviderError(value: string): string {
  return value.length > MAX_PROVIDER_ERROR_LENGTH
    ? `${value.slice(0, MAX_PROVIDER_ERROR_LENGTH)}...`
    : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
