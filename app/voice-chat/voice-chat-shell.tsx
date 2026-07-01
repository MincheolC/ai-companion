"use client";

import { AlertCircle, AudioLines, Loader2, Mic, MicOff, PhoneOff, Play } from "lucide-react";

import type { SafeUser } from "@/lib/auth/user";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import {
  useRealtimeVoiceSession,
  type VoiceConnectionStatus,
} from "./use-realtime-voice-session";

type VoiceChatShellProps = Readonly<{
  user: SafeUser;
}>;

const STATUS_META = {
  idle: {
    label: "대기 중",
    description: "세션 준비",
    code: "idle",
  },
  requesting_microphone: {
    label: "마이크 요청 중",
    description: "브라우저 권한 확인",
    code: "requesting_microphone",
  },
  requesting_session: {
    label: "세션 준비 중",
    description: "Realtime credential 생성",
    code: "requesting_session",
  },
  connecting: {
    label: "연결 중",
    description: "WebRTC 연결",
    code: "connecting",
  },
  connected: {
    label: "듣는 중",
    description: "마이크 활성",
    code: "connected",
  },
  muted: {
    label: "음소거",
    description: "마이크 일시 중지",
    code: "muted",
  },
  disconnecting: {
    label: "종료 중",
    description: "세션 정리",
    code: "disconnecting",
  },
  ended: {
    label: "종료됨",
    description: "세션 종료",
    code: "ended",
  },
  error: {
    label: "오류",
    description: "연결 실패",
    code: "error",
  },
} as const satisfies Record<
  VoiceConnectionStatus,
  Readonly<{
    label: string;
    description: string;
    code: VoiceConnectionStatus;
  }>
>;

const TURN_LABELS = {
  idle: "대기",
  user_speaking: "사용자 발화 중",
  assistant_speaking: "AI 발화 중",
  response_done: "응답 완료",
  error: "오류",
} as const;

export function VoiceChatShell({ user }: VoiceChatShellProps) {
  const {
    canEnd,
    canMute,
    canStart,
    conversationId,
    end,
    errorMessage,
    expiresAt,
    isMuted,
    model,
    openaiSessionId,
    persistenceError,
    remoteAudioRef,
    start,
    status,
    summary,
    toggleMute,
  } = useRealtimeVoiceSession();
  const statusMeta = STATUS_META[status];
  const hasTranscript = Boolean(
    summary.inputTranscript || summary.assistantAudioTranscript || summary.outputText,
  );

  return (
    <section className="grid flex-1 gap-4 py-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-h-[560px] flex-col rounded-xl border border-border bg-card text-card-foreground">
        <div className="flex flex-1 flex-col items-center justify-center gap-7 px-6 py-10 text-center">
          <div className="space-y-3" aria-live="polite">
            <p className="text-sm font-medium text-muted-foreground">AI Companion Voice</p>
            <h2 className="text-3xl font-semibold tracking-tight text-foreground">
              {statusMeta.label}
            </h2>
            <p className="text-sm text-muted-foreground">{statusMeta.description}</p>
          </div>

          <VoiceStateIndicator status={status} />

          {errorMessage ? (
            <Alert className="w-full max-w-md" variant="destructive">
              <AlertCircle aria-hidden="true" />
              <AlertTitle>연결 오류</AlertTitle>
              <AlertDescription>{errorMessage}</AlertDescription>
            </Alert>
          ) : null}

          {persistenceError ? (
            <Alert className="w-full max-w-md">
              <AlertCircle aria-hidden="true" />
              <AlertTitle>저장 경고</AlertTitle>
              <AlertDescription>{persistenceError}</AlertDescription>
            </Alert>
          ) : null}

          <div className="grid w-full max-w-md grid-cols-1 gap-3 sm:grid-cols-3">
            <Button
              className="w-full"
              disabled={!canStart}
              onClick={() => void start()}
              size="lg"
              type="button"
              variant="default"
            >
              {status === "requesting_microphone" ||
              status === "requesting_session" ||
              status === "connecting" ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Play aria-hidden="true" />
              )}
              시작
            </Button>
            <Button
              className="w-full"
              disabled={!canMute}
              onClick={toggleMute}
              size="lg"
              type="button"
              variant="outline"
            >
              {isMuted ? <Mic aria-hidden="true" /> : <MicOff aria-hidden="true" />}
              {isMuted ? "음소거 해제" : "음소거"}
            </Button>
            <Button
              className="w-full"
              disabled={!canEnd}
              onClick={() => void end()}
              size="lg"
              type="button"
              variant="destructive"
            >
              {status === "disconnecting" ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <PhoneOff aria-hidden="true" />
              )}
              종료
            </Button>
          </div>
        </div>

        <audio ref={remoteAudioRef} autoPlay className="hidden" />

        <div className="grid gap-3 border-t border-border p-4 sm:grid-cols-3">
          <SessionMetric label="상태 코드" value={statusMeta.code} />
          <SessionMetric label="모델" value={model ?? "gpt-realtime-2"} />
          <SessionMetric label="이벤트" value={String(summary.eventCount)} />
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
            <CardDescription>Realtime</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="space-y-3 text-sm">
              <InfoRow label="연결" value={statusMeta.label} />
              <InfoRow label="마이크" value={getMicrophoneLabel(status)} />
              <InfoRow label="대화 세션" value={conversationId ?? "-"} />
              <InfoRow label="OpenAI 세션" value={openaiSessionId ?? "-"} />
              <InfoRow label="마지막 이벤트" value={summary.lastEventType ?? "-"} />
              <InfoRow label="발화 차례" value={TURN_LABELS[summary.turnState]} />
              <InfoRow
                label="Credential 만료"
                value={expiresAt === null ? "-" : String(expiresAt)}
              />
            </dl>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardTitle>Transcript</CardTitle>
            <CardDescription>Live</CardDescription>
          </CardHeader>
          <CardContent>
            {hasTranscript ? (
              <div className="space-y-3">
                <TranscriptBlock label="사용자" value={summary.inputTranscript} />
                <TranscriptBlock
                  label="AI 음성"
                  value={summary.assistantAudioTranscript}
                />
                <TranscriptBlock label="AI 텍스트" value={summary.outputText} />
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border bg-muted/30 px-4 py-8 text-center">
                <p className="text-sm font-medium text-foreground">아직 대화가 없습니다.</p>
                <p className="mt-1 text-sm text-muted-foreground">-</p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardTitle>Usage</CardTitle>
            <CardDescription>Candidate</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <UsageBlock
              label="Input transcription"
              value={summary.lastInputTranscriptionUsage}
            />
            <UsageBlock label="Response" value={summary.lastUsage} />
          </CardContent>
        </Card>
      </aside>
    </section>
  );
}

function VoiceStateIndicator({ status }: Readonly<{ status: VoiceConnectionStatus }>) {
  const isConnected = status === "connected";
  const isConnecting =
    status === "requesting_microphone" ||
    status === "requesting_session" ||
    status === "connecting" ||
    status === "disconnecting";
  const isMuted = status === "muted";
  const isError = status === "error";

  return (
    <div
      className={cn(
        "flex size-36 items-center justify-center rounded-full border bg-background transition-colors",
        isConnected && "border-foreground",
        isConnecting && "border-primary/50 text-primary",
        isMuted && "border-destructive/50 text-destructive",
        status === "idle" && "border-border text-muted-foreground",
        status === "ended" && "border-border bg-muted text-muted-foreground",
        isError && "border-destructive text-destructive",
      )}
    >
      <div className="grid gap-3 text-center">
        {isMuted ? (
          <MicOff className="mx-auto size-8" aria-hidden="true" />
        ) : isConnecting ? (
          <Loader2 className="mx-auto size-8 animate-spin" aria-hidden="true" />
        ) : (
          <AudioLines className="mx-auto size-8" aria-hidden="true" />
        )}
        <div className="flex items-end justify-center gap-1" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((index) => (
            <span
              className={cn(
                "block w-1.5 rounded-full bg-current",
                isConnected ? "h-8" : "h-3",
                index % 2 === 0 && (isConnected ? "h-5" : "h-2"),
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

function TranscriptBlock({ label, value }: Readonly<{ label: string; value: string }>) {
  if (!value) {
    return null;
  }

  return (
    <div className="rounded-lg border border-border bg-background px-3 py-2">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">{value}</p>
    </div>
  );
}

function UsageBlock({ label, value }: Readonly<{ label: string; value: unknown | null }>) {
  return (
    <div className="rounded-lg border border-border bg-background px-3 py-2">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <pre className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap break-all text-xs text-foreground">
        {formatUsageCandidate(value)}
      </pre>
    </div>
  );
}

function getMicrophoneLabel(status: VoiceConnectionStatus): string {
  if (status === "connected") {
    return "활성";
  }

  if (status === "muted") {
    return "음소거";
  }

  if (
    status === "requesting_microphone" ||
    status === "requesting_session" ||
    status === "connecting"
  ) {
    return "준비 중";
  }

  if (status === "disconnecting" || status === "ended") {
    return "비활성";
  }

  if (status === "error") {
    return "확인 필요";
  }

  return "대기";
}

function formatUsageCandidate(value: unknown | null): string {
  if (value === null) {
    return "-";
  }

  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return "[unserializable]";
  }
}
