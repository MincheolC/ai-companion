"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  createEmptyRealtimeEventSummary,
  getRealtimeEventType,
  summarizeRealtimeEvent,
  type RealtimeEventSummary,
} from "@/lib/realtime/realtime-event-summary";
import {
  MicDiagnosticsPanel,
  ObservationGrid,
  RawEventsPanel,
  SessionPanel,
  TranscriptPanel,
  type AudioInputDevice,
  type MicDiagnostics,
  type RealtimeEventLog,
} from "./realtime-spike-panels";

type ConnectionStatus =
  | "idle"
  | "requesting_secret"
  | "requesting_microphone"
  | "connecting"
  | "connected"
  | "disconnecting"
  | "disconnected"
  | "error";

type ClientSecretResponse = Readonly<{
  clientSecret: string;
  expiresAt: number | null;
  model: string;
}>;

type EventLogSaveStatus = "idle" | "saving" | "saved" | "error";

type EventLogSaveResponse = Readonly<{
  eventCount: number;
  filePath: string;
  relativePath: string;
}>;

const OPENAI_REALTIME_CALLS_URL = "https://api.openai.com/v1/realtime/calls";
const MAX_EVENT_LOGS = 80;

const statusLabels: Record<ConnectionStatus, string> = {
  idle: "대기",
  requesting_secret: "credential 요청",
  requesting_microphone: "마이크 요청",
  connecting: "WebRTC 연결",
  connected: "연결됨",
  disconnecting: "연결 종료 중",
  disconnected: "종료됨",
  error: "오류",
};

export function RealtimeSpikeClient() {
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const connectionInFlightRef = useRef(false);
  const micDiagnosticsCleanupRef = useRef<(() => void) | null>(null);

  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [audioInputDevices, setAudioInputDevices] = useState<readonly AudioInputDevice[]>(
    [],
  );
  const [selectedAudioInputDeviceId, setSelectedAudioInputDeviceId] = useState("");
  const [eventLogSaveStatus, setEventLogSaveStatus] =
    useState<EventLogSaveStatus>("idle");
  const [savedEventLogPath, setSavedEventLogPath] = useState<string | null>(null);
  const [micDiagnostics, setMicDiagnostics] = useState<MicDiagnostics>(
    createEmptyMicDiagnostics,
  );
  const [summary, setSummary] = useState<RealtimeEventSummary>(
    createEmptyRealtimeEventSummary,
  );
  const [eventLogs, setEventLogs] = useState<readonly RealtimeEventLog[]>([]);

  const resetObservations = useCallback((): void => {
    setSummary(createEmptyRealtimeEventSummary());
    setEventLogs([]);
    setErrorMessage(null);
    setEventLogSaveStatus("idle");
    setSavedEventLogPath(null);
  }, []);

  const cleanupConnection = useCallback((nextStatus: ConnectionStatus): void => {
    connectionInFlightRef.current = false;
    setStatus("disconnecting");

    dataChannelRef.current?.close();
    dataChannelRef.current = null;

    peerConnectionRef.current?.close();
    peerConnectionRef.current = null;

    micDiagnosticsCleanupRef.current?.();
    micDiagnosticsCleanupRef.current = null;

    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    setMicDiagnostics(createEmptyMicDiagnostics());

    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }

    setStatus(nextStatus);
  }, []);

  const recordRealtimeEvent = useCallback((event: unknown): void => {
    const eventType = getRealtimeEventType(event) ?? "unknown";
    const eventLog: RealtimeEventLog = {
      id: createEventId(),
      type: eventType,
      receivedAt: new Date().toISOString(),
      payload: event,
    };

    setSummary((previous) => summarizeRealtimeEvent(previous, event));
    setEventLogs((previous) => [eventLog, ...previous].slice(0, MAX_EVENT_LOGS));
    console.log("[realtime-spike]", event);
  }, []);

  const refreshAudioInputDevices = useCallback(async (): Promise<void> => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setAudioInputDevices([]);
      return;
    }

    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices
      .filter((device) => device.kind === "audioinput")
      .map((device, index) => ({
        deviceId: device.deviceId,
        label: device.label || `Microphone ${index + 1}`,
      }));

    setAudioInputDevices(audioInputs);
  }, []);

  const connect = useCallback(async (): Promise<void> => {
    if (connectionInFlightRef.current || peerConnectionRef.current) {
      return;
    }

    connectionInFlightRef.current = true;
    resetObservations();

    try {
      setStatus("requesting_secret");

      const secretResponse = await fetch("/api/realtime/client-secret", {
        method: "POST",
      });

      if (!secretResponse.ok) {
        throw new Error(await readApiError(secretResponse));
      }

      const secretPayload = parseClientSecretResponse(await secretResponse.json());
      setModel(secretPayload.model);
      setExpiresAt(secretPayload.expiresAt);

      setStatus("requesting_microphone");

      const localStream = await navigator.mediaDevices.getUserMedia({
        audio: createAudioConstraints(selectedAudioInputDeviceId),
      });
      await refreshAudioInputDevices();
      setSelectedAudioInputDeviceId((previous) => {
        if (previous) {
          return previous;
        }

        return readStreamDeviceId(localStream) ?? "";
      });
      micDiagnosticsCleanupRef.current = startMicDiagnostics(localStream, setMicDiagnostics);

      const peerConnection = new RTCPeerConnection();
      const dataChannel = peerConnection.createDataChannel("oai-events");

      peerConnectionRef.current = peerConnection;
      dataChannelRef.current = dataChannel;
      localStreamRef.current = localStream;

      peerConnection.ontrack = (event): void => {
        const [remoteStream] = event.streams;

        if (remoteStream && remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = remoteStream;
        }
      };

      peerConnection.onconnectionstatechange = (): void => {
        if (peerConnection.connectionState === "failed") {
          setErrorMessage("WebRTC peer connection failed.");
          cleanupConnection("error");
        }
      };

      localStream
        .getAudioTracks()
        .forEach((track) => peerConnection.addTrack(track, localStream));

      dataChannel.addEventListener("open", () => setStatus("connected"));
      dataChannel.addEventListener("message", (event) =>
        recordRealtimeEvent(parseRealtimeMessage(event.data)),
      );
      dataChannel.addEventListener("error", () => {
        setErrorMessage("Realtime data channel error.");
        setStatus("error");
      });

      setStatus("connecting");

      const offer = await peerConnection.createOffer();
      await peerConnection.setLocalDescription(offer);

      if (!offer.sdp) {
        throw new Error("WebRTC offer did not include SDP.");
      }

      const sdpResponse = await fetch(OPENAI_REALTIME_CALLS_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secretPayload.clientSecret}`,
          "Content-Type": "application/sdp",
        },
        body: offer.sdp,
      });

      if (!sdpResponse.ok) {
        throw new Error(await readSdpExchangeError(sdpResponse));
      }

      await peerConnection.setRemoteDescription({
        type: "answer",
        sdp: await sdpResponse.text(),
      });

      connectionInFlightRef.current = false;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Realtime spike failed.";
      setErrorMessage(message);
      cleanupConnection("error");
    }
  }, [
    cleanupConnection,
    recordRealtimeEvent,
    refreshAudioInputDevices,
    resetObservations,
    selectedAudioInputDeviceId,
  ]);

  const selectAudioInputDevice = useCallback((deviceId: string): void => {
    setSelectedAudioInputDeviceId(deviceId);
  }, []);

  const saveEventLogSnapshot = useCallback(async (): Promise<void> => {
    if (eventLogs.length === 0) {
      return;
    }

    setEventLogSaveStatus("saving");

    try {
      const response = await fetch("/api/realtime/event-log", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          clientSavedAt: new Date().toISOString(),
          events: [...eventLogs].reverse(),
          expiresAt,
          micDiagnostics,
          model,
          summary,
        }),
      });

      if (!response.ok) {
        throw new Error(await readApiError(response));
      }

      const payload = parseEventLogSaveResponse(await response.json());
      setSavedEventLogPath(payload.relativePath);
      setEventLogSaveStatus("saved");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Realtime event log save failed.";

      setErrorMessage(message);
      setEventLogSaveStatus("error");
    }
  }, [eventLogs, expiresAt, micDiagnostics, model, summary]);

  const disconnect = useCallback(async (): Promise<void> => {
    await saveEventLogSnapshot();
    cleanupConnection("disconnected");
  }, [cleanupConnection, saveEventLogSnapshot]);

  const sendHello = useCallback((): void => {
    const dataChannel = dataChannelRef.current;

    if (!dataChannel || dataChannel.readyState !== "open") {
      setErrorMessage("Realtime data channel is not open.");
      return;
    }

    sendRealtimeEvent(dataChannel, {
      type: "conversation.item.create",
      item: {
        type: "message",
        role: "user",
        content: [
          {
            type: "input_text",
            text: "안녕",
          },
        ],
      },
    });

    sendRealtimeEvent(dataChannel, {
      type: "response.create",
      response: {
        output_modalities: ["audio"],
      },
    });
  }, []);

  useEffect(() => {
    return () => cleanupConnection("disconnected");
  }, [cleanupConnection]);

  useEffect(() => {
    const refreshTimerId = window.setTimeout(() => {
      void refreshAudioInputDevices();
    }, 0);

    if (!navigator.mediaDevices?.addEventListener) {
      return () => window.clearTimeout(refreshTimerId);
    }

    navigator.mediaDevices.addEventListener("devicechange", refreshAudioInputDevices);

    return () => {
      window.clearTimeout(refreshTimerId);
      navigator.mediaDevices.removeEventListener("devicechange", refreshAudioInputDevices);
    };
  }, [refreshAudioInputDevices]);

  const canConnect = status === "idle" || status === "disconnected" || status === "error";
  const canSendHello = status === "connected";
  const canDisconnect =
    eventLogSaveStatus !== "saving" &&
    (status === "requesting_secret" ||
      status === "requesting_microphone" ||
      status === "connecting" ||
      status === "connected");

  return (
    <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-6">
        <header className="flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">OpenAI Realtime</p>
            <h1 className="text-3xl font-semibold tracking-normal">WebRTC Spike</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!canConnect}
              type="button"
              onClick={connect}
            >
              연결
            </button>
            <button
              className="h-9 rounded-md border border-border px-4 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!canSendHello}
              type="button"
              onClick={sendHello}
            >
              안녕
            </button>
            <button
              className="h-9 rounded-md border border-border px-4 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!canDisconnect}
              type="button"
              onClick={() => void disconnect()}
            >
              종료
            </button>
          </div>
        </header>

        <audio ref={remoteAudioRef} autoPlay className="hidden" />

        <section className="grid gap-4 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          <SessionPanel
            errorMessage={errorMessage}
            eventCount={summary.eventCount}
            eventLogSaveStatus={eventLogSaveStatus}
            expiresAt={expiresAt}
            lastEventType={summary.lastEventType}
            model={model}
            responseDoneCount={summary.responseDoneCount}
            savedEventLogPath={savedEventLogPath}
            status={statusLabels[status]}
            turnState={summary.turnState}
          />
          <TranscriptPanel
            assistantAudioTranscript={summary.assistantAudioTranscript}
            inputTranscript={summary.inputTranscript}
            outputText={summary.outputText}
          />
        </section>

        <MicDiagnosticsPanel
          devices={audioInputDevices}
          diagnostics={micDiagnostics}
          disabled={!canConnect}
          selectedDeviceId={selectedAudioInputDeviceId}
          onRefreshDevices={refreshAudioInputDevices}
          onSelectDevice={selectAudioInputDevice}
        />
        <ObservationGrid summary={summary} />
        <RawEventsPanel eventLogs={eventLogs} onReset={resetObservations} />
      </div>
    </main>
  );
}

function createEmptyMicDiagnostics(): MicDiagnostics {
  return {
    trackLabel: "-",
    trackEnabled: null,
    trackMuted: null,
    trackReadyState: null,
    level: 0,
  };
}

function createAudioConstraints(deviceId: string): boolean | MediaTrackConstraints {
  if (!deviceId) {
    return true;
  }

  return {
    deviceId: {
      exact: deviceId,
    },
  };
}

function readStreamDeviceId(localStream: MediaStream): string | null {
  const [track] = localStream.getAudioTracks();
  const deviceId = track?.getSettings().deviceId;

  return typeof deviceId === "string" && deviceId.length > 0 ? deviceId : null;
}

function parseClientSecretResponse(value: unknown): ClientSecretResponse {
  if (!isRecord(value) || typeof value.clientSecret !== "string") {
    throw new Error("Realtime client secret response is invalid.");
  }

  return {
    clientSecret: value.clientSecret,
    expiresAt: typeof value.expiresAt === "number" ? value.expiresAt : null,
    model: typeof value.model === "string" ? value.model : "unknown",
  };
}

function parseEventLogSaveResponse(value: unknown): EventLogSaveResponse {
  if (!isRecord(value) || typeof value.relativePath !== "string") {
    throw new Error("Realtime event log save response is invalid.");
  }

  return {
    eventCount: typeof value.eventCount === "number" ? value.eventCount : 0,
    filePath: typeof value.filePath === "string" ? value.filePath : "",
    relativePath: value.relativePath,
  };
}

function parseRealtimeMessage(value: string | Blob | ArrayBuffer | ArrayBufferView): unknown {
  if (typeof value !== "string") {
    return {
      type: "unknown.binary_message",
      byteLength: "byteLength" in value ? value.byteLength : null,
    };
  }

  try {
    return JSON.parse(value) as unknown;
  } catch {
    return {
      type: "unknown.text_message",
      text: value,
    };
  }
}

async function readApiError(response: Response): Promise<string> {
  const payload = (await response.json().catch(() => null)) as unknown;

  if (isRecord(payload)) {
    const message =
      typeof payload.error === "string" ? payload.error : `Request failed with ${response.status}.`;
    const providerStatus =
      typeof payload.providerStatus === "number" ? `OpenAI status ${payload.providerStatus}.` : null;
    const providerError =
      typeof payload.providerError === "string" ? payload.providerError : null;

    return [message, providerStatus, providerError]
      .filter((part): part is string => Boolean(part))
      .join(" ");
  }

  return `Request failed with ${response.status}.`;
}

function startMicDiagnostics(
  localStream: MediaStream,
  onDiagnostics: (diagnostics: MicDiagnostics) => void,
): () => void {
  const [track] = localStream.getAudioTracks();
  let animationFrameId: number | null = null;
  let audioContext: AudioContext | null = null;

  const updateTrackState = (level: number): void => {
    onDiagnostics({
      trackLabel: track?.label || "Unknown microphone",
      trackEnabled: track?.enabled ?? null,
      trackMuted: track?.muted ?? null,
      trackReadyState: track?.readyState ?? null,
      level,
    });
  };

  if (!track || !("AudioContext" in window)) {
    updateTrackState(0);
    return () => undefined;
  }

  audioContext = new AudioContext();
  const source = audioContext.createMediaStreamSource(localStream);
  const analyserNode = audioContext.createAnalyser();
  analyserNode.fftSize = 512;
  const samples = new Uint8Array(analyserNode.fftSize);
  source.connect(analyserNode);

  const tick = (): void => {
    analyserNode.getByteTimeDomainData(samples);
    let sum = 0;

    for (const sample of samples) {
      const normalizedSample = (sample - 128) / 128;
      sum += normalizedSample * normalizedSample;
    }

    const rms = Math.sqrt(sum / samples.length);
    updateTrackState(Math.min(1, rms * 8));
    animationFrameId = window.requestAnimationFrame(tick);
  };

  const handleTrackChange = (): void => updateTrackState(0);
  track.addEventListener("mute", handleTrackChange);
  track.addEventListener("unmute", handleTrackChange);
  track.addEventListener("ended", handleTrackChange);
  tick();

  return () => {
    if (animationFrameId !== null) {
      window.cancelAnimationFrame(animationFrameId);
    }

    track.removeEventListener("mute", handleTrackChange);
    track.removeEventListener("unmute", handleTrackChange);
    track.removeEventListener("ended", handleTrackChange);
    void audioContext?.close();
  };
}

async function readSdpExchangeError(response: Response): Promise<string> {
  const detail = await readResponseErrorDetail(response);
  const message = `OpenAI WebRTC SDP exchange failed with ${response.status}.`;

  return detail ? `${message} ${detail}` : message;
}

async function readResponseErrorDetail(response: Response): Promise<string | null> {
  const text = await response.text().catch(() => "");

  if (!text.trim()) {
    return null;
  }

  try {
    const payload: unknown = JSON.parse(text);
    const error = isRecord(payload) ? payload.error : null;

    if (typeof error === "string" && error.length > 0) {
      return error;
    }

    if (isRecord(error)) {
      const message = typeof error.message === "string" ? error.message : null;
      const type = typeof error.type === "string" ? error.type : null;
      const code = typeof error.code === "string" ? error.code : null;
      const parts = [
        message,
        type ? `type=${type}` : null,
        code ? `code=${code}` : null,
      ].filter((part): part is string => Boolean(part));

      return parts.length > 0 ? parts.join(" ") : null;
    }
  } catch {
    return text.trim();
  }

  return text.trim();
}

function sendRealtimeEvent(dataChannel: RTCDataChannel, event: Record<string, unknown>): void {
  dataChannel.send(JSON.stringify(event));
}

function createEventId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `${performance.now()}-${Math.random()}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
