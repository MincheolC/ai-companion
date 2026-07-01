import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LoginForm } from "./login-form";

const postLoginNavigationMock = vi.hoisted(() => ({
  navigateToPostLoginPath: vi.fn<(path: string) => void>(),
}));

vi.mock("./post-login-navigation", () => ({
  navigateToPostLoginPath: postLoginNavigationMock.navigateToPostLoginPath,
}));

describe("LoginForm", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    postLoginNavigationMock.navigateToPostLoginPath.mockReset();
  });

  it("shows validation errors for invalid credentials", async () => {
    render(<LoginForm nextPath="/voice-chat" />);
    const loginForm = screen.getByLabelText("이메일").closest("form");

    expect(loginForm).toHaveAttribute("action", "/api/auth/login");
    expect(loginForm).toHaveAttribute("method", "post");
    expect(screen.getByDisplayValue("/voice-chat")).toHaveAttribute("name", "next");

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
    expect(postLoginNavigationMock.navigateToPostLoginPath).not.toHaveBeenCalled();
  });

  it("renders initial login errors from server redirects", () => {
    render(<LoginForm initialError="입력값을 확인해 주세요." nextPath="/voice-chat" />);

    expect(screen.getByText("입력값을 확인해 주세요.")).toBeInTheDocument();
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
      expect(postLoginNavigationMock.navigateToPostLoginPath).toHaveBeenCalledWith(
        "/voice-chat",
      );
    });
  });
});
