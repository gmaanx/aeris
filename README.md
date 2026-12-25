# Aeris

Aeris is a safety-first personal messaging agent in development. Its default state is silent, disabled, and unable to send. Zalo connectivity uses an unofficial integration and can put an account at risk; no real login or live message has been performed.

## Status

See [PROJECT_STATE.md](PROJECT_STATE.md) for verified research, current phase, test results, and next steps. Phase 0 identified unresolved session recovery and same-account concurrency behavior plus open upstream compatibility reports. Production/live use is not ready.

## Development

Prerequisites: Node.js 22 LTS-compatible toolchain (preflight observed Node 22.14.0; package versions remain to be pinned).

Install dependencies with `npm ci`, create `.env` from `.env.example`, and set a unique `AERIS_ADMIN_PASSWORD` before non-test use. Start locally with `npm run dev`; production artifacts are built with `npm run build:dashboard` then `npm run build`. Run `npm test` and `npm run typecheck`.

Current build is deliberately mock-backed. Dashboard controls affect local agent state and disabled-by-default SQLite group rows; there is no Zalo connection or autonomous response integration yet. `AERIS_AI_ENABLED` is not wired to a provider and should remain false.

## Safety boundary

Do not authenticate a primary Zalo account, send live messages, enable paid AI, or create cloud resources as part of automated development. Autonomous messaging requires an isolated test-account trial, deliberate authorization, and successful safety verification. All groups must remain disabled by default. AI provider usage must remain off unless explicitly configured by the owner.
