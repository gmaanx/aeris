# Aeris project state

Updated: 2026-12-25 (Asia/Saigon)

## Current phase
Phase 1 foundation and a minimal functional mock-backed mobile dashboard are implemented; the Zalo integration, AI providers and production deployment remain unimplemented. No real account actions have occurred.

## Workspace and toolchain
Workspace was empty and not a Git repository. Environment: Node.js v22.14.0, npm 10.9.2. Aeris dependency manifest now requires Node >=22.12. Versions resolve from manifest ranges; lockfile exists.

## Completed
- Preflight report in `docs/PREFLIGHT.md` with sources, risks, and pilot gates.
- Strict TypeScript ESM project setup, build/typecheck/test scripts.
- Mock gateway abstraction, normalized message types, fail-closed event engine, group whitelist, global activation/Kill Switch, dedupe, bounded pending/seen state, pre-send revalidation, no retry for unknown outcome, automation label.
- SQLite WAL store/schema plus persistent group repository and AES-256-GCM session envelope primitive.
- Zod environment config and minimum production secret checks; refuses `0.0.0.0` bind.
- Authenticated Fastify status/start/pause/kill/group list/update API (session cookie, rate limits, Helmet, request validation) backed by SQLite group repository. This is an early internal API, not deployment-reviewed auth.
- Minimal mobile-first Aeris dashboard with sign-in, live state, pause/start/kill, group mode controls, manifest, icon, static-only service worker; compiled assets are served by the Fastify process.
- Admin login uses scrypt password hash, HttpOnly/SameSite strict cookie, in-memory expiring session, login attempt throttling, origin check on unsafe requests. Session resets on restart. Not yet reviewed as deployment-grade auth.
- README and this state file.

## Verified risks/decisions
- ZCA-JS is unofficial, explicitly warns of account restriction risk. Docs demonstrate QR, group listing, message listener, self flag, send, quote; there is no verified recovery guarantee, and mobile/server concurrency is unknown. One listener per account documented.
- Upstream open reports at snapshot include libzproto sync compatibility and declaration resolution; avoid history/sync feature until resolved. Detailed references in `docs/PREFLIGHT.md`.
- AI stays disabled and no provider integration exists. Current Gemini official details were not accessible for verification. Groq data policy requires owner consent and careful retention review.
- No cloud resources, paid services, real login, or live message sending were used.

## Latest actual verification
- `npm run typecheck`: passed.
- `npm test`: passed; 4 test files, 14 tests.
- `npm run build:dashboard`: passed (Vite 7.3.8; small generated bundle).
- `npm run build`: passed.
- `npm audit`: 0 vulnerabilities after updating Vitest and removing unused vulnerable static plugin.
- No end-to-end GUI, Zalo integration, deployment or performance tests have run.

## Pending / known limitations
- No real ZCA-JS adapter, QR flow, session persistence integration, group sync, recovery, or capability trial.
- Dashboard is plain JS/CSS rather than React; current visual/app/API tests are local, not browser E2E or real iPhone Safari tests. SSE, migration runner, approval inbox, AI provider, context/memory, schedules, full rate limits, owner takeover UI, deployment/backup/rollback scripts are absent.
- API currently uses a static bearer password and does not yet implement browser-safe login/CSRF/session lifecycle. Do not expose publicly.
- Core per-group pending work now cancels an older decision when newer context arrives; tests verify the older response cannot send. This is cancellation-based serialization, not a durable ordered queue.
- No full model-output validation, response policy/risk classifier, or measured quality/latency/resource data.

## Next steps
1. Add real versioned migration runner and durable audit/processed-message repositories.
2. Add approval workflow and owner takeover controls; test persistence/API against live Fastify instance.
3. Finish hashed asset/PWA routing review and test mobile browser behavior.
4. Re-verify Gemini/Groq model and data handling before provider module.
5. Only then implement real ZCA adapter behind isolated interface, without live authentication until an approved test-account pilot.
