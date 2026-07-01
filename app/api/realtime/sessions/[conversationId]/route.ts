import { NextResponse } from "next/server";
import { z, ZodError } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import type { SafeUser } from "@/lib/auth/user";
import { prisma } from "@/lib/db/prisma";

export const runtime = "nodejs";

const patchRealtimeSessionSchema = z
  .object({
    openaiSessionId: z.string().trim().min(1).optional(),
    status: z.literal("FINISHED").optional(),
  })
  .refine((value) => value.openaiSessionId || value.status, {
    message: "At least one session field is required.",
  });

type PatchRealtimeSessionRequest = z.infer<typeof patchRealtimeSessionSchema>;

type PatchRealtimeSessionSuccessResponse = Readonly<{
  conversationId: string;
  finishedAt: string | null;
  openaiSessionId: string | null;
  status: string;
}>;

type PatchRealtimeSessionErrorResponse = Readonly<{
  error: string;
}>;

type RouteParams = Readonly<{
  params: Promise<{
    conversationId: string;
  }>;
}>;

export async function PATCH(
  request: Request,
  { params }: RouteParams,
): Promise<NextResponse<PatchRealtimeSessionSuccessResponse | PatchRealtimeSessionErrorResponse>> {
  let user: SafeUser | null;

  try {
    user = await getCurrentUser();
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Auth session configuration is invalid." },
        { status: 500 },
      );
    }

    throw error;
  }

  if (!user) {
    return NextResponse.json({ error: "Authentication is required." }, { status: 401 });
  }

  let payload: PatchRealtimeSessionRequest;

  try {
    payload = patchRealtimeSessionSchema.parse(await request.json());
  } catch (error) {
    if (error instanceof ZodError || error instanceof SyntaxError) {
      return NextResponse.json({ error: "Realtime session payload is invalid." }, { status: 400 });
    }

    throw error;
  }

  const { conversationId } = await params;
  const conversation = await prisma.conversation.findFirst({
    where: {
      id: conversationId,
      userId: user.id,
    },
    select: {
      id: true,
      finishedAt: true,
      openaiSessionId: true,
      status: true,
    },
  });

  if (!conversation) {
    return NextResponse.json({ error: "Conversation was not found." }, { status: 404 });
  }

  if (
    payload.openaiSessionId &&
    conversation.openaiSessionId &&
    conversation.openaiSessionId !== payload.openaiSessionId
  ) {
    return NextResponse.json(
      { error: "Conversation is already linked to a different OpenAI session." },
      { status: 409 },
    );
  }

  const data: {
    finishedAt?: Date;
    openaiSessionId?: string;
    status?: "FINISHED";
  } = {};

  if (payload.openaiSessionId) {
    data.openaiSessionId = payload.openaiSessionId;
  }

  if (payload.status === "FINISHED") {
    data.status = "FINISHED";
    data.finishedAt = conversation.finishedAt ?? new Date();
  }

  const updated = await prisma.conversation.update({
    where: {
      id: conversation.id,
    },
    data,
    select: {
      id: true,
      finishedAt: true,
      openaiSessionId: true,
      status: true,
    },
  });

  return NextResponse.json({
    conversationId: updated.id,
    finishedAt: updated.finishedAt?.toISOString() ?? null,
    openaiSessionId: updated.openaiSessionId,
    status: updated.status,
  });
}
