/**
 * Living Portrait 任务的纯逻辑：状态机、配额、幂等、重试。
 * 这里不读 env、不碰数据库、不联网——全部由入参驱动，便于单测与验收脚本直接导入。
 * 配额是唯一成本闸门：每生命每月 4 次、每日 2 次，按 pet_id 计数（一个账户可有多只宠物）。
 */

export type VisualStatus = "queued" | "processing" | "succeeded" | "failed" | "canceled";

export const DAILY_LIMIT = 2;
export const MONTHLY_LIMIT = 4;

/** 合法状态转移。失败可重新排队（重试），但次数受 attempts 上限约束；终态不可 backwards。 */
const TRANSITIONS: Record<VisualStatus, VisualStatus[]> = {
  queued: ["processing", "failed", "canceled"],
  processing: ["succeeded", "failed", "canceled"],
  succeeded: [],
  failed: ["queued"],
  canceled: [],
};

export function canTransition(from: VisualStatus, to: VisualStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function isTerminal(status: VisualStatus): boolean {
  return status === "succeeded" || status === "failed" || status === "canceled";
}

/** 计入配额的状态：除供应商失败与软删外都算（含取消，防止靠取消绕过每日兜底）。 */
export function countsTowardQuota(row: QuotaRow): boolean {
  return row.status !== "failed" && !row.deleted_at;
}

/** 「有效任务」：一次源照片提交至多对应一个仍存活、可推进的任务。 */
export function isActiveGeneration(row: QuotaRow): boolean {
  return !row.deleted_at && (row.status === "queued" || row.status === "processing");
}

export type QuotaRow = {
  status: VisualStatus;
  created_at: string;
  /** 配额计数时间戳：提交/重试时刷新；缺省回退到 created_at 保持兼容 */
  quota_at?: string | null;
  deleted_at?: string | null;
};

export type QuotaDecision = {
  allowed: boolean;
  dailyUsed: number;
  monthlyUsed: number;
  dailyLimit: number;
  monthlyLimit: number;
  /** 被拒绝时下次可用的 UTC 时间（ISO）；允许时为 null */
  nextAvailableAt: string | null;
  code: "OK" | "DAILY_LIMIT" | "MONTHLY_LIMIT";
};

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function startOfUtcMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function nextUtcMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
}

/**
 * 服务端配额判定。now 由调用方注入，所有边界按 UTC 计算，测试可复现。
 * 供应商失败（status=failed）不计入；软删不计入。
 */
export function evaluateQuota(rows: QuotaRow[], now: Date = new Date()): QuotaDecision {
  const dayStart = startOfUtcDay(now).getTime();
  const monthStart = startOfUtcMonth(now).getTime();

  let dailyUsed = 0;
  let monthlyUsed = 0;
  for (const row of rows) {
    if (!countsTowardQuota(row)) continue;
    const created = new Date(row.quota_at ?? row.created_at).getTime();
    if (!Number.isFinite(created)) continue;
    if (created >= monthStart) monthlyUsed += 1;
    if (created >= dayStart) dailyUsed += 1;
  }

  if (monthlyUsed >= MONTHLY_LIMIT) {
    return {
      allowed: false,
      dailyUsed,
      monthlyUsed,
      dailyLimit: DAILY_LIMIT,
      monthlyLimit: MONTHLY_LIMIT,
      nextAvailableAt: nextUtcMonth(now).toISOString(),
      code: "MONTHLY_LIMIT",
    };
  }
  if (dailyUsed >= DAILY_LIMIT) {
    const tomorrow = startOfUtcDay(now);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    return {
      allowed: false,
      dailyUsed,
      monthlyUsed,
      dailyLimit: DAILY_LIMIT,
      monthlyLimit: MONTHLY_LIMIT,
      nextAvailableAt: tomorrow.toISOString(),
      code: "DAILY_LIMIT",
    };
  }
  return {
    allowed: true,
    dailyUsed,
    monthlyUsed,
    dailyLimit: DAILY_LIMIT,
    monthlyLimit: MONTHLY_LIMIT,
    nextAvailableAt: null,
    code: "OK",
  };
}

/** 幂等：同一 (pet, idempotency_key) 已有有效任务时，重复提交直接返回原任务。 */
export function findActiveByIdempotencyKey<T extends QuotaRow & { id: string; idempotency_key?: string | null }>(
  rows: T[],
  key: string | null,
): T | null {
  if (!key) return null;
  return (
    rows.find((row) => row.idempotency_key === key && isActiveGeneration(row)) ?? null
  );
}

/** 重试次数上限：attempts 从 0 起，达到 maxAttempts 后不再重试。 */
export function canRetry(attempts: number, maxAttempts: number): boolean {
  return Number.isFinite(attempts) && attempts < maxAttempts;
}

/** 生成成本（USD），口径由调用方传入每秒人民币单价与汇率。 */
export function costUsd(cnyPerSecond: number, seconds: number, cnyPerUsd: number): number {
  const rate = Number.isFinite(cnyPerUsd) && cnyPerUsd > 0 ? cnyPerUsd : 7.2;
  return (cnyPerSecond * seconds) / rate;
}
