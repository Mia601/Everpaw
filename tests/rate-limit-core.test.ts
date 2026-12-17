import { describe, expect, it } from "vitest";

import { createMemoryLimiter } from "../packages/shared/lib/rate-limit-core";

describe("createMemoryLimiter (fixed window)", () => {
  it("allows up to the limit and reports remaining", () => {
    const limiter = createMemoryLimiter();
    expect(limiter.consume("key", 3, 1000, 0)).toEqual({ allowed: true, remaining: 2 });
    expect(limiter.consume("key", 3, 1000, 10)).toEqual({ allowed: true, remaining: 1 });
    expect(limiter.consume("key", 3, 1000, 20)).toEqual({ allowed: true, remaining: 0 });
  });

  it("denies over-limit calls with a retry delay", () => {
    const limiter = createMemoryLimiter();
    limiter.consume("key", 2, 1000, 0);
    limiter.consume("key", 2, 1000, 100);
    const denied = limiter.consume("key", 2, 1000, 250);
    expect(denied.allowed).toBe(false);
    expect(denied.remaining).toBe(0);
    expect(denied.retryAfterMs).toBe(750);
  });

  it("resets the bucket once the window elapses", () => {
    const limiter = createMemoryLimiter();
    limiter.consume("key", 1, 1000, 0);
    expect(limiter.consume("key", 1, 1000, 999).allowed).toBe(false);
    expect(limiter.consume("key", 1, 1000, 1000)).toEqual({ allowed: true, remaining: 0 });
  });

  it("isolates keys", () => {
    const limiter = createMemoryLimiter();
    limiter.consume("a", 1, 1000, 0);
    expect(limiter.consume("b", 1, 1000, 0).allowed).toBe(true);
    expect(limiter.size()).toBe(2);
  });

  it("prune removes only expired buckets and reset clears everything", () => {
    const limiter = createMemoryLimiter();
    limiter.consume("old", 1, 1000, 0);
    limiter.consume("fresh", 1, 5000, 500);
    limiter.prune(1000);
    expect(limiter.size()).toBe(1);
    limiter.reset();
    expect(limiter.size()).toBe(0);
  });
});
