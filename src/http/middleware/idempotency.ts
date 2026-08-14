import { Request, Response, NextFunction } from 'express';
import { redisConnection } from '../../jobs/webhookWorker';

export async function idempotencyMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  // Webhooks and health check do not require Idempotency-Key header
  if (req.path.startsWith('/v1/webhooks') || req.path === '/healthz') {
    return next();
  }

  const idempotencyKey = req.header('Idempotency-Key') || req.header('idempotency-key');

  if (!idempotencyKey) {
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
      res.status(400).json({ error: 'Missing required Idempotency-Key header' });
      return;
    }
    return next();
  }

  const cacheKey = `idempotency:${req.method}:${req.path}:${idempotencyKey}`;
  const lockKey = `idempotency_lock:${cacheKey}`;

  try {
    // Check if cached response exists
    const cachedResponse = await redisConnection.get(cacheKey);
    if (cachedResponse) {
      const parsed = JSON.parse(cachedResponse);
      res.setHeader('X-Cache-Hit', 'true');
      res.status(parsed.status).json(parsed.body);
      return;
    }

    // Acquire lock to prevent race conditions during concurrent identical requests
    const acquired = await redisConnection.set(lockKey, 'in_flight', 'PX', 10000, 'NX');
    if (!acquired) {
      res.status(409).json({ error: 'A request with this Idempotency-Key is currently processing.' });
      return;
    }

    // Intercept res.json to store response in Redis upon successful completion
    const originalJson = res.json.bind(res);
    res.json = (body: any): Response => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        redisConnection.set(cacheKey, JSON.stringify({ status: res.statusCode, body }), 'EX', 86400).catch(console.error);
      }
      redisConnection.del(lockKey).catch(console.error);
      return originalJson(body);
    };

    next();
  } catch (err) {
    console.error('Idempotency middleware error:', err);
    next();
  }
}
