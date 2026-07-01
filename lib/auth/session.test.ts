// @vitest-environment node

import { describe, expect, it } from "vitest";

import { signSessionToken, verifySessionToken } from "@/lib/auth/session";
import { toSafeUser } from "@/lib/auth/user";

const TEST_SECRET = "test-secret-at-least-32-characters";
const WRONG_SECRET = "wrong-secret-at-least-32-characters";

describe("session token", () => {
  it("signs and verifies a session payload", async () => {
    const user = toSafeUser({
      id: "user_123",
      email: "demo1@example.com",
      name: "Demo User 1",
      passwordHash: "not-returned",
    });

    const token = await signSessionToken(user, TEST_SECRET);
    const payload = await verifySessionToken(token, TEST_SECRET);

    expect(payload).toMatchObject({
      sub: "user_123",
      email: "demo1@example.com",
      name: "Demo User 1",
    });
  });

  it("rejects a token signed with a different secret", async () => {
    const token = await signSessionToken(
      {
        id: "user_123",
        email: "demo1@example.com",
        name: null,
      },
      TEST_SECRET,
    );

    await expect(verifySessionToken(token, WRONG_SECRET)).resolves.toBeNull();
  });
});
