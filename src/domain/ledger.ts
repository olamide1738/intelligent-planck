import { db } from '../db';
import { ledgerTransactions, ledgerEntries, accounts } from '../db/schema';
import { sql, eq, desc } from 'drizzle-orm';

export type LedgerEntryInput = {
  accountId: string;
  direction: 'debit' | 'credit';
  amountKobo: number;
};

export async function postTransaction(
  idempotencyKey: string,
  description: string,
  entries: LedgerEntryInput[]
) {
  if (!entries || entries.length < 2) {
    throw new Error('Transaction must contain at least two entries.');
  }

  // 1. Validate entries balance to zero (debits = credits)
  let debitSum = 0;
  let creditSum = 0;

  for (const entry of entries) {
    if (!Number.isInteger(entry.amountKobo) || entry.amountKobo <= 0) {
      throw new Error(`Invalid amount: ${entry.amountKobo}. Amount in kobo must be a positive integer.`);
    }
    if (entry.direction === 'debit') {
      debitSum += entry.amountKobo;
    } else if (entry.direction === 'credit') {
      creditSum += entry.amountKobo;
    } else {
      throw new Error(`Invalid entry direction: ${entry.direction}`);
    }
  }

  if (debitSum !== creditSum) {
    throw new Error(`Unbalanced transaction: debits (${debitSum}) != credits (${creditSum})`);
  }

  // 2. Execute inside a DB transaction
  return await db.transaction(async (tx) => {
    // 3. Lock affected accounts in sorted order FIRST to prevent deadlocks
    const accountIds = entries.map((e) => e.accountId);
    const sortedAccountIds = [...new Set(accountIds)].sort();

    await tx.execute(
      sql`SELECT id FROM accounts WHERE id IN (${sql.join(sortedAccountIds, sql`, `)}) ORDER BY id ASC FOR UPDATE`
    );

    // 4. Check for idempotency
    const existing = await tx
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.idempotencyKey, idempotencyKey));

    if (existing.length > 0) {
      const existingEntries = await tx
        .select()
        .from(ledgerEntries)
        .where(eq(ledgerEntries.transactionId, existing[0].id));
      return {
        transaction: existing[0],
        entries: existingEntries,
        isDuplicate: true,
      };
    }

    // 5. Create the transaction record
    const [transaction] = await tx
      .insert(ledgerTransactions)
      .values({
        idempotencyKey,
        description,
        status: 'posted',
        postedAt: new Date(),
      })
      .returning();

    // 6. Create the entries
    const entriesToInsert = entries.map((entry) => ({
      transactionId: transaction.id,
      accountId: entry.accountId,
      direction: entry.direction,
      amountKobo: entry.amountKobo,
    }));

    const insertedEntries = await tx.insert(ledgerEntries).values(entriesToInsert).returning();

    return {
      transaction,
      entries: insertedEntries,
      isDuplicate: false,
    };
  });
}

export async function getAccountBalance(accountId: string): Promise<number> {
  const account = await db.select().from(accounts).where(eq(accounts.id, accountId));
  if (account.length === 0) {
    throw new Error(`Account with ID ${accountId} not found.`);
  }

  const result = await db.execute(
    sql`SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END), 0) as balance FROM ledger_entries WHERE account_id = ${accountId}`
  );

  const rawBalance = result.rows[0]?.balance;
  return Number(rawBalance ?? 0);
}

export async function getAccountEntries(
  accountId: string,
  limit: number = 20,
  offset: number = 0
) {
  const account = await db.select().from(accounts).where(eq(accounts.id, accountId));
  if (account.length === 0) {
    throw new Error(`Account with ID ${accountId} not found.`);
  }

  const entries = await db
    .select()
    .from(ledgerEntries)
    .where(eq(ledgerEntries.accountId, accountId))
    .orderBy(desc(ledgerEntries.createdAt))
    .limit(limit)
    .offset(offset);

  return entries;
}
