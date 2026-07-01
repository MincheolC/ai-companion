# 구현 계획 8: Realtime Session API와 WebRTC Client Flow

## Summary

`/voice-chat`의 local mock shell을 실제 OpenAI Realtime WebRTC 연결 화면으로 전환한다. 기존 spike에서 검증한 ephemeral token flow를 본 구현으로 옮기되, 인증 사용자와 로컬 `Conversation` 경계를 붙인다. 근거는 OpenAI 공식 [Realtime overview](https://developers.openai.com/api/docs/guides/realtime), [WebRTC guide](https://developers.openai.com/api/docs/guides/realtime-webrtc), [Realtime conversations guide](https://developers.openai.com/api/docs/guides/realtime-conversations)를 따른다.

## Key Changes

- 서버 API를 추가한다.
  - `POST /api/realtime/sessions`: 인증 필수. 마이크 권한을 얻은 클라이언트가 호출하면 OpenAI `/v1/realtime/client_secrets`로 ephemeral credential을 만들고, DB에 `Conversation(ACTIVE)`를 생성한 뒤 `{ conversationId, clientSecret, expiresAt, model }`을 반환한다.
  - `PATCH /api/realtime/sessions/[conversationId]`: 인증 필수. 해당 user 소유 conversation만 갱신한다. `openaiSessionId` 저장과 `status: "FINISHED"` 종료 처리를 지원한다.
  - OpenAI request에는 서버에서만 `OPENAI_API_KEY`를 사용하고, `OpenAI-Safety-Identifier`는 `sha256(user.id)` 같은 stable pseudonymous 값으로 넣는다.
  - provider error는 secret-like 문자열을 redact하고, browser에는 API key나 raw secret을 노출하지 않는다.

- `/voice-chat` client flow를 실제 WebRTC로 연결한다.
  - `Start`: `getUserMedia({ audio: true })` → `POST /api/realtime/sessions` → `RTCPeerConnection` 생성 → local audio track 추가 → remote audio element 연결 → `oai-events` data channel 생성 → `/v1/realtime/calls`에 SDP offer 전송 → remote answer 설정.
  - `Mute/Unmute`: local audio track `enabled`만 토글한다.
  - `End`: data channel/peer connection/media tracks/audio element를 정리하고 `PATCH ... { status: "FINISHED" }`를 호출한다.
  - `session.created` event를 받으면 가능한 경우 `openaiSessionId`를 `PATCH`로 DB에 반영한다. `openaiCallId`는 현재 확인 가능한 event/response가 없으면 null로 둔다.

- UI는 shell을 유지하되 실제 상태를 표시한다.
  - 상태: `idle`, `requesting_microphone`, `requesting_session`, `connecting`, `connected`, `muted`, `disconnecting`, `ended`, `error`.
  - 기존 `summarizeRealtimeEvent`로 user transcript, assistant transcript, turn state, usage 후보, last event, event count를 화면에 표시한다.
  - raw event/debug panel은 `/realtime-spike`에만 유지한다.
  - transcript와 realtime event의 durable 저장은 9번으로 남기고, 이번에는 live UI state만 갱신한다.

- 구조를 분리한다.
  - `VoiceChatShell`은 화면 조합을 담당한다.
  - WebRTC/browser side effect는 feature-local hook/helper로 분리한다.
  - OpenAI client secret 생성/응답 parsing/redaction은 server helper로 분리해 새 session API에서 사용한다. `/realtime-spike` 동작은 유지한다.
  - README/ADR의 8번을 완료 처리하고 `.codex/plans/2026070121_realtime-session-webrtc.md`를 추가한다.

## Interfaces

- `POST /api/realtime/sessions`
  - Response success: `{ conversationId: string, clientSecret: string, expiresAt: number | null, model: string }`
  - Errors: `401` unauthenticated, `500` invalid env/config, `502` OpenAI provider failure.

- `PATCH /api/realtime/sessions/[conversationId]`
  - Body: `{ openaiSessionId?: string, status?: "FINISHED" }`
  - Ownership enforced by authenticated user.
  - `openaiSessionId` conflict returns `409`; missing/not-owned conversation returns `404`.

## Test Plan

- Server tests:
  - unauthenticated session create returns `401`.
  - successful session create calls OpenAI with server API key, creates an `ACTIVE` conversation, returns only ephemeral credential metadata.
  - provider failure returns `502` with redacted error and does not return secrets.
  - patch rejects not-owned conversation and conflicting `openaiSessionId`.
  - finish patch marks conversation `FINISHED` and sets `finishedAt`.

- Client tests:
  - Start requests microphone, creates app session, posts SDP to OpenAI with ephemeral key, and moves UI to connected/listening.
  - `session.created` data channel event patches `openaiSessionId`.
  - transcript/turn events update live UI through `summarizeRealtimeEvent`.
  - Mute/Unmute toggles the local audio track without network calls.
  - End closes peer/data channel/tracks and patches conversation as finished.
  - failures during microphone/session/SDP setup clean up tracks and show inline error.

- Verification:
  - `npm run lint`
  - `npm run test`
  - `npm run build`
  - `npm audit --audit-level=moderate`
  - `git diff --check`

- Manual smoke:
  - `docker compose up -d`
  - `npx prisma db seed`
  - `.env.local`에 실제 `OPENAI_API_KEY`와 `AUTH_SECRET` 설정
  - seed 계정 로그인 후 `/voice-chat`에서 Start → 마이크 허용 → 실제 음성 응답 재생 확인
  - Mute/Unmute/End 동작 확인
  - DB에서 conversation 생성, `openaiSessionId` 반영, 종료 상태 반영 확인

## Assumptions

- 기존 ADR처럼 browser WebRTC + ephemeral token flow를 유지하고, server-side `/v1/realtime/calls` proxy 방식은 쓰지 않는다.
- 이번 단계의 DB 범위는 conversation 생성/metadata/finish까지다. `ConversationMessage`, `RealtimeEvent` 저장과 기록 조회는 9번에서 구현한다.
- Realtime prompt는 짧은 한국어 companion 응답, `model = OPENAI_REALTIME_MODEL ?? "gpt-realtime-2"`, voice `marin`, semantic VAD, input transcription enabled로 고정한다.
- 추가 Prisma migration, 새 dependency, 새 shadcn primitive는 필요하지 않다.
