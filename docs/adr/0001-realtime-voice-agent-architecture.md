# ADR 0001: 실시간 음성 에이전트 아키텍처

## 상태

MVP 구현 기준으로 채택합니다.

## 배경

과제는 인증된 사용자가 웹에서 AI 음성 에이전트와 실시간으로 대화하고, 발화 차례를 시각적으로 확인하며, 이후 자신의 대화 기록을 다시 조회할 수 있는 애플리케이션을 요구합니다.

구현은 단순해야 하지만, 실제 서비스 운영을 가정합니다. 따라서 로컬 실행 가능성, 인증, 대화 기록 저장의 정합성, 동시 접속 사용자 분리, 비용과 정확도 관찰 가능성을 초기 설계에 포함합니다.

현재 repository는 최소 Next.js 애플리케이션에서 시작했습니다. 먼저 아키텍처와 구현 순서를 문서화하고, 이후 기반 의존성, 로컬 Docker Compose, OpenAI Realtime WebRTC spike를 작은 커밋 단위로 추가했습니다.

## 결정

- 애플리케이션 런타임은 Next.js 16과 TypeScript를 사용합니다.
- UI는 shadcn/ui와 Tailwind CSS를 사용합니다.
- 브라우저 음성 대화는 OpenAI Realtime API over WebRTC를 우선 사용합니다.
- 로컬 저장소는 PostgreSQL과 Prisma를 사용합니다.
- 로컬 PostgreSQL은 `docker-compose.yml`로 실행합니다.
- 인증은 MVP에서 custom JWT session cookie로 시작합니다.
- DB와 event 저장 모델을 확정하기 전에 작은 Realtime WebRTC spike를 먼저 구현하고, 관찰한 event lifecycle을 durable schema 설계 기준에 반영합니다.

## 구조

다음 sequence는 인증, DB conversation, transcript 저장까지 포함한 최종 MVP 목표 구조입니다.

```mermaid
sequenceDiagram
  actor User as 사용자
  participant Browser as Browser UI
  participant Next as Next.js API
  participant DB as PostgreSQL
  participant OpenAI as OpenAI Realtime API

  User->>Browser: 로그인 후 음성 대화 시작
  Browser->>Next: POST /api/realtime/sessions
  Next->>OpenAI: Realtime client_secret 생성
  OpenAI-->>Next: ephemeral credential
  Next->>DB: conversation 생성
  Next-->>Browser: conversationId + client_secret

  Browser->>OpenAI: WebRTC 연결
  Browser->>OpenAI: microphone audio stream
  OpenAI-->>Browser: assistant audio stream
  OpenAI-->>Browser: data channel events

  Browser->>Browser: turn 상태 표시
  Browser->>Browser: transcript delta 표시
  Browser->>Next: final transcript/event 저장
  Next->>DB: conversation message 저장

  User->>Browser: 대화 종료
  Browser->>Next: PATCH /api/realtime/sessions/{conversationId}
  Next->>DB: conversation 종료
```

현재 구현된 `/voice-chat`는 인증 사용자 기준으로 Realtime session API와 browser WebRTC flow를 수행합니다. 서버는 `OPENAI_API_KEY`를 브라우저에 노출하지 않고 `/v1/realtime/client_secrets`로 ephemeral credential을 발급하며, `OpenAI-Safety-Identifier`에는 `sha256(user.id)` 기반 pseudonymous identifier를 보냅니다. 브라우저는 microphone media track과 `oai-events` data channel을 붙인 뒤 `/v1/realtime/calls`에 SDP offer를 보내고, data channel event로 live turn/transcript/usage 후보 상태를 갱신합니다. 이 event는 짧게 buffer한 뒤 `POST /api/conversations/[conversationId]/realtime-events`로 durable 저장합니다. 서버는 raw `RealtimeEvent`를 event id 기준으로 중복 방지하고, final/done event에서 `ConversationMessage`를 파생합니다.

저장된 대화는 `/conversations`와 `/conversations/[conversationId]`에서 조회합니다. 두 화면은 server component에서 현재 인증 사용자의 `userId`로 DB를 직접 조회하고, owner가 아닌 conversation은 노출하지 않습니다.

`/realtime-spike`는 이 목표 구조의 디버그 전단계입니다. 인증/DB/저장 없이 ephemeral credential 발급, WebRTC 연결, raw event 관찰, 로컬 임시 로그 저장만 검증합니다.

```mermaid
sequenceDiagram
  actor User as 사용자
  participant Browser as Realtime Spike Page
  participant Next as Next.js API
  participant Tmp as Temporary Event Logs
  participant OpenAI as OpenAI Realtime API

  User->>Browser: spike 화면 접속
  Browser->>Next: POST /api/realtime/client-secret
  Next->>OpenAI: POST /v1/realtime/client_secrets
  OpenAI-->>Next: ephemeral credential
  Next-->>Browser: client secret + model metadata

  Browser->>OpenAI: WebRTC SDP offer to /v1/realtime/calls
  Browser->>OpenAI: microphone media track
  OpenAI-->>Browser: assistant audio stream
  OpenAI-->>Browser: data channel events

  Browser->>Browser: raw event, transcript, usage 후보 표시
  User->>Browser: 종료
  Browser->>Next: POST /api/realtime/event-log
  Next->>Tmp: raw event log 저장
```

## 판단 근거

### 인증은 JWT cookie로 단순화한다

초기에는 Auth.js credentials flow를 검토했지만, 현재 MVP는 seed user 2명으로 로그인하고 사용자별 대화 기록 경계를 확인하는 것이 핵심입니다. OAuth provider, email verification, DB-backed session table, WebAuthn authenticator table은 지금 단계의 요구사항보다 큽니다.

따라서 인증은 직접 관리하는 JWT와 HttpOnly cookie로 시작합니다. 서버는 `AUTH_SECRET`으로 7일짜리 session token을 서명하고, cookie는 `httpOnly`, `sameSite: "lax"`, production `secure`, `path: "/"`를 기본값으로 둡니다. API 응답에는 `passwordHash`를 포함하지 않고, Route Handler는 public endpoint와 같은 보안 경계로 다룹니다.

이 결정은 MVP 범위를 줄이기 위한 선택입니다. OAuth, password reset, refresh token rotation, WebAuthn, 운영용 account lifecycle이 필요해지면 별도 ADR로 인증 범위를 다시 넓힙니다.

### WebRTC를 우선 선택한다

이번 MVP의 사용자는 브라우저에서 마이크와 스피커를 직접 사용합니다. WebRTC를 사용하면 브라우저가 microphone audio를 media stream으로 보내고, assistant audio도 remote media stream으로 받을 수 있습니다. Realtime server event는 data channel로 받을 수 있습니다.

raw WebSocket audio pipeline을 직접 구현하면 audio chunk encoding, buffering, playback, interruption 처리를 더 많이 직접 다뤄야 합니다. 브라우저 기반 음성 에이전트 MVP에서는 WebRTC가 구현 범위와 UX 안정성 측면에서 더 적합합니다.

### Realtime spike를 먼저 만든다

문서만 보고 저장 모델을 먼저 확정하지 않습니다. 아주 작은 "안녕" 수준의 Realtime WebRTC spike를 먼저 구현해 실제 응답 포맷과 이벤트 흐름을 확인했습니다.

spike에서 확인할 항목은 다음과 같습니다.

- 브라우저가 assistant audio를 어떤 방식으로 수신하는지
- 사용자 transcript, assistant transcript, turn state, usage 관련 data channel event가 어떻게 오는지
- 어떤 id를 idempotent 저장 기준으로 사용할 수 있는지
- delta event와 final/done event의 저장 경계를 어떻게 나누는 것이 자연스러운지

spike에서 확인한 Realtime event lifecycle과 앱 파생 상태 매핑은 [Realtime Lifecycle Notes](../realtime/realtime-lifecycle.md)에 별도 정리합니다. durable schema는 이 결과를 기준으로 확정합니다.

2026-07-01 로컬 spike에서 확인한 핵심 결과는 다음과 같습니다.

- WebRTC에서는 microphone media track을 peer connection에 붙이면 별도 audio append client event 없이 VAD가 `input_audio_buffer.speech_started`, `input_audio_buffer.speech_stopped`, `input_audio_buffer.committed`를 발생시킵니다.
- 사용자 최종 transcript와 input transcription usage는 `conversation.item.input_audio_transcription.completed`에서 옵니다.
- assistant 최종 transcript는 `response.output_audio_transcript.done`과 `response.done.response.output`에서 확인할 수 있고, response usage는 `response.done.response.usage`에서 옵니다.
- assistant 출력 중 사용자가 끼어들면 `output_audio_buffer.cleared`와 `conversation.item.truncated`가 발생할 수 있습니다.
- transcript summary를 단순 문자열 append로 유지하면 여러 user turn이 붙어 보입니다. durable 저장은 `event_id`, `item_id`, `response_id`를 기준으로 turn/message를 그룹화해야 합니다.

### transcript와 event 저장 기준

delta event는 UI의 실시간 반응성을 위해 사용합니다. DB에 저장되는 대화 로그는 final/done event를 기준으로 삼습니다.

기본 저장 방침은 다음과 같습니다.

- 사용자 메시지: `conversation.item.input_audio_transcription.completed`의 transcript와 usage
- AI 메시지: `response.output_audio_transcript.done`의 transcript. 누락이나 reconciliation이 필요하면 `response.done.response.output`을 보조 근거로 사용합니다.
- 비용 정보: `response.done.response.usage`와 `conversation.item.input_audio_transcription.completed.usage`
- interruption/truncation: `conversation.item.truncated`, `output_audio_buffer.cleared`, interrupted response 관련 event
- raw realtime event: debugging, reconciliation, 비용 분석에 필요한 최소 범위

각 메시지와 이벤트는 `userId`, 로컬 `conversationId`, OpenAI session/call id, provider/client event id, 가능한 경우 `item_id`와 `response_id`에 연결합니다.

현재 구현은 이 기준을 다음처럼 적용합니다.

- raw event는 `RealtimeEvent`에 `conversationId + eventId` unique 기준으로 저장합니다. provider `event_id`가 없으면 browser가 생성한 `clientEventId`를 fallback으로 사용합니다.
- transcript message는 `ConversationMessage`에 `conversationId + eventId` unique 기준으로 저장합니다.
- `response.done`은 같은 `responseId`의 assistant message에 usage를 보강하고, transcript done event가 없을 때만 `response.output`에서 fallback message를 만듭니다.
- `conversation.item.truncated`와 `output_audio_buffer.cleared`는 raw event로 저장하고, 연결 가능한 assistant message는 `INTERRUPTED`로 표시합니다.

### 동시 접속 사용자 분리

요구사항의 동시 접속은 여러 사용자가 각각 독립적인 1:1 AI 대화를 동시에 할 수 있다는 뜻입니다.

각 음성 대화는 우리 DB의 `conversationId`를 기준으로 하나의 대화 세션으로 관리합니다. 이 대화는 `userId`에 소속되고, OpenAI Realtime의 session/call id와 연결됩니다. Realtime에서 들어오는 개별 event는 event id로 구분해 같은 transcript나 event가 중복 저장되지 않게 합니다.

### 비용과 정확도

Realtime voice session은 대화가 길어질수록 이후 turn의 입력 context가 커질 수 있어 비용이 증가할 수 있습니다. MVP에서는 다음 방침을 기본으로 합니다.

- assistant 응답은 짧고 명확하게 유도합니다.
- Realtime event에서 usage를 얻을 수 있으면 저장하거나 최소한 관찰 가능하게 둡니다.
- 모든 delta를 durable conversation text로 저장하지 않고 final transcript를 저장합니다.
- 자연스러운 turn-taking을 위해 VAD를 우선 사용합니다.
- VAD가 불안정하면 push-to-talk를 대안으로 검토합니다.
- 긴 대화에는 추후 truncation 또는 summary 전략을 적용합니다.

음성 입력은 이메일, 전화번호, 주문번호, 코드처럼 정확성이 중요한 값을 잘못 인식할 수 있습니다. 추후 tool calling 또는 계정별 조회가 들어가면 high-precision value는 사용 전에 사용자에게 확인해야 합니다.

## 구현 순서

1. [x] README/ADR에 구현 범위, 아키텍처, 미구현 사항을 정리합니다.
2. [x] DB/Auth/OpenAI/env/test/shadcn 의존성을 추가합니다.
3. [x] OpenAI Realtime WebRTC를 최소 구현해 "안녕" 대화를 테스트합니다.
4. [x] spike 결과를 README/ADR에 반영합니다.
5. [x] Prisma schema, migration, seed user를 추가합니다.
6. [x] JWT cookie 로그인 화면과 보호 라우트를 구현합니다.
7. [x] voice chat UI shell을 구현합니다.
8. [x] Realtime session API와 WebRTC client flow를 본 구현합니다.
9. [x] transcript 저장과 대화 기록 조회를 구현합니다.
10. [ ] 집중 테스트와 최종 README 업데이트를 진행합니다.

## 결과와 트레이드오프

- 첫 Realtime 통합은 schema를 과하게 설계하기 전에 실제 이벤트 형태를 확인했습니다.
- 브라우저는 media handling을 담당하고, 서버는 credential 발급, 인증, 저장, 사용자 경계 처리를 담당합니다.
- sideband server control, tool calling, 고급 monitoring은 기본 음성 대화와 기록 조회가 동작한 뒤 추가합니다.
- 초기 구현은 간단하지만, 비용 추적과 동시성 분리 기준을 초기에 정해 이후 운영형 구조로 확장할 여지를 남깁니다.
