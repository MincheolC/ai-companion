"use client";

import {
  AlertCircle,
  AudioLines,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Play,
  RefreshCw,
} from "lucide-react";

import type {
  RealtimeTranscriptMessage,
  RealtimeTurnState,
} from "@/lib/realtime/realtime-event-summary";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import type { VoiceMicDiagnostics } from "./mic-diagnostics";
import {
  useRealtimeVoiceSession,
  type AudioInputDevice,
  type VoiceConnectionStatus,
} from "./use-realtime-voice-session";

const STATUS_META = {
  idle: {
    label: "대기 중",
    description: "시작할 준비가 됐습니다.",
    code: "idle",
  },
  requesting_microphone: {
    label: "마이크 확인 중",
    description: "입력 장치를 연결하고 있습니다.",
    code: "requesting_microphone",
  },
  requesting_session: {
    label: "대화 준비 중",
    description: "AI와 연결할 준비를 하고 있습니다.",
    code: "requesting_session",
  },
  connecting: {
    label: "연결 중",
    description: "음성 채팅을 여는 중입니다.",
    code: "connecting",
  },
  connected: {
    label: "듣는 중",
    description: "말하면 AI가 응답합니다.",
    code: "connected",
  },
  muted: {
    label: "음소거",
    description: "마이크가 꺼져 있습니다.",
    code: "muted",
  },
  disconnecting: {
    label: "종료 중",
    description: "대화를 정리하고 있습니다.",
    code: "disconnecting",
  },
  ended: {
    label: "종료됨",
    description: "대화가 종료되었습니다.",
    code: "ended",
  },
  error: {
    label: "오류",
    description: "연결을 다시 확인해야 합니다.",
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
  user_speaking: "내가 말하는 중",
  assistant_speaking: "AI 발화 중",
  response_done: "응답 완료",
  error: "오류",
} as const;

export function VoiceChatShell() {
  const {
    activeAudioInputDeviceLabel,
    audioInputDevices,
    canEnd,
    canMute,
    canStart,
    end,
    errorMessage,
    isMuted,
    micDiagnostics,
    persistenceError,
    refreshAudioInputDevices,
    remoteAudioRef,
    selectAudioInputDevice,
    selectedAudioInputDeviceId,
    start,
    status,
    summary,
    toggleMute,
  } = useRealtimeVoiceSession();
  const statusMeta = STATUS_META[status];
  const hasTranscript = Boolean(
    summary.transcriptMessages.length > 0 ||
      summary.inputTranscript ||
      summary.assistantAudioTranscript ||
      summary.outputText,
  );
  const transcriptMessages =
    summary.transcriptMessages.length > 0
      ? summary.transcriptMessages
      : createLegacyTranscriptMessages(summary);

  return (
    <section className="grid flex-1 gap-4 py-6 xl:grid-cols-[minmax(300px,0.74fr)_minmax(0,1.26fr)]">
      <div className="flex min-h-[520px] flex-col rounded-xl border border-border bg-card text-card-foreground">
        <div className="flex flex-1 flex-col items-center justify-center gap-6 px-5 py-8 text-center sm:px-6">
          <div className="space-y-3" aria-live="polite">
            <p className="text-sm font-medium text-muted-foreground">AI Companion Voice</p>
            <h2 className="text-3xl font-semibold tracking-tight text-foreground">
              {statusMeta.label}
            </h2>
            <p className="text-sm text-muted-foreground">{statusMeta.description}</p>
          </div>

          <VoiceStateIndicator status={status} />

          <MicrophoneSelector
            activeDeviceLabel={activeAudioInputDeviceLabel}
            devices={audioInputDevices}
            disabled={!canStart}
            micDiagnostics={micDiagnostics}
            selectedDeviceId={selectedAudioInputDeviceId}
            onRefreshDevices={refreshAudioInputDevices}
            onSelectDevice={selectAudioInputDevice}
          />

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
      </div>

      <aside className="grid content-start gap-4">
        <Card className="min-h-[520px]" size="sm">
          <CardHeader className="border-b">
            <CardTitle>대화 로그</CardTitle>
            <CardAction>
              <TurnIndicator turnState={summary.turnState} />
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col">
            {hasTranscript ? (
              <div className="grid flex-1 content-start gap-3">
                {transcriptMessages.map((message, index) => (
                  <TranscriptBlock
                    key={`${message.role}-${message.itemId ?? message.responseId ?? index}`}
                    align={message.role === "USER" ? "end" : "start"}
                    label={message.role === "USER" ? "나" : "AI"}
                    value={message.content}
                  />
                ))}
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/30 px-4 py-8 text-center">
                <p className="text-sm font-medium text-foreground">아직 대화가 없습니다.</p>
              </div>
            )}
          </CardContent>
        </Card>
      </aside>
    </section>
  );
}

function createLegacyTranscriptMessages(
  summary: Readonly<{
    assistantAudioTranscript: string;
    inputTranscript: string;
    outputText: string;
  }>,
): readonly RealtimeTranscriptMessage[] {
  const messages: RealtimeTranscriptMessage[] = [];

  if (summary.inputTranscript) {
    messages.push({
      content: summary.inputTranscript,
      itemId: null,
      responseId: null,
      role: "USER",
      sourceEventType: "legacy.inputTranscript",
      status: "COMPLETED",
    });
  }

  if (summary.assistantAudioTranscript || summary.outputText) {
    messages.push({
      content: summary.assistantAudioTranscript || summary.outputText,
      itemId: null,
      responseId: null,
      role: "ASSISTANT",
      sourceEventType: "legacy.assistantTranscript",
      status: "COMPLETED",
    });
  }

  if (summary.assistantAudioTranscript && summary.outputText) {
    messages.push({
      content: summary.outputText,
      itemId: null,
      responseId: null,
      role: "ASSISTANT",
      sourceEventType: "legacy.outputText",
      status: "COMPLETED",
    });
  }

  return messages;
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

function MicrophoneSelector({
  activeDeviceLabel,
  devices,
  disabled,
  micDiagnostics,
  selectedDeviceId,
  onRefreshDevices,
  onSelectDevice,
}: Readonly<{
  activeDeviceLabel: string | null;
  devices: readonly AudioInputDevice[];
  disabled: boolean;
  micDiagnostics: VoiceMicDiagnostics;
  selectedDeviceId: string;
  onRefreshDevices: () => Promise<void>;
  onSelectDevice: (deviceId: string) => void;
}>) {
  const levelPercent = Math.round(micDiagnostics.level * 100);

  return (
    <div className="w-full max-w-md text-left">
      <label
        className="flex items-center gap-2 text-sm font-medium text-muted-foreground"
        htmlFor="voice-chat-audio-input"
      >
        <Mic className="size-4" aria-hidden="true" />
        마이크
      </label>
      <div className="mt-2 flex gap-2">
        <select
          className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={disabled}
          id="voice-chat-audio-input"
          value={selectedDeviceId}
          onChange={(event) => onSelectDevice(event.currentTarget.value)}
        >
          <option value="">자동 선택</option>
          {devices.map((device) => (
            <option key={device.deviceId || device.label} value={device.deviceId}>
              {device.label}
            </option>
          ))}
        </select>
        <Button
          aria-label="마이크 목록 새로고침"
          disabled={disabled}
          onClick={() => void onRefreshDevices()}
          size="icon-lg"
          title="마이크 목록 새로고침"
          type="button"
          variant="outline"
        >
          <RefreshCw aria-hidden="true" />
        </Button>
      </div>
      {activeDeviceLabel ? (
        <p className="mt-2 truncate text-xs text-muted-foreground">
          사용 중: {activeDeviceLabel}
        </p>
      ) : null}
      <div className="mt-4">
        <div className="flex items-center justify-between gap-3 text-xs font-medium text-muted-foreground">
          <span>입력 레벨</span>
          <span>{levelPercent}%</span>
        </div>
        <div
          aria-label="마이크 입력 레벨"
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={levelPercent}
          className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted"
          role="meter"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-75"
            style={{ width: `${levelPercent}%` }}
          />
        </div>
      </div>
    </div>
  );
}

function TurnIndicator({ turnState }: Readonly<{ turnState: RealtimeTurnState }>) {
  const userActive = turnState === "user_speaking";
  const assistantActive = turnState === "assistant_speaking";

  return (
    <div
      aria-label={`현재 차례: ${TURN_LABELS[turnState]}`}
      className="flex items-center gap-1 rounded-full bg-muted p-1 text-xs font-medium"
    >
      <span
        className={cn(
          "rounded-full px-2 py-1 text-muted-foreground",
          userActive && "bg-primary text-primary-foreground",
        )}
      >
        나
      </span>
      <span
        className={cn(
          "rounded-full px-2 py-1 text-muted-foreground",
          assistantActive && "bg-foreground text-background",
        )}
      >
        AI
      </span>
    </div>
  );
}

function TranscriptBlock({
  align,
  label,
  value,
}: Readonly<{ align: "start" | "end"; label: string; value: string }>) {
  if (!value) {
    return null;
  }

  return (
    <div
      className={cn(
        "max-w-[82%] rounded-lg border px-4 py-3",
        align === "end"
          ? "justify-self-end border-primary/20 bg-primary text-primary-foreground"
          : "justify-self-start border-border bg-background text-foreground",
      )}
    >
      <p
        className={cn(
          "text-xs font-medium",
          align === "end" ? "text-primary-foreground/80" : "text-muted-foreground",
        )}
      >
        {label}
      </p>
      <p className="mt-1 whitespace-pre-wrap text-sm leading-6">{value}</p>
    </div>
  );
}
