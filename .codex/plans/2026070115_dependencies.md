# 구현 계획 2: 기반 의존성 및 최소 설정 추가

## Summary

README/ADR의 2번 항목을 구현한다: DB, Auth.js, OpenAI, env, test, shadcn 기반을 추가하되 Prisma schema, 로그인 구현, Realtime API 구현, UI 컴포넌트 추가는 다음 단계로 남긴다. 로컬 PostgreSQL 실행을 위해 Docker Compose foundation도 함께 추가한다.

## Key Changes

- 런타임 의존성 추가:
  `@prisma/client@7.8.0`, `@prisma/adapter-pg@7.8.0`, `pg@8.22.0`, `next-auth@5.0.0-beta.31`, `@auth/prisma-adapter@2.11.2`, `openai@6.45.0`, `zod@4.4.3`, `@next/env@16.2.9`, `bcryptjs@3.0.3`, `react-hook-form@7.80.0`, `@hookform/resolvers@5.4.0`, `lucide-react@1.22.0`, `class-variance-authority@0.7.1`, `clsx@2.1.1`, `tailwind-merge@3.6.0`, `tw-animate-css@1.4.0`, `sonner@2.0.7`.
- 개발 의존성 추가:
  `prisma@7.8.0`, `@types/pg@8.20.0`, `vitest@4.1.9`, `@vitejs/plugin-react@6.0.3`, `jsdom@29.1.1`, `@testing-library/react@16.3.2`, `@testing-library/dom@10.4.1`, `@testing-library/jest-dom@6.9.1`, `vite-tsconfig-paths@6.1.1`.
- shadcn 초기화:
  `npx shadcn@4.12.0 init --yes --template next --preset nova`를 실행해 `components.json`, `lib/utils.ts`, shadcn-compatible CSS token foundation만 만든다. `components.json`의 `baseColor`는 `neutral`로 확인한다. `shadcn add`로 실제 UI 컴포넌트는 아직 추가하지 않는다.
- env/test foundation:
  `.env.example`과 `.env.test`에 `DATABASE_URL`, `AUTH_SECRET`, `AUTH_URL`, `OPENAI_API_KEY`, `OPENAI_REALTIME_MODEL=gpt-realtime-2`를 둔다.
  `vitest.config.mts`와 `vitest.setup.ts`를 추가하고, `package.json`에 `test`, `test:watch` scripts를 추가한다.
- env validation은 `lib/env.ts`로 준비하되 아직 앱 entrypoint에서 import하지 않는다. 빌드는 실제 secret 없이 통과해야 한다.
- Docker Compose foundation:
  `postgres:17-alpine` 서비스를 추가하고 host `54322`를 container `5432`에 매핑한다. 개발 DB는 `ai_companion`, 테스트 DB는 init SQL로 `ai_companion_test`를 만든다.
- audit override:
  `@hono/node-server@1.19.13`, `postcss@8.5.16` overrides를 추가해 Prisma/Next 하위 의존성의 moderate advisory를 안전한 패치 버전으로 고정한다.

## Test Plan

- `npm install ...` 후 `package-lock.json` 갱신 확인.
- `npm run lint`
- `npm run test`
- `npm run build`
- `npx prisma --version`
- `docker compose config`
- `npm audit --audit-level=moderate`
- `git status --short`로 변경 범위가 package/env/test/shadcn foundation에 한정되는지 확인.

## Assumptions

- Auth는 사용자가 선택한 `Auth.js v5 beta` 트랙으로 고정한다.
- Prisma schema, migration, seed user, Auth route, protected route, Realtime spike는 구현 계획 3번 이후에서 처리한다.
- OpenAI API key는 서버 전용 env로만 다루고 `NEXT_PUBLIC_` prefix를 쓰지 않는다.
