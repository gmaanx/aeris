# Aeris

Aeris is a safety-first personal messaging agent in development. It defaults to silence, global pause, all groups disabled, and no paid or external AI use. Zalo integration uses unofficial ZCA-JS and may put an account at risk. No real account has been authenticated and no live messages have been sent.

## Requirements and local use

- Node.js 22.12+
- Windows: run `setup.bat`, then `start.bat`. `stop.bat` stops only a process identified on the configured port; `update.bat` fast-forward-updates a clean Git checkout and runs checks.
- Manual: `npm ci`, configure `.env`, then `npm run build:all` and `npm run start:prod`.
- `npm run typecheck`, `npm test`, `npm run build:all`, `npm audit`.
- `PROJECT_STATE.md` records actual implementation and verification; `docs/PREFLIGHT.md` records external research and pilot conditions.

## Configuration

Copy `.env.example` to `.env`. Keep `AERIS_GATEWAY=mock` unless an isolated test-account pilot has been explicitly approved. For production, use a unique admin password and session-encryption key; leave bind at `127.0.0.1` and access remotely only through private authenticated HTTPS, for example Tailscale Serve.

External AI requires both `AERIS_AI_ENABLED=true` and `AERIS_AI_ALLOW_EXTERNAL=true`, provider key, verified model ID, positive budget configuration in source, and per-group `externalAiAllowed=true`. Defaults disable all external AI and zero paid usage. Current Gemini pricing/model/privacy details remain unverified; do not enable Gemini until the owner verifies them. Groq can temporarily retain inference content for reliability/abuse unless ZDR is enabled.

## Current functionality and boundaries

The mock gateway supports local safety tests and dashboard controls. The real adapter is implemented against the verified zca-js 2.4.0 API but not live-tested. Session restore, listener retry, QR expiry, same-account mobile use, quote behavior, and account restrictions require isolated testing. Never bypass authentication or platform controls.

Production deployment scripts are under `deploy/`; they have not been exercised on a real Ubuntu host. `deploy/install.sh` creates a loopback-only systemd service and credentials; secure remote HTTPS/Tailscale still requires owner setup. No cloud account or paid resource has been created.

Do not expose the dashboard publicly or process a group through an external AI provider without appropriate consent. Controlled live pilot and primary-account use require explicit owner approval.
