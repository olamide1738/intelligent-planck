import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import * as dotenv from 'dotenv';
import { idempotencyMiddleware } from './http/middleware/idempotency';
import { paymentIntentsRouter } from './http/routes/paymentIntents';
import { accountsRouter } from './http/routes/accounts';
import { transfersRouter } from './http/routes/transfers';
import { webhooksRouter } from './http/routes/webhooks';
import { refundsRouter } from './http/routes/refunds';
import { reconciliationRouter } from './http/routes/reconciliation';
import { healthRouter } from './http/routes/healthz';
import { startWebhookWorker } from './jobs/webhookWorker';
import { logger } from './utils/logger';

dotenv.config();

const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.static('public'));

// Save rawBody on request for webhook signature verification
app.use(
  express.json({
    verify: (req: Request, _res: Response, buf: Buffer) => {
      (req as any).rawBody = buf;
    },
  })
);

// Health check endpoint (bypasses idempotency)
app.use(healthRouter);

// Apply Idempotency Middleware to API endpoints
app.use(idempotencyMiddleware);

// Register API Routers
app.use(paymentIntentsRouter);
app.use(accountsRouter);
app.use(transfersRouter);
app.use(webhooksRouter);
app.use(refundsRouter);
app.use(reconciliationRouter);

// Global Error Handler
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  logger.error(err, 'Unhandled Application Error');
  res.status(500).json({ error: err.message || 'Internal Server Error' });
});

// Start background BullMQ webhook worker
startWebhookWorker();

if (process.env.NODE_ENV !== 'test') {
  app.listen(port, () => {
    logger.info(`Ledger Service listening on port ${port}`);
  });
}

export default app;
