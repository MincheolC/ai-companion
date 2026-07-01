"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type RealtimeEventPersistenceEnvelope = Readonly<{
  clientEventId: string;
  event: Record<string, unknown>;
  receivedAt: string;
}>;

type QueuedRealtimeEvent = RealtimeEventPersistenceEnvelope &
  Readonly<{
    conversationId: string;
  }>;

type RealtimeEventPersistenceBatch = Readonly<{
  conversationId: string;
  events: readonly RealtimeEventPersistenceEnvelope[];
  queuedEvents: readonly QueuedRealtimeEvent[];
}>;

type UseRealtimeEventPersistenceResult = Readonly<{
  enqueueRealtimeEvent: (conversationId: string, event: unknown) => void;
  flushRealtimeEvents: (conversationId: string | null) => Promise<void>;
  persistenceError: string | null;
  resetRealtimeEventPersistence: () => void;
}>;

const FLUSH_EVENT_THRESHOLD = 10;
const FLUSH_INTERVAL_MS = 500;
const SERVER_EVENT_BATCH_LIMIT = 100;

export function useRealtimeEventPersistence(): UseRealtimeEventPersistenceResult {
  const queueRef = useRef<readonly QueuedRealtimeEvent[]>([]);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushInFlightRef = useRef<Promise<void> | null>(null);
  const [persistenceError, setPersistenceError] = useState<string | null>(null);

  const clearFlushTimer = useCallback((): void => {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
  }, []);

  const flushRealtimeEvents = useCallback(
    async (conversationId: string | null): Promise<void> => {
      clearFlushTimer();

      if (flushInFlightRef.current) {
        await flushInFlightRef.current;
      }

      const { batches, remainingEvents } = takeQueuedBatches(
        queueRef.current,
        conversationId,
      );

      queueRef.current = remainingEvents;

      if (batches.length === 0) {
        return;
      }

      const flushPromise = flushBatches(batches);
      flushInFlightRef.current = flushPromise;

      try {
        await flushPromise;
        setPersistenceError(null);
      } catch (error) {
        queueRef.current = [
          ...batches.flatMap((batch) => batch.queuedEvents),
          ...queueRef.current,
        ];
        setPersistenceError(
          error instanceof Error
            ? error.message
            : "Realtime event 저장에 실패했습니다.",
        );
        throw error;
      } finally {
        if (flushInFlightRef.current === flushPromise) {
          flushInFlightRef.current = null;
        }
      }
    },
    [clearFlushTimer],
  );

  const enqueueRealtimeEvent = useCallback(
    (conversationId: string, event: unknown): void => {
      const envelope = createRealtimeEventEnvelope(event);

      if (!envelope) {
        return;
      }

      queueRef.current = [
        ...queueRef.current,
        {
          ...envelope,
          conversationId,
        },
      ];

      if (queueRef.current.length >= FLUSH_EVENT_THRESHOLD) {
        void flushRealtimeEvents(null).catch(() => undefined);
        return;
      }

      if (!flushTimerRef.current) {
        flushTimerRef.current = setTimeout(() => {
          void flushRealtimeEvents(null).catch(() => undefined);
        }, FLUSH_INTERVAL_MS);
      }
    },
    [flushRealtimeEvents],
  );

  const resetRealtimeEventPersistence = useCallback((): void => {
    clearFlushTimer();
    queueRef.current = [];
    setPersistenceError(null);
  }, [clearFlushTimer]);

  useEffect(() => resetRealtimeEventPersistence, [resetRealtimeEventPersistence]);

  return {
    enqueueRealtimeEvent,
    flushRealtimeEvents,
    persistenceError,
    resetRealtimeEventPersistence,
  };
}

function createRealtimeEventEnvelope(
  event: unknown,
): RealtimeEventPersistenceEnvelope | null {
  if (!isRecord(event)) {
    return null;
  }

  return {
    clientEventId: createClientEventId(),
    event,
    receivedAt: new Date().toISOString(),
  };
}

function createClientEventId(): string {
  if (globalThis.crypto?.randomUUID) {
    return `client_${globalThis.crypto.randomUUID()}`;
  }

  return `client_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function takeQueuedBatches(
  queue: readonly QueuedRealtimeEvent[],
  conversationId: string | null,
): Readonly<{
  batches: readonly RealtimeEventPersistenceBatch[];
  remainingEvents: readonly QueuedRealtimeEvent[];
}> {
  const selectedEvents: QueuedRealtimeEvent[] = [];
  const remainingEvents: QueuedRealtimeEvent[] = [];

  queue.forEach((queuedEvent) => {
    if (!conversationId || queuedEvent.conversationId === conversationId) {
      selectedEvents.push(queuedEvent);
    } else {
      remainingEvents.push(queuedEvent);
    }
  });

  const batchByConversationId = new Map<string, QueuedRealtimeEvent[]>();

  selectedEvents.forEach((queuedEvent) => {
    batchByConversationId.set(queuedEvent.conversationId, [
      ...(batchByConversationId.get(queuedEvent.conversationId) ?? []),
      queuedEvent,
    ]);
  });

  const batches = [...batchByConversationId.entries()].flatMap(
    ([nextConversationId, queuedEvents]) =>
      chunkQueuedEvents(queuedEvents, SERVER_EVENT_BATCH_LIMIT).map((chunk) => ({
        conversationId: nextConversationId,
        events: chunk.map(({ clientEventId, event, receivedAt }) => ({
          clientEventId,
          event,
          receivedAt,
        })),
        queuedEvents: chunk,
      })),
  );

  return {
    batches,
    remainingEvents,
  };
}

function chunkQueuedEvents(
  events: readonly QueuedRealtimeEvent[],
  limit: number,
): readonly (readonly QueuedRealtimeEvent[])[] {
  const chunks: QueuedRealtimeEvent[][] = [];

  for (let index = 0; index < events.length; index += limit) {
    chunks.push(events.slice(index, index + limit));
  }

  return chunks;
}

async function flushBatches(
  batches: readonly RealtimeEventPersistenceBatch[],
): Promise<void> {
  for (const batch of batches) {
    await postRealtimeEvents(batch.conversationId, batch.events);
  }
}

async function postRealtimeEvents(
  conversationId: string,
  events: readonly RealtimeEventPersistenceEnvelope[],
): Promise<void> {
  const response = await fetch(
    `/api/conversations/${encodeURIComponent(conversationId)}/realtime-events`,
    {
      body: JSON.stringify({ events }),
      headers: {
        "Content-Type": "application/json",
      },
      method: "POST",
    },
  );

  if (!response.ok) {
    throw new Error(await readRealtimeEventPersistenceError(response));
  }
}

async function readRealtimeEventPersistenceError(response: Response): Promise<string> {
  let payload: unknown = null;

  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (isRecord(payload) && typeof payload.error === "string") {
    return payload.error;
  }

  return `Realtime event 저장 요청이 ${response.status}로 실패했습니다.`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
