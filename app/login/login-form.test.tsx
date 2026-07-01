import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LoginForm } from "./login-form";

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

describe("LoginForm", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    navigationMocks.refresh.mockReset();
    navigationMocks.replace.mockReset();
  });

  it("shows validation errors for invalid credentials", async () => {
    render(<LoginForm nextPath="/voice-chat" />);

    fireEvent.change(screen.getByLabelText("이메일"), {
      target: { value: "invalid-email" },
    });
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));

    expect(await screen.findByText("올바른 이메일을 입력해 주세요.")).toBeInTheDocument();
    expect(screen.getByText("비밀번호를 입력해 주세요.")).toBeInTheDocument();
  });

  it("renders failed login errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(
        async () =>
          new Response(JSON.stringify({ error: "Invalid email or password." }), {
            status: 401,
          }),
      ),
    );

    render(<LoginForm nextPath="/voice-chat" />);

    fireEvent.change(screen.getByLabelText("이메일"), {
      target: { value: "demo1@example.com" },
    });
    fireEvent.change(screen.getByLabelText("비밀번호"), {
      target: { value: "wrong-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));

    expect(await screen.findByText("이메일 또는 비밀번호를 확인해 주세요.")).toBeInTheDocument();
    expect(navigationMocks.replace).not.toHaveBeenCalled();
  });

  it("navigates to the safe next path after login", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(
        async () =>
          new Response(JSON.stringify({ user: { id: "user_123" } }), {
            status: 200,
          }),
      ),
    );

    render(<LoginForm nextPath="/voice-chat" />);

    fireEvent.change(screen.getByLabelText("이메일"), {
      target: { value: "demo1@example.com" },
    });
    fireEvent.change(screen.getByLabelText("비밀번호"), {
      target: { value: "password1234" },
    });
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));

    await waitFor(() => {
      expect(navigationMocks.replace).toHaveBeenCalledWith("/voice-chat");
    });
    expect(navigationMocks.refresh).toHaveBeenCalled();
  });
});
