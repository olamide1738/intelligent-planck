import { Router, Request, Response } from 'express';
import { processRefund } from '../../domain/refunds';

export const refundsRouter = Router();

refundsRouter.post('/v1/refunds', async (req: Request, res: Response): Promise<void> => {
  const { originalTransactionId, gatewayReference, gateway = 'paystack', amountKobo, reason } = req.body;

  if (!originalTransactionId || !gatewayReference || !amountKobo || amountKobo <= 0) {
    res.status(400).json({ error: 'originalTransactionId, gatewayReference, and positive amountKobo are required.' });
    return;
  }

  try {
    const result = await processRefund({
      originalTransactionId,
      gatewayReference,
      gateway,
      amountKobo,
      reason,
    });

    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});
