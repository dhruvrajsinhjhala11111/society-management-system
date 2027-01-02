# RockPay — API Contract (Phase 1 draft)

**Base:** `/api` · **Versioned merchant API:** `/api/v1` · **Errors:** `{ "error": { "code", "message", "requestId" } }` — never stack traces or secrets.
**Amount unit:** integer paise (`amountMinor`). Currency: `INR` only (v1). Mode: `test` only.

---

## 1. Auth & workspaces (session JWT — existing auth extended)

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/register` | public | Create user account (existing, extended with `platformRole: user`) |
| POST | `/api/auth/login` | public | Login → JWT (existing) |
| POST | `/api/auth/logout` | user | Stateless logout (client discards token; future: denylist) |
| GET | `/api/auth/me` | user | Current user profile |
| POST | `/api/merchants` | user | Create workspace (`personal` auto-created on signup; `merchant` on demand) |
| GET | `/api/merchants` | user | List workspaces caller is a member of |
| GET | `/api/merchants/:merchantId` | member | Workspace detail + caller's role |
| POST | `/api/merchants/:merchantId/members` | owner/admin | Add member by email with role (invite flow deferred) |
| PATCH | `/api/merchants/:merchantId/members/:userId` | owner/admin | Change role / status |
| DELETE | `/api/merchants/:merchantId/members/:userId` | owner/admin | Remove member |

**Membership middleware:** `tenantAccess(merchantIdParam)` resolves `:merchantId`, verifies `MerchantMember` row for `req.user`, attaches `req.membership` and `req.merchant`. Role checks: `requireMerchantRole('owner','admin')` etc. Browser-supplied `merchantId` is never trusted without this check.

## 2. Dashboard (session auth + membership)

| Method | Path | Roles | Description |
|---|---|---|---|
| GET | `/api/merchants/:merchantId/dashboard/summary` | all members | Counts + gross volume for selected period |
| GET | `/api/merchants/:merchantId/payments` | all members | List payment intents (filters: status, date, orderReference, cursor pagination) |
| GET | `/api/merchants/:merchantId/payments/:paymentIntentId` | all members | Intent detail incl. attempts |
| GET | `/api/merchants/:merchantId/refunds` | all members | Refund list |
| GET | `/api/merchants/:merchantId/webhook-deliveries` | admin/developer/owner | Delivery log |
| GET | `/api/merchants/:merchantId/reports/transactions.csv` | owner/admin | CSV export (Phase 7) |

## 3. Test merchant API (API key + signature + idempotency)

Auth headers on every request:

```
Authorization: Bearer test_sk_xxxxxxxx
X-RockPay-Timestamp: <unix seconds>
X-RockPay-Idempotency-Key: <uuid>
X-RockPay-Signature: hex(HMAC_SHA256(secret, canonical))
```

Canonical string: `METHOD\nPATH\nTIMESTAMP\nIDEMPOTENCY_KEY\nSHA256_HEX(BODY)`. Timestamp tolerance ±5 min. `timingSafeEqual` comparison. Same key + same payload → replay cached response; same key + different payload → `409 idempotency_conflict`.

| Method | Path | Description |
|---|---|---|
| POST | `/api/v1/payment-intents` | Create intent `{ amountMinor, currency, description, orderReference?, customer?{name,email}, checkoutMode }` → returns `id`, `clientSecret`/checkout URL |
| GET | `/api/v1/payment-intents/:id` | Retrieve intent + latest attempt status |
| POST | `/api/v1/payment-intents/:id/cancel` | Cancel (only from `created`/`processing` per state machine) |
| POST | `/api/v1/checkout/sessions` | Create hosted checkout session → `{ checkoutUrl, sessionToken, expiresAt }` |
| POST | `/api/v1/refunds` | `{ paymentIntentId, amountMinor?, reason }` — full refund if amount omitted |

## 4. Hosted / embedded checkout (public, token-scoped)

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/checkout/:sessionToken` | public (React route) | Hosted checkout page |
| GET | `/api/checkout/:sessionToken/config` | public | Non-sensitive session config (amount, currency, merchant name, allowed methods, embed origins) |
| POST | `/api/checkout/:sessionToken/confirm-test` | public + rate-limited | Test-only: `{ outcome: success\|failure\|pending, methodType }` → drives simulator. Rejected if session expired/invalid or outcome not allowed. |
| GET | `/api/checkout/:sessionToken/status` | public | Authoritative payment status — page must poll this; URL params never prove success |

Embedded checkout: iframe loads `/checkout/:sessionToken?embed=1`; parent ↔ iframe `postMessage` limited to `{type:'rockpay:status', status}` with strict `event.origin` ∈ merchant `allowedEmbedOrigins` and `event.source === iframe.contentWindow`.

## 5. Developer (session auth + membership)

| Method | Path | Roles | Description |
|---|---|---|---|
| POST | `/api/merchants/:merchantId/api-keys` | owner/admin/developer | Create key → secret shown **once** |
| GET | `/api/merchants/:merchantId/api-keys` | owner/admin/developer | List (prefix, label, lastUsedAt, revokedAt — never secrets) |
| POST | `/api/merchants/:merchantId/api-keys/:keyId/rotate` | owner/admin | New secret, old revoked |
| DELETE | `/api/merchants/:merchantId/api-keys/:keyId` | owner/admin | Revoke |
| POST | `/api/merchants/:merchantId/webhook-endpoints` | owner/admin/developer | `{ url, enabledEvents[] }` → signing secret shown once |
| GET | `/api/merchants/:merchantId/webhook-endpoints` | owner/admin/developer | List endpoints |
| PATCH | `/api/merchants/:merchantId/webhook-endpoints/:id` | owner/admin/developer | Update URL/events/enabled |
| DELETE | `/api/merchants/:merchantId/webhook-endpoints/:id` | owner/admin/developer | Delete |
| POST | `/api/merchants/:merchantId/webhook-endpoints/:id/test` | owner/admin/developer | Enqueue `webhook.test` event |

## 6. Platform admin (`User.platformRole === 'platform_admin'`)

| Method | Path | Description |
|---|---|---|
| GET | `/api/admin/merchants` | List/search merchants, status |
| PATCH | `/api/admin/merchants/:id/status` | Suspend/reactivate |
| GET | `/api/admin/users` | List users |
| PATCH | `/api/admin/users/:id/status` | Suspend/reactivate user |
| GET | `/api/admin/payments` | Cross-tenant transaction monitor (read-only v1) |
| GET | `/api/admin/audit-logs` | Audit trail query |
| GET | `/api/admin/simulator/config` | Simulator settings (test mode only) |

## 7. Webhook events (payload signed with endpoint secret)

Headers: `X-RockPay-Event`, `X-RockPay-Delivery-Id`, `X-RockPay-Timestamp`, `X-RockPay-Signature: t=<ts>,v1=<hmac>`.
Events: `payment.created`, `payment.processing`, `payment.succeeded`, `payment.failed`, `payment.cancelled`, `refund.created`, `refund.succeeded`, `refund.failed`, `webhook.test`.
Retry: bounded exponential backoff + jitter; deliveries recorded in `webhookDeliveries`.

## 8. Error codes (initial)

`unauthorized`, `forbidden`, `not_found`, `validation_error`, `idempotency_conflict`, `invalid_signature`, `timestamp_expired`, `session_expired`, `session_used`, `amount_invalid`, `currency_unsupported`, `invalid_state_transition`, `refund_exceeds_captured`, `rate_limited`, `internal_error`.
