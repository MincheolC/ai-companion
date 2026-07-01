import { z } from "zod";

export type JsonObject = {
  [key: string]: JsonValue | null;
};

export type JsonArray = (JsonValue | null)[];

export type JsonValue = string | number | boolean | JsonObject | JsonArray;

export type PersistableRealtimeEvent = Readonly<{
  eventId: string;
  itemId: string | null;
  payload: JsonObject;
  receivedAt: Date;
  responseId: string | null;
  type: string;
  usage: JsonValue | null;
}>;

export type DerivedConversationMessage = Readonly<{
  content: string;
  eventId: string;
  itemId: string | null;
  metadata: JsonObject | null;
  responseId: string | null;
  role: "USER" | "ASSISTANT";
  usage: JsonValue | null;
}>;

export type ResponseUsageCandidate = Readonly<{
  responseId: string;
  usage: JsonValue;
}>;

export type InterruptedItemCandidate = Readonly<{
  itemId: string;
}>;

export const realtimeEventPersistenceRequestSchema = z.object({
  events: z
    .array(
      z.object({
        clientEventId: z.string().trim().min(1).max(200),
        event: z.record(z.string(), z.unknown()),
        receivedAt: z
          .string()
          .trim()
          .refine((value) => parseIsoUtcDateTime(value) !== null, {
            message: "receivedAt must be an ISO UTC date-time.",
          }),
      }),
    )
    .min(1)
    .max(100),
});

export type RealtimeEventPersistenceRequest = z.infer<
  typeof realtimeEventPersistenceRequestSchema
>;

const ISO_UTC_DATE_TIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

export function createPersistableRealtimeEvent(
  envelope: RealtimeEventPersistenceRequest["events"][number],
): PersistableRealtimeEvent {
  const payload = toJsonObject(envelope.event);

  return {
    eventId: readStringField(payload, "event_id") || envelope.clientEventId,
    itemId: readItemId(payload),
    payload,
    receivedAt: parseRequiredReceivedAt(envelope.receivedAt),
    responseId: readResponseId(payload),
    type: readStringField(payload, "type") || "unknown",
    usage: readEventUsage(payload),
  };
}

export function deriveConversationMessage(
  event: PersistableRealtimeEvent,
): DerivedConversationMessage | null {
  if (event.type === "conversation.item.input_audio_transcription.completed") {
    const transcript = readStringField(event.payload, "transcript");

    if (!transcript) {
      return null;
    }

    return {
      content: transcript,
      eventId: event.eventId,
      itemId: event.itemId,
      metadata: {
        sourceEventType: event.type,
      },
      responseId: event.responseId,
      role: "USER",
      usage: event.usage,
    };
  }

  if (
    event.type === "response.output_audio_transcript.done" ||
    event.type === "response.output_text.done"
  ) {
    const content =
      event.type === "response.output_text.done"
        ? readStringField(event.payload, "text")
        : readStringField(event.payload, "transcript");

    if (!content) {
      return null;
    }

    return {
      content,
      eventId: event.eventId,
      itemId: event.itemId,
      metadata: {
        sourceEventType: event.type,
      },
      responseId: event.responseId,
      role: "ASSISTANT",
      usage: null,
    };
  }

  if (event.type === "response.done") {
    const response = readRecordField(event.payload, "response");
    const responseId = event.responseId ?? readStringField(response, "id");
    const content = extractResponseOutputTranscript(response);

    if (!content) {
      return null;
    }

    return {
      content,
      eventId: event.eventId,
      itemId: event.itemId ?? readFirstResponseOutputItemId(response),
      metadata: {
        fallbackFromResponseDone: true,
        sourceEventType: event.type,
      },
      responseId,
      role: "ASSISTANT",
      usage: event.usage,
    };
  }

  return null;
}

export function deriveResponseUsageCandidate(
  event: PersistableRealtimeEvent,
): ResponseUsageCandidate | null {
  if (event.type !== "response.done" || !event.responseId || event.usage === null) {
    return null;
  }

  return {
    responseId: event.responseId,
    usage: event.usage,
  };
}

export function deriveInterruptedItemCandidate(
  event: PersistableRealtimeEvent,
): InterruptedItemCandidate | null {
  if (
    event.type !== "conversation.item.truncated" &&
    event.type !== "output_audio_buffer.cleared"
  ) {
    return null;
  }

  return event.itemId ? { itemId: event.itemId } : null;
}

function parseRequiredReceivedAt(value: string): Date {
  const parsed = parseIsoUtcDateTime(value);

  if (!parsed) {
    throw new Error("Realtime event receivedAt is invalid.");
  }

  return parsed;
}

function parseIsoUtcDateTime(value: string): Date | null {
  if (!ISO_UTC_DATE_TIME_PATTERN.test(value)) {
    return null;
  }

  const timestamp = Date.parse(value);

  if (!Number.isFinite(timestamp)) {
    return null;
  }

  return new Date(timestamp);
}

function readEventUsage(payload: JsonObject): JsonValue | null {
  if (payload.type === "response.done") {
    return readJsonField(readRecordField(payload, "response"), "usage");
  }

  return readJsonField(payload, "usage");
}

function readItemId(payload: JsonObject): string | null {
  return (
    readStringField(payload, "item_id") ||
    readStringField(readRecordField(payload, "item"), "id") ||
    null
  );
}

function readResponseId(payload: JsonObject): string | null {
  return (
    readStringField(payload, "response_id") ||
    readStringField(readRecordField(payload, "response"), "id") ||
    null
  );
}

function extractResponseOutputTranscript(response: JsonObject | null): string {
  const output = readArrayField(response, "output");
  const parts: string[] = [];

  output.forEach((item) => {
    const itemRecord = toJsonObjectOrNull(item);
    const contentParts = readArrayField(itemRecord, "content");

    contentParts.forEach((contentPart) => {
      const contentRecord = toJsonObjectOrNull(contentPart);
      const text = readStringField(contentRecord, "text");
      const transcript = readStringField(contentRecord, "transcript");

      if (transcript) {
        parts.push(transcript);
      } else if (text) {
        parts.push(text);
      }
    });
  });

  return parts.join("");
}

function readFirstResponseOutputItemId(response: JsonObject | null): string | null {
  const [firstOutputItem] = readArrayField(response, "output");
  const firstOutputRecord = toJsonObjectOrNull(firstOutputItem);

  return readStringField(firstOutputRecord, "id") || null;
}

function readStringField(value: JsonObject | null, field: string): string {
  if (!value) {
    return "";
  }

  const fieldValue = value[field];

  return typeof fieldValue === "string" ? fieldValue : "";
}

function readRecordField(value: JsonObject | null, field: string): JsonObject | null {
  if (!value) {
    return null;
  }

  return toJsonObjectOrNull(value[field]);
}

function readArrayField(value: JsonObject | null, field: string): JsonArray {
  if (!value) {
    return [];
  }

  const fieldValue = value[field];

  return Array.isArray(fieldValue) ? fieldValue : [];
}

function readJsonField(value: JsonObject | null, field: string): JsonValue | null {
  if (!value) {
    return null;
  }

  return value[field] ?? null;
}

function toJsonObject(value: Record<string, unknown>): JsonObject {
  const jsonObject = toJsonObjectOrNull(value);

  if (!jsonObject) {
    throw new Error("Realtime event payload must be a JSON object.");
  }

  return jsonObject;
}

function toJsonObjectOrNull(value: unknown): JsonObject | null {
  if (!isPlainObject(value)) {
    return null;
  }

  const jsonObject: JsonObject = {};

  Object.entries(value).forEach(([key, fieldValue]) => {
    const jsonValue = toJsonValue(fieldValue);

    if (jsonValue !== undefined) {
      jsonObject[key] = jsonValue;
    }
  });

  return jsonObject;
}

function toJsonValue(value: unknown): JsonValue | null | undefined {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }

  if (Array.isArray(value)) {
    return value
      .map((item) => toJsonValue(item))
      .filter((item): item is JsonValue | null => item !== undefined);
  }

  if (isPlainObject(value)) {
    return toJsonObjectOrNull(value) ?? undefined;
  }

  return undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
