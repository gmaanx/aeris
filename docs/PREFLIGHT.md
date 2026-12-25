# Preflight feasibility notes

Research snapshot: 2026-12-25. External web content and issue reports are not guarantees of behavior.

## ZCA-JS

The requested `dev-marshmallow/zca-js` repository currently points its README to the active `RFS-ADRENO/zca-js` implementation. The library explicitly calls itself unofficial and warns of account lock/ban risk.

Documented features: QR login, app-managed cookie/imei/userAgent login, `getAllGroups`, message listener events, group/direct thread types, self-message flag, text sending and quote argument. The README says one web listener can run per account and that opening Zalo in a browser may stop that listener.

Not verified: reliable automatic reconnect, session-expiration refresh/recovery, message replay boundaries after reconnect, or safe simultaneous access by a mobile client and server session. Cookie persistence is the application's responsibility; encrypted storage does not make credentials risk-free.

At snapshot: npm registry reports zca-js 2.4.0 and Node >=18. Aeris uses a newer Node 22.14 runtime, but will not bind a live adapter until its API/types and isolation tests are verified. Current upstream open reports include current libzproto sync compatibility (issue #407; PR #408 is unmerged) and node16/nodenext declaration resolution (PR #410 unmerged). Do not use sync/history APIs for initial functionality.

Sources:
- [Repository](https://github.com/dev-marshmallow/zca-js)
- [Official docs](https://zca-js.tdung.com/en/)
- [QR login](https://zca-js.tdung.com/en/auth/login-with-qrcode.html)
- [Cookie login](https://zca-js.tdung.com/en/auth/login-with-cookie.html)
- [Groups](https://zca-js.tdung.com/en/apis/getAllGroups.html)
- [Message listener](https://zca-js.tdung.com/en/listeners/message.html)
- [Send message](https://zca-js.tdung.com/en/apis/sendMessage.html)
- [Issue 407](https://github.com/RFS-ADRENO/zca-js/issues/407)
- [PR 408](https://github.com/RFS-ADRENO/zca-js/pull/408)
- [PR 410](https://github.com/RFS-ADRENO/zca-js/pull/410)
- [npm metadata](https://registry.npmjs.org/zca-js/latest)

## AI / hosting / private access

- Groq: official model/pricing and limit pages show plan/model-dependent prices and quotas; account-specific limits may differ. The data page reports inference inputs/outputs not retained by default but allows temporary retention up to 30 days unless ZDR is enabled; metadata is retained, with separate batch/fine-tuning behavior. Do not send sensitive group material without explicit owner consent and a data-handling review.
- Gemini: authoritative current pricing/quota/privacy pages were blocked by redirects during this snapshot. Values remain unverified and are not hard-coded. AI is disabled by default.
- Oracle Cloud Free: service-specific limits and capacity apply; free capacity is not guaranteed, Always Free-only service does not provide an SLA. No resource has been created.
- Tailscale Personal pricing page reports a zero-cost plan with plan-specific limits; suitability for business use must be checked. Tailscale says solution traffic is end-to-end encrypted but account/device/network metadata still exists.

Sources:
- [Groq models](https://console.groq.com/docs/models)
- [Groq rate limits](https://console.groq.com/docs/rate-limits)
- [Groq data handling](https://console.groq.com/docs/your-data)
- [Oracle Free Tier](https://www.oracle.com/cloud/free/)
- [Oracle FAQ](https://www.oracle.com/cloud/free/faq/)
- [Tailscale pricing](https://tailscale.com/pricing)
- [Tailscale privacy](https://tailscale.com/privacy-policy)
- [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing)
- [Gemini data privacy](https://ai.google.dev/gemini-api/docs/data-privacy)

## Acceptance gates before any pilot

1. Isolated test account only, approved by owner; no CAPTCHA/auth bypass.
2. Observe real event normalization and self-message detection without sending.
3. Verify QR expiry, manual restart, disconnect, reconnect, session invalidation, dedupe and stale-event handling.
4. Verify group ID stability and fail-closed authorization; all groups OFF on import/start.
5. Approval-mode controlled send first; unknown outcomes never auto-retry.
6. Verify owner takeover manually if event-level detection cannot be trusted.
7. Document account risk and get a separately explicit live-pilot authorization before connecting.
