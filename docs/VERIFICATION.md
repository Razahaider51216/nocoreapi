# Verification — 2026-12-02

Windows x64; Node.js 26.13.0; Next.js 16.4.6; Prisma 6.19.3 with D1 adapter; workerd 2026-11-29 / Miniflare 5 compatibility conversion.

## D1 results

`npm test`: **21/21 passed** on isolated Miniflare D1 databases. Tests cover integer money, AES-GCM tenant binding/tamper rejection, idempotency conflict, concurrent shared-account amount collisions, all 50 slots exhausted and retained after cancellation, atomic sandbox matching/deduplication, late/wrong/cross-tenant events, auth/scopes/revocation, CSRF/email/admin authorization, login/session flags, TOTP replay, composite foreign keys, production denial, reader default deny, webhook HMAC/timestamp, private-IP SSRF denial, durable outbox/retry/dead letter, concurrent quota, checkout expiry/secret minimization, nested reader-status endpoint, and **D1 batch rollback of an earlier write when a later constraint fails**.

Financial writes use a single SQL statement plus SQLite triggers; security-sensitive multi-step changes use D1 `batch`. Prisma's D1 adapter warns that its own implicit/interactive transactions are ignored. The application does not rely on those for financial atomicity.

Live Cloudflare D1 was created and four migrations applied successfully. Verified 23 tables including platform/migration tables and four seeded plans. The master encryption key was stored directly in a Cloudflare Secret without disclosing its value.

`npm run check` passed. The hardened `npm run cf:build` passed; a byte scan of `.open-next` found zero matches for the actual local master key. A full HTTP smoke flow on the built Worker/workerd plus local D1 passed: public pages, signup, token verification/replay rejection, session/CSRF, store/account/key, idempotent bill/QR, synthetic matching, unavailable reader, password change and logout. `npm audit` reports no known vulnerabilities after patched dependency overrides.

## Earlier checks and limits

Before the user requested D1, the equivalent 20 core tests and an HTTP smoke flow passed on PostgreSQL; those are historical results and do not establish the new runtime's correctness. A browser checked landing/docs/registration at mobile 375 and desktop 1425 widths, language and theme controls, with no horizontal overflow. Protected dashboard UI interactions were not exhaustively browser-tested.

Webhook queue tests use an injected test transport and do not establish external HTTPS delivery. A second client tests shared persisted outbox visibility, not an operating-system crash. No live SMTP/LINE/bank transaction, real payment authorization, commercial billing, backup restoration, 24-hour operation or full legal review is claimed.

Fixture data and logs are synthetic; local runtime files remain in ignored `.local`/`.wrangler`. No real customer data or credentials belong in the source ZIP. GitHub publication and live Worker acceptance must be reported from actual deployment results, not this build record alone.
