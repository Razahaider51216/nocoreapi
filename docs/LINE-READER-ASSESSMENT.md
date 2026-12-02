# LINE Secondary Device Reader assessment

Inspected 2026-12-02. Decision: **UNAVAILABLE**. No connection to a real LINE account was attempted; no QR, PIN, session, verified bank MID, bank-message fixture, or successful receipt of funds is claimed.

## Evidence

| Candidate | Inspected revision / license | Observation | Decision |
|---|---|---|---|
| [LINEJS](https://github.com/evex-dev/linejs) | `d97c818462528db0cee6bd93997fcf519cedbf6c`, MIT | `packages/linejs/client/login.ts` exposes QR/PIN callbacks and token login. `base/polling/mod.ts` calls `talk.sync` with revision and limit; that call has no bank-MID filter. | Not installed as a provider. Source license does not prove LINE service authorization or bank-scoped access. |
| [CHRLINE](https://github.com/DeachSword/CHRLINE) | `3ee320668e2da6fc04b50e2054b880e86d23434d`, BSD-3-Clause | README describes a debugging client. `CHRLINE/poll.py` fetches account operations using revision/count and hands them to callbacks. | Not installed. No evidence of bank-only transport access or commercial service authorization. |
| [Official LINE Login](https://developers.line.biz/en/docs/line-login/overview/) | Live official documentation | Provides user authentication/profile information. | Does not document the requested personal bank-chat reader capability. |
| [Official Messaging API](https://developers.line.biz/en/docs/messaging-api/overview/) | Live official documentation | Events relate to interaction with the configured Official Account. | Not substituted for a personal secondary-device reader. |

Primary source files:

- [LINEJS QR/session implementation](https://github.com/evex-dev/linejs/blob/d97c818462528db0cee6bd93997fcf519cedbf6c/packages/linejs/client/login.ts)
- [LINEJS polling implementation](https://github.com/evex-dev/linejs/blob/d97c818462528db0cee6bd93997fcf519cedbf6c/packages/linejs/base/polling/mod.ts)
- [LINEJS MIT License](https://github.com/evex-dev/linejs/blob/d97c818462528db0cee6bd93997fcf519cedbf6c/LICENSE)
- [CHRLINE polling implementation](https://github.com/DeachSword/CHRLINE/blob/3ee320668e2da6fc04b50e2054b880e86d23434d/CHRLINE/poll.py)
- [CHRLINE BSD License](https://github.com/DeachSword/CHRLINE/blob/3ee320668e2da6fc04b50e2054b880e86d23434d/LICENSE)
- [LY Corporation Common Terms of Use](https://terms.line.me/line_terms)

Inference: filtering account-wide events after they reach the client does not meet the requirement to avoid reading unrelated personal/group messages. These inspected call sites do not establish a provider-enforced bank-only permission. This is a bounded source assessment, not a claim that no authorized private partnership could exist.

The cited terms contain software-use and data-handling restrictions. This assessment does not establish contractual permission for this SaaS. Obtain provider confirmation for the exact deployment/use case; an open-source license covers code licensing, not access to someone else's service.

## Implemented boundary

`src/lib/line/adapter.ts` defines a typed provider interface, explicit state names, bank-credit event shape, evidence validation and an operation allowlist. It intentionally has no successful provider implementation. `getReaderAdapter()` throws. Production payments are independently rejected by `createPayment`; the frontend cannot enable them.

`POST /api/line/{connect,refresh,reconnect,cancel,disconnect}` authenticates and checks store ownership, then returns HTTP 503 `READER_UNAVAILABLE`. Disconnect does not falsely report provider revocation. No LINE credentials are stored, and no reader workers are running. The Connection Center shows the real unavailable state and no QR/PIN dialog.

## Exact dependencies before further implementation

1. Authorized secondary-device SDK/client with versioned protocol documentation and permission covering multi-tenant commercial server use.
2. Evidence that its transport can restrict retrieval to verified bank senders before unrelated chats are delivered, without mark-read side effects. Otherwise this architecture remains unavailable under the supplied privacy requirement.
3. Build-matched sender MIDs and independently verified Official Account metadata. Display names, avatars and `@handles` are insufficient; none are invented here.
4. Redacted incoming/outgoing/non-payment bank-message captures with sender provenance, timestamp/timezone, destination-account precision, unique message/reference IDs, and permitted test transactions.
5. Session revocation/health semantics and permitted storage policy.
6. Real authorized transaction tests for each enabled bank, including duplicates, delay, missing fields and ambiguous matches.

No generic regex bank parser is presented as correct without these captures. No mobile bridge, SMS, email bank reader, bank API, Ryzex API or security bypass was substituted.

## Future credential lifecycle

Reuse tenant-bound AES-256-GCM from `security.ts`, with random 96-bit IVs, authenticated tenant AAD and HKDF-separated keys; store the master key outside the database. An actual provider will also need encrypted refresh/secondary-device key material, per-store worker fencing and cancellation, one-use expiring login-link storage, challenge ownership, provider revocation and credential deletion. Those live-provider paths are **not implemented or tested** in this release. Current AES tests cover the shared primitive, not LINE session interoperability.
