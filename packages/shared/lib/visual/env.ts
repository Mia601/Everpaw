import "server-only";

/**
 * 视觉生成供应商配置（只在服务端读取）。
 * 模型 / 端点 / Key 必须同区域，所以这些变量必须成组配置；
 * 缺任何一个都视为「未配置」，所有生成入口显式禁用，绝不降级成假结果。
 */
export type VisualConfig = {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  resolution: "720P" | "1080P";
  durationSeconds: number;
  audio: boolean;
  timeoutMs: number;
  maxAttempts: number;
};

export function getVisualConfig(): VisualConfig | null {
  const apiKey = process.env.VISUAL_API_KEY?.trim();
  if (!apiKey) return null;

  const resolution = (process.env.VISUAL_RESOLUTION?.trim() || "720P").toUpperCase();
  const durationSeconds = Number(process.env.VISUAL_DURATION_SECONDS || 5);
  const timeoutMs = Number(process.env.VISUAL_TIMEOUT_MS || 300000);
  const maxAttempts = Number(process.env.VISUAL_MAX_ATTEMPTS || 2);

  return {
    provider: process.env.VISUAL_PROVIDER?.trim() || "aliyun",
    baseUrl: (process.env.VISUAL_BASE_URL || "https://dashscope-intl.aliyuncs.com").replace(/\/+$/, ""),
    apiKey,
    model: process.env.VISUAL_MODEL?.trim() || "wan2.6-i2v-flash",
    resolution: resolution === "1080P" ? "1080P" : "720P",
    durationSeconds: Number.isFinite(durationSeconds) && durationSeconds >= 2 && durationSeconds <= 15
      ? durationSeconds
      : 5,
    audio: (process.env.VISUAL_AUDIO?.trim() || "false").toLowerCase() === "true",
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 300000,
    maxAttempts: Number.isFinite(maxAttempts) && maxAttempts >= 1 && maxAttempts <= 5
      ? Math.floor(maxAttempts)
      : 2,
  };
}

export function isVisualConfigured() {
  return getVisualConfig() !== null;
}

/** 每次生成逐条记录成本，口径：¥ / 秒 × 秒数（汇率由 env 提供，缺省按账面人民币计） */
export function estimateVisualCostUsd(config: VisualConfig): number {
  const cnyPerUsd = Number(process.env.AI_CNY_PER_USD || 7.2);
  const rate = Number.isFinite(cnyPerUsd) && cnyPerUsd > 0 ? cnyPerUsd : 7.2;
  const cnyPerSecond = config.resolution === "1080P" ? 0.275221 : 0.183481;
  return (cnyPerSecond * config.durationSeconds) / rate;
}
