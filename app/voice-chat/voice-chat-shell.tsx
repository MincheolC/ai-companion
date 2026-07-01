"use client";

import { AudioLines, Mic, MicOff, PhoneOff, Play } from "lucide-react";
import { useState } from "react";

import type { SafeUser } from "@/lib/auth/user";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type VoiceChatShellProps = Readonly<{
  user: SafeUser;
}>;

type VoiceShellStatus = "idle" | "listening" | "muted" | "ended";

const STATUS_META = {
  idle: {
    label: "대기 중",
    description: "세션 준비",
    code: "idle",
  },
  listening: {
    label: "듣는 중",
    description: "마이크 활성",
    code: "listening",
  },
  muted: {
    label: "음소거",
    description: "마이크 일시 중지",
    code: "muted",
  },
  ended: {
    label: "종료됨",
    description: "세션 종료",
    code: "ended",
  },
} as const satisfies Record<
  VoiceShellStatus,
  Readonly<{
    label: string;
    description: string;
    code: VoiceShellStatus;
  }>
>;

export function VoiceChatShell({ user }: VoiceChatShellProps) {
  const [status, setStatus] = useState<VoiceShellStatus>("idle");
  const isListening = status === "listening";
  const isMuted = status === "muted";
  const isActive = isListening || isMuted;
  const microphoneLabel =
    status === "ended" ? "비활성" : isMuted ? "음소거" : isListening ? "활성" : "대기";
  const statusMeta = STATUS_META[status];

  function handleStart(): void {
    setStatus("listening");
  }

  function handleToggleMute(): void {
    setStatus((current) => (current === "muted" ? "listening" : "muted"));
  }

  function handleEnd(): void {
    setStatus("ended");
  }

  return (
    <section className="grid flex-1 gap-4 py-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-h-[560px] flex-col rounded-xl border border-border bg-card text-card-foreground">
        <div className="flex flex-1 flex-col items-center justify-center gap-8 px-6 py-10 text-center">
          <div className="space-y-3" aria-live="polite">
            <p className="text-sm font-medium text-muted-foreground">AI Companion Voice</p>
            <h2 className="text-3xl font-semibold tracking-tight text-foreground">
              {statusMeta.label}
            </h2>
            <p className="text-sm text-muted-foreground">{statusMeta.description}</p>
          </div>

          <VoiceStateIndicator status={status} />

          <div className="grid w-full max-w-md grid-cols-1 gap-3 sm:grid-cols-3">
            <Button
              className="w-full"
              onClick={handleStart}
              size="lg"
              type="button"
              variant="default"
            >
              <Play aria-hidden="true" />
              시작
            </Button>
            <Button
              className="w-full"
              disabled={!isActive}
              onClick={handleToggleMute}
              size="lg"
              type="button"
              variant="outline"
            >
              {isMuted ? <Mic aria-hidden="true" /> : <MicOff aria-hidden="true" />}
              {isMuted ? "음소거 해제" : "음소거"}
            </Button>
            <Button
              className="w-full"
              disabled={!isActive}
              onClick={handleEnd}
              size="lg"
              type="button"
              variant="destructive"
            >
              <PhoneOff aria-hidden="true" />
              종료
            </Button>
          </div>
        </div>

        <div className="grid gap-3 border-t border-border p-4 sm:grid-cols-3">
          <SessionMetric label="상태 코드" value={statusMeta.code} />
          <SessionMetric label="모델" value="gpt-realtime-2" />
          <SessionMetric label="세션" value="-" />
        </div>
      </div>

      <aside className="grid content-start gap-4">
        <Card size="sm">
          <CardHeader>
            <CardTitle>사용자</CardTitle>
            <CardDescription>현재 로그인</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="space-y-3 text-sm">
              <InfoRow label="이름" value={user.name ?? "-"} />
              <InfoRow label="이메일" value={user.email} />
            </dl>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardTitle>세션</CardTitle>
            <CardDescription>Voice shell</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="space-y-3 text-sm">
              <InfoRow label="연결" value="준비 전" />
              <InfoRow label="마이크" value={microphoneLabel} />
              <InfoRow label="저장" value="-" />
            </dl>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardTitle>Transcript</CardTitle>
            <CardDescription>Timeline</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg border border-dashed border-border bg-muted/30 px-4 py-8 text-center">
              <p className="text-sm font-medium text-foreground">아직 대화가 없습니다.</p>
              <p className="mt-1 text-sm text-muted-foreground">-</p>
            </div>
          </CardContent>
        </Card>
      </aside>
    </section>
  );
}

function VoiceStateIndicator({ status }: Readonly<{ status: VoiceShellStatus }>) {
  const isListening = status === "listening";
  const isMuted = status === "muted";

  return (
    <div
      className={cn(
        "flex size-36 items-center justify-center rounded-full border bg-background transition-colors",
        isListening && "border-foreground",
        isMuted && "border-destructive/50 text-destructive",
        status === "idle" && "border-border text-muted-foreground",
        status === "ended" && "border-border bg-muted text-muted-foreground",
      )}
    >
      <div className="grid gap-3 text-center">
        {isMuted ? (
          <MicOff className="mx-auto size-8" aria-hidden="true" />
        ) : (
          <AudioLines className="mx-auto size-8" aria-hidden="true" />
        )}
        <div className="flex items-end justify-center gap-1" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((index) => (
            <span
              className={cn(
                "block w-1.5 rounded-full bg-current",
                isListening ? "h-8" : "h-3",
                index % 2 === 0 && (isListening ? "h-5" : "h-2"),
              )}
              key={index}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function SessionMetric({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div className="rounded-lg border border-border bg-background px-3 py-2">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 break-all text-sm font-medium text-foreground">{value}</p>
    </div>
  );
}

function InfoRow({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-all font-medium text-foreground">{value}</dd>
    </div>
  );
}
