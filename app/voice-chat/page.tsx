import type { ReactElement } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/session";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

import { LogoutButton } from "./logout-button";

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

        <section className="grid flex-1 gap-4 py-6 lg:grid-cols-[1fr_320px]">
          <Card className="min-h-[420px]" size="sm">
            <CardHeader>
              <CardTitle>대화 세션</CardTitle>
              <CardDescription>인증된 사용자 세션</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex min-h-[300px] items-center justify-center rounded-lg border border-dashed border-border bg-muted/30 p-6 text-center">
                <div className="space-y-2">
                  <p className="text-sm font-medium text-foreground">대기 중</p>
                  <p className="text-sm text-muted-foreground">세션 준비</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card size="sm">
            <CardHeader>
              <CardTitle>세션 정보</CardTitle>
              <CardDescription>현재 로그인</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-muted-foreground">이름</dt>
                  <dd className="mt-1 font-medium text-foreground">{user.name ?? "-"}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">이메일</dt>
                  <dd className="mt-1 break-all font-medium text-foreground">{user.email}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        </section>
      </div>
    </main>
  );
}
