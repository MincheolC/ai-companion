import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  getConversationHistoryDetailForUser,
  listConversationHistoryForUser,
} from "./conversation-history";

const mocks = vi.hoisted(() => ({
  conversationFindFirst: vi.fn(),
  conversationFindMany: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    conversation: {
      findFirst: mocks.conversationFindFirst,
      findMany: mocks.conversationFindMany,
    },
  },
}));

describe("conversation history helpers", () => {
  beforeEach(() => {
    mocks.conversationFindFirst.mockReset();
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
            content: "반가워요.",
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
          userId: "user_123",
        },
        take: 50,
      }),
    );
    expect(conversations[0]).toMatchObject({
      finishedAtIso: "2026-07-01T09:05:00.000Z",
      id: "conversation_123",
      messageCount: 2,
      preview: "반가워요.",
      startedAtIso: "2026-07-01T09:00:00.000Z",
      status: "FINISHED",
    });
    expect(JSON.stringify(conversations)).not.toContain("passwordHash");
  });

  it("returns a safe detail DTO for an owned conversation", async () => {
    mocks.conversationFindFirst.mockResolvedValue({
      _count: {
        messages: 1,
      },
      finishedAt: null,
      id: "conversation_123",
      messages: [
        {
          completedAt: new Date(Date.UTC(2026, 6, 1, 9, 1, 0)),
          content: "안녕",
          id: "message_123",
          metadata: {
            sourceEventType: "conversation.item.input_audio_transcription.completed",
          },
          role: "USER",
          status: "COMPLETED",
          usage: {
            total_tokens: 12,
          },
        },
      ],
      openaiSessionId: "sess_123",
      startedAt: new Date(Date.UTC(2026, 6, 1, 9, 0, 0)),
      status: "ACTIVE",
    });

    const detail = await getConversationHistoryDetailForUser(
      "user_123",
      "conversation_123",
    );

    expect(mocks.conversationFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "conversation_123",
          userId: "user_123",
        },
      }),
    );
    expect(detail).toMatchObject({
      id: "conversation_123",
      messageCount: 1,
      openaiSessionId: "sess_123",
      status: "ACTIVE",
    });
    expect(detail?.messages[0]).toMatchObject({
      completedAtIso: "2026-07-01T09:01:00.000Z",
      content: "안녕",
      id: "message_123",
      role: "USER",
      status: "COMPLETED",
    });
    expect(detail?.messages[0]?.usageText).toContain("total_tokens");
    expect(JSON.stringify(detail)).not.toContain("passwordHash");
  });

  it("returns null for missing or not-owned conversations", async () => {
    mocks.conversationFindFirst.mockResolvedValue(null);

    await expect(
      getConversationHistoryDetailForUser("user_123", "conversation_other"),
    ).resolves.toBeNull();
  });
});
