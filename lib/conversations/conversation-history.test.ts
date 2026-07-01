import { beforeEach, describe, expect, it, vi } from "vitest";

import { listConversationHistoryForUser } from "./conversation-history";

const mocks = vi.hoisted(() => ({
  conversationFindMany: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    conversation: {
      findMany: mocks.conversationFindMany,
    },
  },
}));

describe("conversation history helpers", () => {
  beforeEach(() => {
    mocks.conversationFindMany.mockReset();
  });

  it("lists only conversations owned by the user", async () => {
    mocks.conversationFindMany.mockResolvedValue([
      {
        _count: {
          messages: 2,
        },
        finishedAt: new Date(Date.UTC(2026, 6, 1, 9, 5, 0)),
        id: "conversation_123",
        messages: [
          {
            completedAt: new Date(Date.UTC(2026, 6, 1, 9, 1, 0)),
            content: "반가워요.",
            createdAt: new Date(Date.UTC(2026, 6, 1, 9, 1, 0)),
            id: "message_123",
            role: "ASSISTANT",
          },
        ],
        startedAt: new Date(Date.UTC(2026, 6, 1, 9, 0, 0)),
        status: "FINISHED",
      },
    ]);

    const conversations = await listConversationHistoryForUser("user_123");

    expect(mocks.conversationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          messages: {
            some: {},
          },
          userId: "user_123",
        },
        take: 50,
      }),
    );
    expect(conversations[0]).toMatchObject({
      finishedAtIso: "2026-07-01T09:05:00.000Z",
      id: "conversation_123",
      messageCount: 2,
      messages: [
        expect.objectContaining({
          content: "반가워요.",
          id: "message_123",
          occurredAtIso: "2026-07-01T09:01:00.000Z",
          role: "ASSISTANT",
        }),
      ],
      startedAtIso: "2026-07-01T09:00:00.000Z",
      status: "FINISHED",
    });
    expect(JSON.stringify(conversations)).not.toContain("passwordHash");
  });
});
