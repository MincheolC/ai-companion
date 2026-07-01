# 구현 계획 3: OpenAI Realtime WebRTC Spike

## Summary

README/ADR의 3번만 구현한다. 인증/DB/저장 없이 `/realtime-spike`에서 OpenAI Realtime WebRTC 연결을 만들고, “안녕” 텍스트 이벤트와 실제 마이크 발화를 모두 테스트할 수 있게 한다. 목적은 최종 UX가 아니라 응답 이벤트 포맷, assistant audio 수신 방식, transcript/turn/usage 후보 이벤트를 확인하는 것이다.

## Key Changes

- 서버 API:
  `POST /api/realtime/client-secret` Route Handler를 추가한다. 서버에서만 `OPENAI_API_KEY`를 읽고 `POST https://api.openai.com/v1/realtime/client_secrets`를 호출해 ephemeral key만 브라우저에 반환한다.
  세션 config는 `type: "realtime"`, `model: process.env.OPENAI_REALTIME_MODEL ?? "gpt-realtime-2"`, output voice `marin`, 짧은 한국어 응답 instructions로 고정한다.

- WebRTC spike 화면:
  `/realtime-spike` 페이지와 leaf client component를 추가한다. client는 ephemeral key를 받은 뒤 `RTCPeerConnection`, `getUserMedia({ audio: true })`, remote audio element, `oai-events` data channel을 구성하고 `https://api.openai.com/v1/realtime/calls`에 SDP offer를 전송한다.
  연결 후 `안녕` 버튼은 `conversation.item.create`로 `input_text: "안녕"`을 보내고 `response.create`로 응답을 시작한다. 사용자는 마이크로도 직접 “안녕”을 말할 수 있다.

- 응답 포맷 관찰:
  data channel message를 모두 raw event log로 쌓고, `session.created/updated`, `input_audio_buffer.speech_started/stopped`, `conversation.item.input_audio_transcription.completed`, `response.output_audio_transcript.delta/done`, `response.output_text.delta/done`, `response.done`, `rate_limits.updated`를 별도 summary state로 추출한다.
  `response.done`에서는 가능한 경우 usage와 output item 구조를 화면/console에서 확인 가능하게 둔다.

- 안전한 경계:
  API key는 browser bundle에 절대 노출하지 않는다. `lib/env.ts`는 build-time secret 요구를 피하기 위해 route handler 안에서 request-time으로만 사용하거나, 별도 lazy helper로 읽는다.
  DB, Prisma schema, Auth.js, conversation persistence, sideband connection, tool calling은 추가하지 않는다.

## Test Plan

- 자동 검증:
  `npm run lint`, `npm run test`, `npm run build`, `npm audit --audit-level=moderate`.
- 단위 테스트:
  raw Realtime event에서 transcript delta/done, input transcription completed, response.done usage를 추출하는 pure helper를 추가하고 Vitest로 fixture 기반 테스트를 작성한다.
- 수동 spike 검증:
  `.env.local`에 실제 `OPENAI_API_KEY`를 넣고 `npm run dev` 실행 후 `http://localhost:3000/realtime-spike`에서 연결한다.
  브라우저에서 마이크 권한을 허용하고, `안녕` 버튼 또는 실제 음성 “안녕”으로 assistant audio가 재생되는지, raw event log에 `response.done`과 transcript 관련 이벤트가 남는지 확인한다.

## Assumptions

- WebRTC 연결은 공식 문서의 ephemeral token flow를 따른다: 서버가 `/v1/realtime/client_secrets`로 ephemeral key를 만들고, 브라우저가 그 key로 `/v1/realtime/calls`에 SDP offer를 보낸다. 근거: [OpenAI Realtime WebRTC guide](https://developers.openai.com/api/docs/guides/realtime-webrtc).
- local reference의 GA migration 지침대로 beta header는 쓰지 않고, `/v1/realtime/client_secrets`, `/v1/realtime/calls`, `response.output_audio_transcript.*`, `response.done` 계열 이벤트를 기준으로 구현한다.
- spike 결과 문서화는 README 구현계획 4번에서 별도 커밋으로 처리한다.
