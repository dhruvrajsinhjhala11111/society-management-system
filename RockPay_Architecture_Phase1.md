# RockPay — Architecture & Phase 1 Blueprint

**Product:** RockPay  
**Initial release:** Independent payment gateway simulator (TEST MODE only)  
**Stack:** React, Node.js, Express, MongoDB  
**Checkout experiences:** Hosted checkout + embedded checkout  
**Users:** Individual project owners and multiple merchants

---

## 1. Product boundary

RockPay v1 is an independently developed payment software platform. It owns its merchant dashboard, checkout experience, payment-intent API, transaction state machine, simulated payment processor, refunds simulator, API keys, webhooks, reports, and admin tools.

**RockPay v1 does not move real money.** It does not connect to UPI, card networks, banks, or payment aggregators. It must never describe simulated transactions as real payments or settlements. Do not collect/store real card numbers, CVVs, UPI PINs, OTPs, or bank login credentials. The test checkout should let the tester choose a clearly labelled outcome (success, failure, or pending), or use clearly documented dummy test tokens.

Real-money processing is a separate future project requiring authorised financial/banking/network arrangements and regulatory review. Do not add real rails as a hidden feature or imply that the simulator is live.

## 2. Product and tenancy model

Use one multi-tenant model for both personal and merchant users:

- A **User** is a person who signs in to RockPay.
- A **Merchant workspace** owns payment data, API keys, checkout settings, webhooks, and reports.
- A user's personal project creates a workspace with `workspaceType: "personal"`.
- A business/team creates a workspace with `workspaceType: "merchant"`.
- **MerchantMember** links users to workspaces with roles: `owner`, `admin`, `developer`, or `viewer`.
- **PlatformAdmin** is a platform-level role and is not the same as a merchant role.

Every merchant-owned document must include `merchantId`. Every query must scope by the authenticated user's membership and `merchantId`. Never trust a `merchantId` supplied by the browser without checking membership.

## 3. High-level architecture

Start with a **modular monolith**: one Express application divided into domain modules. This is easier to build and debug than microservices. Modules should communicate through services/events, not by importing each other's database internals.

```mermaid
flowchart TD
  U[User / Merchant] --> WEB[React Merchant Dashboard]
  WEB --> API[Express REST API]
  SDK[Merchant Backend / RockPay SDK] --> API
  WEB --> HC[Hosted Checkout Page]
  EMB[Embedded Checkout Component] --> HC
  HC --> API
  API --> AUTH[Auth & Tenant Access]
  API --> PAY[Payment Intent Service]
  PAY --> ENGINE[Payment State Machine]
  ENGINE --> SIM[Sandbox Simulator Adapter]
  PAY --> DB[(MongoDB)]
  PAY --> OUTBOX[Webhook Outbox / Delivery Worker]
  OUTBOX --> WH[Merchant Webhook Endpoint]
  API --> ADMIN[Platform Admin Module]
```

### Frontend surfaces

1. **Merchant dashboard (React):** authentication, workspace switcher, overview, payments, payment details, refunds, API keys, webhooks, logs, settings, docs.
2. **Hosted checkout:** standalone RockPay-hosted page at `/checkout/:sessionToken`.
3. **Embedded checkout:** React drop-in component that opens the hosted checkout in an iframe/modal. The embedded component must not handle secrets or sensitive payment credentials. Communicate using `postMessage` with strict origin checks.
4. **Payment result:** success, failed, pending, cancelled states. The page must fetch status from RockPay; URL query parameters alone never prove payment success.
5. **Platform admin:** users, merchants, transaction monitoring, simulator configuration, audit events. Protect this surface with platform-admin role checks.

### Backend modules

- `auth`: registration, login, logout, refresh/session handling, password reset later.
- `users`: user profile and account status.
- `merchants`: workspace creation, membership, roles, settings.
- `apiKeys`: test public/secret key creation, rotation, revocation, one-time secret display.
- `paymentIntents`: create, retrieve, cancel, confirm test outcome.
- `checkout`: create checkout session and render/serve checkout configuration.
- `paymentEngine`: state transitions, attempts, idempotency, amount validation.
- `simulator`: test-only provider adapter; selectable success/failure/pending outcomes.
- `refunds`: full/partial refund simulation and limits.
- `webhooks`: event creation, signing, retries, delivery history.
- `reports`: summary metrics and CSV exports.
- `admin`: platform-level operations and monitoring.
- `audit`: security-sensitive action log.

## 4. Suggested repository layout

Adapt this to the existing repository; do not move or replace existing files without reviewing them first.

```text
rockpay/
  client/                         # existing React application (or frontend/)
    src/
      app/                        # routing and app providers
      components/                 # shared UI components
      features/
        auth/
        dashboard/
        payments/
        checkout/
        refunds/
        developers/
        webhooks/
        settings/
        admin/
      lib/                        # API client, auth/session helpers
      styles/
  server/                         # existing Express application (or backend/)
    src/
      config/                     # env validation, database connection
      middleware/                 # auth, role checks, API-key auth, validation
      modules/
        auth/
        users/
        merchants/
        api-keys/
        payment-intents/
        checkout/
        payment-engine/
        simulator/
        refunds/
        webhooks/
        reports/
        admin/
        audit/
      jobs/                       # webhook delivery worker
      utils/                      # errors, logger, crypto helpers
      app.js
      server.js
    tests/
  docs/
    architecture.md
    api-contract.md
    threat-model.md
  .env.example
  .gitignore
  README.md
```

If the current project has a different structure, keep its conventions and map these modules into it. Do not create a second MongoDB connection or duplicate existing authentication/models.

## 5. MongoDB data model

Use Mongoose if it is already installed; otherwise inspect the current ODM before adding one. Use timestamps and schema validation. Add indexes deliberately.

### `users`

- `_id`
- `name`
- `email` (normalized, unique)
- `passwordHash` (never store plaintext)
- `platformRole`: `user` or `platform_admin`
- `status`: `active`, `suspended`
- timestamps

### `merchants`

- `_id`
- `name`
- `slug` (unique)
- `workspaceType`: `personal` or `merchant`
- `ownerUserId`
- `status`: `active`, `suspended`
- `defaultCurrency`: initially `INR`
- `mode`: initially `test`
- `checkoutSettings` (branding, support email, allowed embed origins)
- timestamps

### `merchantMembers`

- `_id`, `merchantId`, `userId`
- `role`: `owner`, `admin`, `developer`, `viewer`
- `status`
- unique compound index `{ merchantId, userId }`

### `apiKeys`

- `_id`, `merchantId`, `label`, `keyPrefix`, `publicKeyId`
- encrypted secret material (AES-256-GCM using a server-side master encryption key from environment)
- `mode`: `test`
- `permissions` / scopes
- `lastUsedAt`, `expiresAt`, `revokedAt`
- Store a non-reversible fingerprint/hash for lookup/audit where appropriate. Display the full secret only once at creation/rotation; never log it.

### `paymentIntents`

- `_id`, `merchantId`, `createdByUserId` (optional)
- `orderReference` (merchant's own reference)
- `amountMinor` (integer paise; never use floating-point rupees)
- `currency` (initially `INR`)
- `description`
- `customer` (minimal non-sensitive fields such as name/email only when needed)
- `status`: `created`, `processing`, `succeeded`, `failed`, `cancelled`
- `checkoutMode`: `hosted` or `embedded`
- `checkoutSessionId` / hashed session token
- `idempotencyKey`
- timestamps and `succeededAt`/`failedAt`

Unique index for idempotency should include `{ merchantId, idempotencyKey }` when the key is present. Add `{ merchantId, createdAt }` for dashboard queries.

### `paymentAttempts`

- `_id`, `merchantId`, `paymentIntentId`
- `attemptNumber`, `methodType`: `simulated_upi`, `simulated_card`, `simulated_netbanking`
- `status`: `initiated`, `processing`, `succeeded`, `failed`, `pending`
- `simulatorOutcome` (test-only)
- `failureCode` and safe `failureMessage`
- timestamps

### `refunds`

- `_id`, `merchantId`, `paymentIntentId`, `paymentAttemptId`
- `amountMinor` (integer paise)
- `status`: `pending`, `succeeded`, `failed`
- `reason`, `createdByUserId`, timestamps
- Validate cumulative successful refunds do not exceed the captured/succeeded amount.

### `webhookEndpoints`

- `_id`, `merchantId`, `url`, `enabledEvents`, `encryptedSigningSecret`, `status`, timestamps
- HTTPS-only in non-local environments. Block private, loopback, link-local, and cloud metadata IP destinations to reduce SSRF risk. Re-check DNS/IP on delivery and every redirect; preferably do not follow redirects.

### `webhookDeliveries` / outbox

- `_id`, `merchantId`, `endpointId`, `eventId`, `eventType`, `payload`
- `status`: `queued`, `delivering`, `delivered`, `failed`
- `attemptCount`, `nextAttemptAt`, `lastHttpStatus`, safe response excerpt, timestamps
- Unique `{ endpointId, eventId }` index to prevent duplicate event rows.

### `idempotencyRecords`

- `_id`, `merchantId`, `key`, `route`, `requestHash`, `responseSnapshot`, `resourceId`, timestamps
- Unique `{ merchantId, route, key }`. Same key + same request returns the original result; same key + different payload returns HTTP 409.

### `auditLogs`

- `_id`, `merchantId` (nullable for platform events), `actorUserId`, `action`, `resourceType`, `resourceId`, safe metadata, IP/user-agent where appropriate, timestamp
- Never store passwords, full API secrets, session tokens, or payment credentials.

## 6. Payment lifecycle and invariants

Use one central transition service. Controllers must not update payment status directly.

```text
created -> processing -> succeeded
                     -> failed
created ------------> cancelled
processing ----------> cancelled (only if policy permits and no result has been confirmed)
```

`pending` should be represented as an attempt status or a payment-intent state only if a delayed test outcome is explicitly supported. Never automatically equate a timeout with failure; it may be unknown/pending.

Invariants:

- Amounts are integer paise and validated server-side.
- A payment intent belongs to exactly one merchant.
- A successful intent cannot be changed to failed by a later duplicate callback.
- A failed/cancelled intent cannot be marked successful without a new valid attempt according to the state machine.
- Repeated confirmation requests are idempotent.
- A successful payment produces at most one `payment.succeeded` event per transition.
- Refunds are allowed only for succeeded payments and total successful refunds cannot exceed the payment amount.
- Simulator routes and outcome controls are available only in test mode and are never represented as proof of real funds transfer.

## 7. API contract (initial version)

All dashboard routes require a logged-in user and merchant membership. Public merchant API routes require a test API key, request signature, timestamp, and idempotency key.

### Authentication and workspaces

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `POST /api/merchants`
- `GET /api/merchants`
- `GET /api/merchants/:merchantId`
- `POST /api/merchants/:merchantId/members` (invite flow can be deferred)

### Dashboard

- `GET /api/merchants/:merchantId/dashboard/summary`
- `GET /api/merchants/:merchantId/payments`
- `GET /api/merchants/:merchantId/payments/:paymentIntentId`
- `GET /api/merchants/:merchantId/refunds`
- `GET /api/merchants/:merchantId/webhook-deliveries`

### Test merchant API (versioned)

- `POST /api/v1/payment-intents`
- `GET /api/v1/payment-intents/:id`
- `POST /api/v1/payment-intents/:id/cancel`
- `POST /api/v1/checkout/sessions`
- `POST /api/v1/refunds`

### Hosted / embedded checkout

- `GET /checkout/:sessionToken` (serve checkout page/config)
- `POST /api/checkout/:sessionToken/confirm-test` (test-only; validate session, expiry, and allowed outcome)
- `GET /api/checkout/:sessionToken/status`
- Embedded component loads the checkout in an iframe and exchanges only non-sensitive status messages with strict `targetOrigin` checks.

### Developer and admin

- `POST /api/merchants/:merchantId/api-keys`
- `GET /api/merchants/:merchantId/api-keys`
- `POST /api/merchants/:merchantId/api-keys/:keyId/rotate`
- `DELETE /api/merchants/:merchantId/api-keys/:keyId`
- `POST /api/merchants/:merchantId/webhook-endpoints`
- `GET /api/merchants/:merchantId/webhook-endpoints`
- `POST /api/merchants/:merchantId/webhook-endpoints/:id/test`
- `/api/admin/*` protected by platform-admin authorization

### API errors

Use a consistent structure: `{ "error": { "code": "...", "message": "...", "requestId": "..." } }`. Do not return stack traces or secrets to clients.

## 8. Request signing, API keys, and webhooks

For test merchant API authentication, use a documented canonical request string containing HTTP method, path, timestamp, idempotency key, and SHA-256 body digest. Sign it with HMAC-SHA256 using the merchant's test secret. Enforce a short timestamp tolerance and constant-time signature comparison. Add key scopes and rotation/revocation.

For webhooks, sign the exact raw request body with HMAC-SHA256 and include event ID and timestamp headers. Consumers should be able to verify signatures and deduplicate by event ID. Retry failures with bounded exponential backoff and jitter. Use an outbox/delivery worker so a database commit is not lost if the process exits before sending a webhook.

Use AES-256-GCM for secrets that the server must later use (e.g. webhook signing secret or API signing secret). Keep the encryption master key outside MongoDB and outside source control. In a production design, use a managed KMS. For this student simulator, environment-based key management is acceptable only for local/test use.

## 9. Security baseline

- Validate environment variables at startup; fail closed when required secrets are missing.
- Use Argon2id or bcrypt with an appropriate work factor for passwords.
- Use secure, HttpOnly, SameSite cookies for browser sessions where compatible with the existing app; protect state-changing requests against CSRF. If using bearer tokens, keep refresh tokens out of localStorage and implement rotation/revocation.
- Apply strict CORS allowlists, Helmet/security headers, rate limits, request size limits, schema validation, and safe error handling.
- Enforce tenant scoping in every database query and test for cross-merchant data access.
- Use constant-time comparison for signatures.
- Redact secrets and personal data from logs.
- Keep simulator routes inaccessible outside test mode.
- Do not collect real financial credentials or store card data.
- Add audit records for API-key create/rotate/revoke, role changes, refunds, admin actions, and payment state transitions.

## 10. Phase plan

### Phase 1 — Discovery and architecture (start here)

1. Inspect the existing repository and identify app entry points, routes, models, auth, Mongo connection, UI library, and test tooling.
2. Map the proposed modules to the existing codebase without destructive refactors.
3. Produce `docs/architecture.md`, `docs/api-contract.md`, and `docs/threat-model.md`.
4. Record a proposed collection/index plan and payment state machine.
5. Identify missing dependencies and security gaps; do not install packages without explaining why.
6. Give the developer a file-by-file implementation plan.

**Phase 1 exit criteria:** repository map is accurate; architecture/API/data model/threat model are documented; no existing feature has been changed; unresolved assumptions are listed.

### Phase 2 — Foundation

Environment validation, error middleware, request IDs, logging/redaction, Mongo connection reuse, auth/session foundation, tenant membership middleware, test harness.

### Phase 3 — Merchant workspaces and dashboard shell

Personal and merchant workspaces, role-based navigation, dashboard layout, workspace switcher, settings.

### Phase 4 — API keys and public API security

Test key creation/rotation/revocation, encrypted secret storage, request signing, idempotency middleware, API documentation examples.

### Phase 5 — Payment intent and simulator engine

Payment intent/attempt models, amount validation, state machine, hosted checkout session, test outcomes.

### Phase 6 — Hosted and embedded checkout

Accessible responsive checkout UX, iframe embed, safe `postMessage`, return/result screens, origin allowlists.

### Phase 7 — Transactions, refunds, reporting

Search/filter/export, transaction details, simulated full/partial refunds, dashboard metrics.

### Phase 8 — Webhooks

Webhook endpoint settings, signed event delivery, retries, replay/test tools, delivery logs.

### Phase 9 — Platform admin and hardening

Platform-admin console, audit trail, abuse controls, tenant-isolation tests, end-to-end test suite, deployment guide.

## 11. Phase 1 instruction for the agentic IDE

Paste this prompt into the agentic IDE with the RockPay repository open:

> **You are the senior software architect for RockPay. Begin Phase 1: repository discovery and architecture only.** My stack is React, Node.js, Express, and MongoDB. RockPay supports individual project owners and multiple merchants. It will offer hosted and embedded checkout. The first release is an independent TEST MODE payment simulator only; it must not connect to real UPI, card, banking, PayU, Razorpay, or JioPay systems, and must not claim to move real money.
>
> First inspect the existing repository. Identify the frontend and backend entry points, package manager, route structure, database connection, Mongoose/native models, authentication, roles, validation, UI component library, environment configuration, logging, and tests. Do not assume folder names.
>
> Then create/update only these planning documents (or map them into the existing docs convention): `docs/architecture.md`, `docs/api-contract.md`, and `docs/threat-model.md`. Include the module boundaries, multi-tenant workspace model, MongoDB collections and indexes, payment state machine, hosted and embedded checkout flows, request signing, webhook delivery, idempotency, security controls, and phase roadmap from this blueprint.
>
> Do not modify application code, package files, database data, authentication, or existing features in Phase 1. Do not install dependencies. Do not overwrite existing docs without first reporting their current contents and proposing a safe merge. Finish with (1) repository map, (2) files created/updated, (3) assumptions, (4) gaps/risks, and (5) exact Phase 2 implementation plan. If you cannot inspect a file, say so rather than guessing.
