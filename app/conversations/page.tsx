import type { ReactElement } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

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

        <section className="grid gap-4 py-6">
          {conversations.length > 0 ? (
            conversations.map((conversation) => (
              <Card key={conversation.id}>
                <CardHeader className="border-b">
                  <div>
                    <CardTitle>
                      <Link
                        className="underline-offset-4 hover:underline"
                        href={`/conversations/${conversation.id}`}
                      >
                        {conversation.startedAtLabel}
                      </Link>
                    </CardTitle>
                    <CardDescription>{conversation.id}</CardDescription>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-4 sm:grid-cols-[1fr_160px_160px_120px] sm:items-start">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">Preview</p>
                      <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-sm text-foreground">
                        {conversation.preview ?? "저장된 transcript가 없습니다."}
                      </p>
                    </div>
                    <HistoryMetric label="상태" value={conversation.status} />
                    <HistoryMetric label="메시지" value={String(conversation.messageCount)} />
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">종료</p>
                      {conversation.finishedAtIso ? (
                        <time
                          className="mt-1 block text-sm font-medium text-foreground"
                          dateTime={conversation.finishedAtIso}
                        >
                          {conversation.finishedAtLabel}
                        </time>
                      ) : (
                        <p className="mt-1 text-sm font-medium text-foreground">-</p>
                      )}
                    </div>
                  </div>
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

function HistoryMetric({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 break-all text-sm font-medium text-foreground">{value}</p>
    </div>
  );
}
