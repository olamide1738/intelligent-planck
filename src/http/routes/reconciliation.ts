import { Router, Request, Response } from 'express';
import { db } from '../../db';
import { reconciliationRuns } from '../../db/schema';
import { eq } from 'drizzle-orm';
import { runReconciliation } from '../../jobs/reconciliationJob';

export const reconciliationRouter = Router();

reconciliationRouter.get('/v1/reconciliation/:date', async (req: Request, res: Response): Promise<void> => {
  const dateStr = String(req.params.date);
  const gatewayStr = String(req.query.gateway || 'paystack') === 'flutterwave' ? 'flutterwave' : 'paystack';

  // Check if a run already exists for this date and gateway
  const existing = await db
    .select()
    .from(reconciliationRuns)
    .where(eq(reconciliationRuns.runDate, dateStr));

  if (existing.length > 0 && req.query.force !== 'true') {
    res.json({ runs: existing });
    return;
  }

  try {
    const report = await runReconciliation(dateStr, gatewayStr);
    res.status(201).json(report);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
