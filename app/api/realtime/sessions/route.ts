import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import type { SafeUser } from "@/lib/auth/user";
import { prisma } from "@/lib/db/prisma";
import { readRealtimeEnv } from "@/lib/env";
import {
  createRealtimeClientSecret,
  createRealtimeSafetyIdentifier,
  REALTIME_COMPANION_INSTRUCTIONS,
  RealtimeClientSecretRequestError,
} from "@/lib/realtime/realtime-client-secret";

export const runtime = "nodejs";

type RealtimeSessionSuccessResponse = Readonly<{
  conversationId: string;
  clientSecret: string;
  expiresAt: number | null;
  model: string;
}>;

type RealtimeSessionErrorResponse = Readonly<{
  error: string;
  providerError?: string;
  providerStatus?: number;
}>;

export async function POST(): Promise<
  NextResponse<RealtimeSessionSuccessResponse | RealtimeSessionErrorResponse>
> {
  let user: SafeUser | null;

  try {
    user = await getCurrentUser();
  } catch (error) {
    if (error instanceof ZodError) {
      return configErrorResponse();
    }

    throw error;
  }

  if (!user) {
    return NextResponse.json({ error: "Authentication is required." }, { status: 401 });
  }

  try {
    const env = readRealtimeEnv();
    const clientSecret = await createRealtimeClientSecret({
      apiKey: env.OPENAI_API_KEY,
      instructions: REALTIME_COMPANION_INSTRUCTIONS,
      model: env.OPENAI_REALTIME_MODEL,
      safetyIdentifier: createRealtimeSafetyIdentifier(user.id),
    });
    const conversation = await prisma.conversation.create({
      data: {
        userId: user.id,
        ...(clientSecret.openaiSessionId
          ? { openaiSessionId: clientSecret.openaiSessionId }
          : {}),
      },
      select: {
        id: true,
      },
    });

    return NextResponse.json({
      conversationId: conversation.id,
      clientSecret: clientSecret.clientSecret,
      expiresAt: clientSecret.expiresAt,
      model: clientSecret.model,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return configErrorResponse();
    }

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

function configErrorResponse(): NextResponse<RealtimeSessionErrorResponse> {
  return NextResponse.json(
    { error: "Realtime session configuration is invalid." },
    { status: 500 },
  );
}
