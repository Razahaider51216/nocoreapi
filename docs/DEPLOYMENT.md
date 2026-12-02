# Cloudflare deployment

## Active architecture

Next.js is packaged by OpenNext for Cloudflare Workers. D1 is the only database. `wrangler.jsonc` identifies the user-requested Worker/account and the D1 database created for this project. Migrations live in `d1/migrations`; never use Prisma Migrate against D1.

Runtime secrets: `MASTER_KEY` (64 hex characters), `SMTP_URL`, `MAIL_FROM`. `APP_URL` is optional on a Worker; absent it uses the request's HTTPS origin. Keep secrets in Cloudflare secret bindings. A production master key was generated directly into a Cloudflare Secret without displaying or copying it into the source tree. Preserve it when deploying updates.

Workers Builds is connected to `Razahaider51216/nocoreapi`, branch `main`. Its existing deploy command `npx wrangler deploy` uses `build.command` from the configuration, which runs the sanitized OpenNext build. Migrations must be applied separately by an authorized operator before a schema-dependent deployment.

```sh
npm ci
npm run db:generate
npm run db:migrate:remote
npm run cf:deploy
```

Cron triggers run the application's D1 outbox/expiry maintenance every minute. No VPS process, PostgreSQL, Redis, or mobile notification bridge is required. LINE reading is still unavailable.

## Local development

`npm run setup`, `npm run db:migrate`, `npm run dev` starts Next development on port 3317 with a local D1 binding. `npm run cf:build` then `npm run cf:preview` tests the built Worker on port 3318. The local preview configuration is generated under ignored `.local`; it omits the deployment build hook to avoid rebuilding on every preview start.

`.dev.vars` supplies LOCAL_DEV and loopback APP_URL only for local preview. The production HTTPS check permits HTTP solely for that explicit local flag plus a loopback host. Do not upload `.dev.vars` to production.

OpenNext serializes dotenv files in its output. `scripts/cf-build.mjs` temporarily holds local dotenv inputs under ignored `.local`, removes app secrets from the child process environment, and restores files in `finally`. Never deploy a bundle containing actual local or production secrets.

## Windows runtime

This host needed Microsoft C++ runtime DLLs to run workerd. The app-local files were downloaded from the [Microsoft-documented framework package](https://learn.microsoft.com/en-us/windows/msix/msix-troubleshooting-guide) and the DLL signature verified as Microsoft/Valid. They are not part of the source archive.

```powershell
New-Item -ItemType Directory -Force .local | Out-Null
Invoke-WebRequest https://aka.ms/Microsoft.VCLibs.x64.14.00.Desktop.appx -OutFile .local/vclibs.zip
Expand-Archive .local/vclibs.zip -DestinationPath .local/vclibs
Get-AuthenticodeSignature .local/vclibs/msvcp140.dll
```

Do not bypass a failed certificate/signature check. Local scripts add this project-local runtime directory to their child PATH when present; no global runtime installation or Windows user/service was created.

## Email

Real email requires an SMTP provider and authorized sender address. Use TLS on the provider's supported submission port (typically 465/587), not SMTP port 25. Without SMTP, production does not pretend delivery succeeded: email remains in the retrying outbox and `/api/health` reports `not_configured`. Email verification remains required before creating store resources. Development mail files are never exposed through a production endpoint.

## Backup

`sh scripts/backup.sh` uses `wrangler d1 export` to an owner-only SQL file in ignored `backups/`. Keep an independent copy of MASTER_KEY in an operator-controlled secret manager; this repository intentionally contains no copy of the production key. Restore/export and Time Travel procedures require an actual operator drill; no restore test is claimed.

## Live reader restriction

Deploying to an environment named “Production” on Cloudflare does not enable real payment acceptance. Application stores remain Sandbox; database guards and API code reject production payments. Follow the provider/evidence requirements in the LINE assessment before any live reader implementation.
