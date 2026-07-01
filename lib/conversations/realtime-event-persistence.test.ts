import { describe, expect, it } from "vitest";

import {
  createPersistableRealtimeEvent,
  deriveConversationMessage,
  deriveInterruptedItemCandidate,
  deriveResponseUsageCandidate,
  realtimeEventPersistenceRequestSchema,
} from "./realtime-event-persistence";

describe("realtime event persistence helpers", () => {
  it("uses provider event_id when present and extracts input transcription message usage", () => {
    const request = realtimeEventPersistenceRequestSchema.parse({
      events: [
        {
          clientEventId: "client_ignored",
          event: {
            event_id: "event_user_1",
            item_id: "item_user_1",
            transcript: "안녕",
            type: "conversation.item.input_audio_transcription.completed",
            usage: {
              total_tokens: 12,
            },
          },
          receivedAt: "2026-07-01T09:00:00.000Z",
        },
      ],
    });

    const event = createPersistableRealtimeEvent(request.events[0]);
    const message = deriveConversationMessage(event);

    expect(event).toMatchObject({
      eventId: "event_user_1",
      itemId: "item_user_1",
      responseId: null,
      type: "conversation.item.input_audio_transcription.completed",
      usage: {
        total_tokens: 12,
      },
    });
    expect(event.receivedAt.toISOString()).toBe("2026-07-01T09:00:00.000Z");
    expect(message).toEqual({
      content: "안녕",
      eventId: "event_user_1",
      itemId: "item_user_1",
      metadata: {
        sourceEventType: "conversation.item.input_audio_transcription.completed",
      },
      responseId: null,
      role: "USER",
      usage: {
        total_tokens: 12,
      },
    });
  });

  it("falls back to clientEventId and extracts assistant transcript done messages", () => {
    const request = realtimeEventPersistenceRequestSchema.parse({
      events: [
        {
          clientEventId: "client_generated_1",
          event: {
            item_id: "item_assistant_1",
            response_id: "resp_1",
            transcript: "반가워요.",
            type: "response.output_audio_transcript.done",
          },
          receivedAt: "2026-07-01T09:00:01.000Z",
        },
      ],
    });

    const event = createPersistableRealtimeEvent(request.events[0]);

    expect(event.eventId).toBe("client_generated_1");
    expect(deriveConversationMessage(event)).toMatchObject({
      content: "반가워요.",
      itemId: "item_assistant_1",
      responseId: "resp_1",
      role: "ASSISTANT",
    });
  });

  it("extracts response.done usage and fallback transcript", () => {
    const request = realtimeEventPersistenceRequestSchema.parse({
      events: [
        {
          clientEventId: "client_response_done",
          event: {
            event_id: "event_response_done",
            response: {
              id: "resp_2",
              output: [
                {
                  content: [
                    {
                      transcript: "다시 만나서 반가워요.",
                    },
                  ],
                  id: "item_assistant_2",
                },
              ],
              usage: {
                input_tokens: 20,
                output_tokens: 30,
              },
            },
            type: "response.done",
          },
          receivedAt: "2026-07-01T09:00:02.000Z",
        },
      ],
    });

    const event = createPersistableRealtimeEvent(request.events[0]);

    expect(deriveResponseUsageCandidate(event)).toEqual({
      responseId: "resp_2",
      usage: {
        input_tokens: 20,
        output_tokens: 30,
      },
    });
    expect(deriveConversationMessage(event)).toMatchObject({
      content: "다시 만나서 반가워요.",
      itemId: "item_assistant_2",
      metadata: {
        fallbackFromResponseDone: true,
        sourceEventType: "response.done",
      },
      responseId: "resp_2",
      usage: {
        input_tokens: 20,
        output_tokens: 30,
      },
    });
  });

  it("extracts interrupted item candidates from truncation events", () => {
    const request = realtimeEventPersistenceRequestSchema.parse({
      events: [
        {
          clientEventId: "client_truncated",
          event: {
            event_id: "event_truncated",
            item_id: "item_assistant_3",
            type: "conversation.item.truncated",
          },
          receivedAt: "2026-07-01T09:00:03.000Z",
        },
      ],
    });

    const event = createPersistableRealtimeEvent(request.events[0]);

    expect(deriveInterruptedItemCandidate(event)).toEqual({
      itemId: "item_assistant_3",
    });
  });
});
