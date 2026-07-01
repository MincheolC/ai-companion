"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import {
  createEmptyRealtimeEventSummary,
  getRealtimeEventType,
  summarizeRealtimeEvent,
  type RealtimeEventSummary,
} from "@/lib/realtime/realtime-event-summary";

import {
  createEmptyVoiceMicDiagnostics,
  startVoiceMicDiagnostics,
  type VoiceMicDiagnostics,
} from "./mic-diagnostics";
import { useRealtimeEventPersistence } from "./use-realtime-event-persistence";

export type VoiceConnectionStatus =
  | "idle"
  | "requesting_microphone"
  | "requesting_session"
  | "connecting"
  | "connected"
  | "disconnecting"
  | "ended"
  | "error";

type RealtimeSessionResponse = Readonly<{
  clientSecret: string;
  conversationId: string;
  expiresAt: number | null;
  model: string;
}>;

type PatchRealtimeSessionResponse = Readonly<{
  conversationId: string;
  finishedAt: string | null;
  openaiSessionId: string | null;
  status: string;
}>;

type PatchRealtimeSessionBody = Readonly<{
  openaiSessionId?: string;
  status?: "FINISHED";
}>;

type OpenAiSessionPatchInFlight = Readonly<{
  attemptId: number;
  conversationId: string;
  openaiSessionId: string;
}>;

export type AudioInputDevice = Readonly<{
  deviceId: string;
  label: string;
}>;

type UseRealtimeVoiceSessionResult = Readonly<{
  activeAudioInputDeviceLabel: string | null;
  audioInputDevices: readonly AudioInputDevice[];
  canEnd: boolean;
  canStart: boolean;
  conversationId: string | null;
  end: () => Promise<void>;
  errorMessage: string | null;
  expiresAt: number | null;
  model: string | null;
  micDiagnostics: VoiceMicDiagnostics;
  openaiSessionId: string | null;
  persistenceError: string | null;
  refreshAudioInputDevices: () => Promise<void>;
  remoteAudioRef: RefObject<HTMLAudioElement | null>;
  selectAudioInputDevice: (deviceId: string) => void;
  selectedAudioInputDeviceId: string;
  start: () => Promise<void>;
  status: VoiceConnectionStatus;
  summary: RealtimeEventSummary;
}>;

const OPENAI_REALTIME_CALLS_URL = "https://api.openai.com/v1/realtime/calls";
const PREFERRED_MIC_LABEL_PATTERNS = [/macbook/i, /built[-\s]?in/i, /internal/i, /내장/];
const DEPRIORITIZED_MIC_LABEL_PATTERNS = [
  /teams/i,
  /virtual/i,
  /blackhole/i,
  /obs/i,
  /zoom/i,
  /loopback/i,
  /aggregate/i,
  /krisp/i,
];

export function useRealtimeVoiceSession(): UseRealtimeVoiceSessionResult {
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const micDiagnosticsCleanupRef = useRef<(() => void) | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const connectionInFlightRef = useRef(false);
  const connectionAttemptIdRef = useRef(0);
  const initialMicrophonePermissionPromiseRef = useRef<Promise<void> | null>(null);
  const initialMicrophonePermissionRequestedRef = useRef(false);
  const isMountedRef = useRef(false);
  const conversationIdRef = useRef<string | null>(null);
  const patchedOpenAiSessionIdRef = useRef<string | null>(null);
  const patchingOpenAiSessionIdRef = useRef<OpenAiSessionPatchInFlight | null>(null);
  const finishingConversationIdsRef = useRef<ReadonlySet<string>>(new Set());
  const userSelectedAudioInputDeviceRef = useRef(false);
  const {
    enqueueRealtimeEvent,
    flushRealtimeEvents,
    persistenceError,
    resetRealtimeEventPersistence,
  } = useRealtimeEventPersistence();

  const [status, setStatus] = useState<VoiceConnectionStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [openaiSessionId, setOpenaiSessionId] = useState<string | null>(null);
  const [audioInputDevices, setAudioInputDevices] = useState<readonly AudioInputDevice[]>([]);
  const [selectedAudioInputDeviceId, setSelectedAudioInputDeviceId] = useState("");
  const [activeAudioInputDeviceLabel, setActiveAudioInputDeviceLabel] = useState<string | null>(
    null,
  );
  const [micDiagnostics, setMicDiagnostics] = useState<VoiceMicDiagnostics>(
    createEmptyVoiceMicDiagnostics,
  );
  const [summary, setSummary] = useState<RealtimeEventSummary>(
    createEmptyRealtimeEventSummary,
  );

  const cleanupConnection = useCallback((): void => {
    connectionAttemptIdRef.current += 1;
    connectionInFlightRef.current = false;

    dataChannelRef.current?.close();
    dataChannelRef.current = null;

    peerConnectionRef.current?.close();
    peerConnectionRef.current = null;

    micDiagnosticsCleanupRef.current?.();
    micDiagnosticsCleanupRef.current = null;
    setMicDiagnostics(createEmptyVoiceMicDiagnostics());

    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;

    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
  }, []);

  const resetSessionState = useCallback((): void => {
    conversationIdRef.current = null;
    patchedOpenAiSessionIdRef.current = null;
    patchingOpenAiSessionIdRef.current = null;
    finishingConversationIdsRef.current = new Set();
    setConversationId(null);
    setOpenaiSessionId(null);
    setModel(null);
    setExpiresAt(null);
    setActiveAudioInputDeviceLabel(null);
    setMicDiagnostics(createEmptyVoiceMicDiagnostics());
    setSummary(createEmptyRealtimeEventSummary());
    setErrorMessage(null);
    resetRealtimeEventPersistence();
  }, [resetRealtimeEventPersistence]);

  const refreshAudioInputDevices = useCallback(async (): Promise<readonly AudioInputDevice[]> => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setAudioInputDevices([]);
      return [];
    }

    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices
      .filter((device) => device.kind === "audioinput")
      .map((device, index) => ({
        deviceId: device.deviceId,
        label: device.label || `마이크 ${index + 1}`,
      }));

    setAudioInputDevices(audioInputs);
    setSelectedAudioInputDeviceId((previousDeviceId) => {
      if (
        userSelectedAudioInputDeviceRef.current ||
        hasAudioInputDevice(audioInputs, previousDeviceId)
      ) {
        return previousDeviceId;
      }

      return choosePreferredAudioInputDeviceId(audioInputs) ?? "";
    });

    return audioInputs;
  }, []);

  const selectAudioInputDevice = useCallback((deviceId: string): void => {
    userSelectedAudioInputDeviceRef.current = Boolean(deviceId);
    setSelectedAudioInputDeviceId(deviceId);
  }, []);

  const requestInitialMicrophonePermission = useCallback((): void => {
    if (
      initialMicrophonePermissionRequestedRef.current ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      return;
    }

    initialMicrophonePermissionRequestedRef.current = true;
    const permissionPromise = requestMicrophonePermission()
      .then(async (localStream) => {
        const streamDeviceId = readStreamDeviceId(localStream);
        stopMediaStream(localStream);

        const nextAudioInputDevices = await refreshAudioInputDevices();

        if (!isMountedRef.current) {
          return;
        }

        if (!userSelectedAudioInputDeviceRef.current && streamDeviceId) {
          setSelectedAudioInputDeviceId((previousDeviceId) =>
            hasAudioInputDevice(nextAudioInputDevices, previousDeviceId)
              ? previousDeviceId
              : streamDeviceId,
          );
        }

        setErrorMessage(null);
      })
      .catch((error: unknown) => {
        if (!isMountedRef.current) {
          return;
        }

        setErrorMessage(createMicrophonePermissionErrorMessage(error));
        setStatus((previousStatus) =>
          previousStatus === "idle" ? "error" : previousStatus,
        );
      })
      .finally(() => {
        if (initialMicrophonePermissionPromiseRef.current === permissionPromise) {
          initialMicrophonePermissionPromiseRef.current = null;
        }
      });

    initialMicrophonePermissionPromiseRef.current = permissionPromise;
  }, [refreshAudioInputDevices]);

  const finishConversation = useCallback(async (nextConversationId: string): Promise<void> => {
    if (finishingConversationIdsRef.current.has(nextConversationId)) {
      return;
    }

    finishingConversationIdsRef.current = new Set([
      ...finishingConversationIdsRef.current,
      nextConversationId,
    ]);

    try {
      const payload = await patchRealtimeSession(nextConversationId, {
        status: "FINISHED",
      });

      if (conversationIdRef.current === nextConversationId) {
        setConversationId(payload.conversationId);
      }
    } catch (error) {
      const nextIds = new Set(finishingConversationIdsRef.current);
      nextIds.delete(nextConversationId);
      finishingConversationIdsRef.current = nextIds;
      throw error;
    }
  }, []);

  const finishConversationWithErrorMessage = useCallback(
    async (nextConversationId: string, fallbackMessage: string): Promise<void> => {
      try {
        await flushRealtimeEvents(nextConversationId);
      } catch {
        // Persistence warning is surfaced by useRealtimeEventPersistence.
      }

      try {
        await finishConversation(nextConversationId);
      } catch (error) {
        if (conversationIdRef.current === nextConversationId) {
          setErrorMessage(
            error instanceof Error ? `${fallbackMessage} ${error.message}` : fallbackMessage,
          );
        }
      }
    },
    [finishConversation, flushRealtimeEvents],
  );

  const failCurrentSession = useCallback(
    async (message: string): Promise<void> => {
      const currentConversationId = conversationIdRef.current;

      setErrorMessage(message);
      cleanupConnection();
      setStatus("error");

      if (currentConversationId) {
        await finishConversationWithErrorMessage(currentConversationId, message);
      }
    },
    [cleanupConnection, finishConversationWithErrorMessage],
  );

  const isCurrentConversationPatch = useCallback(
    (nextConversationId: string, nextAttemptId: number, nextOpenAiSessionId: string): boolean =>
      conversationIdRef.current === nextConversationId &&
      connectionAttemptIdRef.current === nextAttemptId &&
      isSameOpenAiSessionPatch(
        patchingOpenAiSessionIdRef.current,
        nextConversationId,
        nextAttemptId,
        nextOpenAiSessionId,
      ),
    [],
  );

  const patchOpenAiSessionId = useCallback(
    async (nextOpenAiSessionId: string): Promise<void> => {
      const currentConversationId = conversationIdRef.current;
      const currentAttemptId = connectionAttemptIdRef.current;

      if (
        !currentConversationId ||
        patchedOpenAiSessionIdRef.current === nextOpenAiSessionId ||
        isSameOpenAiSessionPatch(
          patchingOpenAiSessionIdRef.current,
          currentConversationId,
          currentAttemptId,
          nextOpenAiSessionId,
        )
      ) {
        return;
      }

      patchingOpenAiSessionIdRef.current = {
        attemptId: currentAttemptId,
        conversationId: currentConversationId,
        openaiSessionId: nextOpenAiSessionId,
      };

      try {
        const payload = await patchRealtimeSession(currentConversationId, {
          openaiSessionId: nextOpenAiSessionId,
        });

        if (
          !isCurrentConversationPatch(
            currentConversationId,
            currentAttemptId,
            nextOpenAiSessionId,
          )
        ) {
          return;
        }

        patchedOpenAiSessionIdRef.current = nextOpenAiSessionId;
        setOpenaiSessionId(payload.openaiSessionId);
        setErrorMessage(null);
      } catch (error) {
        if (
          isCurrentConversationPatch(
            currentConversationId,
            currentAttemptId,
            nextOpenAiSessionId,
          )
        ) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "OpenAI session id 저장에 실패했습니다.",
          );
        }
      } finally {
        if (
          isSameOpenAiSessionPatch(
            patchingOpenAiSessionIdRef.current,
            currentConversationId,
            currentAttemptId,
            nextOpenAiSessionId,
          )
        ) {
          patchingOpenAiSessionIdRef.current = null;
        }
      }
    },
    [isCurrentConversationPatch],
  );

  const recordRealtimeEvent = useCallback(
    (event: unknown): void => {
      setSummary((previous) => summarizeRealtimeEvent(previous, event));

      const currentConversationId = conversationIdRef.current;

      if (currentConversationId) {
        enqueueRealtimeEvent(currentConversationId, event);
      }

      const sessionId = readSessionIdFromCreatedEvent(event);

      if (sessionId) {
        void patchOpenAiSessionId(sessionId);
      }
    },
    [enqueueRealtimeEvent, patchOpenAiSessionId],
  );

  const start = useCallback(async (): Promise<void> => {
    if (connectionInFlightRef.current || peerConnectionRef.current) {
      return;
    }

    const attemptId = connectionAttemptIdRef.current + 1;
    connectionAttemptIdRef.current = attemptId;
    connectionInFlightRef.current = true;
    resetSessionState();
    let createdConversationId: string | null = null;

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("이 브라우저에서는 마이크를 사용할 수 없습니다.");
      }

      setStatus("requesting_microphone");
      await initialMicrophonePermissionPromiseRef.current?.catch(() => undefined);

      const localStream = await openPreferredAudioInputStream({
        audioInputDevices,
        refreshAudioInputDevices,
        selectedAudioInputDeviceId,
      });

      if (connectionAttemptIdRef.current !== attemptId) {
        stopMediaStream(localStream);
        return;
      }

      localStreamRef.current = localStream;
      const streamDeviceId = readStreamDeviceId(localStream);
      const nextAudioInputDevices = await refreshAudioInputDevices();

      if (connectionAttemptIdRef.current !== attemptId) {
        stopMediaStream(localStream);
        return;
      }

      setActiveAudioInputDeviceLabel(
        findAudioInputDeviceLabel(nextAudioInputDevices, streamDeviceId) ??
          readStreamTrackLabel(localStream),
      );

      if (!userSelectedAudioInputDeviceRef.current && streamDeviceId) {
        setSelectedAudioInputDeviceId(streamDeviceId);
      }

      micDiagnosticsCleanupRef.current?.();
      micDiagnosticsCleanupRef.current = startVoiceMicDiagnostics(
        localStream,
        setMicDiagnostics,
      );

      setStatus("requesting_session");

      const sessionResponse = await fetch("/api/realtime/sessions", {
        method: "POST",
      });

      if (!sessionResponse.ok) {
        throw new Error(await readApiError(sessionResponse));
      }

      const sessionPayload = parseRealtimeSessionResponse(await sessionResponse.json());
      createdConversationId = sessionPayload.conversationId;

      if (connectionAttemptIdRef.current !== attemptId) {
        await finishConversationWithErrorMessage(
          sessionPayload.conversationId,
          "중단된 Realtime session 종료 저장에 실패했습니다.",
        );
        return;
      }

      conversationIdRef.current = sessionPayload.conversationId;
      setConversationId(sessionPayload.conversationId);
      setModel(sessionPayload.model);
      setExpiresAt(sessionPayload.expiresAt);

      const peerConnection = new RTCPeerConnection();
      const dataChannel = peerConnection.createDataChannel("oai-events");
      const isCurrentConnection = (): boolean =>
        connectionAttemptIdRef.current === attemptId &&
        peerConnectionRef.current === peerConnection &&
        dataChannelRef.current === dataChannel;

      peerConnectionRef.current = peerConnection;
      dataChannelRef.current = dataChannel;

      peerConnection.ontrack = (event): void => {
        if (!isCurrentConnection()) {
          return;
        }

        const [remoteStream] = event.streams;

        if (remoteStream && remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = remoteStream;
        }
      };

      peerConnection.onconnectionstatechange = (): void => {
        if (!isCurrentConnection()) {
          return;
        }

        if (peerConnection.connectionState === "failed") {
          void failCurrentSession("WebRTC peer connection failed.");
        }
      };

      localStream
        .getAudioTracks()
        .forEach((track) => peerConnection.addTrack(track, localStream));

      dataChannel.addEventListener("open", () => {
        if (!isCurrentConnection()) {
          return;
        }

        setStatus("connected");
      });
      dataChannel.addEventListener("message", (event) => {
        if (!isCurrentConnection()) {
          return;
        }

        recordRealtimeEvent(parseRealtimeMessage(event.data));
      });
      dataChannel.addEventListener("error", () => {
        if (!isCurrentConnection()) {
          return;
        }

        void failCurrentSession("Realtime data channel error.");
      });

      setStatus("connecting");

      const offer = await peerConnection.createOffer();
      await peerConnection.setLocalDescription(offer);

      if (!isCurrentConnection()) {
        return;
      }

      if (!offer.sdp) {
        throw new Error("WebRTC offer did not include SDP.");
      }

      const sdpResponse = await fetch(OPENAI_REALTIME_CALLS_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sessionPayload.clientSecret}`,
          "Content-Type": "application/sdp",
        },
        body: offer.sdp,
      });

      if (!sdpResponse.ok) {
        throw new Error(await readSdpExchangeError(sdpResponse));
      }

      const answerSdp = await sdpResponse.text();

      if (!isCurrentConnection()) {
        return;
      }

      await peerConnection.setRemoteDescription({
        type: "answer",
        sdp: answerSdp,
      });

      if (!isCurrentConnection()) {
        return;
      }

      connectionInFlightRef.current = false;
    } catch (error) {
      if (connectionAttemptIdRef.current !== attemptId) {
        if (createdConversationId) {
          await finishConversationWithErrorMessage(
            createdConversationId,
            "중단된 Realtime session 종료 저장에 실패했습니다.",
          );
        }

        return;
      }

      const message =
        error instanceof Error ? error.message : "Realtime voice session 연결에 실패했습니다.";
      setErrorMessage(message);
      cleanupConnection();
      setStatus("error");
      if (createdConversationId) {
        await finishConversationWithErrorMessage(createdConversationId, message);
      }
    }
  }, [
    cleanupConnection,
    failCurrentSession,
    finishConversationWithErrorMessage,
    audioInputDevices,
    recordRealtimeEvent,
    refreshAudioInputDevices,
    resetSessionState,
    selectedAudioInputDeviceId,
  ]);

  const end = useCallback(async (): Promise<void> => {
    const currentConversationId = conversationIdRef.current;

    setStatus("disconnecting");
    cleanupConnection();

    if (currentConversationId) {
      try {
        await flushRealtimeEvents(currentConversationId);
      } catch {
        // Persistence warning is surfaced separately and should not block finish.
      }

      try {
        await finishConversation(currentConversationId);
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : "Realtime session 종료 저장에 실패했습니다.",
        );
        setStatus("error");
        return;
      }
    }

    setStatus("ended");
  }, [cleanupConnection, finishConversation, flushRealtimeEvents]);

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      cleanupConnection();
    };
  }, [cleanupConnection]);

  useEffect(() => {
    requestInitialMicrophonePermission();
  }, [requestInitialMicrophonePermission]);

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

  const canStart = status === "idle" || status === "ended" || status === "error";
  const canEnd =
    status === "requesting_microphone" ||
    status === "requesting_session" ||
    status === "connecting" ||
    status === "connected";

  return {
    activeAudioInputDeviceLabel,
    audioInputDevices,
    canEnd,
    canStart,
    conversationId,
    end,
    errorMessage,
    expiresAt,
    model,
    micDiagnostics,
    openaiSessionId,
    persistenceError,
    refreshAudioInputDevices: refreshAudioInputDevicesWithoutResult,
    remoteAudioRef,
    selectAudioInputDevice,
    selectedAudioInputDeviceId,
    start,
    status,
    summary,
  };

  async function refreshAudioInputDevicesWithoutResult(): Promise<void> {
    await refreshAudioInputDevices();
  }
}

function stopMediaStream(stream: MediaStream): void {
  stream.getTracks().forEach((track) => track.stop());
}

async function requestMicrophonePermission(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({ audio: true });
}

function createMicrophonePermissionErrorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "마이크 권한이 거부됐습니다. 브라우저 권한 설정에서 마이크를 허용한 뒤 다시 시도해 주세요.";
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return "마이크 권한 요청에 실패했습니다.";
}

async function openPreferredAudioInputStream({
  audioInputDevices,
  refreshAudioInputDevices,
  selectedAudioInputDeviceId,
}: Readonly<{
  audioInputDevices: readonly AudioInputDevice[];
  refreshAudioInputDevices: () => Promise<readonly AudioInputDevice[]>;
  selectedAudioInputDeviceId: string;
}>): Promise<MediaStream> {
  if (selectedAudioInputDeviceId) {
    return navigator.mediaDevices.getUserMedia({
      audio: createAudioConstraints(selectedAudioInputDeviceId),
    });
  }

  const preferredDeviceId = choosePreferredAudioInputDeviceId(audioInputDevices);

  if (preferredDeviceId) {
    return navigator.mediaDevices.getUserMedia({
      audio: createAudioConstraints(preferredDeviceId),
    });
  }

  const provisionalStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const refreshedDevices = await refreshAudioInputDevices();
  const refreshedPreferredDeviceId = choosePreferredAudioInputDeviceId(refreshedDevices);
  const provisionalDeviceId = readStreamDeviceId(provisionalStream);

  if (!refreshedPreferredDeviceId || refreshedPreferredDeviceId === provisionalDeviceId) {
    return provisionalStream;
  }

  stopMediaStream(provisionalStream);

  return navigator.mediaDevices.getUserMedia({
    audio: createAudioConstraints(refreshedPreferredDeviceId),
  });
}

function createAudioConstraints(deviceId: string): MediaTrackConstraints {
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

function readStreamTrackLabel(localStream: MediaStream): string | null {
  const [track] = localStream.getAudioTracks();

  return track?.label || null;
}

function choosePreferredAudioInputDeviceId(
  devices: readonly AudioInputDevice[],
): string | null {
  const selectableDevices = devices.filter((device) => device.deviceId.length > 0);
  const preferredDevice = selectableDevices.find(
    (device) =>
      matchesAnyPattern(device.label, PREFERRED_MIC_LABEL_PATTERNS) &&
      !matchesAnyPattern(device.label, DEPRIORITIZED_MIC_LABEL_PATTERNS),
  );

  if (preferredDevice) {
    return preferredDevice.deviceId;
  }

  const nonVirtualDevice = selectableDevices.find(
    (device) =>
      device.deviceId !== "default" &&
      !matchesAnyPattern(device.label, DEPRIORITIZED_MIC_LABEL_PATTERNS),
  );

  return nonVirtualDevice?.deviceId ?? null;
}

function hasAudioInputDevice(
  devices: readonly AudioInputDevice[],
  deviceId: string,
): boolean {
  return Boolean(deviceId) && devices.some((device) => device.deviceId === deviceId);
}

function findAudioInputDeviceLabel(
  devices: readonly AudioInputDevice[],
  deviceId: string | null,
): string | null {
  if (!deviceId) {
    return null;
  }

  return devices.find((device) => device.deviceId === deviceId)?.label ?? null;
}

function matchesAnyPattern(value: string, patterns: readonly RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(value));
}

function isSameOpenAiSessionPatch(
  patch: OpenAiSessionPatchInFlight | null,
  conversationId: string,
  attemptId: number,
  openaiSessionId: string,
): boolean {
  return (
    patch?.conversationId === conversationId &&
    patch.attemptId === attemptId &&
    patch.openaiSessionId === openaiSessionId
  );
}

function parseRealtimeSessionResponse(value: unknown): RealtimeSessionResponse {
  if (
    !isRecord(value) ||
    typeof value.conversationId !== "string" ||
    typeof value.clientSecret !== "string"
  ) {
    throw new Error("Realtime session response is invalid.");
  }

  return {
    clientSecret: value.clientSecret,
    conversationId: value.conversationId,
    expiresAt: typeof value.expiresAt === "number" ? value.expiresAt : null,
    model: typeof value.model === "string" ? value.model : "unknown",
  };
}

function parsePatchRealtimeSessionResponse(value: unknown): PatchRealtimeSessionResponse {
  if (!isRecord(value) || typeof value.conversationId !== "string") {
    throw new Error("Realtime session patch response is invalid.");
  }

  return {
    conversationId: value.conversationId,
    finishedAt: typeof value.finishedAt === "string" ? value.finishedAt : null,
    openaiSessionId:
      typeof value.openaiSessionId === "string" ? value.openaiSessionId : null,
    status: typeof value.status === "string" ? value.status : "unknown",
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

async function patchRealtimeSession(
  conversationId: string,
  body: PatchRealtimeSessionBody,
): Promise<PatchRealtimeSessionResponse> {
  const response = await fetch(`/api/realtime/sessions/${encodeURIComponent(conversationId)}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }

  return parsePatchRealtimeSessionResponse(await response.json());
}

async function readApiError(response: Response): Promise<string> {
  let payload: unknown = null;

  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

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

async function readSdpExchangeError(response: Response): Promise<string> {
  const detail = await readResponseErrorDetail(response);
  const message = `OpenAI WebRTC SDP exchange failed with ${response.status}.`;

  return detail ? `${message} ${detail}` : message;
}

async function readResponseErrorDetail(response: Response): Promise<string | null> {
  let text = "";

  try {
    text = await response.text();
  } catch {
    text = "";
  }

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

function readSessionIdFromCreatedEvent(event: unknown): string | null {
  if (getRealtimeEventType(event) !== "session.created" || !isRecord(event)) {
    return null;
  }

  const session = event.session;

  return isRecord(session) && typeof session.id === "string" ? session.id : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
