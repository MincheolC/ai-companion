export type RealtimeTurnState =
  | "idle"
  | "user_speaking"
  | "assistant_speaking"
  | "response_done"
  | "error";

export type RealtimeTranscriptMessage = Readonly<{
  content: string;
  itemId: string | null;
  responseId: string | null;
  role: "USER" | "ASSISTANT";
  sourceEventType: string;
  status: "STREAMING" | "COMPLETED";
}>;

export type RealtimeEventSummary = Readonly<{
  conversationItemOrder: readonly string[];
  eventCount: number;
  lastEventType: string | null;
  sessionEventTypes: readonly string[];
  turnState: RealtimeTurnState;
  inputTranscript: string;
  assistantAudioTranscript: string;
  outputText: string;
  transcriptMessages: readonly RealtimeTranscriptMessage[];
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
    conversationItemOrder: [],
    eventCount: 0,
    lastEventType: null,
    sessionEventTypes: [],
    turnState: "idle",
    inputTranscript: "",
    assistantAudioTranscript: "",
    outputText: "",
    transcriptMessages: [],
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
    conversationItemOrder: appendConversationItemOrder(
      previous.conversationItemOrder,
      event,
    ),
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
    const transcript = readStringField(event, "transcript");

    return {
      ...nextBase,
      inputTranscript: appendText(previous.inputTranscript, transcript),
      lastInputTranscriptionUsage: readField(event, "usage") ?? null,
      transcriptMessages: appendTranscriptMessage(
        previous.transcriptMessages,
        {
          content: transcript,
          itemId: readStringFieldOrNull(event, "item_id"),
          responseId: readStringFieldOrNull(event, "response_id"),
          role: "USER",
          sourceEventType: eventType,
          status: "COMPLETED",
        },
        nextBase.conversationItemOrder,
      ),
    };
  }

  if (eventType === "response.output_audio_transcript.delta") {
    const delta = readStringField(event, "delta");

    return {
      ...nextBase,
      turnState: "assistant_speaking",
      assistantAudioTranscript: appendText(previous.assistantAudioTranscript, delta),
      transcriptMessages: appendTranscriptDelta(
        previous.transcriptMessages,
        {
          delta,
          itemId: readStringFieldOrNull(event, "item_id"),
          responseId: readStringFieldOrNull(event, "response_id"),
          sourceEventType: eventType,
        },
        nextBase.conversationItemOrder,
      ),
    };
  }

  if (eventType === "response.output_audio_transcript.done") {
    const transcript = readStringField(event, "transcript");

    return {
      ...nextBase,
      turnState: "assistant_speaking",
      assistantAudioTranscript: transcript || previous.assistantAudioTranscript,
      transcriptMessages: appendTranscriptMessage(
        previous.transcriptMessages,
        {
          content: transcript,
          itemId: readStringFieldOrNull(event, "item_id"),
          responseId: readStringFieldOrNull(event, "response_id"),
          role: "ASSISTANT",
          sourceEventType: eventType,
          status: "COMPLETED",
        },
        nextBase.conversationItemOrder,
      ),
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

  return {
    ...nextBase,
    transcriptMessages: orderTranscriptMessages(
      nextBase.transcriptMessages,
      nextBase.conversationItemOrder,
    ),
  };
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

function appendTranscriptDelta(
  current: readonly RealtimeTranscriptMessage[],
  next: Readonly<{
    delta: string;
    itemId: string | null;
    responseId: string | null;
    sourceEventType: string;
  }>,
  conversationItemOrder: readonly string[],
): readonly RealtimeTranscriptMessage[] {
  if (!next.delta) {
    return current;
  }

  return appendTranscriptMessage(
    current,
    {
      content: next.delta,
      itemId: next.itemId,
      responseId: next.responseId,
      role: "ASSISTANT",
      sourceEventType: next.sourceEventType,
      status: "STREAMING",
    },
    conversationItemOrder,
  );
}

function appendTranscriptMessage(
  current: readonly RealtimeTranscriptMessage[],
  next: RealtimeTranscriptMessage,
  conversationItemOrder: readonly string[],
): readonly RealtimeTranscriptMessage[] {
  if (!next.content) {
    return orderTranscriptMessages(current, conversationItemOrder);
  }

  const matchIndex = findTranscriptMessageIndex(current, next);

  if (matchIndex === -1) {
    return orderTranscriptMessages([...current, next], conversationItemOrder);
  }

  return orderTranscriptMessages(
    current.map((message, index) => {
      if (index !== matchIndex) {
        return message;
      }

      return {
        ...message,
        content:
          next.status === "STREAMING" ? appendText(message.content, next.content) : next.content,
        itemId: message.itemId ?? next.itemId,
        responseId: message.responseId ?? next.responseId,
        sourceEventType: next.sourceEventType,
        status: next.status,
      };
    }),
    conversationItemOrder,
  );
}

function findTranscriptMessageIndex(
  current: readonly RealtimeTranscriptMessage[],
  next: RealtimeTranscriptMessage,
): number {
  if (next.itemId) {
    return current.findIndex(
      (message) => message.role === next.role && message.itemId === next.itemId,
    );
  }

  if (next.responseId) {
    return current.findIndex(
      (message) =>
        message.role === next.role &&
        message.responseId === next.responseId &&
        message.itemId === null,
    );
  }

  return current.findLastIndex(
    (message) => message.role === next.role && message.status === "STREAMING",
  );
}

function appendConversationItemOrder(
  current: readonly string[],
  event: unknown,
): readonly string[] {
  const itemId = readConversationItemId(event);

  if (!itemId || current.includes(itemId)) {
    return current;
  }

  const previousItemId = readStringFieldOrNull(event, "previous_item_id");
  const previousItemIndex = previousItemId ? current.indexOf(previousItemId) : -1;

  if (previousItemIndex === -1) {
    return [...current, itemId];
  }

  return [
    ...current.slice(0, previousItemIndex + 1),
    itemId,
    ...current.slice(previousItemIndex + 1),
  ];
}

function orderTranscriptMessages(
  messages: readonly RealtimeTranscriptMessage[],
  conversationItemOrder: readonly string[],
): readonly RealtimeTranscriptMessage[] {
  if (messages.length < 2 || conversationItemOrder.length === 0) {
    return messages;
  }

  const itemOrder = new Map(
    conversationItemOrder.map((itemId, index) => [itemId, index] as const),
  );

  return messages
    .map((message, index) => ({
      index,
      message,
      order: message.itemId ? itemOrder.get(message.itemId) : undefined,
    }))
    .sort((left, right) => {
      if (left.order !== undefined && right.order !== undefined) {
        return left.order - right.order || left.index - right.index;
      }

      if (left.order !== undefined) {
        return -1;
      }

      if (right.order !== undefined) {
        return 1;
      }

      return left.index - right.index;
    })
    .map(({ message }) => message);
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

function readStringFieldOrNull(value: unknown, field: string): string | null {
  return readStringField(value, field) || null;
}

function readConversationItemId(value: unknown): string | null {
  return (
    readStringField(value, "item_id") ||
    readStringField(readRecordField(value, "item"), "id") ||
    null
  );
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
