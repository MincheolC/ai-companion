// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  conversationFindFirst: vi.fn(),
  conversationMessageCreateMany: vi.fn(),
  conversationMessageFindFirst: vi.fn(),
  conversationMessageUpdate: vi.fn(),
  conversationMessageUpdateMany: vi.fn(),
  getCurrentUser: vi.fn(),
  realtimeEventCreateMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    $transaction: mocks.transaction,
    conversation: {
      findFirst: mocks.conversationFindFirst,
    },
    conversationMessage: {
      createMany: mocks.conversationMessageCreateMany,
      findFirst: mocks.conversationMessageFindFirst,
      update: mocks.conversationMessageUpdate,
      updateMany: mocks.conversationMessageUpdateMany,
    },
    realtimeEvent: {
      createMany: mocks.realtimeEventCreateMany,
    },
  },
}));

const user = {
  id: "user_123",
  email: "demo1@example.com",
  name: "Demo User 1",
};

describe("POST /api/conversations/[conversationId]/realtime-events", () => {
  beforeEach(() => {
    mocks.conversationFindFirst.mockReset();
    mocks.conversationMessageCreateMany.mockReset();
    mocks.conversationMessageFindFirst.mockReset();
    mocks.conversationMessageUpdate.mockReset();
    mocks.conversationMessageUpdateMany.mockReset();
    mocks.getCurrentUser.mockReset();
    mocks.realtimeEventCreateMany.mockReset();
    mocks.transaction.mockReset();

    mocks.getCurrentUser.mockResolvedValue(user);
    mocks.conversationFindFirst.mockResolvedValue({ id: "conversation_123" });
    mocks.conversationMessageCreateMany.mockResolvedValue({ count: 1 });
    mocks.conversationMessageFindFirst.mockResolvedValue(null);
    mocks.conversationMessageUpdate.mockResolvedValue({});
    mocks.conversationMessageUpdateMany.mockResolvedValue({ count: 0 });
    mocks.realtimeEventCreateMany.mockResolvedValue({ count: 1 });
    mocks.transaction.mockImplementation(
      async (
        callback: (tx: {
          conversationMessage: {
            createMany: typeof mocks.conversationMessageCreateMany;
            findFirst: typeof mocks.conversationMessageFindFirst;
            update: typeof mocks.conversationMessageUpdate;
            updateMany: typeof mocks.conversationMessageUpdateMany;
          };
          realtimeEvent: {
            createMany: typeof mocks.realtimeEventCreateMany;
          };
        }) => Promise<unknown>,
      ) =>
        callback({
          conversationMessage: {
            createMany: mocks.conversationMessageCreateMany,
            findFirst: mocks.conversationMessageFindFirst,
            update: mocks.conversationMessageUpdate,
            updateMany: mocks.conversationMessageUpdateMany,
          },
          realtimeEvent: {
            createMany: mocks.realtimeEventCreateMany,
          },
        }),
    );
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);

    const response = await POST(createRequest({ events: [] }), {
      params: Promise.resolve({ conversationId: "conversation_123" }),
    });
    const payload = (await response.json()) as { error: string };

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Authentication is required.");
    expect(mocks.conversationFindFirst).not.toHaveBeenCalled();
  });

  it("rejects a conversation that is missing or not owned by the user", async () => {
    mocks.conversationFindFirst.mockResolvedValue(null);

    const response = await POST(createRequest(createValidBody()), {
      params: Promise.resolve({ conversationId: "conversation_other" }),
    });
    const payload = (await response.json()) as { error: string };

    expect(response.status).toBe(404);
    expect(payload.error).toBe("Conversation was not found.");
    expect(mocks.conversationFindFirst).toHaveBeenCalledWith({
      where: {
        id: "conversation_other",
        userId: user.id,
      },
      select: {
        id: true,
      },
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("stores raw events and derives user transcript messages", async () => {
    const response = await POST(createRequest(createValidBody()), {
      params: Promise.resolve({ conversationId: "conversation_123" }),
    });
    const payload = (await response.json()) as {
      conversationId: string;
      storedEventCount: number;
      storedMessageCount: number;
    };

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      conversationId: "conversation_123",
      storedEventCount: 1,
      storedMessageCount: 1,
    });
    expect(mocks.realtimeEventCreateMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          conversationId: "conversation_123",
          eventId: "event_user_1",
          itemId: "item_user_1",
          type: "conversation.item.input_audio_transcription.completed",
          usage: {
            total_tokens: 12,
          },
        }),
      ],
      skipDuplicates: true,
    });
    expect(mocks.conversationMessageCreateMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          content: "안녕",
          conversationId: "conversation_123",
          eventId: "event_user_1",
          itemId: "item_user_1",
          role: "USER",
          usage: {
            total_tokens: 12,
          },
        }),
      ],
      skipDuplicates: true,
    });
  });

  it("skips duplicate raw events and does not derive duplicate messages", async () => {
    mocks.realtimeEventCreateMany.mockResolvedValue({ count: 0 });

    const response = await POST(createRequest(createValidBody()), {
      params: Promise.resolve({ conversationId: "conversation_123" }),
    });
    const payload = (await response.json()) as {
      storedEventCount: number;
      storedMessageCount: number;
    };

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      storedEventCount: 0,
      storedMessageCount: 0,
    });
    expect(mocks.conversationMessageCreateMany).not.toHaveBeenCalled();
  });

  it("updates assistant usage from response.done without creating a duplicate response message", async () => {
    mocks.conversationMessageFindFirst.mockResolvedValue({ id: "message_123" });

    const response = await POST(
      createRequest({
        events: [
          {
            clientEventId: "client_response_done",
            event: {
              event_id: "event_response_done",
              response: {
                id: "resp_1",
                output: [
                  {
                    content: [
                      {
                        transcript: "반가워요.",
                      },
                    ],
                    id: "item_assistant_1",
                  },
                ],
                usage: {
                  input_tokens: 10,
                  output_tokens: 20,
                },
              },
              type: "response.done",
            },
            receivedAt: "2026-07-01T09:00:01.000Z",
          },
        ],
      }),
      {
        params: Promise.resolve({ conversationId: "conversation_123" }),
      },
    );
    const payload = (await response.json()) as {
      storedEventCount: number;
      storedMessageCount: number;
    };

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      storedEventCount: 1,
      storedMessageCount: 0,
    });
    expect(mocks.conversationMessageUpdateMany).toHaveBeenCalledWith({
      where: {
        conversationId: "conversation_123",
        responseId: "resp_1",
        role: "ASSISTANT",
      },
      data: {
        usage: {
          input_tokens: 10,
          output_tokens: 20,
        },
      },
    });
    expect(mocks.conversationMessageUpdate).toHaveBeenCalledWith({
      where: {
        id: "message_123",
      },
      data: {
        usage: {
          input_tokens: 10,
          output_tokens: 20,
        },
      },
    });
    expect(mocks.conversationMessageCreateMany).not.toHaveBeenCalled();
  });

  it("rejects invalid payloads", async () => {
    const response = await POST(
      createRequest({
        events: [
          {
            clientEventId: "client_bad_date",
            event: {
              type: "session.created",
            },
            receivedAt: "not-a-date",
          },
        ],
      }),
      {
        params: Promise.resolve({ conversationId: "conversation_123" }),
      },
    );

    expect(response.status).toBe(400);
    expect(mocks.conversationFindFirst).not.toHaveBeenCalled();
  });
});

function createValidBody(): Readonly<Record<string, unknown>> {
  return {
    events: [
      {
        clientEventId: "client_user_1",
        event: {
          event_id: "event_user_1",
          item_id: "item_user_1",
          transcript: "안녕",
          type: "conversation.item.input_audio_transcription.completed",
          usage: {
            total_tokens: 12,
          },
        },
        receivedAt: "2026-07-01T09:00:00.000Z",
      },
    ],
  };
}

function createRequest(body: Readonly<Record<string, unknown>>): Request {
  return new Request(
    "http://localhost/api/conversations/conversation_123/realtime-events",
    {
      body: JSON.stringify(body),
      method: "POST",
    },
  );
}
