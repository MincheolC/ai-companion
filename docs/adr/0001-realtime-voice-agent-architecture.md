# ADR 0001: 실시간 음성 에이전트 아키텍처

## 상태

MVP 구현 기준으로 채택합니다.

## 배경

과제는 인증된 사용자가 웹에서 AI 음성 에이전트와 실시간으로 대화하고, 발화 차례를 시각적으로 확인하며, 이후 자신의 대화 기록을 다시 조회할 수 있는 애플리케이션을 요구합니다.

구현은 단순해야 하지만, 실제 서비스 운영을 가정합니다. 따라서 로컬 실행 가능성, 인증, 대화 기록 저장의 정합성, 동시 접속 사용자 분리, 비용과 정확도 관찰 가능성을 초기 설계에 포함합니다.

현재 repository는 최소 Next.js 애플리케이션에서 시작합니다. 런타임 코드를 추가하기 전에 아키텍처와 구현 순서를 먼저 문서화해 이후 커밋을 사람이 이해할 수 있는 단위로 나눕니다.

## 결정

- 애플리케이션 런타임은 Next.js 16과 TypeScript를 사용합니다.
- UI는 shadcn/ui와 Tailwind CSS를 사용합니다.
- 브라우저 음성 대화는 OpenAI Realtime API over WebRTC를 우선 사용합니다.
- 로컬 저장소는 PostgreSQL과 Prisma를 사용합니다.
- 로컬 PostgreSQL은 `docker-compose.yml`로 실행합니다.
- 인증은 MVP에서 Auth.js credentials flow로 시작합니다.
- DB와 event 저장 모델을 확정하기 전에 작은 Realtime WebRTC spike를 먼저 구현합니다.

## 구조

```mermaid
sequenceDiagram
  actor User as 사용자
  participant Browser as Browser UI
  participant Next as Next.js API
  participant DB as PostgreSQL
  participant OpenAI as OpenAI Realtime API

  User->>Browser: 로그인 후 음성 대화 시작
  Browser->>Next: POST /api/realtime/sessions
  Next->>DB: conversation 생성
  Next->>OpenAI: Realtime client_secret 생성
  OpenAI-->>Next: ephemeral credential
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
  Browser->>Next: PATCH /api/conversations/{id}/finish
  Next->>DB: conversation 종료
```

## 판단 근거

### WebRTC를 우선 선택한다

이번 MVP의 사용자는 브라우저에서 마이크와 스피커를 직접 사용합니다. WebRTC를 사용하면 브라우저가 microphone audio를 media stream으로 보내고, assistant audio도 remote media stream으로 받을 수 있습니다. Realtime server event는 data channel로 받을 수 있습니다.

raw WebSocket audio pipeline을 직접 구현하면 audio chunk encoding, buffering, playback, interruption 처리를 더 많이 직접 다뤄야 합니다. 브라우저 기반 음성 에이전트 MVP에서는 WebRTC가 구현 범위와 UX 안정성 측면에서 더 적합합니다.

### Realtime spike를 먼저 만든다

문서만 보고 저장 모델을 먼저 확정하지 않습니다. 아주 작은 "안녕" 수준의 Realtime WebRTC spike를 먼저 구현해 실제 응답 포맷과 이벤트 흐름을 확인합니다.

spike에서 확인할 항목은 다음과 같습니다.

- 브라우저가 assistant audio를 어떤 방식으로 수신하는지
- 사용자 transcript, assistant transcript, turn state, usage 관련 data channel event가 어떻게 오는지
- 어떤 id를 idempotent 저장 기준으로 사용할 수 있는지
- delta event와 final/done event의 저장 경계를 어떻게 나누는 것이 자연스러운지

spike에서 확인한 Realtime event lifecycle과 앱 파생 상태 매핑은 [Realtime Lifecycle Notes](../realtime/realtime-lifecycle.md)에 별도 정리합니다.
이 결과를 이 ADR 또는 후속 ADR에 반영한 뒤 durable schema를 확정합니다.

### transcript와 event 저장 기준

delta event는 UI의 실시간 반응성을 위해 사용합니다. DB에 저장되는 대화 로그는 final/done event를 기준으로 삼습니다.

기본 저장 방침은 다음과 같습니다.

- 사용자 메시지: final input audio transcription event의 transcript
- AI 메시지: final output audio transcript event의 transcript
- 비용 정보: 가능한 경우 `response.done`과 transcription completion event의 usage
- raw realtime event: debugging, reconciliation, 비용 분석에 필요한 최소 범위

각 메시지와 이벤트는 `userId`, 로컬 `conversationId`, OpenAI session/call id, provider/client event id와 연결합니다.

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

1. README/ADR에 구현 범위, 아키텍처, 미구현 사항을 정리합니다.
2. DB/Auth/OpenAI/env/test/shadcn 의존성을 추가합니다.
3. OpenAI Realtime WebRTC를 최소 구현해 "안녕" 대화를 테스트합니다.
4. spike 결과를 README/ADR에 반영합니다.
5. Prisma schema, migration, seed user를 추가합니다.
6. Auth.js 로그인과 보호 라우트를 구현합니다.
7. voice chat UI shell을 구현합니다.
8. Realtime session API와 WebRTC client flow를 본 구현합니다.
9. transcript 저장과 대화 기록 조회를 구현합니다.
10. 집중 테스트와 최종 README 업데이트를 진행합니다.

## 결과와 트레이드오프

- 첫 Realtime 통합은 schema를 과하게 설계하기 전에 실제 이벤트 형태를 확인할 수 있습니다.
- 브라우저는 media handling을 담당하고, 서버는 credential 발급, 인증, 저장, 사용자 경계 처리를 담당합니다.
- sideband server control, tool calling, 고급 monitoring은 기본 음성 대화와 기록 조회가 동작한 뒤 추가합니다.
- 초기 구현은 간단하지만, 비용 추적과 동시성 분리 기준을 초기에 정해 이후 운영형 구조로 확장할 여지를 남깁니다.
