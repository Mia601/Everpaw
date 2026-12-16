import "server-only";

import { z } from "zod";

import {
  estimateCostUsd,
  getOffering,
  getSpec,
  resolveModelName,
  type AIProvider,
  type ModelSpec,
  type ModelRole,
} from "./models";
import {
  AIRequestError,
  AIUnavailableError,
  chatCompletion,
  getAIConfig,
  type ChatMessageOut,
  type ContentPart,
} from "./provider";
import { PROMPT_VERSION } from "./prompts";

export type ModelCallMeta = {
  task: string;
  promptVersion: string;
  provider: AIProvider | null;
  model: string;
  modelVersion: string | null;
  license: string | null;
  latencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  attempts: number;
  hasImages: boolean;
  imageCount: number;
};

export type ModelCallError = Error & { callMeta?: ModelCallMeta };

function extractJson(text: string) {
  const trimmed = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error("The model returned invalid JSON");
  }
}

function withMeta(error: unknown, meta: ModelCallMeta) {
  const err = (error instanceof Error ? error : new Error(String(error))) as ModelCallError;
  err.callMeta = meta;
  return err;
}

/**
 * 统一模型网关：
 * - 业务传入角色（understanding / vision），不接触模型名
 * - 统一结构化输出（json_schema，失败回退 json_object）
 * - 统一记录模型版本、耗时、token 与成本，供调用日志与评测使用
 */
export async function callStructured<T>(params: {
  task: string;
  role: ModelRole;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  schemaName: string;
  images?: { dataUrl: string }[];
  maxTokens?: number;
  promptVersion?: string;
}): Promise<{ data: T; meta: ModelCallMeta }> {
  const config = getAIConfig();
  if (!config) {
    throw new AIUnavailableError(
      "The AI service isn't configured. Set AI_API_KEY in .env.local (OpenAI-compatible endpoint).",
    );
  }

  const model = resolveModelName(params.role);
  const offering = getOffering(model, config.provider);
  const spec: ModelSpec | null = getSpec(model, config.provider);
  const provider = offering?.provider ?? config.provider;
  const images = params.images ?? [];

  const meta: ModelCallMeta = {
    task: params.task,
    promptVersion: params.promptVersion ?? PROMPT_VERSION,
    provider,
    model,
    modelVersion: spec ? `${spec.version}` : null,
    license: spec?.license ?? null,
    latencyMs: 0,
    inputTokens: null,
    outputTokens: null,
    costUsd: null,
    attempts: 0,
    hasImages: images.length > 0,
    imageCount: images.length,
  };

  const startedAt = Date.now();
  const usageTotal = { inputTokens: 0, outputTokens: 0, recorded: false };

  const track = (usage: { inputTokens: number | null; outputTokens: number | null }) => {
    if (usage.inputTokens != null) {
      usageTotal.inputTokens += usage.inputTokens;
      usageTotal.recorded = true;
    }
    if (usage.outputTokens != null) {
      usageTotal.outputTokens += usage.outputTokens;
      usageTotal.recorded = true;
    }
  };

  const finish = () => {
    meta.latencyMs = Date.now() - startedAt;
    if (usageTotal.recorded) {
      meta.inputTokens = usageTotal.inputTokens;
      meta.outputTokens = usageTotal.outputTokens;
      meta.costUsd = estimateCostUsd(offering?.pricing ?? null, meta, config.cnyPerUsd);
    }
    return meta;
  };

  const userContent: string | ContentPart[] =
    images.length > 0
      ? [
          { type: "text", text: params.user },
          ...images.map<ContentPart>((image) => ({
            type: "image_url",
            image_url: { url: image.dataUrl, detail: "low" },
          })),
        ]
      : params.user;

  const messages: ChatMessageOut[] = [
    { role: "system", content: params.system },
    { role: "user", content: userContent },
  ];

  let jsonSchema: Record<string, unknown> | null = null;
  try {
    jsonSchema = z.toJSONSchema(params.schema, {
      target: "draft-7",
      io: "output",
    }) as Record<string, unknown>;
  } catch {
    jsonSchema = null;
  }

  const base = {
    model,
    temperature: 0.2,
    maxTokens: params.maxTokens ?? 2000,
  };

  const run = async (extra: { messages?: ChatMessageOut[]; responseFormat?: Record<string, unknown> }) => {
    meta.attempts += 1;
    const result = await chatCompletion({
      model: base.model,
      messages: extra.messages ?? messages,
      responseFormat: extra.responseFormat,
      temperature: base.temperature,
      maxTokens: base.maxTokens,
    });
    track(result.usage);
    return result;
  };

  try {
    let response: { content: string };

    if (jsonSchema) {
      try {
        response = await run({
          responseFormat: {
            type: "json_schema",
            json_schema: { name: params.schemaName, schema: jsonSchema, strict: false },
          },
        });
      } catch (error) {
        const text = String((error as Error).message || "");
        const unsupported =
          error instanceof AIRequestError &&
          !(error instanceof AIUnavailableError) &&
          /response_format|json_schema|unknown|unsupported|invalid|schema/i.test(text);
        if (!unsupported) throw error;
        response = await run({ responseFormat: { type: "json_object" } });
      }
    } else {
      response = await run({ responseFormat: { type: "json_object" } });
    }

    const parse = (content: string) => {
      const json = extractJson(content);
      return params.schema.safeParse(json);
    };

    let result = parse(response.content);
    if (!result.success) {
      const issues = result.error.issues
        .slice(0, 8)
        .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
        .join("; ");

      const repair = await run({
        messages: [
          ...messages,
          { role: "assistant", content: response.content },
          {
            role: "user",
            content: `The JSON above does not match the expected schema: ${issues}. Output only the corrected, complete JSON with the same structure.`,
          },
        ],
        responseFormat: { type: "json_object" },
      });

      result = parse(repair.content);
      if (!result.success) {
        throw new AIRequestError(
          `The model output failed schema validation: ${result.error.issues[0]?.message || "unknown"}`,
        );
      }
    }

    return { data: result.data as T, meta: finish() };
  } catch (error) {
    throw withMeta(error, finish());
  }
}
