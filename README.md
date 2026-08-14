# Double-Entry Ledger & Payment Orchestration Service

A production-grade, financial-grade payment orchestration and double-entry ledger service for Nigerian businesses (marketplaces, subscription platforms, creator tools). Built with Node.js, Express, TypeScript, PostgreSQL (Drizzle ORM), Redis, BullMQ, and Vitest.

---

## 🏛️ Domain Architecture & Invariants

### 1. Double-Entry Bookkeeping
Every financial event is stored as an immutable transaction containing two or more entries.
- **Debits = Credits**: Every transaction must balance to 0 in minor currency units (kobo). Unbalanced postings are rejected at both application and database check levels.
- **Monetary Representation**: All balances and entry amounts are stored strictly as 64-bit integers (`BIGINT`) representing **kobo** (1 NGN = 100 kobo). Floating-point math is strictly forbidden.
- **Immutability**: Entries are never updated or deleted. Adjustments and refunds are posted as new reversing transactions.

### 2. Core Account Types
- `customer_wallet`: End-user store of value balance.
- `platform_revenue`: Platform transaction fees and cut.
- `gateway_clearing`: Funds in transit at Paystack or Flutterwave pending settlement.
- `refund_liability`: Pending refund obligations.

### 3. Concurrency Safety & Row Locking
To prevent race conditions during simultaneous payment processing or transfers, `postTransaction` locks affected accounts using parameterized raw SQL:
```sql
SELECT id FROM accounts WHERE id IN (...) FOR UPDATE;
```
Accounts are sorted lexicographically before acquiring locks to guarantee deadlock avoidance under extreme parallel load.

### 4. Idempotency & Webhook Replay Protection
- Every mutating HTTP endpoint requires an `Idempotency-Key` header. In-flight requests lock key processing, while completed responses are cached in Redis for 24 hours.
- Webhooks are verified using HMAC signatures (`x-paystack-signature` / `verif-hash`) and stored by unique `gateway_event_id` to guarantee at-most-once processing.

---

## 🚀 Getting Started

### Prerequisites
- Docker & Docker Compose
- Node.js 20+

### Setup & Local Execution
1. **Clone repository and install dependencies**:
   ```bash
   npm install
   ```

2. **Start Docker Environment (Postgres + Redis)**:
   ```bash
   docker-compose up -d
   ```

3. **Run Database Migrations & Seed Script**:
   ```bash
   npm run db:push
   npx tsx src/db/seed.ts
   ```

4. **Run Application**:
   ```bash
   npm run dev
   ```

5. **Run Integration Test Suite**:
   ```bash
   npm test
   ```

---

## 🔍 API Surface Overview

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/healthz` | Liveness & Readiness health check |
| `POST` | `/v1/payment-intents` | Initialize gateway transaction (Requires `Idempotency-Key`) |
| `GET` | `/v1/payment-intents/:id` | Fetch intent status |
| `POST` | `/v1/webhooks/paystack` | Paystack webhook event listener |
| `POST` | `/v1/webhooks/flutterwave` | Flutterwave webhook event listener |
| `GET` | `/v1/accounts/:id/balance` | Computed live account balance |
| `GET` | `/v1/accounts/:id/entries` | Paginated entry history |
| `POST` | `/v1/transfers` | Wallet-to-wallet transfer |
| `POST` | `/v1/refunds` | Process refund & reversing entries |
| `GET` | `/v1/reconciliation/:date` | Daily gateway settlement reconciliation report |

OpenAPI 3.0 specification available at [`docs/openapi.json`](file:///Users/olamide/Documents/antigravity/intelligent-planck/docs/openapi.json).
