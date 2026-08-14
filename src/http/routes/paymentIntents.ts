import { Router, Request, Response } from 'express';
import { db } from '../../db';
import { paymentIntents } from '../../db/schema';
import { eq } from 'drizzle-orm';
import { GatewayFactory } from '../../gateways/factory';
import { v4 as uuidv4 } from 'uuid';

export const paymentIntentsRouter = Router();

paymentIntentsRouter.post('/v1/payment-intents', async (req: Request, res: Response): Promise<void> => {
  const { gateway = 'paystack', amountKobo, customerId, email, callbackUrl } = req.body;
  const idempotencyKey = ((req.header('Idempotency-Key') || req.header('idempotency-key')) as string) ?? uuidv4();

  if (!amountKobo || !customerId || !email) {
    res.status(400).json({ error: 'amountKobo, customerId, and email are required.' });
    return;
  }

  const reference = `ref_${Date.now()}_${uuidv4().substring(0, 8)}`;
  const selectedGateway = gateway === 'flutterwave' ? 'flutterwave' : 'paystack';

  // Initialize payment gateway with automatic fallback if primary fails
  const { result, usedGateway } = await GatewayFactory.initializePaymentWithFallback(selectedGateway, {
    amountKobo,
    email,
    reference,
    callbackUrl,
  });

  const [intent] = await db
    .insert(paymentIntents)
    .values({
      gateway: usedGateway,
      gatewayReference: result.reference,
      amountKobo,
      idempotencyKey,
      customerId,
      status: 'pending',
    })
    .returning();

  res.status(201).json({
    id: intent.id,
    gateway: intent.gateway,
    gatewayReference: intent.gatewayReference,
    authorizationUrl: result.authorizationUrl,
    amountKobo: intent.amountKobo,
    status: intent.status,
    createdAt: intent.createdAt,
  });
});

paymentIntentsRouter.get('/v1/payment-intents/:id', async (req: Request, res: Response): Promise<void> => {
  const idStr = String(req.params.id);
  const intents = await db.select().from(paymentIntents).where(eq(paymentIntents.id, idStr));

  if (intents.length === 0) {
    res.status(404).json({ error: 'Payment intent not found' });
    return;
  }

  res.json(intents[0]);
});
