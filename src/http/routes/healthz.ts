import { Router, Request, Response } from 'express';
import { db } from '../../db';
import { sql } from 'drizzle-orm';
import { redisConnection } from '../../jobs/webhookWorker';

export const healthRouter = Router();

healthRouter.get('/healthz', async (req: Request, res: Response): Promise<void> => {
  let dbStatus = 'ok';
  let redisStatus = 'ok';

  try {
    await db.execute(sql`SELECT 1`);
  } catch (err: any) {
    dbStatus = `error: ${err.message}`;
  }

  try {
    const ping = await redisConnection.ping();
    if (ping !== 'PONG') {
      redisStatus = `unexpected ping response: ${ping}`;
    }
  } catch (err: any) {
    redisStatus = `error: ${err.message}`;
  }

  const isHealthy = dbStatus === 'ok' && redisStatus === 'ok';

  res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'healthy' : 'unhealthy',
    timestamp: new Date().toISOString(),
    services: {
      database: dbStatus,
      redis: redisStatus,
    },
  });
});
