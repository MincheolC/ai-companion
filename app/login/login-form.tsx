"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, LoaderCircle, LogIn } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { loginRequestSchema, type LoginRequest } from "@/lib/auth/credentials";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

import { navigateToPostLoginPath } from "./post-login-navigation";

type LoginFormProps = Readonly<{
  initialError?: string | null;
  nextPath: string;
}>;

const LOGIN_ERROR_MESSAGES = {
  "Invalid email or password.": "이메일 또는 비밀번호를 확인해 주세요.",
  "Auth session configuration is invalid.": "인증 설정을 확인해 주세요.",
  "Login payload is invalid.": "입력값을 확인해 주세요.",
} as const;

export function LoginForm({ initialError = null, nextPath }: LoginFormProps) {
  const [loginError, setLoginError] = useState<string | null>(initialError);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginRequest>({
    resolver: zodResolver(loginRequestSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  async function onSubmit(credentials: LoginRequest): Promise<void> {
    setLoginError(null);

    let response: Response;

    try {
      response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(credentials),
      });
    } catch {
      setLoginError("네트워크 연결을 확인해 주세요.");
      return;
    }

    const payload = await readJsonPayload(response);

    if (!response.ok) {
      setLoginError(readLoginErrorMessage(payload));
      return;
    }

    navigateToPostLoginPath(nextPath);
  }

  return (
    <Card className="w-full shadow-sm" size="sm">
      <CardHeader>
        <CardTitle className="text-xl">로그인</CardTitle>
        <CardDescription>AI Companion 세션을 시작합니다.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          action="/api/auth/login"
          className="space-y-4"
          method="post"
          noValidate
          onSubmit={handleSubmit(onSubmit)}
          suppressHydrationWarning
        >
          <input name="next" type="hidden" value={nextPath} />

          {loginError ? (
            <Alert variant="destructive">
              <AlertCircle aria-hidden="true" />
              <AlertTitle>로그인 실패</AlertTitle>
              <AlertDescription>{loginError}</AlertDescription>
            </Alert>
          ) : null}

          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground" htmlFor="email">
              이메일
            </label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              aria-invalid={Boolean(errors.email)}
              suppressHydrationWarning
              {...register("email")}
            />
            {errors.email?.message ? (
              <p className="text-sm text-destructive">{errors.email.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground" htmlFor="password">
              비밀번호
            </label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              aria-invalid={Boolean(errors.password)}
              suppressHydrationWarning
              {...register("password")}
            />
            {errors.password?.message ? (
              <p className="text-sm text-destructive">{errors.password.message}</p>
            ) : null}
          </div>

          <Button className="w-full" disabled={isSubmitting} size="lg" type="submit">
            {isSubmitting ? (
              <LoaderCircle aria-hidden="true" className="animate-spin" />
            ) : (
              <LogIn aria-hidden="true" />
            )}
            로그인
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

async function readJsonPayload(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function readLoginErrorMessage(payload: unknown): string {
  const error = readError(payload);

  if (!error) {
    return "로그인에 실패했습니다.";
  }

  return LOGIN_ERROR_MESSAGES[error as keyof typeof LOGIN_ERROR_MESSAGES] ?? error;
}

function readError(payload: unknown): string | null {
  if (!isRecord(payload)) {
    return null;
  }

  return typeof payload.error === "string" ? payload.error : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
