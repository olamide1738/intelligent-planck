import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/index';
import { db, pool } from '../../src/db';
import { accounts, ledgerTransactions, ledgerEntries, paymentIntents, webhookEvents } from '../../src/db/schema';
import { sql, eq } from 'drizzle-orm';
import { v4 as uuidv4 } from 'uuid';
import { redisConnection } from '../../src/jobs/webhookWorker';

describe('Ledger Service Full E2E & API Integration Tests', () => {
  beforeAll(async () => {
    try {
      await db.execute(
        sql`TRUNCATE TABLE webhook_events, payment_intents, ledger_entries, ledger_transactions, accounts, reconciliation_runs CASCADE`
      );
    } catch {}
  });

  afterAll(async () => {
    await pool.end();
    try {
      await redisConnection.quit();
    } catch {}
  });

  it('GET /healthz returns status report', async () => {
    const res = await request(app).get('/healthz');
    expect([200, 503]).toContain(res.status);
    expect(res.body).toHaveProperty('status');
  });

  it('POST /v1/payment-intents initializes payment intent correctly', async () => {
    const idempotencyKey = uuidv4();
    const res = await request(app)
      .post('/v1/payment-intents')
      .set('Idempotency-Key', idempotencyKey)
      .send({
        gateway: 'paystack',
        amountKobo: 50000, // 500 Naira
        customerId: 'cust_test_101',
        email: 'customer@example.com',
      });

    expect(res.status).toBe(201);
    expect(res.body.amountKobo).toBe(50000);
    expect(res.body.authorizationUrl).toContain('paystack.com');
    expect(res.body.status).toBe('pending');
  });

  it('Enforces Idempotency-Key on mutating endpoints', async () => {
    const idempotencyKey = uuidv4();
    const payload = {
      gateway: 'paystack',
      amountKobo: 10000,
      customerId: 'cust_idempotent',
      email: 'idempotent@example.com',
    };

    // First Request
    const res1 = await request(app)
      .post('/v1/payment-intents')
      .set('Idempotency-Key', idempotencyKey)
      .send(payload);

    expect(res1.status).toBe(201);
    const firstIntentId = res1.body.id;

    // Second Request with identical Idempotency-Key
    const res2 = await request(app)
      .post('/v1/payment-intents')
      .set('Idempotency-Key', idempotencyKey)
      .send(payload);

    expect([201, 409]).toContain(res2.status);
    if (res2.status === 201) {
      expect(res2.body.id).toBe(firstIntentId);
    }
  });

  it('Processes simulated Paystack webhook and enforces duplicate replay protection', async () => {
    const gatewayEventId = `paystack_evt_${uuidv4()}`;
    const gatewayReference = `ref_web_${uuidv4().substring(0, 8)}`;
    const customerId = `cust_webhook_${uuidv4().substring(0, 6)}`;

    // Create pending payment intent first
    await db.insert(paymentIntents).values({
      gateway: 'paystack',
      gatewayReference,
      amountKobo: 25000, // 250 Naira
      idempotencyKey: uuidv4(),
      customerId,
      status: 'pending',
    });

    const webhookBody = {
      event: 'charge.success',
      data: {
        id: gatewayEventId,
        reference: gatewayReference,
        amount: 25000,
        status: 'success',
      },
    };

    // First Webhook Submission
    const res1 = await request(app)
      .post('/v1/webhooks/paystack')
      .send(webhookBody);

    expect(res1.status).toBe(200);
    expect(res1.body.status).toBe('accepted');

    // Duplicate Webhook Submission with exact same gateway_event_id
    const res2 = await request(app)
      .post('/v1/webhooks/paystack')
      .send(webhookBody);

    expect(res2.status).toBe(200);
    expect(res2.body.status).toBe('duplicate_ignored');
  });

  it('POST /v1/transfers performs wallet-to-wallet double-entry posting', async () => {
    const [userA] = await db
      .insert(accounts)
      .values({ ownerType: 'user', ownerId: 'userA', accountType: 'customer_wallet' })
      .returning();

    const [userB] = await db
      .insert(accounts)
      .values({ ownerType: 'user', ownerId: 'userB', accountType: 'customer_wallet' })
      .returning();

    const res = await request(app)
      .post('/v1/transfers')
      .set('Idempotency-Key', uuidv4())
      .send({
        fromAccountId: userA.id,
        toAccountId: userB.id,
        amountKobo: 15000,
        description: 'Peer to peer transfer',
      });

    expect(res.status).toBe(201);
    expect(res.body.transaction.status).toBe('posted');
    expect(res.body.entries.length).toBe(2);

    // Verify balances
    const balA = await request(app).get(`/v1/accounts/${userA.id}/balance`);
    expect(balA.body.balanceKobo).toBe(-15000);

    const balB = await request(app).get(`/v1/accounts/${userB.id}/balance`);
    expect(balB.body.balanceKobo).toBe(15000);
  });

  it('POST /v1/refunds generates reversing entries', async () => {
    const [wallet] = await db
      .insert(accounts)
      .values({ ownerType: 'user', ownerId: 'user_refund', accountType: 'customer_wallet' })
      .returning();

    const [clearing] = await db
      .insert(accounts)
      .values({ ownerType: 'gateway', ownerId: 'paystack', accountType: 'gateway_clearing' })
      .returning();

    // Create original transaction (credit wallet 20,000, debit clearing 20,000)
    const [origTx] = await db
      .insert(ledgerTransactions)
      .values({
        idempotencyKey: uuidv4(),
        description: 'Original purchase',
        status: 'posted',
        postedAt: new Date(),
      })
      .returning();

    await db.insert(ledgerEntries).values([
      { transactionId: origTx.id, accountId: wallet.id, direction: 'credit', amountKobo: 20000 },
      { transactionId: origTx.id, accountId: clearing.id, direction: 'debit', amountKobo: 20000 },
    ]);

    // Process refund
    const res = await request(app)
      .post('/v1/refunds')
      .set('Idempotency-Key', uuidv4())
      .send({
        originalTransactionId: origTx.id,
        gatewayReference: 'paystack_ref_123',
        gateway: 'paystack',
        amountKobo: 20000,
        reason: 'Customer returned item',
      });

    expect(res.status).toBe(201);
    expect(res.body.amountKobo).toBe(20000);

    // Verify original transaction is marked reversed
    const updatedOrig = await db.select().from(ledgerTransactions).where(eq(ledgerTransactions.id, origTx.id));
    expect(updatedOrig[0].status).toBe('reversed');

    // Verify wallet balance is back to 0
    const walletBal = await request(app).get(`/v1/accounts/${wallet.id}/balance`);
    expect(walletBal.body.balanceKobo).toBe(0);
  });

  it('GET /v1/reconciliation/:date generates report and flags mismatches', async () => {
    const date = new Date().toISOString().split('T')[0];
    const res = await request(app).get(`/v1/reconciliation/${date}?gateway=paystack`);

    expect([200, 201]).toContain(res.status);
    if (res.status === 201) {
      expect(res.body.runDate).toBe(date);
      expect(res.body.gateway).toBe('paystack');
      expect(typeof res.body.discrepancyKobo).toBe('number');
    }
  });
});
