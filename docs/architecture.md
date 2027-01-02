# RockPay — Architecture (Phase 1)

**Status:** Planning document. No application code has been changed.
**Blueprint:** `RockPay_Architecture_Phase1.md`
**Repo:** `society-management-system` — existing MERN-style app being extended into RockPay (TEST MODE payment simulator only).

---

## 1. Repository map (existing codebase)

### Backend — `server/` (Express 4, CommonJS, port 5000)

| Path | Purpose |
|---|---|
| `server.js` | Entry point. Creates `http.Server` + Socket.io, mounts routes under `/api/*`, serves `/uploads`, runs cron jobs, auto-seeds demo data on boot. |
| `config/db.js` | Mongoose connection. Uses `MONGO_URI` env; retries Atlas (4×, 20s timeout); falls back to `mongodb-memory-server` only when no Atlas URI is set. |
| `config/googleOAuth.js` | Loads Google OAuth credentials from `client_secret*.json` or env. |
| `middleware/auth.js` | `protect` (JWT Bearer → `req.user`), `authorize(...roles)`, `generateToken` (JWT, `JWT_SECRET`, `JWT_EXPIRE`). |
| `middleware/upload.js` | Multer upload handlers. |
| `models/` | `User`, `Property`, `Bill`, `Booking`, `Notice`, `Notification`, `Ticket`, `Visitor` — all Mongoose, `timestamps: true`. |
| `routes/` + `controllers/` | auth, properties, visitors, billing, tickets, notices, bookings, notifications. |
| `socket/index.js` | Socket.io handler for live updates. |
| `utils/` | `billingCalculator`, `emailService` (nodemailer), `jioonepay` (payment-gateway client, sandbox mode), `paymentValidator`, `qrGenerator`. |

### Frontend — `client/` (React 19, Vite 8)

| Path | Purpose |
|---|---|
| `src/main.jsx`, `src/App.jsx` | Entry + routing. Role-based `ProtectedRoute`; roles: `admin`, `resident`, `guard`, `technician`. |
| `src/context/AuthContext.jsx` | Auth state; token in `localStorage` (`user` key). |
| `src/context/SocketContext.jsx` | Socket.io client → `API_ORIGIN`. |
| `src/services/api.js` | Axios instance, `baseURL = VITE_API_URL/api` (defaults to Vercel origin), JWT interceptor, 401 → `/login`. |
| `src/services/oauthService.js` | Google/Microsoft OAuth helpers. |
| `src/config.js` | `API_ORIGIN` / `API_BASE` from `VITE_API_URL`. |
| `src/pages/` | `admin/`, `resident/`, `guard/`, `technician/` feature pages + `Login`, `Profile`. |
| `src/components/` | `Layout`, `Navbar`, `Sidebar`, modals. |

### Stack facts

- **DB:** MongoDB via Mongoose 8 (Atlas in prod, in-memory fallback locally).
- **Auth:** JWT Bearer tokens (7d), bcryptjs (cost 12) password hashing. No sessions/refresh tokens.
- **Roles:** single `role` field on `User` (`admin|resident|guard|technician`) — **no workspace/merchant tenancy exists yet**.
- **UI:** no component library — custom CSS (`App.css`, `index.css`) + `react-icons`, `react-hot-toast`.
- **Validation:** ad-hoc in controllers; no `express-validator`/`joi`.
- **Security middleware:** `cors` allowlist only. **No helmet, no rate limiting, no request IDs, no structured logger.**
- **Tests:** none (no jest/vitest/supertest).
- **Env:** `server/.env` (gitignored), `client/.env` (`VITE_*`).

---

## 2. RockPay module mapping (into existing structure)

Per blueprint §4, modules map into the existing layout — **no second Mongo connection, no duplicate auth**:

```
server/
  modules/                  # NEW — RockPay domain modules (CommonJS, matching existing style)
    auth/        users/     merchants/    api-keys/
    payment-intents/        checkout/     payment-engine/
    simulator/              refunds/      webhooks/
    reports/      admin/    audit/
  middleware/               # existing + NEW: tenantAccess, apiKeyAuth, idempotency, signature verify
  models/                   # existing + NEW RockPay collections
  jobs/                     # NEW: webhook delivery worker
  utils/                    # existing + NEW: errors, logger, crypto (AES-256-GCM)
client/src/
  features/                 # NEW — rockpay/ feature folder alongside existing pages
    auth/ dashboard/ payments/ checkout/ refunds/ developers/ webhooks/ settings/ admin/
```

Existing Society Management features (visitors, billing, tickets, notices, bookings) remain untouched. RockPay gets its own route namespace: `/api/v1/*` for the merchant API and `/api/rockpay/*` (or `/api/merchants/*`) for dashboard APIs, keeping `/api/auth` shared or namespaced carefully to avoid collisions.

**Decision needed:** reuse existing `User` model + `/api/auth/login` for RockPay sign-in, or create separate RockPay auth? Blueprint wants `platformRole` on users — recommend **extending the existing `User` model** with `platformRole`/`status` fields rather than a parallel user system.

## 3. Multi-tenant model

- `User` (existing, extended) — person who signs in.
- `Merchant` (workspace) — `workspaceType: personal|merchant`, `ownerUserId`, `status`, `defaultCurrency: INR`, `mode: test`, `checkoutSettings`.
- `MerchantMember` — `{ merchantId, userId, role: owner|admin|developer|viewer, status }`, unique `{merchantId, userId}`.
- `PlatformAdmin` — `User.platformRole === 'platform_admin'`, separate from merchant roles.
- **Every merchant-owned document carries `merchantId`; every query is scoped through membership middleware.**

## 4. New MongoDB collections (all new — existing collections untouched)

`merchants`, `merchantMembers`, `apiKeys`, `paymentIntents`, `paymentAttempts`, `refunds`, `webhookEndpoints`, `webhookDeliveries`, `idempotencyRecords`, `auditLogs` — schemas per blueprint §5. Key indexes:

- `merchantMembers`: unique `{merchantId, userId}`
- `merchants`: unique `slug`
- `apiKeys`: `keyPrefix` lookup + fingerprint hash
- `paymentIntents`: unique `{merchantId, idempotencyKey}` (partial, when present), `{merchantId, createdAt}`
- `webhookDeliveries`: unique `{endpointId, eventId}`
- `idempotencyRecords`: unique `{merchantId, route, key}`

## 5. Payment state machine (single transition service)

```
created -> processing -> succeeded
                     -> failed
created ------------> cancelled
processing ----------> cancelled (policy permitting, no confirmed result)
```

- Amounts: integer paise (`amountMinor`), validated server-side.
- `paymentIntents.status`: `created|processing|succeeded|failed|cancelled`; `paymentAttempts.status` adds `initiated|pending`.
- At most one `payment.succeeded` webhook event per transition; idempotent confirm; refunds ≤ captured amount.
- Simulator outcomes (`success|failure|pending`) exposed only in test mode.

## 6. Checkout flows

- **Hosted:** `GET /checkout/:sessionToken` → React checkout page → `POST /api/checkout/:sessionToken/confirm-test` → status via `GET /api/checkout/:sessionToken/status`. URL params never prove success.
- **Embedded:** React component iframe → hosted checkout; `postMessage` with strict `targetOrigin`/origin allowlist from `merchant.checkoutSettings.allowedEmbedOrigins`.

## 7. Security architecture

- API keys: `test_pk_…`/`test_sk_…` style prefix + secret; AES-256-GCM encrypted at rest (`RP_MASTER_KEY` env); HMAC-SHA256 request signing (method+path+timestamp+idempotencyKey+body SHA-256), timestamp tolerance, `crypto.timingSafeEqual`.
- Webhooks: HMAC-SHA256 over raw body, event-id + timestamp headers, outbox + bounded exponential backoff + jitter, SSRF guards (HTTPS-only, block private/loopback/metadata IPs, no redirect following).
- Sessions: existing JWT Bearer in `localStorage` — acceptable for test mode but flagged in threat model; recommend httpOnly cookie migration later.
- Missing today and required: env validation at boot, request IDs, redaction-safe logger, helmet, rate limiting, tenant-isolation tests.

## 8. Phase roadmap (from blueprint §10)

P2 Foundation → P3 Workspaces/dashboard → P4 API keys/signing → P5 Payment engine → P6 Checkout UX → P7 Transactions/refunds/reports → P8 Webhooks → P9 Admin/hardening.

## 9. Assumptions

- RockPay lives **inside this repo** (client/ + server/), not a new repo.
- Existing Society Management app keeps working; RockPay is additive.
- MongoDB Atlas remains the DB; no new datastore.
- Test mode only — no real payment rails, ever, in v1.
- Node CommonJS style is kept (existing code is CJS; no ESM migration).

## 10. Gaps / risks

- **No tests at all** — Phase 2 must introduce a test harness before payment logic.
- **No helmet/rate-limit/validation libs** — dependencies needed (see below).
- **JWT in localStorage** — XSS-exfiltratable; acceptable for test, document as risk.
- **`mongodb-memory-server` fallback** — dangerous if `MONGO_URI` unset in prod; already hardened to fail loudly for Atlas.
- **In-memory DB wipes data** on Render free-tier restarts — Atlas `MONGO_URI` must be set in Render env.
- **College network blocks Atlas TLS ~50%** — local dev may be flaky; Render unaffected.
- **Socket.io + uploads** — webhook worker should be in-process interval/cron (node-cron already installed) rather than separate process.
- **Secrets in repo history** — `atlas-credentials.env` was committed then untracked; password rotation advised.
