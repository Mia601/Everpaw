import "server-only";

import { createSupabaseServiceClient } from "./supabase/admin";
import { createMemoryLimiter, type RateLimitResult } from "./rate-limit-core";

export type { RateLimitResult } from "./rate-limit-core";

/**
 * 共享限流：优先走 Supabase Postgres 的 consume_rate_limit 原子函数，
 * 多实例（Vercel serverless）之间共享同一组计数桶。
 *
 * 降级策略：未执行 rate_limit 迁移、RPC 报错或网络异常时，
 * 自动退回进程内内存限流（行为与旧实现一致），5 分钟后再尝试共享存储。
 * 限流器永远不能成为接口可用性的单点故障。
 */

const memory = createMemoryLimiter();
const SHARED_RETRY_AFTER_MS = 5 * 60_000;

let sharedDisabledUntil = 0;
let warnedOnce = false;

type SharedResult = {
  allowed?: boolean;
  remaining?: number;
  retry_after_ms?: number;
};

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const candidate = error as { message?: unknown; code?: unknown; details?: unknown };
    if (typeof candidate.message === "string" && candidate.message) return candidate.message;
    if (typeof candidate.code === "string" && candidate.code) return candidate.code;
    try {
      return JSON.stringify(error).slice(0, 240);
    } catch {
      return String(error);
    }
  }
  return String(error);
}

function disableShared(error: unknown) {
  sharedDisabledUntil = Date.now() + SHARED_RETRY_AFTER_MS;
  if (!warnedOnce) {
    warnedOnce = true;
    console.warn(`[rate-limit] shared limiter unavailable, falling back to in-process: ${describeError(error)}`);
  }
}

export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  if (Date.now() >= sharedDisabledUntil) {
    try {
      const supabase = createSupabaseServiceClient();
      const { data, error } = await supabase.rpc("consume_rate_limit", {
        p_key: key,
        p_limit: limit,
        p_window_ms: windowMs,
      });

      if (!error && data && typeof data === "object") {
        const row = data as SharedResult;
        if (typeof row.allowed === "boolean") {
          const result: RateLimitResult = {
            allowed: row.allowed,
            remaining: Number.isFinite(Number(row.remaining)) ? Math.max(0, Number(row.remaining)) : 0,
          };
          if (!row.allowed) {
            const retryAfter = Number(row.retry_after_ms);
            result.retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : windowMs;
          }
          return result;
        }
      }

      if (error) disableShared(error);
    } catch (error) {
      disableShared(error);
    }
  }

  return memory.consume(key, limit, windowMs);
}

export function rateLimitResponse(retryAfterMs: number) {
  return Response.json(
    { ok: false, error: "That's a little too fast. Please try again in a moment." },
    {
      status: 429,
      headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) },
    },
  );
}
