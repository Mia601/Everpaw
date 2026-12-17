import { describe, expect, it } from "vitest";

import {
  canRetry,
  canTransition,
  costUsd,
  countsTowardQuota,
  DAILY_LIMIT,
  evaluateQuota,
  findActiveByIdempotencyKey,
  isActiveGeneration,
  isTerminal,
  MONTHLY_LIMIT,
  type QuotaRow,
} from "../packages/shared/lib/visual/jobs";

const NOW = new Date("2026-12-17T10:00:00.000Z");
const row = (overrides: Partial<QuotaRow> = {}): QuotaRow => ({
  status: "succeeded",
  created_at: "2026-12-17T08:00:00.000Z",
  ...overrides,
});

describe("visual generation state machine", () => {
  it("allows only declared transitions", () => {
    expect(canTransition("queued", "processing")).toBe(true);
    expect(canTransition("processing", "succeeded")).toBe(true);
    expect(canTransition("failed", "queued")).toBe(true);
    expect(canTransition("succeeded", "queued")).toBe(false);
    expect(canTransition("canceled", "processing")).toBe(false);
  });

  it("recognizes terminal states", () => {
    expect(["succeeded", "failed", "canceled"].every((s) => isTerminal(s as never))).toBe(true);
    expect(isTerminal("queued")).toBe(false);
    expect(isTerminal("processing")).toBe(false);
  });

  it("excludes provider failures and soft deletes from quota", () => {
    expect(countsTowardQuota(row())).toBe(true);
    expect(countsTowardQuota(row({ status: "failed" }))).toBe(false);
    expect(countsTowardQuota(row({ deleted_at: "2026-12-17T09:00:00.000Z" }))).toBe(false);
  });

  it("treats only live queued/processing jobs as active", () => {
    expect(isActiveGeneration(row({ status: "queued" }))).toBe(true);
    expect(isActiveGeneration(row({ status: "processing" }))).toBe(true);
    expect(isActiveGeneration(row({ status: "succeeded" }))).toBe(false);
    expect(isActiveGeneration(row({ status: "queued", deleted_at: "2026-12-17T09:00:00.000Z" }))).toBe(false);
  });
});

describe("evaluateQuota", () => {
  it("allows an empty history", () => {
    expect(evaluateQuota([], NOW)).toEqual({
      allowed: true,
      dailyUsed: 0,
      monthlyUsed: 0,
      dailyLimit: DAILY_LIMIT,
      monthlyLimit: MONTHLY_LIMIT,
      nextAvailableAt: null,
      code: "OK",
    });
  });

  it("blocks at the daily limit with tomorrow as next availability", () => {
    const decision = evaluateQuota([row(), row()], NOW);
    expect(decision.code).toBe("DAILY_LIMIT");
    expect(decision.allowed).toBe(false);
    expect(decision.nextAvailableAt).toBe("2026-12-18T00:00:00.000Z");
  });

  it("blocks at the monthly limit with next month as next availability", () => {
    const history = [
      row({ created_at: "2026-12-01T08:00:00.000Z" }),
      row({ created_at: "2026-12-02T08:00:00.000Z" }),
      row({ created_at: "2026-12-03T08:00:00.000Z" }),
      row({ created_at: "2026-12-04T08:00:00.000Z" }),
    ];
    const decision = evaluateQuota(history, NOW);
    expect(decision.code).toBe("MONTHLY_LIMIT");
    expect(decision.monthlyUsed).toBe(4);
    expect(decision.nextAvailableAt).toBe("2027-01-01T00:00:00.000Z");
  });

  it("ignores failures, soft deletes and previous-month rows", () => {
    const history = [
      row({ status: "failed" }),
      row({ deleted_at: "2026-12-17T09:00:00.000Z" }),
      row({ created_at: "2026-11-30T23:00:00.000Z" }),
    ];
    const decision = evaluateQuota(history, NOW);
    expect(decision.allowed).toBe(true);
    expect(decision.dailyUsed).toBe(0);
    expect(decision.monthlyUsed).toBe(0);
  });

  it("prefers quota_at over created_at", () => {
    const decision = evaluateQuota(
      [row({ created_at: "2026-11-01T00:00:00.000Z", quota_at: "2026-12-17T09:00:00.000Z" })],
      NOW,
    );
    expect(decision.dailyUsed).toBe(1);
    expect(decision.monthlyUsed).toBe(1);
  });
});

describe("idempotency, retry and cost helpers", () => {
  const rows = [
    { ...row({ status: "queued" as const }), id: "g1", idempotency_key: "key-1" },
    { ...row({ status: "succeeded" as const }), id: "g2", idempotency_key: "key-2" },
  ];

  it("finds only a live job for a given idempotency key", () => {
    expect(findActiveByIdempotencyKey(rows, "key-1")?.id).toBe("g1");
    expect(findActiveByIdempotencyKey(rows, "key-2")).toBeNull();
    expect(findActiveByIdempotencyKey(rows, null)).toBeNull();
  });

  it("caps retries at maxAttempts", () => {
    expect(canRetry(0, 2)).toBe(true);
    expect(canRetry(1, 2)).toBe(true);
    expect(canRetry(2, 2)).toBe(false);
    expect(canRetry(Number.NaN, 2)).toBe(false);
  });

  it("converts CNY cost to USD with a safe default rate", () => {
    expect(costUsd(7.2, 2, 7.2)).toBeCloseTo(2, 5);
    expect(costUsd(7.2, 2, 0)).toBeCloseTo(2, 5); // falls back to 7.2
  });
});
