/**
 * 纯逻辑固定窗口限流器（无任何 server-only / Supabase 依赖）。
 * 抽出来是为了：1) 作为共享存储不可用时的降级实现；2) 验收脚本可直接测真实源码。
 */

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterMs?: number;
};

type Bucket = { count: number; resetAt: number };

export type MemoryLimiter = {
  consume(key: string, limit: number, windowMs: number, now?: number): RateLimitResult;
  prune(now?: number): void;
  reset(): void;
  size(): number;
};

const MAX_BUCKETS_BEFORE_PRUNE = 5000;

export function createMemoryLimiter(): MemoryLimiter {
  const buckets = new Map<string, Bucket>();

  function prune(now: number = Date.now()) {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }

  return {
    consume(key: string, limit: number, windowMs: number, now: number = Date.now()): RateLimitResult {
      if (buckets.size >= MAX_BUCKETS_BEFORE_PRUNE) prune(now);

      const current = buckets.get(key);

      if (!current || current.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return { allowed: true, remaining: Math.max(0, limit - 1) };
      }

      if (current.count >= limit) {
        return { allowed: false, remaining: 0, retryAfterMs: current.resetAt - now };
      }

      current.count += 1;
      return { allowed: true, remaining: Math.max(0, limit - current.count) };
    },
    prune,
    reset() {
      buckets.clear();
    },
    size() {
      return buckets.size;
    },
  };
}
