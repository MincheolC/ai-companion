# 구현 계획 6: JWT Cookie 로그인 화면과 보호 라우트

## Summary

README/ADR의 6번만 구현한다. 기존 JWT auth API를 사용해 `/login` 화면을 만들고, `/voice-chat`를 인증 필요 라우트로 둔다. 실제 voice chat UI, Realtime 본 구현, 대화 저장은 다음 단계로 남긴다.

## Key Changes

- 라우팅을 정리한다.
  - `/`는 인증 상태에 따라 `/voice-chat` 또는 `/login`으로 redirect한다.
  - `/login`은 공개 로그인 화면이다. 이미 로그인된 사용자는 `/voice-chat`로 redirect한다.
  - `/voice-chat`는 server component에서 `getCurrentUser()`로 보호하고, 비로그인 사용자는 `/login?next=/voice-chat`로 redirect한다.

- 로그인 UI를 추가한다.
  - `react-hook-form`, `@hookform/resolvers`, 기존 `loginRequestSchema`로 email/password form validation을 구성한다.
  - 제출 시 `POST /api/auth/login`을 호출하고 성공하면 safe internal `next` 경로 또는 `/voice-chat`로 이동한다.
  - invalid credentials, invalid config, network error를 inline error로 표시한다.
  - shadcn CLI로 최소 UI primitive를 추가한다: `button`, `input`, `card`, `alert`.

- 보호된 shell을 추가한다.
  - `/voice-chat`는 인증된 사용자 정보와 logout control만 제공하는 최소 shell로 둔다.
  - logout control은 `POST /api/auth/logout` 후 `/login`으로 이동한다.
  - voice chat controls, Realtime session API, transcript persistence는 구현하지 않는다.

- 문서를 갱신한다.
  - README/ADR 진행 상태에서 6번을 완료 처리한다.
  - README 사용 방법에 `AUTH_SECRET` 생성 예시와 seed demo 계정 로그인 흐름을 짧게 추가한다.
  - `.codex/plans/2026070119_login-protected-route.md`에 이번 계획을 남긴다.

## Interfaces

- Public pages:
  - `GET /login`
  - `GET /voice-chat`
- Existing auth APIs reused:
  - `POST /api/auth/login`
  - `POST /api/auth/logout`
  - `GET /api/auth/me`
- Internal helper:
  - safe post-login redirect helper를 추가해 `next`가 내부 relative path일 때만 허용하고, 그 외는 `/voice-chat`로 fallback한다.

## Test Plan

- Unit/component tests:
  - safe redirect helper: `/voice-chat` 허용, absolute URL 또는 `//evil.com` fallback
  - login form: invalid email/password validation, failed login error rendering
  - logout button: successful logout 후 `/login` navigation

- Verification:
  - `npm run lint`
  - `npm run test`
  - `npm run build`
  - `npm audit --audit-level=moderate`
  - `git diff --check`

- Manual smoke:
  - `docker compose up -d`
  - `npx prisma db seed`
  - `AUTH_SECRET=$(openssl rand -base64 32) npm run dev`
  - `/voice-chat` 비로그인 접근 시 `/login?next=/voice-chat` redirect 확인
  - `demo1@example.com / password1234` 로그인 후 `/voice-chat` 접근 확인
  - logout 후 `/login` 이동 및 `/voice-chat` 재접근 차단 확인

## Assumptions

- 보호 라우트는 `/voice-chat`로 고정한다.
- 이번 단계는 인증 UX와 route protection만 다룬다.
- root landing page는 만들지 않고 앱 진입 redirect로 대체한다.
- seed 계정은 로컬 개발용이며 화면에는 비밀번호를 노출하지 않는다.
