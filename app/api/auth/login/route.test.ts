import { compare } from "bcryptjs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setSessionCookie } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";

import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  compare: vi.fn(),
  findUnique: vi.fn(),
  setSessionCookie: vi.fn(),
}));

vi.mock("bcryptjs", () => ({
  compare: mocks.compare,
}));

vi.mock("@/lib/auth/session", () => ({
  setSessionCookie: mocks.setSessionCookie,
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    user: {
      findUnique: mocks.findUnique,
    },
  },
}));

describe("POST /api/auth/login", () => {
  afterEach(() => {
    vi.mocked(compare).mockReset();
    vi.mocked(prisma.user.findUnique).mockReset();
    vi.mocked(setSessionCookie).mockReset();
  });

  it("keeps JSON login responses for client-side submissions", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "user_123",
      email: "demo1@example.com",
      name: "Demo User",
      passwordHash: "hashed-password",
    });
    vi.mocked(compare).mockResolvedValue(true);
    vi.mocked(setSessionCookie).mockResolvedValue();

    const response = await POST(
      new Request("https://app.test/api/auth/login", {
        body: JSON.stringify({
          email: "demo1@example.com",
          password: "password1234",
        }),
        headers: {
          "content-type": "application/json",
        },
        method: "POST",
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      user: {
        id: "user_123",
        email: "demo1@example.com",
        name: "Demo User",
      },
    });
  });

  it("redirects form login submissions without leaking credentials in the URL", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "user_123",
      email: "demo1@example.com",
      name: "Demo User",
      passwordHash: "hashed-password",
    });
    vi.mocked(compare).mockResolvedValue(true);
    vi.mocked(setSessionCookie).mockResolvedValue();

    const response = await POST(
      new Request("https://app.test/api/auth/login", {
        body: new URLSearchParams({
          email: "demo1@example.com",
          next: "/voice-chat",
          password: "password1234",
        }),
        headers: {
          "content-type": "application/x-www-form-urlencoded",
        },
        method: "POST",
      }),
    );

    const location = response.headers.get("location");

    expect(response.status).toBe(303);
    expect(location).toBe("https://app.test/voice-chat");
    expect(location).not.toContain("email=");
    expect(location).not.toContain("password=");
  });

  it("redirects failed form submissions back to login without credentials", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);

    const response = await POST(
      new Request("https://app.test/api/auth/login", {
        body: new URLSearchParams({
          email: "demo1@example.com",
          next: "/voice-chat",
          password: "wrong-password",
        }),
        headers: {
          "content-type": "application/x-www-form-urlencoded",
        },
        method: "POST",
      }),
    );

    const location = response.headers.get("location");

    expect(response.status).toBe(303);
    expect(location).toBe(
      "https://app.test/login?error=invalid-credentials&next=%2Fvoice-chat",
    );
    expect(location).not.toContain("email=");
    expect(location).not.toContain("password=");
  });

  it("keeps invalid JSON payloads as JSON errors", async () => {
    const response = await POST(
      new Request("https://app.test/api/auth/login", {
        body: JSON.stringify({
          email: "not-an-email",
          password: "",
        }),
        headers: {
          "content-type": "application/json",
        },
        method: "POST",
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Login payload is invalid.",
    });
  });
});
