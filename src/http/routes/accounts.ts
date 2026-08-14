import { Router, Request, Response } from 'express';
import { getAccountBalance, getAccountEntries } from '../../domain/ledger';

export const accountsRouter = Router();

accountsRouter.get('/v1/accounts/:id/balance', async (req: Request, res: Response): Promise<void> => {
  const accountId = String(req.params.id);
  try {
    const balanceKobo = await getAccountBalance(accountId);
    res.json({ accountId, balanceKobo });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

accountsRouter.get('/v1/accounts/:id/entries', async (req: Request, res: Response): Promise<void> => {
  const accountId = String(req.params.id);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
  const offset = Math.max(0, Number(req.query.offset || 0));

  try {
    const entries = await getAccountEntries(accountId, limit, offset);
    res.json({ accountId, limit, offset, entries });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});
