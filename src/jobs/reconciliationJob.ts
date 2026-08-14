import { db } from '../db';
import { reconciliationRuns, accounts, ledgerEntries } from '../db/schema';
import { eq, and, sql } from 'drizzle-orm';
import { GatewayFactory } from '../gateways/factory';

export async function runReconciliation(date: string, gatewayName: 'paystack' | 'flutterwave') {
  const adapter = GatewayFactory.getGateway(gatewayName);
  const settlementReport = await adapter.fetchSettlementReport(date);

  const totalGatewayKobo = settlementReport.reduce((acc, item) => acc + item.amountKobo, 0);

  // Find clearing account for gateway
  const clearingAccounts = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.ownerId, gatewayName), eq(accounts.accountType, 'gateway_clearing')));

  let internalClearingKobo = 0;
  if (clearingAccounts.length > 0) {
    const clearingAccountId = clearingAccounts[0].id;
    // Calculate total net debits to gateway_clearing for that date range
    const result = await db.execute(
      sql`SELECT COALESCE(SUM(CASE WHEN direction = 'debit' THEN amount_kobo ELSE -amount_kobo END), 0) as total FROM ledger_entries WHERE account_id = ${clearingAccountId} AND DATE(created_at) = ${date}::date`
    );
    internalClearingKobo = Number(result.rows[0]?.total ?? 0);
  }

  const discrepancy = Math.abs(internalClearingKobo - totalGatewayKobo);
  const status = discrepancy > 0 ? ('discrepancies_found' as const) : ('completed' as const);

  const [run] = await db
    .insert(reconciliationRuns)
    .values({
      runDate: date,
      gateway: gatewayName,
      discrepanciesFound: discrepancy,
      status,
    })
    .returning();

  return {
    runId: run.id,
    runDate: date,
    gateway: gatewayName,
    internalClearingKobo,
    totalGatewayKobo,
    discrepancyKobo: discrepancy,
    status: run.status,
    createdAt: run.createdAt,
  };
}
