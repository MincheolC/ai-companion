import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SafeUser } from "@/lib/auth/user";

import { VoiceChatShell } from "./voice-chat-shell";

const user: SafeUser = {
  id: "user_123",
  email: "demo1@example.com",
  name: "Demo User 1",
};

describe("VoiceChatShell", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders the signed-in user and idle state", () => {
    render(<VoiceChatShell user={user} />);

    expect(screen.getByText("Demo User 1")).toBeInTheDocument();
    expect(screen.getByText("demo1@example.com")).toBeInTheDocument();
    expect(screen.getByText("idle")).toBeInTheDocument();
    expect(screen.getByText("아직 대화가 없습니다.")).toBeInTheDocument();
  });

  it("moves to listening when starting the local shell", () => {
    render(<VoiceChatShell user={user} />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    expect(screen.getByText("listening")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "종료" })).toBeEnabled();
  });

  it("toggles local mute state without network calls", () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    render(<VoiceChatShell user={user} />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));
    fireEvent.click(screen.getByRole("button", { name: "음소거" }));

    expect(screen.getByText("muted")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "음소거 해제" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "음소거 해제" }));

    expect(screen.getByText("listening")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ends the local shell session", () => {
    render(<VoiceChatShell user={user} />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));
    fireEvent.click(screen.getByRole("button", { name: "종료" }));

    expect(screen.getByText("ended")).toBeInTheDocument();
    expect(screen.getByText("비활성")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "종료" })).toBeDisabled();
  });
});
