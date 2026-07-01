// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createRealtimeSafetyIdentifier,
  OPENAI_REALTIME_CLIENT_SECRETS_URL,
} from "@/lib/realtime/realtime-client-secret";

import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  conversationCreate: vi.fn(),
  getCurrentUser: vi.fn(),
  readRealtimeEnv: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

vi.mock("@/lib/env", () => ({
  readRealtimeEnv: mocks.readRealtimeEnv,
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    conversation: {
      create: mocks.conversationCreate,
    },
  },
}));

const user = {
  id: "user_123",
  email: "demo1@example.com",
  name: "Demo User 1",
};

describe("POST /api/realtime/sessions", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    mocks.conversationCreate.mockReset();
    mocks.getCurrentUser.mockReset();
    mocks.readRealtimeEnv.mockReset();
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);

    const response = await POST();
    const payload = (await response.json()) as { error: string };

    expect(response.status).toBe(401);
    expect(payload.error).toBe("Authentication is required.");
    expect(mocks.conversationCreate).not.toHaveBeenCalled();
  });

  it("creates an OpenAI client secret and an ACTIVE conversation", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            client_secret: {
              value: "ek_test_secret",
              expires_at: 1_782_896_828,
            },
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    mocks.getCurrentUser.mockResolvedValue(user);
    mocks.readRealtimeEnv.mockReturnValue({
      OPENAI_API_KEY: "sk-server-secret",
      OPENAI_REALTIME_MODEL: "gpt-realtime-2",
    });
    mocks.conversationCreate.mockResolvedValue({
      id: "conversation_123",
    });

    const response = await POST();
    const payload = (await response.json()) as {
      clientSecret: string;
      conversationId: string;
      expiresAt: number;
      model: string;
    };

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      clientSecret: "ek_test_secret",
      conversationId: "conversation_123",
      expiresAt: 1_782_896_828,
      model: "gpt-realtime-2",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      OPENAI_REALTIME_CLIENT_SECRETS_URL,
      expect.objectContaining({
        cache: "no-store",
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer sk-server-secret",
          "Content-Type": "application/json",
          "OpenAI-Safety-Identifier": createRealtimeSafetyIdentifier(user.id),
        }),
      }),
    );

    const [, requestInit] = fetchMock.mock.calls[0];
    const body = JSON.parse(String(requestInit?.body)) as {
      session: {
        audio: {
          input: {
            transcription: { model: string };
            turn_detection: { type: string };
          };
          output: { voice: string };
        };
        instructions: string;
        model: string;
        type: string;
      };
    };

    expect(body.session).toMatchObject({
      type: "realtime",
      model: "gpt-realtime-2",
      audio: {
        input: {
          transcription: { model: "gpt-4o-transcribe" },
          turn_detection: { type: "semantic_vad" },
        },
        output: { voice: "marin" },
      },
    });
    expect(body.session.instructions).toContain("AI Companion");
    expect(mocks.conversationCreate).toHaveBeenCalledWith({
      data: {
        userId: user.id,
      },
      select: {
        id: true,
      },
    });
    expect(JSON.stringify(payload)).not.toContain("sk-server-secret");
  });

  it("returns a redacted 502 response when OpenAI fails", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            error: {
              message: "quota failed for sk-provider-secret-123456",
              type: "insufficient_quota",
              code: "insufficient_quota",
            },
          }),
          { status: 429 },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    mocks.getCurrentUser.mockResolvedValue(user);
    mocks.readRealtimeEnv.mockReturnValue({
      OPENAI_API_KEY: "sk-server-secret",
      OPENAI_REALTIME_MODEL: "gpt-realtime-2",
    });

    const response = await POST();
    const payload = (await response.json()) as {
      error: string;
      providerError: string;
      providerStatus: number;
    };

    expect(response.status).toBe(502);
    expect(payload.error).toBe("OpenAI Realtime client secret request failed.");
    expect(payload.providerStatus).toBe(429);
    expect(payload.providerError).toContain("[redacted]");
    expect(payload.providerError).not.toContain("sk-provider-secret-123456");
    expect(JSON.stringify(payload)).not.toContain("sk-server-secret");
    expect(mocks.conversationCreate).not.toHaveBeenCalled();
  });
});
