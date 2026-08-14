import { Router, Request, Response } from 'express';
import { postTransaction } from '../../domain/ledger';
import { v4 as uuidv4 } from 'uuid';

export const transfersRouter = Router();

transfersRouter.post('/v1/transfers', async (req: Request, res: Response): Promise<void> => {
  const { fromAccountId, toAccountId, amountKobo, description = 'Wallet transfer' } = req.body;
  const idempotencyKey = (req.header('Idempotency-Key') || req.header('idempotency-key')) ?? uuidv4();

  if (!fromAccountId || !toAccountId || !amountKobo || amountKobo <= 0) {
    res.status(400).json({ error: 'fromAccountId, toAccountId, and positive amountKobo are required.' });
    return;
  }

  try {
    const result = await postTransaction(idempotencyKey, description, [
      { accountId: fromAccountId, direction: 'debit', amountKobo },
      { accountId: toAccountId, direction: 'credit', amountKobo },
    ]);

    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});
