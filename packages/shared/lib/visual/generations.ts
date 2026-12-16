import "server-only";

import { createSupabaseServiceClient } from "../supabase/admin";
import { getMediaBucket } from "../supabase/env";
import { getVisualAdapter, VisualRequestError, VisualUnavailableError } from "./adapter";
import { estimateVisualCostUsd, getVisualConfig } from "./env";
import {
  canRetry,
  canTransition,
  evaluateQuota,
  findActiveByIdempotencyKey,
  type QuotaRow,
  type VisualStatus,
} from "./jobs";

export const PROMPT_VERSION = "living-portrait-v1";
const PORTRAIT_PROMPT =
  "A gentle, warm portrait that brings this beloved pet to life. Keep the same face, markings and expression. Natural motion, soft light, no changes to their identity.";

export type GenerationRow = {
  id: string;
  pet_id: string;
  owner_id: string;
  kind: string;
  source_media_id: string | null;
  provider: string;
  model: string;
  status: VisualStatus;
  idempotency_key: string | null;
  external_job_id: string | null;
  output_path: string | null;
  size_bytes: number | null;
  error_code: string | null;
  attempts: number;
  cost_usd: string | null;
  rating: number | null;
  created_at: string;
  quota_at: string | null;
  completed_at: string | null;
  deleted_at: string | null;
};

export class QuotaExceededError extends Error {
  code = "RATE_LIMITED";
  nextAvailableAt: string | null;
  constructor(nextAvailableAt: string | null) {
    super("You've reached the portrait limit for now");
    this.name = "QuotaExceededError";
    this.nextAvailableAt = nextAvailableAt;
  }
}

export class GenerationNotFoundError extends Error {
  code = "NOT_FOUND";
  constructor() {
    super("Portrait not found");
    this.name = "GenerationNotFoundError";
  }
}

async function sourceDataUrl(petId: string, mediaId: string): Promise<string> {
  const supabase = createSupabaseServiceClient();
  const { data: media, error } = await supabase
    .from("pet_media")
    .select("id, file_path, media_type")
    .eq("id", mediaId)
    .eq("pet_id", petId)
    .eq("media_type", "image")
    .maybeSingle<{ id: string; file_path: string; media_type: string }>();
  if (error || !media) throw new GenerationNotFoundError();

  const { data: blob, error: downloadError } = await supabase.storage
    .from(getMediaBucket())
    .download(media.file_path);
  if (downloadError || !blob) throw new VisualRequestError("Couldn't read the source photo");

  const base64 = Buffer.from(await blob.arrayBuffer()).toString("base64");
  const mime = (blob as Blob).type || "image/jpeg";
  return `data:${mime};base64,${base64}`;
}

function rowsForQuota(rows: GenerationRow[]): QuotaRow[] {
  return rows.map((row) => ({
    status: row.status,
    created_at: row.created_at,
    quota_at: row.quota_at,
    deleted_at: row.deleted_at,
  }));
}

/** 创建生成任务：幂等 → 配额 → 提交供应商 → 落库。全程服务端校验。 */
export async function createGeneration(params: {
  petId: string;
  ownerId: string;
  sourceMediaId: string;
  idempotencyKey: string | null;
}): Promise<GenerationRow> {
  const config = getVisualConfig();
  const adapter = getVisualAdapter();
  if (!config || !adapter) throw new VisualUnavailableError();

  const supabase = createSupabaseServiceClient();
  const { data: existingRows, error: fetchError } = await supabase
    .from("visual_generations")
    .select("*")
    .eq("pet_id", params.petId)
    .is("deleted_at", null);
  if (fetchError) throw new Error(fetchError.message);
  const rows = (existingRows ?? []) as GenerationRow[];

  // 幂等：同一幂等键已有有效任务时直接返回，不重复提交、不重复计费。
  const duplicate = findActiveByIdempotencyKey(rows, params.idempotencyKey);
  if (duplicate) return duplicate;

  const quota = evaluateQuota(rowsForQuota(rows));
  if (!quota.allowed) throw new QuotaExceededError(quota.nextAvailableAt);

  const imageDataUrl = await sourceDataUrl(params.petId, params.sourceMediaId);
  const submitted = await adapter.submit({
    imageDataUrl,
    prompt: PORTRAIT_PROMPT,
    config,
  });

  const { data: row, error: insertError } = await supabase
    .from("visual_generations")
    .insert({
      pet_id: params.petId,
      owner_id: params.ownerId,
      kind: "living_portrait",
      source_media_id: params.sourceMediaId,
      provider: config.provider,
      model: config.model,
      model_version: null,
      params: {
        resolution: config.resolution,
        durationSeconds: config.durationSeconds,
        audio: config.audio,
      },
      prompt_version: PROMPT_VERSION,
      status: "queued",
      idempotency_key: params.idempotencyKey,
      external_job_id: submitted.externalJobId,
      attempts: 1,
      cost_usd: estimateVisualCostUsd(config),
      quota_at: new Date().toISOString(),
    })
    .select("*")
    .single();
  if (insertError || !row) throw new Error(insertError?.message ?? "Couldn't save the task");
  return row as GenerationRow;
}

/** 拉取该生命未软删的全部生成任务（主人视角）。 */
export async function listGenerations(petId: string): Promise<GenerationRow[]> {
  const supabase = createSupabaseServiceClient();
  const { data, error } = await supabase
    .from("visual_generations")
    .select("*")
    .eq("pet_id", petId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as GenerationRow[];
}

export async function getGeneration(petId: string, generationId: string): Promise<GenerationRow> {
  const supabase = createSupabaseServiceClient();
  const { data, error } = await supabase
    .from("visual_generations")
    .select("*")
    .eq("id", generationId)
    .eq("pet_id", petId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new GenerationNotFoundError();
  return data as GenerationRow;
}

/** 轮询供应商状态并推进本地状态机；成功时把临时视频下载到私有 Storage。 */
export async function pollGeneration(petId: string, generationId: string): Promise<GenerationRow> {
  const config = getVisualConfig();
  const adapter = getVisualAdapter();
  if (!config || !adapter) throw new VisualUnavailableError();

  const supabase = createSupabaseServiceClient();
  const row = await getGeneration(petId, generationId);
  if (!row.external_job_id || (row.status !== "queued" && row.status !== "processing")) {
    return row;
  }

  const result = await adapter.poll(row.external_job_id, config);
  const targetStatus = result.status === "failed" ? "failed" : result.status;
  if (!canTransition(row.status, targetStatus as VisualStatus)) return row;

  const patch: Record<string, unknown> = {};
  if (targetStatus === "processing") {
    patch.status = "processing";
    patch.started_at = new Date().toISOString();
  } else if (targetStatus === "succeeded" && result.outputUrl) {
    const response = await fetch(result.outputUrl);
    if (!response.ok) throw new VisualRequestError("Couldn't download the finished portrait");
    const bytes = Buffer.from(await response.arrayBuffer());
    const outputPath = `pets/${petId}/generated/${generationId}.mp4`;
    const { error: uploadError } = await supabase.storage
      .from(getMediaBucket())
      .upload(outputPath, bytes, { contentType: "video/mp4", upsert: true });
    if (uploadError) throw new VisualRequestError("Couldn't store the finished portrait");
    patch.status = "succeeded";
    patch.output_path = outputPath;
    patch.size_bytes = bytes.length;
    patch.completed_at = new Date().toISOString();
  } else {
    patch.status = "failed";
    patch.error_code = result.errorCode ?? "PROVIDER_FAILED";
    patch.completed_at = new Date().toISOString();
  }

  const { data: updated, error } = await supabase
    .from("visual_generations")
    .update(patch)
    .eq("id", generationId)
    .eq("pet_id", petId)
    .select("*")
    .single();
  if (error || !updated) throw new Error(error?.message ?? "Couldn't update the task");
  return updated as GenerationRow;
}

/** 手动重试：仅失败任务、受最大次数约束；刷新 quota_at 计入配额。 */
export async function retryGeneration(petId: string, generationId: string): Promise<GenerationRow> {
  const config = getVisualConfig();
  const adapter = getVisualAdapter();
  if (!config || !adapter) throw new VisualUnavailableError();

  const row = await getGeneration(petId, generationId);
  if (row.status !== "failed") throw new GenerationNotFoundError();
  if (!canRetry(row.attempts, config.maxAttempts)) {
    const error = new Error("This portrait reached its retry limit") as Error & { code: string };
    error.code = "RETRY_LIMIT";
    throw error;
  }
  if (!row.source_media_id) throw new GenerationNotFoundError();

  const imageDataUrl = await sourceDataUrl(petId, row.source_media_id);
  const submitted = await adapter.submit({ imageDataUrl, prompt: PORTRAIT_PROMPT, config });
  const quota = evaluateQuota(rowsForQuota([row]));
  if (!quota.allowed) throw new QuotaExceededError(quota.nextAvailableAt);

  const supabase = createSupabaseServiceClient();
  const { data: updated, error } = await supabase
    .from("visual_generations")
    .update({
      status: "queued",
      external_job_id: submitted.externalJobId,
      attempts: row.attempts + 1,
      error_code: null,
      started_at: null,
      completed_at: null,
      quota_at: new Date().toISOString(),
      cost_usd: (Number(row.cost_usd ?? 0) || 0) + estimateVisualCostUsd(config),
    })
    .eq("id", generationId)
    .eq("pet_id", petId)
    .select("*")
    .single();
  if (error || !updated) throw new Error(error?.message ?? "Couldn't retry the task");
  return updated as GenerationRow;
}

/** 主人评分（1–5）。 */
export async function rateGeneration(
  petId: string,
  generationId: string,
  rating: number,
): Promise<GenerationRow> {
  const supabase = createSupabaseServiceClient();
  await getGeneration(petId, generationId);
  const { data: updated, error } = await supabase
    .from("visual_generations")
    .update({ rating })
    .eq("id", generationId)
    .eq("pet_id", petId)
    .select("*")
    .single();
  if (error || !updated) throw new Error(error?.message ?? "Couldn't save the rating");
  return updated as GenerationRow;
}

/** 软删记录 + 移除私有 Storage 对象；失败的对象清理不回滚软删。 */
export async function deleteGeneration(petId: string, generationId: string): Promise<void> {
  const supabase = createSupabaseServiceClient();
  const row = await getGeneration(petId, generationId);
  const { error } = await supabase
    .from("visual_generations")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", generationId)
    .eq("pet_id", petId);
  if (error) throw new Error(error.message);
  if (row.output_path) {
    await supabase.storage.from(getMediaBucket()).remove([row.output_path]);
  }
}
