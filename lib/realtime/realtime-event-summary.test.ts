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

  test("keeps user and assistant transcripts as separate turn messages", () => {
    const summary = [
      {
        item_id: "item_user_1",
        transcript: "안녕?",
        type: "conversation.item.input_audio_transcription.completed",
      },
      {
        item_id: "item_assistant_1",
        response_id: "resp_1",
        transcript: "안녕! 오늘 기분은 어때?",
        type: "response.output_audio_transcript.done",
      },
      {
        item_id: "item_user_2",
        transcript: "기분 좀 좋은데?",
        type: "conversation.item.input_audio_transcription.completed",
      },
      {
        item_id: "item_assistant_2",
        response_id: "resp_2",
        transcript: "좋은 기분이라니 나까지 기분 좋아지네.",
        type: "response.output_audio_transcript.done",
      },
    ].reduce(summarizeRealtimeEvent, createEmptyRealtimeEventSummary());

    expect(summary.inputTranscript).toBe("안녕?기분 좀 좋은데?");
    expect(summary.transcriptMessages).toMatchObject([
      {
        content: "안녕?",
        itemId: "item_user_1",
        role: "USER",
      },
      {
        content: "안녕! 오늘 기분은 어때?",
        itemId: "item_assistant_1",
        role: "ASSISTANT",
      },
      {
        content: "기분 좀 좋은데?",
        itemId: "item_user_2",
        role: "USER",
      },
      {
        content: "좋은 기분이라니 나까지 기분 좋아지네.",
        itemId: "item_assistant_2",
        role: "ASSISTANT",
      },
    ]);
  });

  test("orders transcript messages by committed conversation item order", () => {
    const summary = [
      {
        item: {
          id: "item_user_1",
        },
        type: "conversation.item.added",
      },
      {
        item: {
          id: "item_assistant_1",
        },
        response_id: "resp_1",
        type: "response.output_item.added",
      },
      {
        delta: "먼저 도착한 AI",
        item_id: "item_assistant_1",
        response_id: "resp_1",
        type: "response.output_audio_transcript.delta",
      },
      {
        item_id: "item_user_1",
        transcript: "늦게 도착한 사용자",
        type: "conversation.item.input_audio_transcription.completed",
      },
      {
        item_id: "item_assistant_1",
        response_id: "resp_1",
        transcript: "AI 최종 응답",
        type: "response.output_audio_transcript.done",
      },
    ].reduce(summarizeRealtimeEvent, createEmptyRealtimeEventSummary());

    expect(summary.conversationItemOrder).toEqual(["item_user_1", "item_assistant_1"]);
    expect(summary.transcriptMessages).toMatchObject([
      {
        content: "늦게 도착한 사용자",
        itemId: "item_user_1",
        role: "USER",
      },
      {
        content: "AI 최종 응답",
        itemId: "item_assistant_1",
        role: "ASSISTANT",
      },
    ]);
  });

  test("updates an assistant streaming transcript when the final transcript arrives", () => {
    const summary = [
      {
        delta: "안녕",
        item_id: "item_assistant_1",
        response_id: "resp_1",
        type: "response.output_audio_transcript.delta",
      },
      {
        delta: "! ",
        item_id: "item_assistant_1",
        response_id: "resp_1",
        type: "response.output_audio_transcript.delta",
      },
      {
        item_id: "item_assistant_1",
        response_id: "resp_1",
        transcript: "안녕!",
        type: "response.output_audio_transcript.done",
      },
    ].reduce(summarizeRealtimeEvent, createEmptyRealtimeEventSummary());

    expect(summary.transcriptMessages).toMatchObject([
      {
        content: "안녕!",
        itemId: "item_assistant_1",
        responseId: "resp_1",
        role: "ASSISTANT",
        status: "COMPLETED",
      },
    ]);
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
