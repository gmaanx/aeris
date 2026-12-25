# Aeris project state

Updated: 2026-12-25 (Asia/Saigon)

## Current phase
Aeris v0.2 offline-feasible foundation is implemented. Live Zalo/provider calls, browser E2E, pilot, and deployment remain unverified. No real account actions were performed.

## Workspace and toolchain
- Workspace: `D:\gmpty\aeris`; Node.js v22.14.0, npm 10.9.2.
- Version: 0.2.0. Runtime dependencies include ZCA-JS 2.4.0, Groq SDK and Gemini SDK.
- TypeScript uses ESNext/bundler resolution because zca-js 2.4.0 root declaration shim fails under NodeNext.
- `.env` loads at startup; process environment overrides file. Production requires strong admin password and session key, and binds only loopback.
- Single SQLite connection used by app and closed on graceful shutdown.

## Implemented
- Mock and real ZCA-JS adapter, selected with `AERIS_GATEWAY=mock|zalo`, default mock and no silent fallback.
- ZCA QR callbacks/expiration, AES-GCM encrypted session restore, group list/info sync, message event normalization, best-effort reconnect events, quote-field cache and SDK logout. No real account tested.
- Deterministic silence/sensitive/injection handling; structured AI decision validation; Groq/Gemini adapters, provider timeout/circuit cooldown/fallback, configurable models, bounded requests and cost blocks. External AI disabled; zero budget blocks by default.
- Durable processed IDs, outbound outcomes, isolated context, approvals with expiry, takeover state, audit logs, retention cleanup and SQLite WAL.
- Fail-closed group auth, global kill/pause, config revisions, pending cancellation, rate caps, no blind send retry, automation label.
- Dashboard controls for status, group search/sync/modes/takeover/context clear, QR/login/reconnect/logout, approvals and sanitized event logs. PWA static caching excludes APIs.
- Cookie session auth with scrypt, HttpOnly/SameSite, expiring in-memory sessions, rate limiting, CSRF token and origin validation.
- Windows batch workflows; Linux systemd/install/update/rollback/backup/restore scripts; GitHub Actions CI.

## Research and key caveats
- See `docs/PREFLIGHT.md`. ZCA-JS is unofficial and carries account restriction risk. SDK listener reconnect behavior is best effort; mobile coexistence and session expiry are not guaranteed. No live login, sending, or capability trial.
- Gemini current model/pricing/privacy details were not verified in this environment; `GEMINI_MODEL` must be owner-configured. Groq can temporarily log inference content up to 30 days for reliability/abuse unless ZDR is set. Require consent before enabling group AI.
- Groq cost estimate only covers verified production OSS 20B/120B IDs; unknown model cost is unpriced. Zero paid budget defaults remain.
- Tailscale/Oracle hosting availability and service/plan eligibility are owner-dependent; no account/resource provisioned.

## Latest actual verification (local Windows)
- Baseline after `npm ci`: typecheck, 14 tests, dashboard/backend builds passed; audit 0.
- Final clean `npm ci`: passed. `npm run build:all` passed; `npm run typecheck` passed; `npm test` passed: 9 test files, 24 tests; `npm audit --audit-level=high` passed with 0 vulnerabilities.
- Test run ~1.4s; build under one second per command. Not a production resource or stability measurement.
- No browser E2E, iPhone Safari, Windows batch execution, Linux service lifecycle, backup/restore, live SDK/provider, or deployment test.

## Known limitations
- ZCA QR callback and all remote behavior compile but are not verified against a live account. Group names are display only; IDs are authorization boundary. Quote reply requires original fields in bounded in-memory cache and fails closed if absent.
- Sessions expire in memory on app restart. SDK logout is best-effort; account-wide device revocation not claimed.
- SQLite DDL is idempotent baseline, not a complete forward-migration framework. Backup/restore scripts are not executed on a disposable Linux host yet.
- Approval is consumed before send; unknown outcome stays consumed to avoid duplicate. No follow-up retry.
- Dashboard is plain JS/CSS; current tests are API/fixture checks, not browser E2E. Current OS CPU figure is aggregate busy-since-boot, not Aeris process CPU.
- AI usage/cost beyond returned Groq token usage is limited; no exact Gemini pricing or provider quota headers are enforced. GUI settings for credentials/model/budgets are not complete.
- Windows scripts are written but not executed in a dedicated environment; stop script may force terminate after process identity checks.

## Next steps
1. Run Playwright desktop/mobile flows including login, CSRF, groups, approvals, assets.
2. Test batch files on Windows and systemd/backup/restore in disposable Linux VM; fix paths/permissions.
3. Verify Gemini model, pricing, retention and account quotas before enabling a configured model.
4. Run authorized isolated test-account QR monitor-only pilot, then approval-mode validation. Do not use primary account or send live messages before explicit approval.
