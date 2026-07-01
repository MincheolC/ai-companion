import type { ReactElement } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronDown } from "lucide-react";

import { getCurrentUser } from "@/lib/auth/session";
import { listConversationHistoryForUser } from "@/lib/conversations/conversation-history";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { LogoutButton } from "../voice-chat/logout-button";

export const metadata: Metadata = {
  title: "Conversations | AI Companion",
};

const ROLE_LABELS = {
  ASSISTANT: "AI",
  SYSTEM: "System",
  USER: "사용자",
} as const;

export default async function ConversationsPage(): Promise<ReactElement> {
  const user = await getCurrentUser();

  if (!user) {
    redirect(`/login?next=${encodeURIComponent("/conversations")}`);
  }

  const conversations = await listConversationHistoryForUser(user.id);

  return (
    <main className="min-h-dvh bg-background">
      <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-4 py-6">
        <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">AI Companion</p>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">대화 기록</h1>
          </div>
          <div className="flex items-center gap-2">
            <Button asChild>
              <Link href="/voice-chat">새 음성 채팅</Link>
            </Button>
            <LogoutButton />
          </div>
        </header>

        <section className="grid gap-3 py-6">
          {conversations.length > 0 ? (
            conversations.map((conversation) => (
              <Card key={conversation.id} size="sm">
                <CardHeader className="border-b">
                  <div className="grid gap-3 md:grid-cols-[minmax(10rem,1fr)_minmax(10rem,1fr)_auto] md:items-center">
                    <div>
                      <CardDescription>시작</CardDescription>
                      <CardTitle>
                        <time dateTime={conversation.startedAtIso}>
                          {conversation.startedAtLabel}
                        </time>
                      </CardTitle>
                    </div>
                    <div>
                      <CardDescription>종료</CardDescription>
                      <p className="text-sm font-medium text-foreground">
                        {conversation.finishedAtIso ? (
                          <time dateTime={conversation.finishedAtIso}>
                            {conversation.finishedAtLabel}
                          </time>
                        ) : (
                          "-"
                        )}
                      </p>
                    </div>
                    <div>
                      <CardDescription>메시지</CardDescription>
                      <p className="text-sm font-medium text-foreground">
                        {conversation.messageCount}개
                      </p>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-0">
                  <details className="group rounded-md border border-border bg-background">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-sm font-medium text-foreground outline-none transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                      <span>대화 내역</span>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        시간순
                        <ChevronDown
                          aria-hidden="true"
                          className="size-4 transition-transform group-open:rotate-180"
                        />
                      </span>
                    </summary>
                    <ol className="grid gap-2 border-t border-border p-3">
                      {conversation.messages.map((message) => (
                        <li
                          className="grid gap-1 rounded-md bg-card px-3 py-2"
                          key={message.id}
                        >
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">
                              {formatRoleLabel(message.role)}
                            </span>
                            <time dateTime={message.occurredAtIso}>
                              {message.occurredAtLabel}
                            </time>
                          </div>
                          <p className="whitespace-pre-wrap text-sm leading-6 text-foreground">
                            {message.content}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </details>
                </CardContent>
              </Card>
            ))
          ) : (
            <div className="rounded-xl border border-dashed border-border bg-card px-6 py-16 text-center">
              <p className="text-sm font-medium text-foreground">아직 저장된 대화가 없습니다.</p>
              <p className="mt-2 text-sm text-muted-foreground">
                음성 채팅을 종료하면 transcript와 이벤트가 기록됩니다.
              </p>
              <Button asChild className="mt-6">
                <Link href="/voice-chat">음성 채팅 시작</Link>
              </Button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function formatRoleLabel(role: string): string {
  return isRoleLabelKey(role) ? ROLE_LABELS[role] : role;
}

function isRoleLabelKey(role: string): role is keyof typeof ROLE_LABELS {
  return Object.hasOwn(ROLE_LABELS, role);
}
