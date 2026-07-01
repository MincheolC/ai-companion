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
    error?: string | string[] | undefined;
    next?: string | string[] | undefined;
  }>;
}>;

const LOGIN_ERROR_MESSAGES = {
  "auth-config": "인증 설정을 확인해 주세요.",
  "invalid-credentials": "이메일 또는 비밀번호를 확인해 주세요.",
  "invalid-payload": "입력값을 확인해 주세요.",
} as const;

export default async function LoginPage({ searchParams }: LoginPageProps): Promise<ReactElement> {
  const params = await searchParams;
  const nextPath = getSafePostLoginPath(params.next);
  const loginErrorMessage = getLoginErrorMessage(params.error);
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
        <LoginForm initialError={loginErrorMessage} nextPath={nextPath} />
      </div>
    </main>
  );
}

function getLoginErrorMessage(value: string | readonly string[] | null | undefined): string | null {
  const errorCode = Array.isArray(value) ? value[0] : value;

  if (!errorCode) {
    return null;
  }

  return LOGIN_ERROR_MESSAGES[errorCode as keyof typeof LOGIN_ERROR_MESSAGES] ?? null;
}
