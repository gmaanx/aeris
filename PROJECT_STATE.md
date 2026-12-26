# Aeris project state

Updated: 2026-12-26 (Asia/Saigon)

## Current phase
Aeris v0.3 pilot-readiness implementation is complete for offline/local verification. No real Zalo login, external provider call, message send, browser-device run, or deployment was performed.

## Workspace and toolchain
- Workspace: `D:\gmpty\aeris`; Node.js v22.14.0, npm 10.9.2.
- Version remains 0.2.0 (release tagging/version bump intentionally not done).
- TypeScript uses ESNext/bundler resolution because zca-js 2.4.0 root declaration shim fails under NodeNext.
- `.env` loads at startup; process environment overrides file. Production requires a non-empty admin password and session key, and binds loopback unless an explicit trusted public origin is configured.
- SQLite uses one connection, WAL, versioned `schema_migrations`, and closes on graceful shutdown.

## Implemented in this pass
- Interactive `setup.bat`/PowerShell first-run configuration: secure non-empty password prompt, weak-password warning, cryptographically random 32-byte session key, visible failures.
- Windows process manager with PID file, exact Aeris command-line identity, port collision refusal, health polling, visible logs, graceful stop with bounded force fallback, and update-time build avoidance when artifacts/source are unchanged.
- Owner-authenticated configuration API and dashboard panel for provider/model, budgets, instructions, context, safe mode and credential-presence indicators. Secrets are never returned to the browser; config writes are atomic mode 0600.
- Vietnamese deterministic intelligence improvements: accent-insensitive mention/safety matching, injection normalization, same-sender short-fragment coalescing, bounded recent buffers, relevance/context selection, already-answered detection restricted to assistant-labelled lines, complexity routing and low-confidence escalation.
- QR expiry now rejects/clears the pending login promise. Approval and agent send exceptions mark outbound outcomes UNKNOWN rather than leaving PENDING.
- Explicit trusted-origin support for private reverse proxies via `AERIS_PUBLIC_ORIGIN`; local CSRF/origin protections remain fail-closed.
- Dependency-free process metrics and soak harness: RSS, heap, CPU delta, startup/request latency, queue/seen counts and reconnect loop measurements.
- 180-scenario synthetic Vietnamese dataset, generator, evaluator and CLI with deterministic precision/recall/FPR/unsafe/latency/token accounting. Evaluation reports only observed deterministic decisions and labels model-required cases as `AI_REQUIRED`.

## Actual verification (local Windows)
- Baseline before edits: `npm test` 9 files/24 tests passed; typecheck, build and high-severity audit passed.
- Clean dependency install: `npm ci` passed; `npm audit --audit-level=high` passed with 0 vulnerabilities.
- Final `npm run typecheck`: passed.
- Final `npm run build:all`: passed; dashboard bundle generated successfully.
- Final `npm test`: **12 test files, 38 tests passed**.
- `npm run eval:vn`: 180 scenarios; accuracy 1.0, precision 1.0, recall 1.0, F1 1.0, false-positive rate 0, unsafe count/rate 0. These are deterministic-filter metrics only, not provider/model quality.
- Actual soak observations from the test run: RSS ~61.3 MB, heap ~12.95 MB, message-loop CPU delta 45.72%, 40-message loop ~34.79 ms, pending queue 0, startup ~0.01 ms, 10 reconnect loops max ~0.01 ms. These are local synthetic measurements, not production SLOs.
- Process manager status check: STOPPED. Batch files were not executed through a separate interactive Windows validation session.

## Known limitations and external blockers
- ZCA-JS is unofficial and carries account restriction risk. QR/session restore, reconnect, group synchronization and send behavior are compile-tested/mocked but not verified against a live account.
- External AI model availability, pricing, retention and quota headers were not verified. Unknown provider pricing remains a reason to keep paid budgets disabled until owner verification. Usage counters are process-local, not a billing ledger.
- No Playwright desktop/mobile tests were added or run; iPhone Safari compatibility is not claimed. No Linux VM/systemd/backup-restore execution was performed.
- Database migrations are version-tracked but the existing schema is still a compact local migration baseline, not a tested multi-release migration history.
- Dashboard is server-rendered static JS/CSS with API coverage; visual/browser E2E remains outstanding.

## Pilot checklist (owner approval required)
1. Use an isolated test Zalo account and authorize the unofficial SDK risk.
2. Start in monitor-only mode; synchronize groups and confirm every group remains disabled by default.
3. Review deterministic/evaluation logs using authorized group content only.
4. Enable one test group in APPROVAL mode; verify expiry, takeover and kill switch.
5. Approve a controlled send only after reviewing the exact draft and gateway state.
6. Move to SMART mode only after precision/safety review; keep budgets and safe mode explicit.
7. Disconnect/reconnect, restore session and verify recovery; stop immediately on unexpected behavior.

No real account was authenticated and no real message was sent during this work.
