import { db, pool } from './index';
import { accounts } from './schema';
import { postTransaction } from '../domain/ledger';
import { v4 as uuidv4 } from 'uuid';

async function seed() {
  console.log('Seeding database with demo accounts and initial ledger entries...');

  // 1. Create Demo Accounts
  const [custWallet] = await db
    .insert(accounts)
    .values({
      ownerType: 'customer',
      ownerId: 'cust_demo_001',
      accountType: 'customer_wallet',
      currency: 'NGN',
    })
    .returning();

  const [platformRevenue] = await db
    .insert(accounts)
    .values({
      ownerType: 'platform',
      ownerId: 'platform_company',
      accountType: 'platform_revenue',
      currency: 'NGN',
    })
    .returning();

  const [paystackClearing] = await db
    .insert(accounts)
    .values({
      ownerType: 'gateway',
      ownerId: 'paystack',
      accountType: 'gateway_clearing',
      currency: 'NGN',
    })
    .returning();

  const [refundLiability] = await db
    .insert(accounts)
    .values({
      ownerType: 'platform',
      ownerId: 'platform_refunds',
      accountType: 'refund_liability',
      currency: 'NGN',
    })
    .returning();

  console.log('Created accounts:');
  console.log(` - Customer Wallet: ${custWallet.id}`);
  console.log(` - Platform Revenue: ${platformRevenue.id}`);
  console.log(` - Paystack Clearing: ${paystackClearing.id}`);
  console.log(` - Refund Liability: ${refundLiability.id}`);

  // 2. Initial Deposit Transaction (100,000 kobo = 1,000 NGN)
  await postTransaction(uuidv4(), 'Demo initial customer deposit', [
    { accountId: paystackClearing.id, direction: 'debit', amountKobo: 100000 },
    { accountId: custWallet.id, direction: 'credit', amountKobo: 100000 },
  ]);

  // 3. Platform Fee Deduction (5,000 kobo = 50 NGN)
  await postTransaction(uuidv4(), 'Demo platform commission fee', [
    { accountId: custWallet.id, direction: 'debit', amountKobo: 5000 },
    { accountId: platformRevenue.id, direction: 'credit', amountKobo: 5000 },
  ]);

  console.log('Successfully seeded initial ledger transactions!');
  await pool.end();
}

seed().catch((err) => {
  console.error('Seeding failed:', err);
  process.exit(1);
});
