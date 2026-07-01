export type RealtimeTurnState =
  | "idle"
  | "user_speaking"
  | "assistant_speaking"
  | "response_done"
  | "error";

export type RealtimeEventSummary = Readonly<{
  eventCount: number;
  lastEventType: string | null;
  sessionEventTypes: readonly string[];
  turnState: RealtimeTurnState;
  inputTranscript: string;
  assistantAudioTranscript: string;
  outputText: string;
  responseDoneCount: number;
  lastInputTranscriptionUsage: unknown | null;
  lastUsage: unknown | null;
  lastRateLimits: unknown | null;
  lastResponseOutput: unknown | null;
  errors: readonly string[];
}>;

const MAX_SESSION_EVENTS = 12;
const MAX_ERRORS = 8;

export function createEmptyRealtimeEventSummary(): RealtimeEventSummary {
  return {
    eventCount: 0,
    lastEventType: null,
    sessionEventTypes: [],
    turnState: "idle",
    inputTranscript: "",
    assistantAudioTranscript: "",
    outputText: "",
    responseDoneCount: 0,
    lastInputTranscriptionUsage: null,
    lastUsage: null,
    lastRateLimits: null,
    lastResponseOutput: null,
    errors: [],
  };
}

export function summarizeRealtimeEvent(
  previous: RealtimeEventSummary,
  event: unknown,
): RealtimeEventSummary {
  const eventType = getRealtimeEventType(event);
  const nextBase = {
    ...previous,
    eventCount: previous.eventCount + 1,
    lastEventType: eventType,
    sessionEventTypes: appendLimited(previous.sessionEventTypes, eventType, MAX_SESSION_EVENTS),
  };

  if (!eventType) {
    return nextBase;
  }

  if (eventType === "session.created" || eventType === "session.updated") {
    return nextBase;
  }

  if (eventType === "input_audio_buffer.speech_started") {
    return {
      ...nextBase,
      turnState: "user_speaking",
    };
  }

  if (eventType === "input_audio_buffer.speech_stopped") {
    return {
      ...nextBase,
      turnState: "idle",
    };
  }

  if (eventType === "conversation.item.input_audio_transcription.completed") {
    return {
      ...nextBase,
      inputTranscript: appendText(previous.inputTranscript, readStringField(event, "transcript")),
      lastInputTranscriptionUsage: readField(event, "usage") ?? null,
    };
  }

  if (eventType === "response.output_audio_transcript.delta") {
    return {
      ...nextBase,
      turnState: "assistant_speaking",
      assistantAudioTranscript: appendText(
        previous.assistantAudioTranscript,
        readStringField(event, "delta"),
      ),
    };
  }

  if (eventType === "response.output_audio_transcript.done") {
    const transcript = readStringField(event, "transcript");

    return {
      ...nextBase,
      turnState: "assistant_speaking",
      assistantAudioTranscript: transcript || previous.assistantAudioTranscript,
    };
  }

  if (eventType === "response.output_text.delta") {
    return {
      ...nextBase,
      outputText: appendText(previous.outputText, readStringField(event, "delta")),
    };
  }

  if (eventType === "response.output_text.done") {
    const text = readStringField(event, "text");

    return {
      ...nextBase,
      outputText: text || previous.outputText,
    };
  }

  if (eventType === "response.done") {
    const response = readRecordField(event, "response");

    return {
      ...nextBase,
      turnState: "response_done",
      responseDoneCount: previous.responseDoneCount + 1,
      lastUsage: response?.usage ?? null,
      lastResponseOutput: response?.output ?? null,
    };
  }

  if (eventType === "rate_limits.updated") {
    return {
      ...nextBase,
      lastRateLimits: readField(event, "rate_limits") ?? null,
    };
  }

  if (eventType === "error") {
    return {
      ...nextBase,
      turnState: "error",
      errors: appendLimited(previous.errors, readErrorMessage(event), MAX_ERRORS),
    };
  }

  return nextBase;
}

export function getRealtimeEventType(event: unknown): string | null {
  return readStringField(event, "type") || null;
}

function appendText(current: string, next: string): string {
  if (!next) {
    return current;
  }

  return `${current}${next}`;
}

function appendLimited(
  current: readonly string[],
  next: string | null,
  limit: number,
): readonly string[] {
  if (!next) {
    return current;
  }

  return [...current, next].slice(-limit);
}

function readStringField(value: unknown, field: string): string {
  if (!isRecord(value)) {
    return "";
  }

  const fieldValue = value[field];

  return typeof fieldValue === "string" ? fieldValue : "";
}

function readRecordField(value: unknown, field: string): Record<string, unknown> | null {
  if (!isRecord(value)) {
    return null;
  }

  const fieldValue = value[field];

  return isRecord(fieldValue) ? fieldValue : null;
}

function readField(value: unknown, field: string): unknown | null {
  if (!isRecord(value)) {
    return null;
  }

  return value[field] ?? null;
}

function readErrorMessage(event: unknown): string {
  const error = readRecordField(event, "error");
  const message = error?.message;

  if (typeof message === "string" && message.length > 0) {
    return message;
  }

  return "Unknown Realtime error";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
