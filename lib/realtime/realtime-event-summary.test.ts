import { describe, expect, test } from "vitest";

import {
  createEmptyRealtimeEventSummary,
  getRealtimeEventType,
  summarizeRealtimeEvent,
} from "./realtime-event-summary";

describe("Realtime event summary", () => {
  test("extracts transcript deltas and final response usage", () => {
    const summary = [
      {
        type: "response.output_audio_transcript.delta",
        delta: "안녕",
      },
      {
        type: "response.output_audio_transcript.delta",
        delta: "하세요.",
      },
      {
        type: "response.done",
        response: {
          usage: {
            total_tokens: 42,
          },
          output: [
            {
              type: "message",
            },
          ],
        },
      },
    ].reduce(summarizeRealtimeEvent, createEmptyRealtimeEventSummary());

    expect(summary.assistantAudioTranscript).toBe("안녕하세요.");
    expect(summary.turnState).toBe("response_done");
    expect(summary.responseDoneCount).toBe(1);
    expect(summary.lastUsage).toEqual({ total_tokens: 42 });
    expect(summary.lastResponseOutput).toEqual([{ type: "message" }]);
  });

  test("captures completed input audio transcription", () => {
    const summary = summarizeRealtimeEvent(createEmptyRealtimeEventSummary(), {
      type: "conversation.item.input_audio_transcription.completed",
      transcript: "안녕",
      usage: {
        total_tokens: 9,
      },
    });

    expect(summary.inputTranscript).toBe("안녕");
    expect(summary.lastInputTranscriptionUsage).toEqual({
      total_tokens: 9,
    });
    expect(summary.lastEventType).toBe("conversation.item.input_audio_transcription.completed");
  });

  test("tracks speech turn state and rate limits", () => {
    const summary = [
      {
        type: "input_audio_buffer.speech_started",
      },
      {
        type: "input_audio_buffer.speech_stopped",
      },
      {
        type: "rate_limits.updated",
        rate_limits: [
          {
            name: "requests",
            remaining: 10,
          },
        ],
      },
    ].reduce(summarizeRealtimeEvent, createEmptyRealtimeEventSummary());

    expect(summary.turnState).toBe("idle");
    expect(summary.lastRateLimits).toEqual([
      {
        name: "requests",
        remaining: 10,
      },
    ]);
  });

  test("returns null for malformed event types", () => {
    expect(getRealtimeEventType({ type: 123 })).toBeNull();
    expect(getRealtimeEventType("not-json")).toBeNull();
  });
});
