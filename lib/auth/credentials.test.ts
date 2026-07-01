import { describe, expect, it } from "vitest";
import { ZodError } from "zod";

import { parseLoginRequest } from "@/lib/auth/credentials";

describe("parseLoginRequest", () => {
  it("normalizes a valid email and preserves the password", () => {
    const credentials = parseLoginRequest({
      email: " Demo1@Example.COM ",
      password: "password1234",
    });

    expect(credentials).toEqual({
      email: "demo1@example.com",
      password: "password1234",
    });
  });

  it("rejects invalid login payloads", () => {
    expect(() =>
      parseLoginRequest({
        email: "not-an-email",
        password: "",
      }),
    ).toThrow(ZodError);
  });
});
