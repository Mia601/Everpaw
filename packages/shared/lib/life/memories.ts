import "server-only";

import { createSupabaseServiceClient } from "../supabase/admin";

export type MemoryPatch = {
  description?: string;
  visibility?: "private" | "public";
  isFeatured?: boolean;
};

/**
 * 单条记忆的编辑：文字、是否公开、是否作为重要生命事件。
 * 里程碑标记存在 life_events.data.featured，不新建列也不覆盖历史。
 */
export async function updateLifeMemory(params: {
  petId: string;
  memoryId: string;
} & MemoryPatch): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = createSupabaseServiceClient();
  const { data: row, error } = await supabase
    .from("life_events")
    .select("id, data")
    .eq("id", params.memoryId)
    .eq("pet_id", params.petId)
    .maybeSingle();

  if (error) return { ok: false, error: error.message };
  if (!row) return { ok: false, error: "That memory wasn't found." };

  const update: Record<string, unknown> = {};
  if (params.description !== undefined) update.description = params.description;
  if (params.visibility !== undefined) update.visibility = params.visibility;
  if (params.isFeatured !== undefined) {
    update.data = {
      ...((row.data as Record<string, unknown> | null) ?? {}),
      featured: params.isFeatured,
    };
  }
  if (Object.keys(update).length === 0) return { ok: true };

  const { error: updateError } = await supabase
    .from("life_events")
    .update(update)
    .eq("id", params.memoryId)
    .eq("pet_id", params.petId);

  if (updateError) return { ok: false, error: updateError.message };
  return { ok: true };
}

/** 删除一条记忆：只删这条事件，体重、健康与其他记忆保持原样 */
export async function deleteLifeMemory(params: {
  petId: string;
  memoryId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = createSupabaseServiceClient();
  const { error } = await supabase
    .from("life_events")
    .delete()
    .eq("id", params.memoryId)
    .eq("pet_id", params.petId);

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}