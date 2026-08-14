import { db } from '../db';
import { ledgerTransactions, ledgerEntries, accounts } from '../db/schema';
import { eq } from 'drizzle-orm';
import { postTransaction } from './ledger';
import { GatewayFactory } from '../gateways/factory';
import { v4 as uuidv4 } from 'uuid';

export type RefundParams = {
  originalTransactionId: string;
  gatewayReference: string;
  gateway: 'paystack' | 'flutterwave';
  amountKobo: number;
  reason?: string;
};

export async function processRefund(params: RefundParams) {
  const { originalTransactionId, gatewayReference, gateway, amountKobo, reason } = params;

  // 1. Fetch original transaction and its entries
  const txs = await db.select().from(ledgerTransactions).where(eq(ledgerTransactions.id, originalTransactionId));
  if (txs.length === 0) {
    throw new Error(`Original transaction ${originalTransactionId} not found.`);
  }

  const originalTx = txs[0];
  if (originalTx.status === 'reversed') {
    throw new Error(`Transaction ${originalTransactionId} has already been fully reversed.`);
  }

  const origEntries = await db
    .select()
    .from(ledgerEntries)
    .where(eq(ledgerEntries.transactionId, originalTransactionId));

  // 2. Call gateway refund API
  const gatewayAdapter = GatewayFactory.getGateway(gateway);
  const refundResult = await gatewayAdapter.refundPayment({
    transactionReference: gatewayReference,
    amountKobo,
    reason,
  });

  // 3. Generate reversing entries
  // Reversing entries invert original directions: Debit becomes Credit, Credit becomes Debit
  const reversingEntries = origEntries.map((entry) => ({
    accountId: entry.accountId,
    direction: entry.direction === 'debit' ? ('credit' as const) : ('debit' as const),
    amountKobo: amountKobo, // Supports full or partial amount
  }));

  const idempotencyKey = `refund_${originalTransactionId}_${uuidv4().substring(0, 8)}`;
  const postedRefund = await postTransaction(
    idempotencyKey,
    `Refund for tx ${originalTransactionId}: ${reason || 'Customer refund'}`,
    reversingEntries
  );

  // 4. Update status of original transaction to reversed
  await db
    .update(ledgerTransactions)
    .set({ status: 'reversed' })
    .where(eq(ledgerTransactions.id, originalTransactionId));

  return {
    refundTransactionId: postedRefund.transaction.id,
    gatewayRefundReference: refundResult.refundReference,
    status: refundResult.status,
    amountKobo,
  };
}
