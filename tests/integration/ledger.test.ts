import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { db, pool } from '../../src/db';
import { accounts, ledgerTransactions, ledgerEntries } from '../../src/db/schema';
import { postTransaction, getAccountBalance, getAccountEntries } from '../../src/domain/ledger';
import { sql } from 'drizzle-orm';
import { v4 as uuidv4 } from 'uuid';

describe('Ledger Core & Concurrency Safety', () => {
  beforeAll(async () => {
    try {
      await db.execute(sql`TRUNCATE TABLE ledger_entries, ledger_transactions, accounts CASCADE`);
    } catch {}
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE TABLE ledger_entries, ledger_transactions, accounts CASCADE`);
  });

  it('should reject unbalanced transactions where debits != credits', async () => {
    const [account1] = await db
      .insert(accounts)
      .values({
        ownerType: 'user',
        ownerId: 'user_1',
        accountType: 'customer_wallet',
      })
      .returning();

    const [account2] = await db
      .insert(accounts)
      .values({
        ownerType: 'platform',
        ownerId: 'platform_1',
        accountType: 'platform_revenue',
      })
      .returning();

    await expect(
      postTransaction(uuidv4(), 'Test unbalanced', [
        { accountId: account1.id, direction: 'debit', amountKobo: 1000 },
        { accountId: account2.id, direction: 'credit', amountKobo: 500 },
      ])
    ).rejects.toThrow(/Unbalanced transaction/i);
  });

  it('should reject transactions with non-positive or float amounts', async () => {
    const [account1] = await db
      .insert(accounts)
      .values({
        ownerType: 'user',
        ownerId: 'user_2',
        accountType: 'customer_wallet',
      })
      .returning();

    const [account2] = await db
      .insert(accounts)
      .values({
        ownerType: 'platform',
        ownerId: 'platform_1',
        accountType: 'gateway_clearing',
      })
      .returning();

    await expect(
      postTransaction(uuidv4(), 'Test zero amount', [
        { accountId: account1.id, direction: 'debit', amountKobo: 0 },
        { accountId: account2.id, direction: 'credit', amountKobo: 0 },
      ])
    ).rejects.toThrow(/must be a positive integer/i);

    await expect(
      postTransaction(uuidv4(), 'Test float amount', [
        { accountId: account1.id, direction: 'debit', amountKobo: 10.5 },
        { accountId: account2.id, direction: 'credit', amountKobo: 10.5 },
      ])
    ).rejects.toThrow(/must be a positive integer/i);
  });

  it('should handle idempotency key duplication gracefully', async () => {
    const [account1] = await db
      .insert(accounts)
      .values({
        ownerType: 'user',
        ownerId: 'user_3',
        accountType: 'customer_wallet',
      })
      .returning();

    const [account2] = await db
      .insert(accounts)
      .values({
        ownerType: 'gateway',
        ownerId: 'paystack',
        accountType: 'gateway_clearing',
      })
      .returning();

    const idempotencyKey = uuidv4();

    const res1 = await postTransaction(idempotencyKey, 'Original funding', [
      { accountId: account1.id, direction: 'credit', amountKobo: 5000 },
      { accountId: account2.id, direction: 'debit', amountKobo: 5000 },
    ]);

    expect(res1.isDuplicate).toBe(false);
    expect(res1.transaction.idempotencyKey).toBe(idempotencyKey);

    const res2 = await postTransaction(idempotencyKey, 'Duplicate call', [
      { accountId: account1.id, direction: 'credit', amountKobo: 5000 },
      { accountId: account2.id, direction: 'debit', amountKobo: 5000 },
    ]);

    expect(res2.isDuplicate).toBe(true);
    expect(res2.transaction.id).toBe(res1.transaction.id);

    const totalEntries = await db.select().from(ledgerEntries);
    expect(totalEntries.length).toBe(2);
  });

  it('should calculate account balance accurately', async () => {
    const [wallet] = await db
      .insert(accounts)
      .values({
        ownerType: 'user',
        ownerId: 'user_balance_test',
        accountType: 'customer_wallet',
      })
      .returning();

    const [clearing] = await db
      .insert(accounts)
      .values({
        ownerType: 'gateway',
        ownerId: 'paystack',
        accountType: 'gateway_clearing',
      })
      .returning();

    const [revenue] = await db
      .insert(accounts)
      .values({
        ownerType: 'platform',
        ownerId: 'platform_main',
        accountType: 'platform_revenue',
      })
      .returning();

    await postTransaction(uuidv4(), 'Deposit', [
      { accountId: wallet.id, direction: 'credit', amountKobo: 10000 },
      { accountId: clearing.id, direction: 'debit', amountKobo: 10000 },
    ]);

    await postTransaction(uuidv4(), 'Platform Fee', [
      { accountId: wallet.id, direction: 'debit', amountKobo: 3000 },
      { accountId: revenue.id, direction: 'credit', amountKobo: 3000 },
    ]);

    const balance = await getAccountBalance(wallet.id);
    expect(balance).toBe(7000);

    const entries = await getAccountEntries(wallet.id, 10, 0);
    expect(entries.length).toBe(2);
  });

  it('should handle 20 concurrent postings without balance corruption or deadlocks', async () => {
    const [wallet] = await db
      .insert(accounts)
      .values({
        ownerType: 'user',
        ownerId: 'concurrent_user',
        accountType: 'customer_wallet',
      })
      .returning();

    const [clearing] = await db
      .insert(accounts)
      .values({
        ownerType: 'gateway',
        ownerId: 'flutterwave',
        accountType: 'gateway_clearing',
      })
      .returning();

    const promises = Array.from({ length: 20 }).map((_, i) =>
      postTransaction(uuidv4(), `Concurrent transaction ${i}`, [
        { accountId: wallet.id, direction: 'credit', amountKobo: 250 },
        { accountId: clearing.id, direction: 'debit', amountKobo: 250 },
      ])
    );

    const results = await Promise.all(promises);
    expect(results.length).toBe(20);

    const walletBalance = await getAccountBalance(wallet.id);
    expect(walletBalance).toBe(5000);

    const clearingBalance = await getAccountBalance(clearing.id);
    expect(clearingBalance).toBe(-5000);
  });
});
