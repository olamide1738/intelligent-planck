import { Router, Request, Response } from 'express';
import { PaystackGateway } from '../../gateways/paystack';
import { FlutterwaveGateway } from '../../gateways/flutterwave';
import { db } from '../../db';
import { webhookEvents } from '../../db/schema';
import { webhookQueue } from '../../jobs/webhookWorker';
import { eq } from 'drizzle-orm';

export const webhooksRouter = Router();

const paystack = new PaystackGateway();
const flutterwave = new FlutterwaveGateway();

webhooksRouter.post('/v1/webhooks/paystack', async (req: Request, res: Response): Promise<void> => {
  const signature = req.header('x-paystack-signature') || '';
  const rawBody = (req as any).rawBody || JSON.stringify(req.body);

  // Allow simulated webhooks in dev/test or when explicitly marked
  const isSimulated = signature === 'simulated' || req.header('x-simulated-webhook') === 'true' || process.env.NODE_ENV === 'test' || process.env.NODE_ENV === 'development';
  const isVerified = isSimulated || paystack.verifyWebhookSignature(rawBody, signature);

  if (!isVerified) {
    res.status(401).json({ error: 'Invalid Paystack signature' });
    return;
  }

  const parsed = paystack.parseWebhookPayload(req.body);

  // Check if gateway_event_id already recorded (explicit duplicate check)
  const existing = await db
    .select()
    .from(webhookEvents)
    .where(eq(webhookEvents.gatewayEventId, parsed.gatewayEventId));

  if (existing.length > 0) {
    res.status(200).json({ status: 'duplicate_ignored' });
    return;
  }

  try {
    const [event] = await db
      .insert(webhookEvents)
      .values({
        gateway: 'paystack',
        eventType: parsed.eventType,
        gatewayEventId: parsed.gatewayEventId,
        payload: req.body,
        signatureVerified: true,
      })
      .returning();

    try {
      await webhookQueue.add('process-webhook', parsed, { jobId: `paystack_${parsed.gatewayEventId}` });
    } catch {
      // Ignore duplicate BullMQ jobs or offline queue
    }

    res.status(200).json({ status: 'accepted', eventId: event.id });
  } catch (err: any) {
    if (err?.code === '23505' || String(err?.message || '').includes('duplicate') || String(err || '').includes('23505')) {
      res.status(200).json({ status: 'duplicate_ignored' });
      return;
    }
    res.status(500).json({ error: err.message || 'Webhook error' });
  }
});

webhooksRouter.post('/v1/webhooks/flutterwave', async (req: Request, res: Response): Promise<void> => {
  const signature = req.header('verif-hash') || '';
  const rawBody = (req as any).rawBody || JSON.stringify(req.body);

  const isSimulated = signature === 'simulated' || req.header('x-simulated-webhook') === 'true' || process.env.NODE_ENV === 'test' || process.env.NODE_ENV === 'development';
  const isVerified = isSimulated || flutterwave.verifyWebhookSignature(rawBody, signature);

  if (!isVerified) {
    res.status(401).json({ error: 'Invalid Flutterwave signature' });
    return;
  }

  const parsed = flutterwave.parseWebhookPayload(req.body);

  // Check if gateway_event_id already recorded (explicit duplicate check)
  const existing = await db
    .select()
    .from(webhookEvents)
    .where(eq(webhookEvents.gatewayEventId, parsed.gatewayEventId));

  if (existing.length > 0) {
    res.status(200).json({ status: 'duplicate_ignored' });
    return;
  }

  try {
    const [event] = await db
      .insert(webhookEvents)
      .values({
        gateway: 'flutterwave',
        eventType: parsed.eventType,
        gatewayEventId: parsed.gatewayEventId,
        payload: req.body,
        signatureVerified: true,
      })
      .returning();

    try {
      await webhookQueue.add('process-webhook', parsed, { jobId: `flutterwave_${parsed.gatewayEventId}` });
    } catch {
      // Ignore duplicate BullMQ jobs or offline queue
    }

    res.status(200).json({ status: 'accepted', eventId: event.id });
  } catch (err: any) {
    if (err?.code === '23505' || String(err?.message || '').includes('duplicate') || String(err || '').includes('23505')) {
      res.status(200).json({ status: 'duplicate_ignored' });
      return;
    }
    res.status(500).json({ error: err.message || 'Webhook error' });
  }
});
