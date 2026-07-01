import { describe, expect, it } from "vitest";

import { getSafePostLoginPath } from "@/lib/navigation/safe-redirect";

describe("getSafePostLoginPath", () => {
  it("allows internal relative paths", () => {
    expect(getSafePostLoginPath("/voice-chat")).toBe("/voice-chat");
    expect(getSafePostLoginPath("/voice-chat?tab=live#top")).toBe(
      "/voice-chat?tab=live#top",
    );
  });

  it("falls back for external or protocol-relative paths", () => {
    expect(getSafePostLoginPath("https://evil.example/voice-chat")).toBe("/voice-chat");
    expect(getSafePostLoginPath("//evil.example/voice-chat")).toBe("/voice-chat");
  });
});
