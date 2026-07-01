# 구현 계획 7: Voice Chat UI Shell

## Summary

`/voice-chat`를 인증된 사용자용 voice chat 화면으로 확장합니다. ChatGPT Voice Mode의 공식 UX 신호(웹 voice 시작, 마이크 권한, 하단 mute/unmute, 하단 exit, separate/focused voice mode)를 참고하되, 이번 단계는 **Local Mock shell**로 제한합니다. 실제 마이크 권한 요청, WebRTC 연결, Realtime session API, transcript 저장은 8번 이후로 남깁니다. 참고: [OpenAI Help Center Voice Mode FAQ](https://help.openai.com/en/articles/8400625-voice-mode-faq).

## Key Changes

- `/voice-chat`는 기존 보호 라우트와 logout을 유지하고, server component는 사용자 인증만 담당합니다.
- 새 client leaf component로 focused voice shell을 추가합니다.
  - 중앙 voice state indicator
  - 하단 controls: `Start`, `Mute/Unmute`, `End`
  - 상태: `idle`, `listening`, `muted`, `ended`
  - 버튼은 로컬 상태만 바꾸며 `fetch`, `getUserMedia`, WebRTC는 호출하지 않습니다.
- 대화 영역은 최종 UX 자리를 잡는 수준으로 구성합니다.
  - 현재 사용자 정보
  - session 상태
  - transcript timeline empty state
  - model/session placeholder는 표시하되 실제 session id나 event log는 만들지 않습니다.
- UI는 기존 shadcn `button/card/alert/input`와 lucide icons만 사용합니다.
  - 추가 shadcn primitive 설치는 하지 않습니다.
  - 실험용 spike의 raw event/debug panel은 `/voice-chat`로 옮기지 않습니다.
- 문서를 갱신합니다.
  - README/ADR의 7번을 완료 처리합니다.
  - README 현재 상태에 “voice chat UI shell은 local mock이며 실제 Realtime 연결은 다음 단계”라고 명시합니다.
  - `.codex/plans/2026070120_voice-chat-ui-shell.md`에 이번 계획을 남깁니다.

## Test Plan

- Component tests:
  - voice shell이 로그인 사용자 이름/이메일과 초기 `idle` 상태를 렌더링합니다.
  - `Start` 클릭 시 `listening` 상태와 종료 가능한 control이 보입니다.
  - `Mute`/`Unmute` 클릭 시 로컬 상태가 토글됩니다.
  - `End` 클릭 시 `ended` 상태가 됩니다.
  - 기존 logout button 동작 테스트를 유지합니다.
- Verification:
  - `npm run lint`
  - `npm run test`
  - `npm run build`
  - `npm audit --audit-level=moderate`
  - `git diff --check`
- Manual smoke:
  - seed 계정으로 로그인 후 `/voice-chat` 접근
  - start/mute/end가 네트워크 요청 없이 UI 상태만 바꾸는지 확인
  - logout 후 `/login` 이동 및 `/voice-chat` 재접근 차단 확인

## Assumptions

- 사용자가 선택한 기준은 `Focused Voice` 레이아웃과 `Local Mock` 동작 수준입니다.
- 이번 단계는 “최종 화면 골격”만 만들며 OpenAI API, 마이크 권한, peer connection, transcript persistence는 절대 추가하지 않습니다.
- `/realtime-spike`는 관찰/디버깅용으로 유지하고, `/voice-chat`는 사용자-facing shell로 분리합니다.
