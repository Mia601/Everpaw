import "server-only";

import { inferProvider, type AIProvider } from "./models";

export class AIUnavailableError extends Error {
  constructor(message = "AI service is not configured") {
    super(message);
    this.name = "AIUnavailableError";
  }
}

export class AIRequestError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "AIRequestError";
    this.status = status;
  }
}

export type AIConfig = {
  baseURL: string;
  apiKey: string;
  provider: AIProvider;
  timeoutMs: number;
  cnyPerUsd: number;
};

export function getAIConfig(): AIConfig | null {
  const apiKey = process.env.AI_API_KEY?.trim();
  if (!apiKey) return null;

  const baseURL = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const cnyPerUsd = Number(process.env.AI_CNY_PER_USD || 7.2);

  return {
    baseURL,
    apiKey,
    provider: (process.env.AI_PROVIDER?.trim() as AIProvider) || inferProvider(baseURL),
    timeoutMs: Number(process.env.AI_TIMEOUT_MS || 60000),
    cnyPerUsd: Number.isFinite(cnyPerUsd) && cnyPerUsd > 0 ? cnyPerUsd : 7.2,
  };
}

export function isAIConfigured() {
  return getAIConfig() !== null;
}

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } };

export type ChatMessageOut = {
  role: "system" | "user" | "assistant";
  content: string | ContentPart[];
};

export type ChatUsage = {
  inputTokens: number | null;
  outputTokens: number | null;
};

export type ChatResult = {
  content: string;
  usage: ChatUsage;
  raw: unknown;
};

function toNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readUsage(parsed: unknown): ChatUsage {
  const usage = (parsed as { usage?: Record<string, unknown> }).usage ?? {};
  return {
    inputTokens: toNumber(usage.prompt_tokens) ?? toNumber(usage.input_tokens),
    outputTokens: toNumber(usage.completion_tokens) ?? toNumber(usage.output_tokens),
  };
}

/**
 * 唯一的模型出口：OpenAI 兼容 /chat/completions。
 * 业务代码只能通过 gateway 调用，不允许直接拼接模型名或请求体。
 */
export async function chatCompletion(params: {
  model: string;
  messages: ChatMessageOut[];
  responseFormat?: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
}): Promise<ChatResult> {
  const config = getAIConfig();
  if (!config) {
    throw new AIUnavailableError(
      "The AI service isn't configured. Set AI_API_KEY in .env.local (OpenAI-compatible endpoint).",
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);

  try {
    const response = await fetch(`${config.baseURL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: params.model,
        messages: params.messages,
        temperature: params.temperature ?? 0.2,
        max_tokens: params.maxTokens ?? 2000,
        ...(params.responseFormat ? { response_format: params.responseFormat } : {}),
      }),
      signal: controller.signal,
    });

    const text = await response.text();
    if (!response.ok) {
      const err = new AIRequestError(
        `The model provider returned ${response.status}: ${text.slice(0, 300)}`,
        response.status === 429 ? 429 : 502,
      );
      (err as AIRequestError & { body?: string }).body = text;
      throw err;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new AIRequestError("The model provider returned a non-JSON response");
    }

    const choice = (parsed as { choices?: Array<{ message?: { content?: unknown } }> }).choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new AIRequestError("The model returned no content. Please try again.", 504);
    }

    return { content, usage: readUsage(parsed), raw: parsed };
  } catch (error) {
    if (error instanceof AIRequestError) throw error;
    if (error instanceof AIUnavailableError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new AIRequestError("The model response timed out. Please try again.", 504);
    }
    throw new AIRequestError(error instanceof Error ? error.message : "The model call failed");
  } finally {
    clearTimeout(timer);
  }
}
