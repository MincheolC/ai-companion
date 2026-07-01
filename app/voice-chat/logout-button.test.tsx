import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LogoutButton } from "./logout-button";

const navigationMocks = vi.hoisted(() => ({
  refresh: vi.fn<() => void>(),
  replace: vi.fn<(href: string) => void>(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: navigationMocks.refresh,
    replace: navigationMocks.replace,
  }),
}));

describe("LogoutButton", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    navigationMocks.refresh.mockReset();
    navigationMocks.replace.mockReset();
  });

  it("logs out and navigates to login", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(
        async () =>
          new Response(JSON.stringify({ ok: true }), {
            status: 200,
          }),
      ),
    );

    render(<LogoutButton />);

    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));

    await waitFor(() => {
      expect(navigationMocks.replace).toHaveBeenCalledWith("/login");
    });
    expect(navigationMocks.refresh).toHaveBeenCalled();
  });
});
