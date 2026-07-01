# 구현 계획 10: 집중 테스트와 최종 README 정리

## Summary

MVP 마지막 단계로 README를 최종 실행/검증 문서로 정리하고, 2명 동시 음성 테스트를 위해 `cloudflared` 기반 HTTPS tunnel 흐름을 추가한다. 기능 코드는 확장하지 않고 문서, 편의 script, 용어 정리, 검증 gate에 집중한다.

## Scope

- README에 prerequisites, local setup, DB migration/seed, Realtime voice smoke, 2명 동시 테스트, `/realtime-spike` debug flow, 최종 검증 gate를 정리한다.
- README에 전체 시스템 아키텍처 Mermaid flowchart와 voice chat happy path sequence diagram을 추가한다.
- `docs/business/terminology.md`에 tunnel, 동시 음성 테스트, 검증 gate, persistence queue 용어를 반영하고 확정된 용어를 `검토 중인 용어`에서 정리한다.
- `package.json`에 `tunnel`, `verify` script를 추가한다.
- ADR 구현 순서의 phase 10 상태를 완료로 맞춘다.

## Non-Goals

- Realtime 연결, persistence, history 기능 코드는 변경하지 않는다.
- `cloudflared` named tunnel, Cloudflare 계정 설정, 운영 배포 설정은 추가하지 않는다.
- 새 npm dependency는 추가하지 않는다.

## Verification

- `npm run verify`
- `npx prisma validate`
- `npx prisma generate`
- `git status --short`

## Manual Smoke

- 로컬 단일 사용자: login -> `/voice-chat` -> Start -> 음성 응답 -> End -> `/conversations` 기록 확인.
- 2명 동시 사용자: `npm run dev`와 `npm run tunnel` 실행 -> tunnel HTTPS URL에서 서로 다른 계정으로 접속 -> 동시에 `/voice-chat` 시작 -> 각 계정 history 분리 확인.
- `/realtime-spike`: raw event 관찰과 `tmp/realtime-spike-events/` 저장 흐름이 디버그 용도로 유지되는지 확인.
