import { prisma } from "@/lib/db/prisma";

export type ConversationHistoryListItem = Readonly<{
  finishedAtIso: string | null;
  finishedAtLabel: string;
  id: string;
  messageCount: number;
  preview: string | null;
  startedAtIso: string;
  startedAtLabel: string;
  status: string;
}>;

export type ConversationHistoryMessage = Readonly<{
  completedAtIso: string | null;
  completedAtLabel: string;
  content: string;
  id: string;
  metadataText: string;
  role: string;
  status: string;
  usageText: string;
}>;

export type ConversationHistoryDetail = Readonly<{
  finishedAtIso: string | null;
  finishedAtLabel: string;
  id: string;
  messageCount: number;
  messages: readonly ConversationHistoryMessage[];
  openaiSessionId: string | null;
  startedAtIso: string;
  startedAtLabel: string;
  status: string;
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
          createdAt: "desc",
        },
        select: {
          content: true,
        },
        take: 1,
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
    preview: conversation.messages[0]?.content ?? null,
    startedAtIso: conversation.startedAt.toISOString(),
    startedAtLabel: formatDateTime(conversation.startedAt),
    status: conversation.status,
  }));
}

export async function getConversationHistoryDetailForUser(
  userId: string,
  conversationId: string,
): Promise<ConversationHistoryDetail | null> {
  const conversation = await prisma.conversation.findFirst({
    where: {
      id: conversationId,
      userId,
    },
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
          id: true,
          metadata: true,
          role: true,
          status: true,
          usage: true,
        },
      },
      openaiSessionId: true,
      startedAt: true,
      status: true,
    },
  });

  if (!conversation) {
    return null;
  }

  return {
    finishedAtIso: toIsoStringOrNull(conversation.finishedAt),
    finishedAtLabel: formatDateTimeOrDash(conversation.finishedAt),
    id: conversation.id,
    messageCount: conversation._count.messages,
    messages: conversation.messages.map((message) => ({
      completedAtIso: toIsoStringOrNull(message.completedAt),
      completedAtLabel: formatDateTimeOrDash(message.completedAt),
      content: message.content,
      id: message.id,
      metadataText: formatJsonCandidate(message.metadata),
      role: message.role,
      status: message.status,
      usageText: formatJsonCandidate(message.usage),
    })),
    openaiSessionId: conversation.openaiSessionId,
    startedAtIso: conversation.startedAt.toISOString(),
    startedAtLabel: formatDateTime(conversation.startedAt),
    status: conversation.status,
  };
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

function formatJsonCandidate(value: unknown): string {
  if (value === null) {
    return "-";
  }

  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return "[unserializable]";
  }
}
