import "server-only";

import { createSupabaseServiceClient } from "../supabase/admin";
import type { LifeUpdateItem, PendingUpdate } from "../../types/life";

type StoredAnalysis = {
  intent?: string;
  summary?: string | null;
  items?: LifeUpdateItem[];
  questions?: string[];
  safety_flags?: string[];
};

/**
 * 刷新后恢复：最近一次「解析成功但主人还没确认」的输入。
 * 原始输入与模型结果一直留在 life_inputs 里，所以预览不会丢。
 */
export async function getPendingUpdate(petId: string): Promise<PendingUpdate | null> {
  const supabase = createSupabaseServiceClient();
  const { data, error } = await supabase
    .from("life_inputs")
    .select("id, raw_text, ai_output, created_at")
    .eq("pet_id", petId)
    .eq("status", "processed")
    .is("applied_at", null)
    .order("created_at", { ascending: false })
    .limit(10);

  if (error) throw new Error(error.message);

  for (const row of data ?? []) {
    const output = (row.ai_output ?? {}) as StoredAnalysis;
    // 查询类输入的 ai_output 里存的是回答，不是待确认条目
    if (output.intent === "query") continue;
    const items = Array.isArray(output.items) ? output.items : [];
    if (items.length === 0) continue;

    return {
      inputId: row.id,
      rawText: row.raw_text,
      summary: output.summary ?? null,
      items,
      questions: output.questions ?? [],
      safetyFlags: output.safety_flags ?? [],
      createdAt: row.created_at,
    };
  }

  return null;
}

/**
 * 被主人「稍后再说」的条目不能丢：复制成一条新的待确认输入，
 * 仍然指向同一段原始文字，确认时再写入。
 */
export async function carryOverSkippedItems(params: {
  petId: string;
  inputId: string;
  rawText: string;
  model: string | null;
  aiOutput: StoredAnalysis;
  items: LifeUpdateItem[];
}): Promise<string | null> {
  if (params.items.length === 0) return null;

  const supabase = createSupabaseServiceClient();
  const { data, error } = await supabase
    .from("life_inputs")
    .insert({
      pet_id: params.petId,
      raw_text: params.rawText,
      status: "processed",
      input_time: new Date().toISOString(),
      processed_at: new Date().toISOString(),
      model: params.model,
      ai_output: {
        intent: "update",
        summary: params.aiOutput.summary ?? null,
        items: params.items,
        questions: [],
        safety_flags: params.aiOutput.safety_flags ?? [],
        carried_from: params.inputId,
      },
    })
    .select("id")
    .single();

  if (error || !data) return null;
  return data.id as string;
}

/** 主人一条都不接受时：标记这次输入已处理，但不写任何业务表 */
export async function markInputHandled(params: {
  inputId: string;
  petId: string;
  decisions: Array<{ id: string; action: "accept" | "reject" | "skip" }>;
}): Promise<boolean> {
  const supabase = createSupabaseServiceClient();
  const { error } = await supabase
    .from("life_inputs")
    .update({
      status: "processed",
      applied_at: new Date().toISOString(),
      applied_output: { decisions: params.decisions },
    })
    .eq("id", params.inputId)
    .eq("pet_id", params.petId)
    .is("applied_at", null);

  return !error;
}