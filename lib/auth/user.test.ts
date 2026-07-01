import { describe, expect, it } from "vitest";

import { toSafeUser } from "@/lib/auth/user";

describe("toSafeUser", () => {
  it("does not expose passwordHash", () => {
    const safeUser = toSafeUser({
      id: "user_123",
      email: "demo1@example.com",
      name: "Demo User 1",
      passwordHash: "secret-hash",
    });

    expect(safeUser).toEqual({
      id: "user_123",
      email: "demo1@example.com",
      name: "Demo User 1",
    });
    expect("passwordHash" in safeUser).toBe(false);
  });
});
