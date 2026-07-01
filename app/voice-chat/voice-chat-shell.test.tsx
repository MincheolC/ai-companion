import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { VoiceChatShell } from "./voice-chat-shell";

type RealtimeFetchOptions = Readonly<{
  audioInputDevices?: readonly FakeAudioInputDevice[];
  conversationIds?: readonly string[];
  eventPersistenceResponse?: Promise<Response>;
  eventPersistenceResponseStatus?: number;
  failOpenAiSessionPatchOnce?: boolean;
  finishResponse?: Promise<Response>;
  finishResponseStatusByConversationId?: Readonly<Record<string, number>>;
  openAiSessionPatchResponse?: Promise<Response>;
  sdpResponseStatus?: number;
  sessionResponse?: Promise<Response>;
  sessionResponseStatus?: number;
}>;

type RealtimeTestEnvironment = Readonly<{
  fetchMock: ReturnType<typeof createRealtimeFetchMock>;
  getUserMedia: ReturnType<typeof createGetUserMediaMock>;
  track: MediaStreamTrack;
}>;

type DataChannelListener = (event: Event) => void;
type Deferred<T> = Readonly<{
  promise: Promise<T>;
  reject: (reason?: unknown) => void;
  resolve: (value: T) => void;
}>;
type FetchMockCall = readonly [RequestInfo | URL, RequestInit?];
type FakeAudioInputDevice = Readonly<{
  deviceId: string;
  label: string;
}>;

let latestDataChannel: FakeRTCDataChannel | null = null;
let latestPeerConnection: FakeRTCPeerConnection | null = null;

describe("VoiceChatShell", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    latestDataChannel = null;
    latestPeerConnection = null;
  });

  it("renders the idle voice chat state", () => {
    render(<VoiceChatShell />);

    expect(screen.getByRole("heading", { name: "대기 중" })).toBeInTheDocument();
    expect(screen.getByLabelText("마이크")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "음소거" })).not.toBeInTheDocument();
    expect(screen.getByText("아직 대화가 없습니다.")).toBeInTheDocument();
  });

  it("does not request microphone permission before the user starts a session", async () => {
    const { fetchMock, getUserMedia } = setupRealtimeTestEnvironment();

    render(<VoiceChatShell />);

    await waitFor(() => {
      expect(screen.getByLabelText("마이크")).toBeInTheDocument();
    });

    expect(getUserMedia).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "대기 중" })).toBeInTheDocument();
  });

  it("starts a Realtime WebRTC session", async () => {
    const { fetchMock, getUserMedia } = setupRealtimeTestEnvironment();

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
      expect(latestPeerConnection?.remoteDescription?.sdp).toBe("answer-sdp");
    });

    latestDataChannel?.emitOpen();

    expect(await screen.findByRole("heading", { name: "듣는 중" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/realtime/sessions", {
      method: "POST",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.openai.com/v1/realtime/calls",
      expect.objectContaining({
        body: "offer-sdp",
        headers: expect.objectContaining({
          Authorization: "Bearer ek_test_secret",
          "Content-Type": "application/sdp",
        }),
        method: "POST",
      }),
    );
  });

  it("shows live microphone input level after opening the selected stream", async () => {
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    setupRealtimeTestEnvironment();

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    expect(await screen.findByText("100%")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "마이크 입력 레벨" })).toHaveAttribute(
      "aria-valuenow",
      "100",
    );
  });

  it("prefers a built-in microphone over virtual audio devices", async () => {
    const { getUserMedia } = setupRealtimeTestEnvironment({
      audioInputDevices: [
        {
          deviceId: "teams",
          label: "Microsoft Teams Audio Device",
        },
        {
          deviceId: "macbook",
          label: "MacBook Pro Microphone",
        },
      ],
    });

    render(<VoiceChatShell />);

    await waitFor(() => {
      expect(screen.getByLabelText("마이크")).toHaveValue("macbook");
    });

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledWith({
        audio: {
          deviceId: {
            exact: "macbook",
          },
        },
      });
    });
  });

  it("uses the microphone selected by the user", async () => {
    const { getUserMedia } = setupRealtimeTestEnvironment({
      audioInputDevices: [
        {
          deviceId: "macbook",
          label: "MacBook Pro Microphone",
        },
        {
          deviceId: "usb",
          label: "USB Microphone",
        },
      ],
    });

    render(<VoiceChatShell />);

    await waitFor(() => {
      expect(screen.getByLabelText("마이크")).toHaveValue("macbook");
    });

    fireEvent.change(screen.getByLabelText("마이크"), {
      target: {
        value: "usb",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledWith({
        audio: {
          deviceId: {
            exact: "usb",
          },
        },
      });
    });
  });

  it("patches OpenAI session id and updates live transcript from data channel events", async () => {
    const { fetchMock } = setupRealtimeTestEnvironment();

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(latestDataChannel).not.toBeNull();
    });

    latestDataChannel?.emitOpen();
    latestDataChannel?.emitMessage({
      type: "session.created",
      session: {
        id: "sess_123",
      },
    });
    latestDataChannel?.emitMessage({
      type: "conversation.item.input_audio_transcription.completed",
      transcript: "안녕",
      usage: {
        input_tokens: 3,
      },
    });
    latestDataChannel?.emitMessage({
      type: "response.output_audio_transcript.delta",
      delta: "반가워요",
    });

    expect(await screen.findByText("안녕")).toBeInTheDocument();
    expect(await screen.findByText("반가워요")).toBeInTheDocument();
    await waitFor(() => {
      expect(
        hasPatchBody(fetchMock, "conversation_123", {
          openaiSessionId: "sess_123",
        }),
      ).toBe(true);
    });
  });

  it("renders live transcript messages in conversation item order", async () => {
    setupRealtimeTestEnvironment();

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(latestDataChannel).not.toBeNull();
    });

    latestDataChannel?.emitOpen();
    latestDataChannel?.emitMessage({
      item: {
        id: "item_user_1",
      },
      type: "conversation.item.added",
    });
    latestDataChannel?.emitMessage({
      item: {
        id: "item_assistant_1",
      },
      response_id: "resp_1",
      type: "response.output_item.added",
    });
    latestDataChannel?.emitMessage({
      delta: "AI가 먼저 도착",
      item_id: "item_assistant_1",
      response_id: "resp_1",
      type: "response.output_audio_transcript.delta",
    });
    latestDataChannel?.emitMessage({
      item_id: "item_user_1",
      transcript: "사용자가 늦게 도착",
      type: "conversation.item.input_audio_transcription.completed",
    });

    const userTranscript = await screen.findByText("사용자가 늦게 도착");
    const assistantTranscript = screen.getByText("AI가 먼저 도착");

    expect(
      userTranscript.compareDocumentPosition(assistantTranscript) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("persists data channel events in a batch", async () => {
    const { fetchMock } = setupRealtimeTestEnvironment();

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(latestDataChannel).not.toBeNull();
    });
    latestDataChannel?.emitOpen();
    await screen.findByRole("heading", { name: "듣는 중" });

    emitPersistenceThresholdEvents();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/conversations/conversation_123/realtime-events",
        expect.objectContaining({
          method: "POST",
        }),
      );
    });

    const persistenceCall = findRealtimeEventPersistenceCall(fetchMock, "conversation_123");
    const body = readJsonRequestBody(persistenceCall?.[1]?.body);
    const events = readEventsFromPersistenceBody(body);

    expect(events.slice(0, 2)).toMatchObject([
      {
        event: {
          event_id: "event_user_1",
          transcript: "안녕",
        },
      },
      {
        event: {
          event_id: "event_assistant_1",
          transcript: "반가워요.",
        },
      },
    ]);
    expect(events).toHaveLength(10);
  });

  it("chunks queued persistence events to the server payload limit", async () => {
    const firstPersistenceResponse = createDeferred<Response>();
    const { fetchMock } = setupRealtimeTestEnvironment({
      eventPersistenceResponse: firstPersistenceResponse.promise,
    });

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(latestDataChannel).not.toBeNull();
    });
    latestDataChannel?.emitOpen();
    await screen.findByRole("heading", { name: "듣는 중" });

    emitNumberedPersistenceEvents(10, 0);

    await waitFor(() => {
      expect(findRealtimeEventPersistenceCalls(fetchMock, "conversation_123")).toHaveLength(1);
    });

    emitNumberedPersistenceEvents(205, 10);
    firstPersistenceResponse.resolve(createPersistenceResponse("conversation_123"));

    await waitFor(() => {
      expect(
        findRealtimeEventPersistenceCalls(fetchMock, "conversation_123").length,
      ).toBeGreaterThanOrEqual(4);
    });

    const [, ...queuedCalls] = findRealtimeEventPersistenceCalls(
      fetchMock,
      "conversation_123",
    );
    const queuedBatchSizes = queuedCalls
      .map(([, init]) => readJsonRequestBody(init?.body))
      .map(readEventsFromPersistenceBody)
      .map((events) => events.length)
      .slice(0, 3);

    expect(queuedBatchSizes).toEqual([100, 100, 5]);
  });

  it("ends the session and marks the conversation as finished", async () => {
    const { fetchMock, track } = setupRealtimeTestEnvironment();

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(latestDataChannel).not.toBeNull();
    });
    latestDataChannel?.emitOpen();
    await screen.findByRole("heading", { name: "듣는 중" });

    fireEvent.click(screen.getByRole("button", { name: "종료" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/realtime/sessions/conversation_123",
        expect.objectContaining({
          body: JSON.stringify({ status: "FINISHED" }),
          method: "PATCH",
        }),
      );
    });
    expect(track.stop).toHaveBeenCalled();
    expect(latestPeerConnection?.closed).toBe(true);
    expect(await screen.findByRole("heading", { name: "종료됨" })).toBeInTheDocument();
  });

  it("flushes pending events before marking the conversation as finished", async () => {
    const { fetchMock } = setupRealtimeTestEnvironment();

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(latestDataChannel).not.toBeNull();
    });
    latestDataChannel?.emitOpen();
    await screen.findByRole("heading", { name: "듣는 중" });

    latestDataChannel?.emitMessage({
      event_id: "event_user_1",
      item_id: "item_user_1",
      transcript: "안녕",
      type: "conversation.item.input_audio_transcription.completed",
    });

    fireEvent.click(screen.getByRole("button", { name: "종료" }));

    await screen.findByRole("heading", { name: "종료됨" });

    const persistenceCallIndex = findRealtimeEventPersistenceCallIndex(
      fetchMock,
      "conversation_123",
    );
    const finishCallIndex = findFinishPatchCallIndex(fetchMock, "conversation_123");

    expect(persistenceCallIndex).toBeGreaterThan(-1);
    expect(finishCallIndex).toBeGreaterThan(-1);
    expect(persistenceCallIndex).toBeLessThan(finishCallIndex);
  });

  it("cleans up microphone tracks when session setup fails", async () => {
    const { track } = setupRealtimeTestEnvironment({ sessionResponseStatus: 500 });

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    expect(await screen.findByText("Realtime session failed.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "오류" })).toBeInTheDocument();
    expect(track.stop).toHaveBeenCalled();
  });

  it("cleans up data channel errors and allows restart", async () => {
    const { getUserMedia, track } = setupRealtimeTestEnvironment();

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(latestDataChannel).not.toBeNull();
    });
    latestDataChannel?.emitOpen();
    await screen.findByRole("heading", { name: "듣는 중" });

    const failedPeerConnection = latestPeerConnection;
    latestDataChannel?.emitError();

    expect(await screen.findByText("Realtime data channel error.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "오류" })).toBeInTheDocument();
    expect(track.stop).toHaveBeenCalled();
    expect(failedPeerConnection?.closed).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledTimes(2);
    });
  });

  it("shows error state immediately while failure finish patch is pending", async () => {
    const finishResponse = createDeferred<Response>();
    const { track } = setupRealtimeTestEnvironment({
      finishResponse: finishResponse.promise,
    });

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(latestDataChannel).not.toBeNull();
    });
    latestDataChannel?.emitOpen();
    await screen.findByRole("heading", { name: "듣는 중" });

    latestDataChannel?.emitError();

    expect(await screen.findByText("Realtime data channel error.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "오류" })).toBeInTheDocument();
    expect(track.stop).toHaveBeenCalled();

    finishResponse.resolve(createPatchResponse("conversation_123", null, "FINISHED"));
  });

  it("shows persistence warnings without disconnecting the active session", async () => {
    const { track } = setupRealtimeTestEnvironment({
      eventPersistenceResponseStatus: 503,
    });

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(latestDataChannel).not.toBeNull();
    });
    latestDataChannel?.emitOpen();
    await screen.findByRole("heading", { name: "듣는 중" });

    emitPersistenceThresholdEvents();

    expect(await screen.findByText("저장 경고")).toBeInTheDocument();
    expect(screen.getByText("Realtime event persistence failed.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "듣는 중" })).toBeInTheDocument();
    expect(track.stop).not.toHaveBeenCalled();
  });

  it("marks a created conversation as finished when SDP setup fails", async () => {
    const { fetchMock, track } = setupRealtimeTestEnvironment({
      sdpResponseStatus: 500,
    });

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    expect(
      await screen.findByText(/OpenAI WebRTC SDP exchange failed with 500/),
    ).toBeInTheDocument();
    expect(track.stop).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/realtime/sessions/conversation_123",
      expect.objectContaining({
        body: JSON.stringify({ status: "FINISHED" }),
        method: "PATCH",
      }),
    );
  });

  it("shows error state immediately while setup failure finish patch is pending", async () => {
    const finishResponse = createDeferred<Response>();
    const { track } = setupRealtimeTestEnvironment({
      finishResponse: finishResponse.promise,
      sdpResponseStatus: 500,
    });

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    expect(
      await screen.findByText(/OpenAI WebRTC SDP exchange failed with 500/),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "오류" })).toBeInTheDocument();
    expect(track.stop).toHaveBeenCalled();

    finishResponse.resolve(createPatchResponse("conversation_123", null, "FINISHED"));
  });

  it("marks a late session response as finished after the user cancels setup", async () => {
    const sessionResponse = createDeferred<Response>();
    const { fetchMock, track } = setupRealtimeTestEnvironment({
      sessionResponse: sessionResponse.promise,
    });

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await screen.findByRole("heading", { name: "대화 준비 중" });
    fireEvent.click(screen.getByRole("button", { name: "종료" }));

    expect(await screen.findByRole("heading", { name: "종료됨" })).toBeInTheDocument();
    expect(track.stop).toHaveBeenCalled();

    sessionResponse.resolve(createSessionResponse());

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/realtime/sessions/conversation_123",
        expect.objectContaining({
          body: JSON.stringify({ status: "FINISHED" }),
          method: "PATCH",
        }),
      );
    });
  });

  it("retries OpenAI session id patch after a temporary failure", async () => {
    const { fetchMock } = setupRealtimeTestEnvironment({
      failOpenAiSessionPatchOnce: true,
    });

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(latestDataChannel).not.toBeNull();
    });
    latestDataChannel?.emitOpen();
    await screen.findByRole("heading", { name: "듣는 중" });

    latestDataChannel?.emitMessage({
      type: "session.created",
      session: {
        id: "sess_123",
      },
    });

    expect(await screen.findByText("temporary patch failure")).toBeInTheDocument();

    latestDataChannel?.emitMessage({
      type: "session.created",
      session: {
        id: "sess_123",
      },
    });

    await waitFor(() => {
      expect(countOpenAiSessionPatchCalls(fetchMock)).toBe(2);
    });
  });

  it("ignores stale OpenAI session id patch responses after restart", async () => {
    const openAiSessionPatchResponse = createDeferred<Response>();
    const { fetchMock } = setupRealtimeTestEnvironment({
      conversationIds: ["conversation_old", "conversation_new"],
      openAiSessionPatchResponse: openAiSessionPatchResponse.promise,
    });

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(latestDataChannel).not.toBeNull();
    });
    const oldDataChannel = latestDataChannel;
    oldDataChannel?.emitOpen();
    await screen.findByRole("heading", { name: "듣는 중" });

    oldDataChannel?.emitMessage({
      type: "session.created",
      session: {
        id: "sess_old",
      },
    });
    await waitFor(() => {
      expect(
        hasPatchBody(fetchMock, "conversation_old", {
          openaiSessionId: "sess_old",
        }),
      ).toBe(true);
    });

    fireEvent.click(screen.getByRole("button", { name: "종료" }));
    await screen.findByRole("heading", { name: "종료됨" });

    fireEvent.click(screen.getByRole("button", { name: "시작" }));
    await waitFor(() => {
      expect(latestDataChannel).not.toBe(oldDataChannel);
    });
    latestDataChannel?.emitOpen();
    await screen.findByRole("heading", { name: "듣는 중" });

    openAiSessionPatchResponse.resolve(
      createPatchResponse("conversation_old", "sess_old", "ACTIVE"),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(screen.queryByText("sess_old")).not.toBeInTheDocument();

    latestDataChannel?.emitMessage({
      type: "session.created",
      session: {
        id: "sess_new",
      },
    });

    await waitFor(() => {
      expect(
        hasPatchBody(fetchMock, "conversation_new", {
          openaiSessionId: "sess_new",
        }),
      ).toBe(true);
    });
  });

  it("does not show stale finish errors for late canceled session responses", async () => {
    const sessionResponse = createDeferred<Response>();
    const { fetchMock } = setupRealtimeTestEnvironment({
      finishResponseStatusByConversationId: {
        conversation_123: 503,
      },
      sessionResponse: sessionResponse.promise,
    });

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));
    await screen.findByRole("heading", { name: "대화 준비 중" });

    fireEvent.click(screen.getByRole("button", { name: "종료" }));
    await screen.findByRole("heading", { name: "종료됨" });

    sessionResponse.resolve(createSessionResponse());

    await waitFor(() => {
      expect(
        hasPatchBody(fetchMock, "conversation_123", {
          status: "FINISHED",
        }),
      ).toBe(true);
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(screen.getByRole("heading", { name: "종료됨" })).toBeInTheDocument();
    expect(screen.queryByText(/finish failed/)).not.toBeInTheDocument();
  });

  it("ignores stale peer and data channel events after restart", async () => {
    const { fetchMock } = setupRealtimeTestEnvironment({
      conversationIds: ["conversation_old", "conversation_new"],
    });

    render(<VoiceChatShell />);

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(latestDataChannel).not.toBeNull();
    });

    const oldDataChannel = latestDataChannel;
    const oldPeerConnection = latestPeerConnection;
    oldDataChannel?.emitOpen();
    await screen.findByRole("heading", { name: "듣는 중" });

    fireEvent.click(screen.getByRole("button", { name: "종료" }));
    await screen.findByRole("heading", { name: "종료됨" });

    fireEvent.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => {
      expect(latestDataChannel).not.toBe(oldDataChannel);
    });
    latestDataChannel?.emitOpen();
    await screen.findByRole("heading", { name: "듣는 중" });

    oldDataChannel?.emitOpen();
    oldDataChannel?.emitError();
    oldDataChannel?.emitMessage({
      type: "session.created",
      session: {
        id: "sess_old_late",
      },
    });
    oldPeerConnection?.emitFailed();

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "듣는 중" })).toBeInTheDocument();
    });
    expect(screen.queryByText("Realtime data channel error.")).not.toBeInTheDocument();
    expect(latestPeerConnection?.closed).toBe(false);
    expect(hasPatchBody(fetchMock, "conversation_new", { status: "FINISHED" })).toBe(false);
    expect(
      hasPatchBody(fetchMock, "conversation_new", {
        openaiSessionId: "sess_old_late",
      }),
    ).toBe(false);
    expect(findRealtimeEventPersistenceCallIndex(fetchMock, "conversation_new")).toBe(-1);
  });
});

function emitPersistenceThresholdEvents(): void {
  latestDataChannel?.emitMessage({
    event_id: "event_user_1",
    item_id: "item_user_1",
    transcript: "안녕",
    type: "conversation.item.input_audio_transcription.completed",
  });
  latestDataChannel?.emitMessage({
    event_id: "event_assistant_1",
    item_id: "item_assistant_1",
    response_id: "resp_1",
    transcript: "반가워요.",
    type: "response.output_audio_transcript.done",
  });

  for (let index = 2; index < 10; index += 1) {
    latestDataChannel?.emitMessage({
      event_id: `event_session_${index}`,
      type: "session.updated",
    });
  }
}

function emitNumberedPersistenceEvents(count: number, offset: number): void {
  for (let index = 0; index < count; index += 1) {
    latestDataChannel?.emitMessage({
      event_id: `event_batch_${offset + index}`,
      type: "session.updated",
    });
  }
}

class FakeRTCDataChannel {
  readyState: RTCDataChannelState = "connecting";
  readonly sentMessages: string[] = [];
  private readonly listeners: Record<string, DataChannelListener[]> = {};

  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
  ): void {
    if (typeof listener !== "function") {
      return;
    }

    this.listeners[type] = [...(this.listeners[type] ?? []), listener as DataChannelListener];
  }

  close(): void {
    this.readyState = "closed";
  }

  send(message: string): void {
    this.sentMessages.push(message);
  }

  emitOpen(): void {
    this.readyState = "open";
    this.emit("open", new Event("open"));
  }

  emitMessage(payload: unknown): void {
    this.emit("message", new MessageEvent("message", { data: JSON.stringify(payload) }));
  }

  emitError(): void {
    this.emit("error", new Event("error"));
  }

  private emit(type: string, event: Event): void {
    (this.listeners[type] ?? []).forEach((listener) => listener(event));
  }
}

class FakeRTCPeerConnection {
  closed = false;
  connectionState: RTCPeerConnectionState = "new";
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  onconnectionstatechange: RTCPeerConnection["onconnectionstatechange"] = null;
  ontrack: RTCPeerConnection["ontrack"] = null;
  readonly addedTracks: MediaStreamTrack[] = [];

  createDataChannel(): RTCDataChannel {
    latestDataChannel = new FakeRTCDataChannel();

    return latestDataChannel as unknown as RTCDataChannel;
  }

  addTrack(track: MediaStreamTrack): RTCRtpSender {
    this.addedTracks.push(track);

    return {} as unknown as RTCRtpSender;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return {
      type: "offer",
      sdp: "offer-sdp",
    };
  }

  async setLocalDescription(description: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = description;
  }

  async setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = description;
  }

  close(): void {
    this.closed = true;
    this.connectionState = "closed";
  }

  emitFailed(): void {
    this.connectionState = "failed";
    this.onconnectionstatechange?.(new Event("connectionstatechange"));
  }
}

function setupRealtimeTestEnvironment(
  options: RealtimeFetchOptions = {},
): RealtimeTestEnvironment {
  const track = createFakeAudioTrack();
  const stream = createFakeMediaStream(track);
  const getUserMedia = createGetUserMediaMock(
    stream,
    options.audioInputDevices ?? [],
  );
  const enumerateDevices = vi.fn<MediaDevices["enumerateDevices"]>(async () =>
    (options.audioInputDevices ?? []).map(createFakeMediaDeviceInfo),
  );
  const fetchMock = createRealtimeFetchMock(options);

  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      addEventListener: vi.fn(),
      enumerateDevices,
      getUserMedia,
      removeEventListener: vi.fn(),
    },
  });
  vi.stubGlobal("RTCPeerConnection", FakeRTCPeerConnectionConstructor);
  vi.stubGlobal("fetch", fetchMock);

  return {
    fetchMock,
    getUserMedia,
    track,
  };
}

function FakeRTCPeerConnectionConstructor(): RTCPeerConnection {
  const peerConnection = new FakeRTCPeerConnection();
  latestPeerConnection = peerConnection;

  return peerConnection as unknown as RTCPeerConnection;
}

function createFakeAudioTrack(deviceId = "", label = "Fake microphone"): MediaStreamTrack {
  return {
    addEventListener: vi.fn(),
    enabled: true,
    getSettings: () => (deviceId ? { deviceId } : {}),
    label,
    muted: false,
    removeEventListener: vi.fn(),
    readyState: "live",
    stop: vi.fn(),
  } as unknown as MediaStreamTrack;
}

class FakeAudioContext {
  createMediaStreamSource(): MediaStreamAudioSourceNode {
    return {
      connect: vi.fn(),
    } as unknown as MediaStreamAudioSourceNode;
  }

  createAnalyser(): AnalyserNode {
    return {
      fftSize: 512,
      getByteTimeDomainData: (samples: Uint8Array): void => {
        samples.fill(160);
      },
    } as unknown as AnalyserNode;
  }

  async close(): Promise<void> {
    return;
  }
}

function createFakeMediaStream(track: MediaStreamTrack): MediaStream {
  return {
    getAudioTracks: () => [track],
    getTracks: () => [track],
  } as unknown as MediaStream;
}

function createGetUserMediaMock(
  defaultStream: MediaStream,
  audioInputDevices: readonly FakeAudioInputDevice[],
) {
  return vi.fn<MediaDevices["getUserMedia"]>(async (constraints) => {
    const requestedDeviceId = readRequestedAudioInputDeviceId(constraints);

    if (!requestedDeviceId) {
      return defaultStream;
    }

    const device = audioInputDevices.find(
      (audioInputDevice) => audioInputDevice.deviceId === requestedDeviceId,
    );

    return createFakeMediaStream(
      createFakeAudioTrack(requestedDeviceId, device?.label ?? "Fake microphone"),
    );
  });
}

function createFakeMediaDeviceInfo(device: FakeAudioInputDevice): MediaDeviceInfo {
  return {
    deviceId: device.deviceId,
    groupId: `group-${device.deviceId}`,
    kind: "audioinput",
    label: device.label,
    toJSON: () => device,
  } as MediaDeviceInfo;
}

function readRequestedAudioInputDeviceId(
  constraints: MediaStreamConstraints | undefined,
): string | null {
  const audio = constraints?.audio;

  if (!isRecord(audio)) {
    return null;
  }

  const deviceId = audio.deviceId;

  if (!isRecord(deviceId) || typeof deviceId.exact !== "string") {
    return null;
  }

  return deviceId.exact;
}

function createRealtimeFetchMock(options: RealtimeFetchOptions = {}) {
  let eventPersistenceResponseUsed = false;
  let failedOpenAiSessionPatchCount = 0;
  let openAiSessionPatchResponseUsed = false;
  let sessionCreateCount = 0;
  const sdpResponseStatus = options.sdpResponseStatus ?? 200;
  const sessionResponseStatus = options.sessionResponseStatus ?? 200;

  return vi.fn<typeof fetch>(async (input, init) => {
    const url = readFetchUrl(input);

    if (url === "/api/realtime/sessions") {
      if (options.sessionResponse) {
        return options.sessionResponse;
      }

      if (sessionResponseStatus !== 200) {
        return Response.json(
          { error: "Realtime session failed." },
          { status: sessionResponseStatus },
        );
      }

      const conversationId =
        options.conversationIds?.[sessionCreateCount] ?? "conversation_123";
      sessionCreateCount += 1;

      return createSessionResponse(conversationId);
    }

    if (url === "https://api.openai.com/v1/realtime/calls") {
      if (sdpResponseStatus !== 200) {
        return Response.json(
          {
            error: {
              message: "bad sdp",
            },
          },
          { status: sdpResponseStatus },
        );
      }

      return new Response("answer-sdp", { status: 200 });
    }

    if (url.startsWith("/api/conversations/") && url.endsWith("/realtime-events")) {
      if (options.eventPersistenceResponse && !eventPersistenceResponseUsed) {
        eventPersistenceResponseUsed = true;
        return options.eventPersistenceResponse;
      }

      const status = options.eventPersistenceResponseStatus ?? 200;

      if (status !== 200) {
        return Response.json(
          { error: "Realtime event persistence failed." },
          { status },
        );
      }

      return createPersistenceResponse(readConversationIdFromPersistenceUrl(url));
    }

    if (url.startsWith("/api/realtime/sessions/")) {
      const body = readJsonRequestBody(init?.body);
      const conversationId = readConversationIdFromSessionUrl(url);

      if (
        options.openAiSessionPatchResponse &&
        !openAiSessionPatchResponseUsed &&
        isRecord(body) &&
        typeof body.openaiSessionId === "string"
      ) {
        openAiSessionPatchResponseUsed = true;
        return options.openAiSessionPatchResponse;
      }

      if (
        options.failOpenAiSessionPatchOnce &&
        isRecord(body) &&
        body.openaiSessionId === "sess_123" &&
        failedOpenAiSessionPatchCount === 0
      ) {
        failedOpenAiSessionPatchCount += 1;
        return Response.json({ error: "temporary patch failure" }, { status: 503 });
      }

      const finishResponseStatus =
        isRecord(body) && body.status === "FINISHED"
          ? options.finishResponseStatusByConversationId?.[conversationId]
          : undefined;

      if (isRecord(body) && body.status === "FINISHED" && options.finishResponse) {
        return options.finishResponse;
      }

      if (finishResponseStatus && finishResponseStatus !== 200) {
        return Response.json({ error: "finish failed" }, { status: finishResponseStatus });
      }

      return createPatchResponse(conversationId, readOpenAiSessionIdFromBody(body), "FINISHED");
    }

    return Response.json({ error: `Unexpected request: ${url}` }, { status: 500 });
  });
}

function createSessionResponse(conversationId = "conversation_123"): Response {
  return Response.json({
    clientSecret: "ek_test_secret",
    conversationId,
    expiresAt: 1_782_896_828,
    model: "gpt-realtime-2",
  });
}

function createPatchResponse(
  conversationId: string,
  openaiSessionId: string | null,
  status: string,
): Response {
  return Response.json({
    conversationId,
    finishedAt: null,
    openaiSessionId,
    status,
  });
}

function createPersistenceResponse(conversationId: string): Response {
  return Response.json({
    conversationId,
    storedEventCount: 1,
    storedMessageCount: 1,
  });
}

function createDeferred<T>(): Deferred<T> {
  let resolveValue: ((value: T) => void) | null = null;
  let rejectValue: ((reason?: unknown) => void) | null = null;
  const promise = new Promise<T>((resolve, reject) => {
    resolveValue = resolve;
    rejectValue = reject;
  });

  if (!resolveValue || !rejectValue) {
    throw new Error("Deferred promise initialization failed.");
  }

  return {
    promise,
    reject: rejectValue,
    resolve: resolveValue,
  };
}

function countOpenAiSessionPatchCalls(fetchMock: ReturnType<typeof createRealtimeFetchMock>): number {
  return fetchMock.mock.calls.filter(([input, init]) => {
    const body = readJsonRequestBody(init?.body);

    return (
      readFetchUrl(input) === "/api/realtime/sessions/conversation_123" &&
      isRecord(body) &&
      body.openaiSessionId === "sess_123"
    );
  }).length;
}

function hasPatchBody(
  fetchMock: ReturnType<typeof createRealtimeFetchMock>,
  conversationId: string,
  expectedBody: Readonly<Record<string, unknown>>,
): boolean {
  return fetchMock.mock.calls.some(([input, init]) => {
    const body = readJsonRequestBody(init?.body);

    return (
      readFetchUrl(input) === `/api/realtime/sessions/${conversationId}` &&
      isRecord(body) &&
      Object.entries(expectedBody).every(([key, value]) => body[key] === value)
    );
  });
}

function findRealtimeEventPersistenceCall(
  fetchMock: ReturnType<typeof createRealtimeFetchMock>,
  conversationId: string,
): FetchMockCall | undefined {
  return fetchMock.mock.calls.find(
    ([input]) =>
      readFetchUrl(input) ===
      `/api/conversations/${conversationId}/realtime-events`,
  );
}

function findRealtimeEventPersistenceCalls(
  fetchMock: ReturnType<typeof createRealtimeFetchMock>,
  conversationId: string,
): readonly FetchMockCall[] {
  return fetchMock.mock.calls.filter(
    ([input]) =>
      readFetchUrl(input) ===
      `/api/conversations/${conversationId}/realtime-events`,
  );
}

function findRealtimeEventPersistenceCallIndex(
  fetchMock: ReturnType<typeof createRealtimeFetchMock>,
  conversationId: string,
): number {
  return fetchMock.mock.calls.findIndex(
    ([input]) =>
      readFetchUrl(input) ===
      `/api/conversations/${conversationId}/realtime-events`,
  );
}

function findFinishPatchCallIndex(
  fetchMock: ReturnType<typeof createRealtimeFetchMock>,
  conversationId: string,
): number {
  return fetchMock.mock.calls.findIndex(([input, init]) => {
    const body = readJsonRequestBody(init?.body);

    return (
      readFetchUrl(input) === `/api/realtime/sessions/${conversationId}` &&
      isRecord(body) &&
      body.status === "FINISHED"
    );
  });
}

function readJsonRequestBody(body: BodyInit | null | undefined): unknown {
  if (typeof body !== "string") {
    return null;
  }

  try {
    return JSON.parse(body) as unknown;
  } catch {
    return null;
  }
}

function readEventsFromPersistenceBody(body: unknown): readonly unknown[] {
  if (!isRecord(body) || !Array.isArray(body.events)) {
    return [];
  }

  return body.events;
}

function readFetchUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") {
    return input;
  }

  if (input instanceof URL) {
    return input.toString();
  }

  return input.url;
}

function readConversationIdFromSessionUrl(url: string): string {
  return url.slice("/api/realtime/sessions/".length);
}

function readConversationIdFromPersistenceUrl(url: string): string {
  return url
    .slice("/api/conversations/".length)
    .replace("/realtime-events", "");
}

function readOpenAiSessionIdFromBody(body: unknown): string | null {
  return isRecord(body) && typeof body.openaiSessionId === "string"
    ? body.openaiSessionId
    : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
