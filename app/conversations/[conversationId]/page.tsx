import type { ReactElement } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/session";
import { getConversationHistoryDetailForUser } from "@/lib/conversations/conversation-history";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { LogoutButton } from "../../voice-chat/logout-button";

export const metadata: Metadata = {
  title: "Conversation Detail | AI Companion",
};

type ConversationDetailPageProps = Readonly<{
  params: Promise<{
    conversationId: string;
  }>;
}>;

const ROLE_LABELS = {
  ASSISTANT: "AI",
  SYSTEM: "System",
  USER: "사용자",
} as const;

export default async function ConversationDetailPage({
  params,
}: ConversationDetailPageProps): Promise<ReactElement> {
  const user = await getCurrentUser();
  const { conversationId } = await params;

  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/conversations/${conversationId}`)}`);
  }

  const conversation = await getConversationHistoryDetailForUser(user.id, conversationId);

  if (!conversation) {
    notFound();
  }

  return (
    <main className="min-h-dvh bg-background">
      <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-4 py-6">
        <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">AI Companion</p>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              대화 상세
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline">
              <Link href="/conversations">기록 목록</Link>
            </Button>
            <Button asChild>
              <Link href="/voice-chat">새 음성 채팅</Link>
            </Button>
            <LogoutButton />
          </div>
        </header>

        <section className="grid gap-4 py-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="grid content-start gap-4">
            {conversation.messages.length > 0 ? (
              conversation.messages.map((message) => (
                <Card key={message.id}>
                  <CardHeader className="border-b">
                    <CardTitle>{formatRoleLabel(message.role)}</CardTitle>
                    <CardDescription>
                      {message.completedAtIso ? (
                        <time dateTime={message.completedAtIso}>
                          {message.completedAtLabel}
                        </time>
                      ) : (
                        "-"
                      )}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <p className="whitespace-pre-wrap text-sm leading-6 text-foreground">
                      {message.content}
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <DetailCodeBlock label="Usage" value={message.usageText} />
                      <DetailCodeBlock label="Metadata" value={message.metadataText} />
                    </div>
                  </CardContent>
                </Card>
              ))
            ) : (
              <div className="rounded-xl border border-dashed border-border bg-card px-6 py-16 text-center">
                <p className="text-sm font-medium text-foreground">
                  저장된 transcript가 없습니다.
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  raw event가 아직 최종 transcript로 파생되지 않았습니다.
                </p>
              </div>
            )}
          </div>

          <aside className="grid content-start gap-4">
            <Card size="sm">
              <CardHeader>
                <CardTitle>세션</CardTitle>
                <CardDescription>{conversation.id}</CardDescription>
              </CardHeader>
              <CardContent>
                <dl className="space-y-3 text-sm">
                  <InfoRow label="상태" value={conversation.status} />
                  <InfoRow label="메시지" value={String(conversation.messageCount)} />
                  <InfoRow label="OpenAI 세션" value={conversation.openaiSessionId ?? "-"} />
                  <InfoRow label="시작" value={conversation.startedAtLabel} />
                  <InfoRow label="종료" value={conversation.finishedAtLabel} />
                </dl>
              </CardContent>
            </Card>
          </aside>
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

function InfoRow({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-all font-medium text-foreground">{value}</dd>
    </div>
  );
}

function DetailCodeBlock({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div className="rounded-lg border border-border bg-background px-3 py-2">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all text-xs text-foreground">
        {value}
      </pre>
    </div>
  );
}
