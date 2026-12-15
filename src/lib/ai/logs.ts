import "server-only";

import { createHash } from "node:crypto";

import type { ModelCallMeta } from "@/lib/ai/gateway";
import { createSupabaseServiceClient } from "@/lib/supabase/admin";

/** 只存摘要，不把主人原文再复制一份到日志表 */
export function hashRequest(...parts: string[]) {
  return createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 32);
}

/**
 * 调用日志是观测数据，不是业务数据：写失败绝不影响主人正在做的事。
 */
export async function recordAiCall(params: {
  meta: ModelCallMeta;
  status: "success" | "error";
  userId?: string | null;
  petId?: string | null;
  inputId?: string | null;
  errorCode?: string | null;
  requestHash?: string | null;
}): Promise<void> {
  try {
    const supabase = createSupabaseServiceClient();
    const { error } = await supabase.from("ai_call_logs").insert({
      task: params.meta.task,
      prompt_version: params.meta.promptVersion,
      provider: params.meta.provider ?? "unknown",
      model: params.meta.model,
      model_version: params.meta.modelVersion,
      status: params.status,
      error_code: params.errorCode ?? null,
      latency_ms: params.meta.latencyMs,
      input_tokens: params.meta.inputTokens,
      output_tokens: params.meta.outputTokens,
      cost_usd: params.meta.costUsd,
      attempts: params.meta.attempts,
      has_images: params.meta.hasImages,
      image_count: params.meta.imageCount,
      request_hash: params.requestHash ?? null,
      user_id: params.userId ?? null,
      pet_id: params.petId ?? null,
      input_id: params.inputId ?? null,
    });
    if (error) console.warn("[ai] 调用日志写入失败：", error.message);
  } catch (error) {
    console.warn("[ai] 调用日志写入异常：", error instanceof Error ? error.message : error);
  }
}
