import { prisma } from "@/lib/db/prisma";

export type ConversationHistoryListItem = Readonly<{
  finishedAtIso: string | null;
  finishedAtLabel: string;
  id: string;
  messageCount: number;
  messages: readonly ConversationHistoryListMessage[];
  startedAtIso: string;
  startedAtLabel: string;
  status: string;
}>;

export type ConversationHistoryListMessage = Readonly<{
  content: string;
  id: string;
  occurredAtIso: string;
  occurredAtLabel: string;
  role: string;
}>;

const CONVERSATION_LIST_LIMIT = 50;
const dateTimeFormatter = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Seoul",
});

export async function listConversationHistoryForUser(
  userId: string,
): Promise<readonly ConversationHistoryListItem[]> {
  const conversations = await prisma.conversation.findMany({
    where: {
      messages: {
        some: {},
      },
      userId,
    },
    orderBy: {
      createdAt: "desc",
    },
    take: CONVERSATION_LIST_LIMIT,
    select: {
      _count: {
        select: {
          messages: true,
        },
      },
      finishedAt: true,
      id: true,
      messages: {
        orderBy: {
          createdAt: "asc",
        },
        select: {
          completedAt: true,
          content: true,
          createdAt: true,
          id: true,
          role: true,
        },
      },
      startedAt: true,
      status: true,
    },
  });

  return conversations.map((conversation) => ({
    finishedAtIso: toIsoStringOrNull(conversation.finishedAt),
    finishedAtLabel: formatDateTimeOrDash(conversation.finishedAt),
    id: conversation.id,
    messageCount: conversation._count.messages,
    messages: conversation.messages.map((message) => {
      const occurredAt = message.completedAt ?? message.createdAt;

      return {
        content: message.content,
        id: message.id,
        occurredAtIso: occurredAt.toISOString(),
        occurredAtLabel: formatDateTime(occurredAt),
        role: message.role,
      };
    }),
    startedAtIso: conversation.startedAt.toISOString(),
    startedAtLabel: formatDateTime(conversation.startedAt),
    status: conversation.status,
  }));
}

function toIsoStringOrNull(value: Date | null): string | null {
  return value?.toISOString() ?? null;
}

function formatDateTimeOrDash(value: Date | null): string {
  return value ? formatDateTime(value) : "-";
}

function formatDateTime(value: Date): string {
  return dateTimeFormatter.format(value);
}
