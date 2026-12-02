# Scope

This is a functioning sandbox implementation, not completion of every commercial feature from the original brief. The user changed the deployment database to **Cloudflare D1**; the earlier PostgreSQL architecture was replaced and its financial tests rerun on D1.

Implemented: responsive landing/dashboard/checkout, Thai/English landing and navigation, themes, empty/loading/error states; registration, email tokens, login/reset/change password, TOTP, sessions/history; isolated stores/accounts, encrypted identifiers, masked display; scoped/revocable/rotatable API keys and IP allowlists; integer money, unique amount leases across tenants, cooldown, idempotency, expiry/cancel, synthetic matching, transaction records and atomic webhook outbox; requested REST routes, OpenAPI, playground, code examples, prompt generator; configurable plans and quota/store limits, plan request tickets, admin assignment/suspension/ticket management; signed webhooks with DNS/IP validation, retry/dead letter; Cloudflare Worker/D1 migrations and maintenance Cron.

Not implemented or not verified: authorized LINE secondary-device client, real QR/PIN/session/revocation, verified bank MIDs, parsers without provenance-matched samples, real bank notification ingestion, real-payment acceptance, bank identity verification, reconciliation against actual statements, commercial billing/renewals/coupons/trials/invoices, TOTP recovery codes, team membership administration, logo uploads, all checkout branding controls, complete translation of every form/help string, dedicated analytics/announcements/maintenance UI, production retention/legal decisions and a backup restore drill.

Subscription changes are requests followed by an explicit administrator action; there is no automatic charge. All plans keep real payments disabled. Admin cannot arbitrarily mark a payment as paid. Legal/privacy pages are drafts and state their missing operator details.

The dashboard shows at most 200 recent records for the table/chart and labels the limit. Overall counts and quota are database aggregates. The history API paginates 50 records. Landing prices are initial proposed plan defaults; workspace quotas/prices come from D1. Synchronize public pricing before operating a paid service.

There are no fabricated connected states, bank sender MIDs, successful production payments, user statistics, or claims of bank/LINE certification. A real PromptPay QR is not proof of payment; sandbox QR pages explicitly say not to transfer real money.
