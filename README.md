# AI Companion

AI Companion은 사용자가 웹에서 AI 음성 에이전트와 실시간으로 대화하고, 인증 후 자신의 대화 기록을 다시 확인할 수 있는 웹 애플리케이션입니다.

이 프로젝트는 Product Engineer(FS) 과제 요구사항을 만족하는 것을 목표로 하되, 단순 데모가 아니라 실제 서비스 운영을 염두에 둔 MVP로 구현합니다. 로컬 실행 가능성, 인증, 대화 기록의 데이터 정합성, 동시 접속 사용자 분리, 비용과 정확도 관찰 가능성을 함께 고려합니다.

> 현재 상태: 이 문서는 구현 방향을 먼저 고정하기 위한 문서입니다. 런타임 의존성, Docker, DB schema, 인증, OpenAI Realtime API 구현은 이후 커밋에서 추가합니다.

## 목표

- 실시간 음성 대화를 할 수 있는 AI 음성 에이전트 서버를 개발합니다.
- 사용자는 웹에 접속해서 AI 음성 에이전트와 대화할 수 있습니다.
- 사용자와 AI가 대화 중 누구의 발화 차례인지 시각적으로 알 수 있습니다.
- 사용자와 AI의 대화 로그가 웹에 표시됩니다.
- 사용자는 인증을 통해 웹에서 자신의 AI 대화 기록을 확인할 수 있습니다.
- AI 음성 에이전트 서버는 여러 명의 동시 접속 사용자와 각각 독립적인 1:1 대화를 처리할 수 있습니다.

## 사용 방법

최종 로컬 실행 흐름은 다음과 같이 구성할 예정입니다.

```bash
npm install
cp .env.example .env.local
docker compose up -d
npx prisma migrate dev
npx prisma db seed
npm run dev
```

이후 브라우저에서 `http://localhost:3000`에 접속합니다.

PostgreSQL은 `docker-compose.yml`로 로컬에 띄우고, 웹 애플리케이션은 Next.js 개발 서버로 실행합니다.

## 주요 기술 스택

- 애플리케이션: Next.js 16, React 19, TypeScript
- UI: shadcn/ui, Tailwind CSS, lucide-react
- 음성 대화: OpenAI Realtime API over WebRTC
- 데이터베이스: PostgreSQL, Prisma
- 인증: Auth.js credentials flow
- 검증: zod
- 테스트: Vitest, Testing Library

## 구조 요약

브라우저는 사용자의 마이크 오디오를 캡처하고, Next.js 서버가 발급한 짧은 수명의 Realtime credential로 OpenAI Realtime API에 WebRTC 연결을 맺습니다. Next.js 서버는 OpenAI API key를 브라우저에 노출하지 않고, 인증된 사용자 기준으로 로컬 대화 레코드를 만들고 최종 transcript와 필요한 이벤트를 저장합니다.

각 음성 대화는 우리 DB의 `conversationId`를 기준으로 하나의 대화 세션으로 관리합니다. 이 대화는 `userId`에 소속되고, OpenAI Realtime의 session/call id와 연결됩니다. Realtime에서 들어오는 개별 event는 event id로 구분해 같은 transcript나 event가 중복 저장되지 않게 합니다.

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

## 구현 계획

1. README/ADR에 구현 범위, 아키텍처, 미구현 사항을 정리합니다.
2. DB/Auth/OpenAI/env/test/shadcn 의존성을 추가합니다.
3. OpenAI Realtime WebRTC를 아주 작게 구현해 "안녕" 정도의 대화를 테스트하고 응답 포맷을 확인합니다.
4. spike 결과를 README/ADR에 반영합니다.
5. Prisma schema, migration, seed user를 추가합니다.
6. Auth.js 로그인과 보호 라우트를 구현합니다.
7. ChatGPT realtime voice 채팅 UX를 참고해 voice chat UI shell을 구현합니다.
8. Realtime session API와 WebRTC client flow를 본 구현합니다.
9. transcript 저장과 대화 기록 조회를 구현합니다.
10. 집중 테스트와 최종 README 정리를 진행합니다.

## 추후 고려 사항

- tool calling, 서버 소유 정책 검증, 세션 모니터링이 필요해지면 server-side sideband connection을 추가합니다.
- 긴 대화의 context와 비용 증가를 제어하기 위해 truncation 또는 summary 전략을 도입합니다.
- 실제 마이크 환경, 억양, 배경 소음, 도메인 용어를 포함한 음성 평가셋을 만듭니다.
- session lifecycle, latency, usage, failure를 관찰할 수 있는 운영용 observability를 추가합니다.
