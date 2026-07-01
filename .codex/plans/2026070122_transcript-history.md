# 구현 계획 9: Transcript 저장과 대화 기록 조회

## Summary

`/voice-chat`에서 수신한 OpenAI Realtime data channel event를 DB에 durable 저장하고, 로그인 사용자가 `/conversations`에서 대화 목록과 상세 transcript를 조회할 수 있게 한다. 기존 WebRTC 연결/라이브 UI는 유지하고, `/realtime-spike`의 임시 raw log 저장 흐름은 그대로 둔다.

## Key Changes

- Persistence API를 추가한다.
  - `POST /api/conversations/[conversationId]/realtime-events`
  - 인증 필수, conversation owner만 저장 가능.
  - request body는 `{ events: [{ clientEventId, receivedAt, event }] }`.
  - server는 `event.event_id ?? clientEventId`를 `RealtimeEvent.eventId`로 저장하고, `type`, `itemId`, `responseId`, `usage`, `payload`, `direction: "server"`를 추출한다.
  - `RealtimeEvent`는 기존 `@@unique([conversationId, eventId])`로 중복 저장을 막는다.
  - `ConversationMessage`에는 `@@unique([conversationId, eventId])`를 추가해 final transcript 파생도 idempotent하게 만든다.

- Final transcript 파생 로직을 추가한다.
  - `conversation.item.input_audio_transcription.completed` → `USER` message 저장, `transcript`와 input transcription `usage` 저장.
  - `response.output_audio_transcript.done` / `response.output_text.done` → `ASSISTANT` message 저장.
  - `response.done` → `response.usage` 저장, 같은 `responseId`의 assistant message에 usage를 보강하고, transcript done event가 없을 때만 `response.output`에서 fallback message를 만든다.
  - `conversation.item.truncated`는 raw event로 저장하고, 같은 `itemId`의 assistant message가 있으면 `INTERRUPTED`로 표시한다.

- `/voice-chat` client flow에 저장 queue를 붙인다.
  - data channel message 수신 시 기존 live summary 갱신 후 event envelope를 queue에 넣는다.
  - queue는 짧게 buffer해서 batch flush한다. 기준은 10개 또는 약 500ms, 그리고 `End` 시 남은 queue를 먼저 flush한 뒤 conversation을 `FINISHED` 처리한다.
  - 저장 실패는 WebRTC 세션을 끊지 않고 inline warning으로 표시한다. 다음 flush/end에서 재시도한다.
  - 기존 stale connection guard를 유지하고, stale data channel event는 저장 queue에도 들어가지 않게 한다.

- 대화 기록 화면을 추가한다.
  - `GET /conversations`: 보호된 server component. 현재 사용자 conversation 최신 50개, 상태, 시작/종료 시각, message count, 마지막 transcript preview를 표시한다.
  - `GET /conversations/[conversationId]`: 보호된 server component. owner가 아니면 `notFound()`. metadata, transcript timeline, usage 후보를 표시한다.
  - `/voice-chat` header에 “대화 기록” 링크를 추가하고, 기록 상세에서 “새 음성 채팅” 링크를 제공한다.
  - DB 조회는 server component/helper에서 직접 수행하고 Prisma model을 API boundary로 그대로 반환하지 않는다.

- 문서를 갱신한다.
  - README/ADR에서 9번을 완료 처리하고 현재 상태를 “durable transcript/event 저장 + 대화 기록 조회 가능”으로 수정한다.
  - 저장 기준은 `event_id`, `item_id`, `response_id`, final/done event 중심이라고 명시한다.
  - `.codex/plans/2026070122_transcript-history.md`에 이번 계획을 남긴다.

## Interfaces

- `POST /api/conversations/[conversationId]/realtime-events`
  - Success: `{ conversationId, storedEventCount, storedMessageCount }`
  - Errors: `400` invalid payload, `401` unauthenticated, `404` missing/not-owned conversation
  - Route Handler는 `runtime = "nodejs"`와 기존 Next 16 App Router `params: Promise<...>` 패턴을 따른다.

- Pages:
  - `/conversations`
  - `/conversations/[conversationId]`

## Test Plan

- Pure/server tests:
  - event envelope validation, event id fallback, type/item/response/usage extraction.
  - input transcription event가 user message를 만든다.
  - assistant transcript done event가 assistant message를 만든다.
  - response.done이 usage를 보강하고 fallback transcript를 만든다.
  - duplicate event는 raw event/message를 중복 생성하지 않는다.
  - not-owned conversation 저장은 404다.

- Client tests:
  - data channel event가 batch persistence API로 flush된다.
  - `End`는 pending event flush 후 `FINISHED` patch를 호출한다.
  - persistence failure는 세션을 끊지 않고 warning을 보여준다.
  - stale data channel event는 summary와 persistence 모두 갱신하지 않는다.

- History tests:
  - history query helper가 `userId` ownership filter를 강제한다.
  - list/detail serializer가 passwordHash나 raw secret을 노출하지 않는다.
  - empty transcript state와 message timeline rendering을 검증한다.

- Verification:
  - `npx prisma migrate dev --name add-conversation-message-event-unique`
  - `npx prisma generate`
  - `npm run lint`
  - `npm run test`
  - `npm run build`
  - `npm audit --audit-level=moderate`
  - `git diff --check`

## Assumptions

- 이번 단계는 transcript/event 저장과 기록 조회까지만 구현한다.
- OpenAI sideband connection, tool calling, semantic summary, search, pagination UI, 운영 metrics dashboard는 제외한다.
- Delta event는 live UI와 raw event 저장용이고, `ConversationMessage.content`는 final/done event 중심으로 저장한다.
- 브라우저 종료나 탭 강제 종료 시 event 저장은 best-effort이며, 완전 보장은 다음 단계의 운영 안정화 범위로 둔다.
