# AI Companion

AI Companion은 사용자가 웹에서 AI 음성 에이전트와 실시간으로 대화하고, 인증 후 자신의 대화 기록을 다시 확인할 수 있는 웹 애플리케이션입니다.

이 프로젝트는 Product Engineer(FS) 과제 요구사항을 만족하는 것을 목표로 하되, 단순 데모가 아니라 실제 서비스 운영을 염두에 둔 MVP로 구현합니다. 로컬 실행 가능성, 인증, 대화 기록의 데이터 정합성, 동시 접속 사용자 분리, 비용과 정확도 관찰 가능성을 함께 고려합니다.

> 현재 상태: 기반 의존성, Docker Compose, shadcn 설정, 테스트 설정, Prisma schema/migration/seed, JWT cookie 로그인 화면, `/voice-chat` 보호 라우트와 실제 OpenAI Realtime WebRTC 연결을 추가했습니다. `/voice-chat`는 인증 사용자 기준으로 `Conversation` metadata를 생성/종료하고 live transcript와 usage 후보를 표시하며, Realtime data channel event를 durable 저장합니다. `/conversations`에서 로그인 사용자의 대화 기록 목록과 상세 transcript를 조회할 수 있습니다. `/realtime-spike`는 인증/DB/저장 없이 raw event를 관찰하는 디버그 화면으로 유지합니다. 최종 실행/검증 문서와 `cloudflared` 기반 2인 동시 음성 테스트 흐름을 정리했습니다.

## 목표

- 실시간 음성 대화를 할 수 있는 AI 음성 에이전트 서버를 개발합니다.
- 사용자는 웹에 접속해서 AI 음성 에이전트와 대화할 수 있습니다.
- 사용자와 AI가 대화 중 누구의 발화 차례인지 시각적으로 알 수 있습니다.
- 사용자와 AI의 대화 로그가 웹에 표시됩니다.
- 사용자는 인증을 통해 웹에서 자신의 AI 대화 기록을 확인할 수 있습니다.
- AI 음성 에이전트 서버는 여러 명의 동시 접속 사용자와 각각 독립적인 1:1 대화를 처리할 수 있습니다.

## Prerequisites

- Node.js와 npm
- Docker와 Docker Compose
- OpenAI API key와 Realtime 사용 가능한 quota
- `cloudflared`: 2명 동시 음성 테스트 또는 외부 기기 HTTPS 접속용
- `openssl`: 로컬 `AUTH_SECRET` 생성용

## Quick Start

의존성을 설치하고 로컬 env 파일을 준비합니다.

```bash
npm install
cp .env.example .env.local
openssl rand -base64 32
```

`.env.local`에는 최소 다음 값을 설정합니다. `AUTH_SECRET`에는 위에서 생성한 32바이트 이상 랜덤 값을 넣습니다.

```dotenv
DATABASE_URL="postgresql://ai_companion:ai_companion@localhost:54322/ai_companion?schema=public"
AUTH_SECRET="replace-with-openssl-output"
OPENAI_API_KEY="sk-replace-me"
OPENAI_REALTIME_MODEL="gpt-realtime-2"
```

PostgreSQL을 띄우고 migration과 seed를 적용합니다.

```bash
docker compose up -d
npx prisma migrate deploy
npx prisma db seed
```

개발 서버를 실행합니다.

```bash
npm run dev
```

이후 브라우저에서 `http://localhost:3000`에 접속합니다. 개발 중 schema를 변경하는 경우에는 `npx prisma migrate deploy` 대신 `npm run prisma:migrate`로 새 migration을 생성합니다.

로컬 seed 계정은 다음과 같습니다.

- `demo1@example.com` / `password1234`
- `demo2@example.com` / `password1234`

## Realtime Voice Smoke

1. `http://localhost:3000`에서 seed 계정으로 로그인합니다.
2. `/voice-chat`에서 `Start`를 누르고 브라우저 마이크 권한을 허용합니다.
3. 실제로 말해 assistant audio가 재생되는지 확인합니다.
4. `Mute`/`Unmute`가 local audio track만 토글하는지 확인합니다.
5. `End`를 누른 뒤 `/conversations`에서 대화 목록과 상세 transcript를 확인합니다.

로그인 후 `/voice-chat`에서 시작 버튼을 누르면 브라우저가 마이크 권한을 요청하고, 서버가 인증 사용자 기준 `POST /api/realtime/sessions`로 Realtime credential과 로컬 `conversationId`를 생성합니다. data channel event는 `POST /api/conversations/[conversationId]/realtime-events`로 batch 저장하고, 종료 버튼은 pending event를 flush한 뒤 `PATCH /api/realtime/sessions/[conversationId]`로 conversation을 `FINISHED`로 표시합니다.

## 2명 동시 음성 테스트

동일 네트워크 밖의 기기나 다른 사용자가 함께 테스트해야 하면 `cloudflared` quick tunnel로 로컬 개발 서버를 임시 HTTPS URL에 연결합니다. tunnel은 수동 테스트 편의 기능이며 운영 배포가 아닙니다.

터미널 1:

```bash
npm run dev
```

터미널 2:

```bash
npm run tunnel
```

`cloudflared` 출력에 표시되는 `https://...trycloudflare.com` URL을 공유합니다. 두 사용자는 서로 다른 브라우저, 브라우저 프로필, 또는 기기에서 접속해 각각 다른 seed 계정으로 로그인합니다.

- 사용자 A: `demo1@example.com`
- 사용자 B: `demo2@example.com`

각자 `/voice-chat`에서 동시에 `Start`를 누르고 음성 대화를 진행합니다. 종료 후 각 계정의 `/conversations`에서 본인 대화만 보이는지 확인합니다. 같은 브라우저 프로필을 공유하면 JWT cookie도 공유되므로 동시 사용자 분리 검증에는 적합하지 않습니다.

## Realtime Spike Debug

`/realtime-spike`는 인증/DB/저장 없이 OpenAI Realtime WebRTC event를 관찰하는 디버그 화면입니다.

```bash
npm run dev
```

브라우저에서 `http://localhost:3000/realtime-spike`에 접속하고 마이크 권한을 허용합니다. 연결 후 "안녕" 버튼을 누르거나 직접 말하면 raw Realtime event, transcript, usage 후보를 화면에서 확인할 수 있습니다. 종료 시 raw event log는 로컬 `tmp/realtime-spike-events/` 아래에 저장됩니다.

## 최종 검증

일반 검증 gate는 다음 script로 실행합니다.

```bash
npm run verify
```

Prisma 설정과 generated client는 별도로 확인합니다.

```bash
npx prisma validate
npx prisma generate
git status --short
```

## 주요 기술 스택

- 애플리케이션: Next.js 16, React 19, TypeScript
- UI: shadcn/ui, Tailwind CSS, lucide-react
- 음성 대화: OpenAI Realtime API over WebRTC
- 데이터베이스: PostgreSQL, Prisma
- 인증: custom JWT session cookie
- 검증: zod
- 테스트: Vitest, Testing Library

## 시스템 아키텍처

```mermaid
flowchart LR
  subgraph Users["Concurrent Users"]
    UserA["User A<br/>demo1@example.com"]
    UserB["User B<br/>demo2@example.com"]
  end

  subgraph Tunnel["HTTPS Tunnel"]
    Cloudflared["cloudflared quick tunnel<br/>temporary HTTPS URL"]
  end

  subgraph App["Next.js App"]
    Login["/login<br/>JWT cookie auth"]
    Voice["/voice-chat<br/>WebRTC client"]
    SessionAPI["POST /api/realtime/sessions<br/>ephemeral credential"]
    PatchAPI["PATCH /api/realtime/sessions/:conversationId<br/>session metadata / finish"]
    EventAPI["POST /api/conversations/:conversationId/realtime-events<br/>persistence batch"]
    History["/conversations<br/>history list / detail"]
  end

  subgraph Persistence["Persistence"]
    Prisma["Prisma Client"]
    Postgres["PostgreSQL<br/>User / Conversation / Message / Event"]
  end

  subgraph OpenAI["OpenAI Realtime"]
    ClientSecrets["/v1/realtime/client_secrets"]
    Calls["/v1/realtime/calls<br/>WebRTC media + data channel"]
  end

  UserA --> Cloudflared
  UserB --> Cloudflared
  Cloudflared --> Login
  Login --> Voice
  Voice --> SessionAPI
  SessionAPI --> ClientSecrets
  ClientSecrets -. "client_secret" .-> SessionAPI
  SessionAPI --> Prisma
  Prisma --> Postgres
  SessionAPI -. "conversationId + clientSecret" .-> Voice
  Voice <-->|"microphone / assistant audio"| Calls
  Calls -->|"Realtime events"| Voice
  Voice -->|"batch events"| EventAPI
  EventAPI --> Prisma
  Voice -->|"End"| PatchAPI
  PatchAPI --> Prisma
  History --> Prisma

  classDef user fill:#e0f2fe,stroke:#0284c7,color:#0c4a6e;
  classDef tunnel fill:#fef3c7,stroke:#d97706,color:#78350f;
  classDef app fill:#ede9fe,stroke:#7c3aed,color:#3b0764;
  classDef api fill:#dcfce7,stroke:#16a34a,color:#14532d;
  classDef data fill:#fce7f3,stroke:#db2777,color:#831843;
  classDef openai fill:#e0fdf4,stroke:#0f766e,color:#134e4a;
  class UserA,UserB user;
  class Cloudflared tunnel;
  class Login,Voice,History app;
  class SessionAPI,PatchAPI,EventAPI api;
  class Prisma,Postgres data;
  class ClientSecrets,Calls openai;
```

```mermaid
sequenceDiagram
  actor User as 사용자
  participant Browser as Browser
  participant Next as Next.js API
  participant DB as PostgreSQL
  participant OpenAI as OpenAI Realtime

  User->>Browser: 로그인
  Browser->>Next: POST /api/auth/login
  Next-->>Browser: HttpOnly JWT cookie
  User->>Browser: /voice-chat Start
  Browser->>Next: POST /api/realtime/sessions
  Next->>OpenAI: POST /v1/realtime/client_secrets
  Next->>DB: Conversation(ACTIVE) 생성
  Next-->>Browser: conversationId + ephemeral credential
  Browser->>OpenAI: SDP offer to /v1/realtime/calls
  OpenAI-->>Browser: SDP answer + assistant audio
  loop Realtime data channel events
    OpenAI-->>Browser: transcript / turn / usage event
    Browser->>Next: POST /api/conversations/{id}/realtime-events
    Next->>DB: raw event 저장 + final transcript 파생
  end
  User->>Browser: End
  Browser->>Next: pending event flush
  Browser->>Next: PATCH /api/realtime/sessions/{id}
  Next->>DB: Conversation(FINISHED) 저장
  User->>Browser: /conversations 조회
  Browser->>Next: server component DB 조회
```

## 구조 요약

최종 MVP 구조에서 브라우저는 사용자의 마이크 오디오를 캡처하고, Next.js 서버가 발급한 짧은 수명의 Realtime credential로 OpenAI Realtime API에 WebRTC 연결을 맺습니다. Next.js 서버는 OpenAI API key를 브라우저에 노출하지 않고, 인증된 사용자 기준으로 로컬 대화 레코드를 만들고 최종 transcript와 필요한 이벤트를 저장합니다.

각 음성 대화는 우리 DB의 `conversationId`를 기준으로 하나의 대화 세션으로 관리합니다. 이 대화는 `userId`에 소속되고, OpenAI Realtime의 session/call id와 연결됩니다. Realtime에서 들어오는 개별 event는 event id로 구분해 같은 transcript나 event가 중복 저장되지 않게 합니다.

현재 `/voice-chat`는 인증 사용자만 사용할 수 있는 본 구현 화면입니다. `POST /api/realtime/sessions`가 서버에서 OpenAI ephemeral credential을 만들고 로컬 `Conversation(ACTIVE)`를 생성한 뒤 브라우저가 그 credential로 `/v1/realtime/calls` WebRTC SDP exchange를 수행합니다. `session.created` event에서 OpenAI session id가 확인되면 `PATCH /api/realtime/sessions/[conversationId]`로 metadata를 보강합니다. data channel event는 짧게 buffer한 뒤 `POST /api/conversations/[conversationId]/realtime-events`로 저장하고, 종료 시 pending event flush 후 `FINISHED` 상태를 저장합니다.

대화 기록은 `/conversations`와 `/conversations/[conversationId]`에서 조회합니다. 목록과 상세 화면은 server component에서 인증 사용자 기준으로 DB를 직접 조회하며, owner가 아닌 conversation은 노출하지 않습니다.

`/realtime-spike`는 이 목표 구조의 디버그 전단계로 유지합니다. `POST /api/realtime/client-secret`로 ephemeral credential만 발급하고, 인증 사용자/DB conversation/persistence 없이 Realtime 이벤트 형태와 저장 경계를 관찰합니다.

인증은 MVP 범위에 맞춰 seed user 기반 credentials 로그인과 HttpOnly JWT session cookie로 시작합니다. OAuth, email verification, WebAuthn, DB-backed session table은 초기 범위에서 제외하고, 서버 API는 `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`를 기준으로 확장합니다.

상세 의사결정은 [ADR 0001](docs/adr/0001-realtime-voice-agent-architecture.md)에 기록합니다.
Realtime WebRTC 이벤트 흐름과 앱 파생 상태 매핑은 [Realtime Lifecycle Notes](docs/realtime/realtime-lifecycle.md)에 정리합니다.

## 구현 범위

초기 MVP에서 구현할 범위입니다.

- 로그인/로그아웃
- 인증이 필요한 음성 채팅 화면
- OpenAI Realtime API WebRTC 연결
- 사용자 발화 중, AI 발화 중, 연결 중, 대기, 오류 상태를 표현하는 turn indicator
- Realtime data channel event 기반 실시간 transcript 표시
- 사용자/AI 최종 transcript 저장
- 로그인한 사용자의 대화 기록 목록과 상세 조회
- Docker Compose 기반 로컬 PostgreSQL 실행
- event reconciliation, idempotent 저장, 인증/데이터 경계에 대한 집중 테스트

## 미구현 사항

초기 MVP에서 의도적으로 제외하는 범위입니다.

- 서버 사이드 Realtime sideband connection
- tool calling과 외부 비즈니스 액션
- 장기 메모리 또는 세션 간 개인화
- 운영용 metrics dashboard, alerting, tracing 전체 구성
- 관리자 화면
- 운영 배포 자동화
- 정식 음성 정확도 benchmark suite

## 설계/구현 중 중점 둔 포인트

- OpenAI API key는 서버에서만 사용하고, 브라우저에는 짧은 수명의 Realtime credential만 전달합니다.
- delta event는 UI 반응성을 위해 사용하고, DB에는 final/done event 중심으로 저장합니다.
- Realtime usage를 가능한 범위에서 수집해 세션별 비용을 추적할 수 있게 합니다.
- 브라우저 음성 입출력은 WebRTC를 우선 사용합니다. raw WebSocket audio pipeline보다 구현 범위가 작고, media stream과 interruption 처리에 유리합니다.
- 각 대화 세션은 `conversationId`를 기준으로 관리하고, 개별 Realtime event는 event id로 중복 저장을 방지합니다.
- 한 커밋은 사람이 이해할 수 있는 단위로 유지하고, 중요한 의사결정은 README/ADR에 남깁니다.

## Realtime spike 결과

2026-07-01 로컬 WebRTC spike에서는 `gpt-realtime-2` 모델로 실제 마이크 발화 2턴과 assistant 응답 2턴을 확인했습니다. raw log는 로컬 `tmp/realtime-spike-events/`에 저장되며 커밋하지 않습니다.

- WebRTC에서는 microphone media track을 peer connection에 붙이면 별도 audio append client event 없이 VAD가 `input_audio_buffer.speech_started`, `input_audio_buffer.speech_stopped`, `input_audio_buffer.committed`를 발생시켰습니다.
- 사용자 최종 transcript와 input transcription usage는 `conversation.item.input_audio_transcription.completed`에서 확인했습니다.
- assistant 최종 transcript는 `response.output_audio_transcript.done`과 `response.done.response.output`에서 확인했고, response usage는 `response.done.response.usage`에서 확인했습니다.
- 사용자가 assistant 출력 중 다시 말하면 `output_audio_buffer.cleared`와 `conversation.item.truncated`가 발생했습니다. 현재 저장 모델은 raw event를 보존하고, 연결 가능한 assistant message를 `INTERRUPTED`로 표시합니다.
- durable transcript 저장은 단순 문자열 append가 아니라 `event_id`, `item_id`, `response_id`를 기준으로 turn/message를 묶어야 합니다.

## 구현 계획 / 진행 상태

1. [x] README/ADR에 구현 범위, 아키텍처, 미구현 사항을 정리합니다.
2. [x] DB/Auth/OpenAI/env/test/shadcn 의존성을 추가합니다.
3. [x] OpenAI Realtime WebRTC를 아주 작게 구현해 "안녕" 정도의 대화를 테스트하고 응답 포맷을 확인합니다.
4. [x] spike 결과를 README/ADR에 반영합니다.
5. [x] Prisma schema, migration, seed user를 추가합니다.
6. [x] JWT cookie 로그인 화면과 보호 라우트를 구현합니다.
7. [x] ChatGPT realtime voice 채팅 UX를 참고해 voice chat UI shell을 구현합니다.
8. [x] Realtime session API와 WebRTC client flow를 본 구현합니다.
9. [x] transcript 저장과 대화 기록 조회를 구현합니다.
10. [x] 집중 테스트와 최종 README 정리를 진행합니다.

## 추후 고려 사항

- tool calling, 서버 소유 정책 검증, 세션 모니터링이 필요해지면 server-side sideband connection을 추가합니다.
- 긴 대화의 context와 비용 증가를 제어하기 위해 truncation 또는 summary 전략을 도입합니다.
- 실제 마이크 환경, 억양, 배경 소음, 도메인 용어를 포함한 음성 평가셋을 만듭니다.
- session lifecycle, latency, usage, failure를 관찰할 수 있는 운영용 observability를 추가합니다.
