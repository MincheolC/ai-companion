---
status: Active
layer: business
owner: project
read_when:
  - terminology_check
  - business_rule_check
  - spec_lifecycle
update_when:
  - terminology_changes
  - business_rule_changes
  - spec_lifecycle_changes
---
# Terminology

이 문서는 AI Companion의 비즈니스, UI, API, 데이터 모델 용어의 기준입니다. README와 ADR에서 정한 제품 범위와 아키텍처 결정을 바탕으로 작성합니다.

## 용어 표기 원칙

- 사용자-facing 또는 domain 용어는 한국어를 우선합니다.
- code-facing name, API field, library/service name, protocol, file path, 표준 technical term은 영어 원형이 더 명확하면 그대로 씁니다.
- 같은 개념은 하나의 canonical term으로 통일합니다.
- OpenAI API 고유 이벤트명과 필드명은 원문을 유지합니다.
- 불확실한 용어는 확정하지 말고 `검토 중인 용어`에 기록합니다.

## 핵심 용어

| 용어 | 영문 / 코드명 | 정의 | 사용 범위 | 허용 별칭 | 금지 표현 | 관련 문서 |
| --- | --- | --- | --- | --- | --- | --- |
| AI Companion | AI Companion | 사용자가 웹에서 AI 음성 에이전트와 실시간 음성 대화를 하고 대화 기록을 조회하는 애플리케이션입니다. | README, UI, 문서 | 프로젝트, 앱 | 챗봇만으로 축소 표현 | README, ADR 0001 |
| AI 음성 에이전트 | AI voice agent | 사용자와 음성으로 대화하고 응답 음성을 생성하는 AI 상대입니다. | README, UI, API | 음성 에이전트, AI 에이전트 | 단순 STT/TTS 봇 | README, ADR 0001 |
| 실시간 음성 대화 | realtime voice conversation | 사용자의 마이크 입력과 AI의 음성 응답이 낮은 지연으로 이어지는 대화 경험입니다. | README, UI, 문서 | 음성 대화 | 파일 전사, 녹음 업로드 | README, ADR 0001 |
| 대화 세션 | conversation session | 우리 DB의 `conversationId`를 기준으로 관리하는 하나의 사용자-AI 1:1 음성 대화입니다. | DB, API, UI, 문서 | 음성 대화, conversation | OpenAI session과 혼용 | README, ADR 0001 |
| 대화 기록 | conversation history | 인증된 사용자가 `/conversations`에서 과거에 진행한 대화 세션 목록과 상세 transcript를 다시 조회하는 기록입니다. | README, UI, API | AI 대화 기록, 히스토리 | 로그만으로 축소 표현 | README |
| 동시 음성 테스트 | concurrent voice test | 서로 다른 인증 세션을 가진 2명이 동시에 `/voice-chat`에서 독립적인 1:1 음성 대화를 검증하는 수동 테스트입니다. | README, QA | 2명 동시 테스트 | 같은 브라우저 프로필 테스트 | README |
| 발화 차례 | turn | 현재 사용자가 말하는 중인지, AI가 말하는 중인지, 또는 대기 중인지를 나타내는 대화 상태입니다. | UI, 상태 모델 | turn, 발화 상태 | 턴 소유권 | README |
| transcript | transcript | 음성 입력이나 AI 음성 응답을 텍스트로 표현한 내용입니다. | UI, DB, API | 전사 텍스트, 대화 텍스트 | 번역문 | README, ADR 0001 |
| final transcript | final transcript | delta가 아니라 완료 이벤트 기준으로 확정된 transcript입니다. DB 저장의 기본 기준입니다. | DB, API, event 처리 | 최종 transcript | 실시간 delta | README, ADR 0001 |
| Realtime event | realtime event | OpenAI Realtime API data channel 또는 관련 API에서 들어오는 세션/음성/transcript/usage 이벤트입니다. | API, event 처리, DB | event | DB 이벤트와 혼용 | ADR 0001 |
| spike | spike | 본 구현 전에 OpenAI Realtime WebRTC의 실제 응답 포맷과 이벤트 흐름을 확인하는 최소 실험입니다. | 계획, ADR | 기술 검증 | PoC 전체 구현 | README, ADR 0001 |

## 엔티티 용어

| 용어 | 영문 / 코드명 | 정의 | 사용 범위 | 허용 별칭 | 금지 표현 | 관련 문서 |
| --- | --- | --- | --- | --- | --- | --- |
| 사용자 | user / `userId` | 인증을 통해 앱을 사용하는 사람입니다. 각 대화 세션의 소유자입니다. | Auth, DB, API, UI | 회원 | 고객, caller | README, ADR 0001 |
| 대화 세션 식별자 | `conversationId` | 우리 DB에서 하나의 대화 세션을 식별하는 id입니다. | DB, API, UI route | 로컬 conversation id | OpenAI session id | README, ADR 0001 |
| OpenAI Realtime session/call id | OpenAI session/call id | 우리 `conversationId`와 연결되는 OpenAI Realtime 측 session 또는 call 식별자입니다. `session.created` 등에서 확인 가능한 값은 conversation metadata 보강에 사용합니다. | API, DB, event 처리 | OpenAI session id, call id | conversationId | README, ADR 0001 |
| event id | event id | Realtime에서 들어오는 개별 event를 구분해 같은 transcript나 event가 중복 저장되지 않게 하는 식별자입니다. provider `event_id`가 없으면 browser `clientEventId`를 fallback으로 사용합니다. | event 처리, DB | provider event id, client event id | conversationId | README, ADR 0001 |
| Realtime credential | client_secret / ephemeral credential | 브라우저가 OpenAI Realtime API에 연결할 때 사용하는 짧은 수명의 credential입니다. `/api/realtime/sessions` 또는 spike API가 서버에서 발급하며, 서버의 OpenAI API key를 대체하지 않습니다. | API, 보안, README | ephemeral credential | OpenAI API key | README, ADR 0001 |
| 대화 메시지 | conversation message | 대화 세션 안에 저장되는 사용자 또는 AI의 최종 transcript 단위입니다. | DB, UI, API | 메시지 | raw event | ADR 0001 |
| raw realtime event | raw realtime event | debugging, reconciliation, 비용 분석을 위해 `RealtimeEvent`에 저장하는 원본 Realtime event입니다. 대화 메시지는 final/done event에서 별도로 파생합니다. | DB, event 처리 | raw event | 대화 메시지 | ADR 0001 |
| usage | usage | Realtime 응답이나 transcription 완료 이벤트에서 얻는 token/cost 추적용 사용량 정보입니다. | 비용 추적, DB, 로그 | 사용량 | 결제 금액 | README, ADR 0001 |

## 상태 용어

| 용어 | 영문 / 코드명 | 정의 | 사용 범위 | 허용 별칭 | 금지 표현 | 관련 문서 |
| --- | --- | --- | --- | --- | --- | --- |
| 대기 | `idle` | 대화 연결은 가능하지만 현재 사용자나 AI가 말하고 있지 않은 상태입니다. | UI state | idle | 종료 | README |
| 연결 중 | `connecting` | 브라우저가 Realtime 세션 또는 WebRTC 연결을 준비하는 상태입니다. | UI state | connecting | 로딩 전부 | README |
| 사용자 발화 중 | `user_speaking` | 사용자의 음성이 감지되어 사용자 turn으로 표시되는 상태입니다. | UI state | user speaking | 녹음 중만으로 축소 | README |
| AI 발화 중 | `ai_speaking` | AI 응답 음성이 재생 중인 상태입니다. | UI state | assistant speaking | 응답 완료 | README |
| 오류 | `error` | Realtime 연결, 인증, 저장, 권한 등으로 대화를 정상 진행할 수 없는 상태입니다. | UI state, API | 실패 | 장애 전체 | README |
| 종료됨 | `ended` | 사용자가 대화를 종료했거나 세션이 닫혀 더 이상 음성 대화가 진행되지 않는 상태입니다. | DB, UI | finished, closed | 삭제됨 | README, ADR 0001 |

## UI 용어

| 용어 | 영문 / 코드명 | 정의 | 사용 범위 | 허용 별칭 | 금지 표현 | 관련 문서 |
| --- | --- | --- | --- | --- | --- | --- |
| 음성 채팅 화면 | voice chat screen | 사용자가 AI 음성 에이전트와 대화하고 turn indicator와 transcript를 확인하는 화면입니다. | UI, README | 채팅 화면 | 랜딩 페이지 | README |
| turn indicator | turn indicator | 사용자 발화 중, AI 발화 중, 연결 중, 대기, 오류 상태를 시각적으로 보여주는 UI입니다. | UI | 발화 차례 표시 | 상태 배지만으로 축소 | README |
| 대화 로그 | conversation log | 현재 대화 세션의 사용자/AI transcript를 시간 순서대로 보여주는 UI 영역입니다. | UI | transcript list | 서버 로그 | README |
| 대화 기록 목록 | conversation history list | 로그인한 사용자가 이전 대화 세션들을 확인하는 목록 화면입니다. | UI | 히스토리 목록 | 전체 사용자 기록 | README |
| 대화 기록 상세 | conversation detail | 특정 대화 세션의 transcript와 메타데이터를 확인하는 화면입니다. | UI | 상세 화면 | raw event viewer | README |

## 기술 용어

| 용어 | 영문 / 코드명 | 정의 | 사용 범위 | 허용 별칭 | 금지 표현 | 관련 문서 |
| --- | --- | --- | --- | --- | --- | --- |
| WebRTC | WebRTC | 브라우저에서 microphone audio stream을 보내고 assistant audio stream을 받기 위한 Realtime 연결 방식입니다. | API, UI, ADR | WebRTC transport | WebSocket과 혼용 | README, ADR 0001 |
| data channel | data channel | WebRTC 연결에서 Realtime event를 주고받는 채널입니다. | API, event 처리 | Realtime data channel | audio stream | README, ADR 0001 |
| persistence queue | persistence queue | 브라우저가 Realtime data channel event를 짧게 buffer하고 batch로 `POST /api/conversations/[conversationId]/realtime-events`에 저장하는 client-side queue입니다. | event 처리, UI | 저장 queue, event queue | 서버 job queue | README, ADR 0001 |
| VAD | Voice Activity Detection | 사용자 발화 시작과 종료를 감지해 turn-taking을 돕는 기능입니다. | Realtime config, UI | voice activity detection | 음성 인식 전체 | ADR 0001 |
| sideband connection | sideband connection | 브라우저 외에 서버가 같은 Realtime session에 연결해 도구 호출, 정책 검증, 모니터링을 수행하는 확장 방식입니다. | 추후 고려 사항 | server-side sideband | 기본 MVP 연결 | README, ADR 0001 |
| HTTPS tunnel | HTTPS tunnel | 로컬 Next.js 개발 서버를 외부에서 접근 가능한 임시 HTTPS URL로 노출해 원격 기기와 브라우저 마이크 권한 테스트를 가능하게 하는 개발용 접속 경로입니다. | README, QA | tunnel | 운영 배포 | README |
| cloudflared tunnel | cloudflared tunnel | `cloudflared tunnel --url http://localhost:3000`로 만드는 Cloudflare quick tunnel입니다. 2명 동시 음성 테스트 편의 기능으로 사용합니다. | README, QA | quick tunnel | named tunnel, production tunnel | README |
| 검증 게이트 | verification gate | 변경 후 실행하는 `lint`, `test`, `build`, `audit`, `git diff --check`, Prisma validate/generate 같은 최종 확인 명령 묶음입니다. | README, QA | verify gate, 검증 명령 | 수동 클릭 테스트만으로 축소 | README |

## 금지하거나 피할 표현

| 표현 | 이유 | 대신 사용할 표현 |
| --- | --- | --- |
| OpenAI session을 conversationId라고 부르기 | 우리 DB의 대화 세션과 OpenAI 측 세션 식별자가 섞입니다. | OpenAI Realtime session/call id |
| event id를 대화 세션 id라고 부르기 | event id는 세션 안의 개별 이벤트 식별자입니다. | event id, provider event id |
| 서버 로그 | 사용자-facing 대화 기록과 운영 로그가 섞입니다. | 대화 로그, 대화 기록 |
| 챗봇 | 이 프로젝트는 텍스트 챗봇이 아니라 음성 에이전트가 중심입니다. | AI 음성 에이전트 |
| 실시간 전사 앱 | MVP의 목표는 전사만이 아니라 AI가 음성으로 응답하는 대화입니다. | 실시간 음성 대화 |

## 검토 중인 용어

| 항목 | 후보 표현 | 충돌 / 불확실성 | 판단 메모 | 관련 문서 |
| --- | --- | --- | --- | --- |
| 없음 | - | 현재 MVP 용어는 README, ADR, 구현 기준으로 확정했습니다. | 새 불확실성이 생기면 이 표에 추가합니다. | README, ADR 0001 |
