export type AIProvider = "dashscope" | "siliconflow" | "modelscope" | "openrouter" | "openai" | "custom";

export type ModelCapability = "text" | "vision" | "video" | "json_schema" | "json_object";

export type Price = {
  currency: "CNY" | "USD";
  inputPerMillion: number;
  outputPerMillion: number;
};

/** 模型本身的事实（许可证、上下文、能力），与「由谁托管」解耦 */
export type ModelSpec = {
  id: string;
  version: string;
  label: string;
  license: string;
  contextWindow: number;
  maxOutput: number;
  capabilities: ModelCapability[];
  note?: string;
};

/** 同一模型在不同托管服务上的实际可用性、价格与数据条款 */
export type ModelOffering = {
  provider: AIProvider;
  model: string;
  specId: string;
  pricing: Price | null;
  dataPolicy: string;
};

export const MODEL_SPECS: Record<string, ModelSpec> = {
  "qwen3-vl-8b-instruct": {
    id: "qwen3-vl-8b-instruct",
    version: "8B-dense-instruct",
    label: "Qwen3-VL-8B-Instruct",
    license: "Apache-2.0（可商用）",
    contextWindow: 131072,
    maxOutput: 32768,
    capabilities: ["text", "vision", "video", "json_schema", "json_object"],
    note: "M1 主力模型：中文理解、单图视觉、结构化输出都在同一模型内完成。",
  },
  "qwen3-vl-30b-a3b-instruct": {
    id: "qwen3-vl-30b-a3b-instruct",
    version: "30B-MoE-3B-active-instruct",
    label: "Qwen3-VL-30B-A3B-Instruct",
    license: "Apache-2.0（可商用）",
    contextWindow: 131072,
    maxOutput: 32768,
    capabilities: ["text", "vision", "video", "json_schema", "json_object"],
    note: "质量上限更高、延迟与成本更高；适合离线评测与困难样本，不默认上生产。",
  },
  "qwen3-vl-plus": {
    id: "qwen3-vl-plus",
    version: "plus-2025-12",
    label: "Qwen3-VL-Plus",
    license: "闭源商业 API",
    contextWindow: 262144,
    maxOutput: 32768,
    capabilities: ["text", "vision", "video", "json_schema", "json_object"],
    note: "百炼旗舰视觉模型；当账号未开通开源权重 8B 时的可用替代，成本约为 8B 的 2–5 倍。",
  },
  "deepseek-v3.2": {
    id: "deepseek-v3.2",
    version: "V3.2",
    label: "DeepSeek-V3.2",
    license: "闭源商业 API",
    contextWindow: 131072,
    maxOutput: 8192,
    capabilities: ["text", "json_schema", "json_object"],
    note: "M2 更新解析主力：严格按数组归类，体重/症状区分稳定，延迟约 20s，适合 60s 接口预算。",
  },
  "qwen3-32b": {
    id: "qwen3-32b",
    version: "32B-dense-instruct",
    label: "Qwen3-32B",
    license: "Apache-2.0（可商用）",
    contextWindow: 131072,
    maxOutput: 32768,
    capabilities: ["text", "json_schema", "json_object"],
    note: "M2 日常更新解析主力：JSON 依从性与症状/体重区分明显优于 8B，视觉仍交给 VL 模型。",
  },
  "gpt-4.1-mini": {
    id: "gpt-4.1-mini",
    version: "2025-04-14",
    label: "GPT-4.1 mini",
    license: "闭源商业 API",
    contextWindow: 1047576,
    maxOutput: 32768,
    capabilities: ["text", "vision", "json_schema", "json_object"],
    note: "仅作为兼容性对照，不用于训练数据采集。",
  },
};

/** 价格是最容易变化的数据，统一集中在这里，并以官方页面为准 */
export const MODEL_OFFERINGS: ModelOffering[] = [
  {
    provider: "dashscope",
    model: "qwen3-vl-8b-instruct",
    specId: "qwen3-vl-8b-instruct",
    pricing: { currency: "CNY", inputPerMillion: 0.5, outputPerMillion: 2 },
    dataPolicy: "阿里云百炼：不将调用数据用于训练；按法规留存调用数据，AES-256 加密。",
  },
  {
    provider: "dashscope",
    model: "qwen3-vl-30b-a3b-instruct",
    specId: "qwen3-vl-30b-a3b-instruct",
    pricing: { currency: "CNY", inputPerMillion: 0.75, outputPerMillion: 3 },
    dataPolicy: "阿里云百炼：不将调用数据用于训练；按法规留存调用数据，AES-256 加密。",
  },
  {
    provider: "dashscope",
    model: "qwen3-vl-plus",
    specId: "qwen3-vl-plus",
    pricing: { currency: "CNY", inputPerMillion: 1, outputPerMillion: 10 },
    dataPolicy: "阿里云百炼：不将调用数据用于训练；按法规留存调用数据，AES-256 加密。",
  },
  {
    provider: "modelscope",
    model: "Qwen/Qwen3-VL-8B-Instruct",
    specId: "qwen3-vl-8b-instruct",
    pricing: null,
    dataPolicy: "魔搭 API-Inference：需绑定阿里云实名账号，按平台额度/魔粒计费；价格以控制台为准。",
  },
  {
    provider: "siliconflow",
    model: "Qwen/Qwen3-VL-8B-Instruct",
    specId: "qwen3-vl-8b-instruct",
    pricing: { currency: "USD", inputPerMillion: 0.18, outputPerMillion: 0.68 },
    dataPolicy: "硅基流动：需以控制台数据条款为准，生产前确认不用于训练。",
  },
  {
    provider: "siliconflow",
    model: "Qwen/Qwen3-32B",
    specId: "qwen3-32b",
    pricing: null,
    dataPolicy: "硅基流动：需以控制台数据条款为准，生产前确认不用于训练。",
  },
  {
    provider: "siliconflow",
    model: "deepseek-ai/DeepSeek-V3.2",
    specId: "deepseek-v3.2",
    pricing: null,
    dataPolicy: "硅基流动：需以控制台数据条款为准，生产前确认不用于训练。",
  },
  {
    provider: "openrouter",
    model: "qwen/qwen3-vl-8b-instruct",
    specId: "qwen3-vl-8b-instruct",
    pricing: { currency: "USD", inputPerMillion: 0.25, outputPerMillion: 0.75 },
    dataPolicy: "OpenRouter：默认不保存 prompt；可开启 ZDR 禁止供应商保留（CSAM 例外）。",
  },
  {
    provider: "openai",
    model: "gpt-4.1-mini",
    specId: "gpt-4.1-mini",
    pricing: { currency: "USD", inputPerMillion: 0.4, outputPerMillion: 1.6 },
    dataPolicy: "OpenAI API：默认不用于训练；具体保留策略以其企业条款为准。",
  },
];

export type ModelRole = "understanding" | "vision";

export const DEFAULT_MODEL = "qwen3-vl-8b-instruct";

export function inferProvider(baseURL: string): AIProvider {
  const url = baseURL.toLowerCase();
  if (url.includes("dashscope")) return "dashscope";
  if (url.includes("siliconflow")) return "siliconflow";
  if (url.includes("modelscope")) return "modelscope";
  if (url.includes("openrouter")) return "openrouter";
  if (url.includes("openai.com")) return "openai";
  return "custom";
}

/** 业务只认角色，不认模型名：换模型只改环境变量或注册表 */
export function resolveModelName(role: ModelRole): string {
  if (role === "vision") {
    return (
      process.env.AI_MODEL_VISION?.trim() ||
      process.env.AI_MODEL?.trim() ||
      DEFAULT_MODEL
    );
  }
  return (
    process.env.AI_MODEL_UNDERSTANDING?.trim() ||
    process.env.AI_MODEL?.trim() ||
    DEFAULT_MODEL
  );
}

export function getOffering(model: string, provider: AIProvider): ModelOffering | null {
  const exact = MODEL_OFFERINGS.find(
    (item) => item.model === model && item.provider === provider,
  );
  if (exact) return exact;
  return (
    MODEL_OFFERINGS.find((item) => item.model.toLowerCase() === model.toLowerCase()) ??
    MODEL_OFFERINGS.find((item) => item.specId.toLowerCase() === model.toLowerCase()) ??
    null
  );
}

export function getSpec(model: string, provider: AIProvider): ModelSpec | null {
  const offering = getOffering(model, provider);
  if (offering) return MODEL_SPECS[offering.specId] ?? null;
  return MODEL_SPECS[model] ?? null;
}

export function estimateCostUsd(
  pricing: Price | null,
  usage: { inputTokens: number | null; outputTokens: number | null },
  cnyPerUsd: number,
): number | null {
  if (!pricing) return null;
  const inputTokens = usage.inputTokens ?? 0;
  const outputTokens = usage.outputTokens ?? 0;
  const amount =
    (inputTokens / 1_000_000) * pricing.inputPerMillion +
    (outputTokens / 1_000_000) * pricing.outputPerMillion;
  const usd = pricing.currency === "CNY" ? amount / cnyPerUsd : amount;
  return Math.round(usd * 1_000_000) / 1_000_000;
}
