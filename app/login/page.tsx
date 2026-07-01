import type { ReactElement } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/session";
import { getSafePostLoginPath } from "@/lib/navigation/safe-redirect";

import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Login | AI Companion",
};

type LoginPageProps = Readonly<{
  searchParams: Promise<{
    next?: string | string[] | undefined;
  }>;
}>;

export default async function LoginPage({ searchParams }: LoginPageProps): Promise<ReactElement> {
  const params = await searchParams;
  const nextPath = getSafePostLoginPath(params.next);
  const user = await getCurrentUser();

  if (user) {
    redirect(nextPath);
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-10">
      <div className="grid w-full max-w-5xl gap-8 lg:grid-cols-[1fr_420px] lg:items-center">
        <section className="space-y-6">
          <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-muted px-3 py-1 text-sm text-muted-foreground">
            <span className="size-2 rounded-full bg-emerald-500" />
            AI Companion
          </div>
          <div className="max-w-xl space-y-4">
            <h1 className="text-4xl font-semibold leading-tight text-foreground md:text-5xl">
              실시간 음성 대화를 위한 개인 세션
            </h1>
            <p className="text-base leading-7 text-muted-foreground">
              로그인한 사용자만 자신의 음성 대화 화면과 기록에 접근합니다.
            </p>
          </div>
        </section>
        <LoginForm nextPath={nextPath} />
      </div>
    </main>
  );
}
