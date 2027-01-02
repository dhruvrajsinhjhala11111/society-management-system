# RockPay — Threat Model (Phase 1)

Scope: TEST MODE payment simulator. No real money moves; no real card/UPI/bank credentials are ever collected. Assets = tenant data isolation, API key secrecy, webhook integrity, payment-state correctness, audit trail.

## Assets

- Merchant API secrets (HMAC signing keys) — must never be readable via API or logs.
- Cross-tenant payment/merchant data.
- Payment state machine integrity (a `failed` payment must never become `succeeded` via replay/duplicate callback).
- Webhook endpoint secrets and delivery authenticity.
- User credentials and sessions.
- Audit log integrity.

## Trust boundaries

1. Browser ↔ Express API (untrusted client; JWT bearer).
2. Merchant backend ↔ `/api/v1` (untrusted; API key + HMAC signature).
3. RockPay ↔ merchant webhook endpoints (untrusted URL; SSRF + forgery risk both ways).
4. Embedded checkout iframe ↔ parent page (cross-origin `postMessage`).
5. Simulator ↔ payment engine (internal; must be unreachable as a "prove payment" channel outside test mode).

## Threats & controls

| # | Threat | Vector | Control |
|---|---|---|---|
| T1 | Cross-tenant data access | Guessing `merchantId`/`paymentIntentId` in dashboard or v1 API | `tenantAccess` middleware verifies `MerchantMember` on every request; all queries include `merchantId` filter; dedicated tenant-isolation tests (Phase 9) |
| T2 | API key theft / abuse | Key leaked from merchant backend | Keys shown once, AES-256-GCM at rest, prefix-only lookup, scopes, rotation, revocation, `lastUsedAt` audit |
| T3 | Request forgery on v1 API | Replay/stolen signature | HMAC-SHA256 over method+path+timestamp+idempotencyKey+body hash; ±5 min timestamp window; `timingSafeEqual`; idempotency records prevent double-processing |
| T4 | Idempotency abuse / duplicate charges-equivalent | Retried POSTs | Unique `{merchantId, route, key}`; same key+diff payload → 409; payment intents carry `idempotencyKey` unique per merchant |
| T5 | Payment state manipulation | Duplicate/out-of-order simulator callbacks, direct status edits | Single transition service; controllers never write status; transition table enforced; terminal states immutable; one `payment.succeeded` event per transition |
| T6 | Refund fraud | Refund > captured, refund on failed payment | Server-side cumulative refund validation vs succeeded amount; refunds only from `succeeded` intents |
| T7 | SSRF via webhook URL | Merchant sets `http://169.254.169.254/…` or internal host | HTTPS-only outside localhost; resolve DNS and block private/loopback/link-local/metadata IPs at create AND delivery; no redirect following; egress timeout + size cap |
| T8 | Webhook forgery/replay | Attacker posts fake `payment.succeeded` to merchant | HMAC signature over raw body + timestamp header; document verification; dedupe by event ID |
| T9 | Hosted-checkout session abuse | Guessing `sessionToken`, replaying confirm | 128-bit+ random token, hashed at rest, expiry, single-use confirm, rate limit on confirm endpoint, outcome allowlist |
| T10 | Embedded checkout hijack | Malicious parent embedding / spoofed postMessage | Strict `event.origin` check against `allowedEmbedOrigins`, `event.source` check, no secrets in iframe messages, CSP `frame-ancestors` per merchant |
| T11 | XSS → token theft | JWT in `localStorage` | **Known risk.** Mitigations: React escaping, CSP, no `dangerouslySetInnerHTML`; roadmap: httpOnly cookie session migration. Acceptable for test mode only |
| T12 | CSRF | Cookie-based auth in future | If cookies adopted: SameSite=Strict/Lax + CSRF token on state changes. Currently Bearer header → CSRF not applicable |
| T13 | Brute force / credential stuffing | `/api/auth/login` | **Gap:** no rate limiting today — add `express-rate-limit` (Phase 2) |
| T14 | Secret leakage | Logs, error responses, git | Redacting logger (Phase 2); error middleware strips internals; `.env` gitignored; API key secrets never returned after creation; audit log excludes secrets |
| T15 | Mass assignment | Extra fields in register/update bodies | Explicit field whitelists in controllers (audit existing endpoints in Phase 2) |
| T16 | DoS | Large bodies, expensive queries | `express.json` limit already 20mb — reduce for v1 API; pagination on all list endpoints; rate limits |
| T17 | Simulator misuse | Using test outcomes to fake "real" payment claims | UI labels "TEST MODE" everywhere; docs state no real money moves; simulator routes gated to `mode: 'test'` merchants only |
| T18 | Admin abuse | Platform admin actions | `platform_admin` role separate from merchant roles; audit log on all admin actions; read-only payment monitor in v1 |
| T19 | Timing attacks | Signature/password comparison | `crypto.timingSafeEqual`; bcrypt compare already constant-time |
| T20 | Weak randomness | Session tokens, idempotency defaults | `crypto.randomBytes`/`randomUUID` only — never `Math.random` |

## Security controls checklist (mapped to phases)

- [ ] Env validation at boot, fail closed on missing secrets — **Phase 2**
- [ ] Request IDs + redacting logger — **Phase 2**
- [ ] Helmet + rate limiting — **Phase 2**
- [ ] Tenant middleware + isolation tests — **Phase 2/3, tested Phase 9**
- [ ] AES-256-GCM secret storage (`RP_MASTER_KEY`) — **Phase 4**
- [ ] HMAC request signing + idempotency middleware — **Phase 4**
- [ ] State machine + transition audit — **Phase 5**
- [ ] Checkout token hardening + postMessage origin checks — **Phase 6**
- [ ] Webhook SSRF guards + signing + outbox retries — **Phase 8**
- [ ] Audit log coverage — throughout, verified Phase 9

## Out of scope (explicit non-goals for v1)

- Real UPI/cards/netbanking, bank/aggregator integrations, KYC, settlements, real refunds, PCI scope, multi-currency.
