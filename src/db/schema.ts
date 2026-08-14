import { pgTable, uuid, varchar, timestamp, pgEnum, bigint, check, jsonb, boolean, index } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// Enums
export const accountTypeEnum = pgEnum('account_type', [
  'customer_wallet',
  'platform_revenue',
  'gateway_clearing',
  'refund_liability',
]);

export const transactionStatusEnum = pgEnum('transaction_status', [
  'pending',
  'posted',
  'reversed',
]);

export const entryDirectionEnum = pgEnum('entry_direction', ['debit', 'credit']);

export const gatewayEnum = pgEnum('gateway', ['paystack', 'flutterwave']);

export const paymentIntentStatusEnum = pgEnum('payment_intent_status', [
  'pending',
  'succeeded',
  'failed',
  'cancelled',
]);

export const reconciliationStatusEnum = pgEnum('reconciliation_status', [
  'pending',
  'completed',
  'discrepancies_found',
]);

// Tables
export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerType: varchar('owner_type', { length: 50 }).notNull(),
    ownerId: varchar('owner_id', { length: 255 }).notNull(),
    accountType: accountTypeEnum('account_type').notNull(),
    currency: varchar('currency', { length: 3 }).notNull().default('NGN'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => ({
    ownerIdx: index('accounts_owner_idx').on(table.ownerType, table.ownerId),
    accountTypeIdx: index('accounts_type_idx').on(table.accountType),
  })
);

export const ledgerTransactions = pgTable(
  'ledger_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    idempotencyKey: varchar('idempotency_key', { length: 255 }).notNull().unique(),
    description: varchar('description', { length: 255 }).notNull(),
    status: transactionStatusEnum('status').notNull().default('pending'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    postedAt: timestamp('posted_at'),
  },
  (table) => ({
    idempotencyIdx: index('ledger_tx_idempotency_idx').on(table.idempotencyKey),
  })
);

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    transactionId: uuid('transaction_id')
      .references(() => ledgerTransactions.id)
      .notNull(),
    accountId: uuid('account_id')
      .references(() => accounts.id)
      .notNull(),
    direction: entryDirectionEnum('direction').notNull(),
    amountKobo: bigint('amount_kobo', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => ({
    amountCheck: check('amount_kobo_check', sql`${table.amountKobo} > 0`),
    txIdx: index('ledger_entries_tx_idx').on(table.transactionId),
    accountIdx: index('ledger_entries_account_idx').on(table.accountId),
    accountCreatedIdx: index('ledger_entries_account_created_idx').on(table.accountId, table.createdAt),
  })
);

export const paymentIntents = pgTable(
  'payment_intents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    gateway: gatewayEnum('gateway').notNull(),
    gatewayReference: varchar('gateway_reference', { length: 255 }),
    amountKobo: bigint('amount_kobo', { mode: 'number' }).notNull(),
    currency: varchar('currency', { length: 3 }).notNull().default('NGN'),
    status: paymentIntentStatusEnum('status').notNull().default('pending'),
    idempotencyKey: varchar('idempotency_key', { length: 255 }).notNull().unique(),
    customerId: varchar('customer_id', { length: 255 }).notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => ({
    intentIdempotencyIdx: index('payment_intents_idempotency_idx').on(table.idempotencyKey),
    gatewayRefIdx: index('payment_intents_gateway_ref_idx').on(table.gatewayReference),
  })
);

export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    gateway: gatewayEnum('gateway').notNull(),
    eventType: varchar('event_type', { length: 100 }).notNull(),
    gatewayEventId: varchar('gateway_event_id', { length: 255 }).notNull().unique(),
    payload: jsonb('payload').notNull(),
    signatureVerified: boolean('signature_verified').notNull().default(false),
    processedAt: timestamp('processed_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => ({
    gatewayEventIdx: index('webhook_events_gateway_event_idx').on(table.gatewayEventId),
  })
);

export const reconciliationRuns = pgTable(
  'reconciliation_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runDate: varchar('run_date', { length: 10 }).notNull(), // YYYY-MM-DD
    gateway: gatewayEnum('gateway').notNull(),
    discrepanciesFound: bigint('discrepancies_found', { mode: 'number' }).notNull().default(0),
    status: reconciliationStatusEnum('status').notNull().default('pending'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => ({
    runDateGatewayIdx: index('reconciliation_run_date_gateway_idx').on(table.runDate, table.gateway),
  })
);
