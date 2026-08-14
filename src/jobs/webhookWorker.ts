import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { db } from '../db';
import { webhookEvents, paymentIntents, accounts } from '../db/schema';
import { eq } from 'drizzle-orm';
import { postTransaction } from '../domain/ledger';
import { WebhookEventPayload } from '../gateways/types';

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
export const redisConnection = new Redis(redisUrl, { maxRetriesPerRequest: null });

export const WEBHOOK_QUEUE_NAME = 'webhook-processing';

export const webhookQueue = new Queue(WEBHOOK_QUEUE_NAME, {
  connection: redisConnection,
});

export function startWebhookWorker() {
  const worker = new Worker<WebhookEventPayload>(
    WEBHOOK_QUEUE_NAME,
    async (job) => {
      const payload = job.data;
      const { gateway, gatewayEventId, gatewayReference, amountKobo, status } = payload;

      // 1. Fetch webhook event record from DB
      const events = await db
        .select()
        .from(webhookEvents)
        .where(eq(webhookEvents.gatewayEventId, gatewayEventId));

      if (events.length === 0) {
        throw new Error(`Webhook event with ID ${gatewayEventId} not found in DB.`);
      }

      const event = events[0];
      if (event.processedAt) {
        // Already processed
        return { status: 'already_processed' };
      }

      if (status === 'succeeded') {
        // 2. Find matching payment intent
        const intents = await db
          .select()
          .from(paymentIntents)
          .where(eq(paymentIntents.gatewayReference, gatewayReference));

        let customerId = 'default_customer';
        if (intents.length > 0) {
          const intent = intents[0];
          customerId = intent.customerId;

          // Update intent status to succeeded
          await db
            .update(paymentIntents)
            .set({ status: 'succeeded', updatedAt: new Date() })
            .where(eq(paymentIntents.id, intent.id));
        }

        // 3. Find or create accounts: gateway_clearing and customer_wallet
        const clearingAccounts = await db
          .select()
          .from(accounts)
          .where(eq(accounts.ownerId, gateway));

        let clearingAccountId = clearingAccounts[0]?.id;
        if (!clearingAccountId) {
          const [newClearing] = await db
            .insert(accounts)
            .values({
              ownerType: 'gateway',
              ownerId: gateway,
              accountType: 'gateway_clearing',
            })
            .returning();
          clearingAccountId = newClearing.id;
        }

        const walletAccounts = await db
          .select()
          .from(accounts)
          .where(eq(accounts.ownerId, customerId));

        let walletAccountId = walletAccounts[0]?.id;
        if (!walletAccountId) {
          const [newWallet] = await db
            .insert(accounts)
            .values({
              ownerType: 'customer',
              ownerId: customerId,
              accountType: 'customer_wallet',
            })
            .returning();
          walletAccountId = newWallet.id;
        }

        // 4. Post double-entry transaction: Debit Gateway Clearing, Credit Customer Wallet
        const ledgerIdempotencyKey = `ledger_tx_${gateway}_${gatewayEventId}`;
        await postTransaction(
          ledgerIdempotencyKey,
          `Payment settlement from ${gateway} for ref ${gatewayReference}`,
          [
            { accountId: clearingAccountId, direction: 'debit', amountKobo },
            { accountId: walletAccountId, direction: 'credit', amountKobo },
          ]
        );
      }

      // 5. Mark webhook event processed
      await db
        .update(webhookEvents)
        .set({ processedAt: new Date() })
        .where(eq(webhookEvents.id, event.id));

      return { status: 'success' };
    },
    { connection: redisConnection }
  );

  worker.on('failed', (job, err) => {
    console.error(`Webhook job ${job?.id} failed with error: ${err.message}`);
  });

  return worker;
}
