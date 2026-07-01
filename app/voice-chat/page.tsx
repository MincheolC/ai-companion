import type { ReactElement } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/session";

import { LogoutButton } from "./logout-button";
import { VoiceChatShell } from "./voice-chat-shell";

export const metadata: Metadata = {
  title: "Voice Chat | AI Companion",
};

export default async function VoiceChatPage(): Promise<ReactElement> {
  const user = await getCurrentUser();

  if (!user) {
    redirect(`/login?next=${encodeURIComponent("/voice-chat")}`);
  }

  return (
    <main className="min-h-dvh bg-background">
      <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-4 py-6">
        <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">AI Companion</p>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">음성 채팅</h1>
          </div>
          <LogoutButton />
        </header>

        <VoiceChatShell user={user} />
      </div>
    </main>
  );
}
