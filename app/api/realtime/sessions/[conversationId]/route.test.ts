// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

import { PATCH } from "./route";

const mocks = vi.hoisted(() => ({
  conversationFindFirst: vi.fn(),
  conversationUpdate: vi.fn(),
  getCurrentUser: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    conversation: {
      findFirst: mocks.conversationFindFirst,
      update: mocks.conversationUpdate,
    },
  },
}));

const user = {
  id: "user_123",
  email: "demo1@example.com",
  name: "Demo User 1",
};

describe("PATCH /api/realtime/sessions/[conversationId]", () => {
  beforeEach(() => {
    mocks.conversationFindFirst.mockReset();
    mocks.conversationUpdate.mockReset();
    mocks.getCurrentUser.mockReset();
  });

  it("rejects a conversation that is missing or not owned by the user", async () => {
    mocks.getCurrentUser.mockResolvedValue(user);
    mocks.conversationFindFirst.mockResolvedValue(null);

    const response = await PATCH(createPatchRequest({ status: "FINISHED" }), {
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
        finishedAt: true,
        openaiSessionId: true,
        status: true,
      },
    });
    expect(mocks.conversationUpdate).not.toHaveBeenCalled();
  });

  it("rejects conflicting OpenAI session ids", async () => {
    mocks.getCurrentUser.mockResolvedValue(user);
    mocks.conversationFindFirst.mockResolvedValue({
      id: "conversation_123",
      finishedAt: null,
      openaiSessionId: "sess_existing",
      status: "ACTIVE",
    });

    const response = await PATCH(createPatchRequest({ openaiSessionId: "sess_new" }), {
      params: Promise.resolve({ conversationId: "conversation_123" }),
    });
    const payload = (await response.json()) as { error: string };

    expect(response.status).toBe(409);
    expect(payload.error).toBe(
      "Conversation is already linked to a different OpenAI session.",
    );
    expect(mocks.conversationUpdate).not.toHaveBeenCalled();
  });

  it("saves the OpenAI session id for the owned conversation", async () => {
    mocks.getCurrentUser.mockResolvedValue(user);
    mocks.conversationFindFirst.mockResolvedValue({
      id: "conversation_123",
      finishedAt: null,
      openaiSessionId: null,
      status: "ACTIVE",
    });
    mocks.conversationUpdate.mockResolvedValue({
      id: "conversation_123",
      finishedAt: null,
      openaiSessionId: "sess_123",
      status: "ACTIVE",
    });

    const response = await PATCH(createPatchRequest({ openaiSessionId: "sess_123" }), {
      params: Promise.resolve({ conversationId: "conversation_123" }),
    });
    const payload = (await response.json()) as {
      conversationId: string;
      openaiSessionId: string;
      status: string;
    };

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      conversationId: "conversation_123",
      openaiSessionId: "sess_123",
      status: "ACTIVE",
    });
    expect(mocks.conversationUpdate).toHaveBeenCalledWith({
      where: {
        id: "conversation_123",
      },
      data: {
        openaiSessionId: "sess_123",
      },
      select: {
        id: true,
        finishedAt: true,
        openaiSessionId: true,
        status: true,
      },
    });
  });

  it("marks the owned conversation as finished", async () => {
    const finishedAt = new Date(Date.UTC(2026, 6, 1, 9, 0, 0));
    mocks.getCurrentUser.mockResolvedValue(user);
    mocks.conversationFindFirst.mockResolvedValue({
      id: "conversation_123",
      finishedAt: null,
      openaiSessionId: "sess_123",
      status: "ACTIVE",
    });
    mocks.conversationUpdate.mockResolvedValue({
      id: "conversation_123",
      finishedAt,
      openaiSessionId: "sess_123",
      status: "FINISHED",
    });

    const response = await PATCH(createPatchRequest({ status: "FINISHED" }), {
      params: Promise.resolve({ conversationId: "conversation_123" }),
    });
    const payload = (await response.json()) as {
      conversationId: string;
      finishedAt: string;
      status: string;
    };

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      conversationId: "conversation_123",
      finishedAt: "2026-07-01T09:00:00.000Z",
      openaiSessionId: "sess_123",
      status: "FINISHED",
    });
    expect(mocks.conversationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          finishedAt: expect.any(Date),
          status: "FINISHED",
        }),
      }),
    );
  });
});

function createPatchRequest(body: Readonly<Record<string, unknown>>): Request {
  return new Request("http://localhost/api/realtime/sessions/conversation_123", {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}
