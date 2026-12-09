import { Request, Response, NextFunction } from 'express';

interface RateBucket {
  timestamps: number[];
}

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_READ_REQUESTS = 120;
const MAX_SUBMIT_REQUESTS = 20;

const readBuckets = new Map<string, RateBucket>();
const submitBuckets = new Map<string, RateBucket>();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function checkBucket(
  store: Map<string, RateBucket>,
  key: string,
  maxRequests: number
): boolean {
  const now = Date.now();
  const cutoff = now - WINDOW_MS;
  const existing = store.get(key);
  const recent = (existing?.timestamps || []).filter((ts) => ts > cutoff);

  if (recent.length >= maxRequests) {
    store.set(key, { timestamps: recent });
    return false;
  }

  recent.push(now);
  store.set(key, { timestamps: recent });

  // Opportunistic cleanup so memory stays bounded
  if (store.size > 5000) {
    for (const [k, v] of store.entries()) {
      if (v.timestamps.every((t) => t <= cutoff)) {
        store.delete(k);
      }
    }
  }
  return true;
}

export function publicSurveyRateLimit(kind: 'read' | 'submit') {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = getClientIp(req);
    const allowed =
      kind === 'submit'
        ? checkBucket(submitBuckets, ip, MAX_SUBMIT_REQUESTS)
        : checkBucket(readBuckets, ip, MAX_READ_REQUESTS);

    if (!allowed) {
      res.status(429).json({
        success: false,
        message: 'Too many requests. Please wait a few minutes before trying again.',
      });
      return;
    }

    next();
  };
}
