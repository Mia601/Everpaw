import "server-only";

import { createSupabaseServiceClient } from "@/lib/supabase/admin";

/**
 * 把一次「AI 理解 → 主人修改 → 主人确认」完整链路沉淀为训练候选样本。
 * 只有在主人明确授权时才写入；写入失败不影响建档本身。
 */
export async function captureCreationSample(params: {
  petId: string;
  ownerId: string;
  inputId: string | null;
  draft: unknown;
  mediaIds: string[];
}): Promise<{ recorded: boolean; reason?: string }> {
  if (!params.inputId) return { recorded: false, reason: "no_input" };

  try {
    const supabase = createSupabaseServiceClient();

    const { data: consent } = await supabase
      .from("training_consents")
      .select("id")
      .eq("pet_id", params.petId)
      .eq("scope", "model_training")
      .eq("granted", true)
      .is("revoked_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!consent) return { recorded: false, reason: "no_consent" };

    const { data: input } = await supabase
      .from("life_inputs")
      .select("raw_text, ai_output, model")
      .eq("id", params.inputId)
      .eq("pet_id", params.petId)
      .maybeSingle();

    if (!input?.raw_text) return { recorded: false, reason: "input_not_found" };

    let visionOutput: unknown = null;
    let imagePaths: string[] = [];

    if (params.mediaIds.length > 0) {
      const { data: mediaRows } = await supabase
        .from("pet_media")
        .select("id, file_path, ai_analysis")
        .eq("pet_id", params.petId)
        .in("id", params.mediaIds);

      imagePaths = (mediaRows ?? []).map((row) => row.file_path).filter(Boolean);
      visionOutput =
        (mediaRows ?? []).find((row) => row.ai_analysis != null)?.ai_analysis ?? null;
    }

    const { error } = await supabase.from("training_samples").insert({
      pet_id: params.petId,
      owner_id: params.ownerId,
      consent_id: consent.id,
      input_id: params.inputId,
      task: "creation_analysis",
      locale: "zh-CN",
      raw_input: input.raw_text,
      ai_initial_output: input.ai_output,
      owner_edited_output: params.draft,
      final_confirmed_output: params.draft,
      vision_output: visionOutput,
      image_paths: imagePaths,
      model: input.model,
      consent_scope: "model_training",
      status: "pending_review",
    });

    if (error) return { recorded: false, reason: error.message };
    return { recorded: true };
  } catch (error) {
    console.warn(
      "[training] 样本写入失败：",
      error instanceof Error ? error.message : error,
    );
    return { recorded: false, reason: "exception" };
  }
}
