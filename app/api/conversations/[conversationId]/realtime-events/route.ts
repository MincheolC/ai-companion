import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import type { SafeUser } from "@/lib/auth/user";
import {
  createPersistableRealtimeEvent,
  deriveConversationMessage,
  deriveInterruptedItemCandidate,
  deriveResponseUsageCandidate,
  type DerivedConversationMessage,
} from "@/lib/conversations/realtime-event-persistence";
import { realtimeEventPersistenceRequestSchema } from "@/lib/conversations/realtime-event-persistence";
import { prisma } from "@/lib/db/prisma";

export const runtime = "nodejs";

type RealtimeEventPersistenceSuccessResponse = Readonly<{
  conversationId: string;
  storedEventCount: number;
  storedMessageCount: number;
}>;

type RealtimeEventPersistenceErrorResponse = Readonly<{
  error: string;
}>;

type PersistenceCounts = Readonly<{
  storedEventCount: number;
  storedMessageCount: number;
}>;

type RouteParams = Readonly<{
  params: Promise<{
    conversationId: string;
  }>;
}>;

type PersistenceTransactionClient = Pick<
  typeof prisma,
  "conversationMessage" | "realtimeEvent"
>;

export async function POST(
  request: Request,
  { params }: RouteParams,
): Promise<
  NextResponse<RealtimeEventPersistenceSuccessResponse | RealtimeEventPersistenceErrorResponse>
> {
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

  const { conversationId } = await params;

  let payload: ReturnType<typeof realtimeEventPersistenceRequestSchema.parse>;

  try {
    payload = realtimeEventPersistenceRequestSchema.parse(await request.json());
  } catch (error) {
    if (error instanceof ZodError || error instanceof SyntaxError) {
      return NextResponse.json(
        { error: "Realtime event payload is invalid." },
        { status: 400 },
      );
    }

    throw error;
  }

  const conversation = await prisma.conversation.findFirst({
    where: {
      id: conversationId,
      userId: user.id,
    },
    select: {
      id: true,
    },
  });

  if (!conversation) {
    return NextResponse.json({ error: "Conversation was not found." }, { status: 404 });
  }

  const result = await prisma.$transaction((tx) =>
    persistRealtimeEvents(tx, conversation.id, payload.events),
  );

  return NextResponse.json({
    conversationId: conversation.id,
    storedEventCount: result.storedEventCount,
    storedMessageCount: result.storedMessageCount,
  });
}

async function persistRealtimeEvents(
  tx: PersistenceTransactionClient,
  conversationId: string,
  envelopes: ReturnType<typeof realtimeEventPersistenceRequestSchema.parse>["events"],
): Promise<PersistenceCounts> {
  let storedEventCount = 0;
  let storedMessageCount = 0;

  for (const envelope of envelopes) {
    const event = createPersistableRealtimeEvent(envelope);
    const createdEvent = await tx.realtimeEvent.createMany({
      data: [
        {
          conversationId,
          direction: "server",
          eventId: event.eventId,
          itemId: event.itemId,
          payload: event.payload,
          receivedAt: event.receivedAt,
          responseId: event.responseId,
          type: event.type,
          ...(event.usage === null ? {} : { usage: event.usage }),
        },
      ],
      skipDuplicates: true,
    });

    if (createdEvent.count === 0) {
      continue;
    }

    storedEventCount += createdEvent.count;

    const usageCandidate = deriveResponseUsageCandidate(event);

    if (usageCandidate) {
      await tx.conversationMessage.updateMany({
        where: {
          conversationId,
          responseId: usageCandidate.responseId,
          role: "ASSISTANT",
        },
        data: {
          usage: usageCandidate.usage,
        },
      });
    }

    const message = deriveConversationMessage(event);

    if (message) {
      storedMessageCount += await persistDerivedConversationMessage(
        tx,
        conversationId,
        message,
        event.receivedAt,
      );
    }

    const interruptedItem = deriveInterruptedItemCandidate(event);

    if (interruptedItem) {
      await tx.conversationMessage.updateMany({
        where: {
          conversationId,
          itemId: interruptedItem.itemId,
          role: "ASSISTANT",
        },
        data: {
          status: "INTERRUPTED",
        },
      });
    }
  }

  return {
    storedEventCount,
    storedMessageCount,
  };
}

async function persistDerivedConversationMessage(
  tx: PersistenceTransactionClient,
  conversationId: string,
  message: DerivedConversationMessage,
  completedAt: Date,
): Promise<number> {
  if (message.role === "ASSISTANT" && message.responseId) {
    const existingAssistantMessage = await tx.conversationMessage.findFirst({
      where: {
        conversationId,
        responseId: message.responseId,
        role: "ASSISTANT",
      },
      select: {
        id: true,
      },
    });

    if (existingAssistantMessage) {
      if (isResponseDoneFallback(message)) {
        if (message.usage === null) {
          return 0;
        }

        await tx.conversationMessage.update({
          where: {
            id: existingAssistantMessage.id,
          },
          data: {
            usage: message.usage,
          },
        });

        return 0;
      }

      await tx.conversationMessage.update({
        where: {
          id: existingAssistantMessage.id,
        },
        data: {
          completedAt,
          content: message.content,
          eventId: message.eventId,
          itemId: message.itemId,
          metadata: message.metadata ?? undefined,
          status: "COMPLETED",
          ...(message.usage === null ? {} : { usage: message.usage }),
        },
      });

      return 0;
    }
  }

  const createdMessage = await tx.conversationMessage.createMany({
    data: [
      {
        completedAt,
        content: message.content,
        conversationId,
        eventId: message.eventId,
        itemId: message.itemId,
        metadata: message.metadata ?? undefined,
        responseId: message.responseId,
        role: message.role,
        status: "COMPLETED",
        ...(message.usage === null ? {} : { usage: message.usage }),
      },
    ],
    skipDuplicates: true,
  });

  return createdMessage.count;
}

function isResponseDoneFallback(message: DerivedConversationMessage): boolean {
  return message.metadata?.fallbackFromResponseDone === true;
}
