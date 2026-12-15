import "server-only";

import {
  createAnalysisSchema,
  visionAnalysisSchema,
  type CreateAnalysisPayload,
  type VisionAnalysisPayload,
} from "@/lib/ai/schemas";
import { callStructured, type ModelCallMeta } from "@/lib/ai/gateway";
import {
  CREATION_SYSTEM_PROMPT,
  VISION_SYSTEM_PROMPT,
  buildCreationUserPrompt,
} from "@/lib/ai/prompts";

function dedupe(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

/** 创建阶段的语义理解：自然语言 → 结构化档案草案 */
export async function analyzeCreation(params: {
  draft: unknown;
  message: string;
  photoAnalysis: unknown;
  history: Array<{ role: "user" | "assistant"; text: string }>;
}): Promise<{ analysis: CreateAnalysisPayload; meta: ModelCallMeta }> {
  const { data, meta } = await callStructured({
    task: "creation_analysis",
    role: "understanding",
    system: CREATION_SYSTEM_PROMPT,
    user: buildCreationUserPrompt(params),
    schema: createAnalysisSchema,
    schemaName: "everpaw_creation_analysis",
    maxTokens: 2000,
  });

  const analysis: CreateAnalysisPayload = {
    ...data,
    identity: {
      ...data.identity,
      name: data.identity.name?.trim() || null,
      breed: data.identity.breed?.trim() || null,
      birthday: data.identity.birthday || null,
      estimated_age_years:
        data.identity.estimated_age_years != null
          ? Math.round(data.identity.estimated_age_years * 10) / 10
          : null,
    },
    appearance: data.appearance
      ? {
          ...data.appearance,
          colors: dedupe(data.appearance.colors).slice(0, 8),
          distinctive_marks: dedupe(data.appearance.distinctive_marks).slice(0, 8),
        }
      : null,
    personality: data.personality
      .filter((item) => item.trait.trim().length > 0)
      .slice(0, 10),
    preferences: data.preferences
      .filter((item) => item.description.trim().length > 0)
      .slice(0, 10),
    suggestions: data.suggestions.slice(0, 3),
    safety_flags: dedupe(data.safety_flags).slice(0, 4),
  };

  return { analysis, meta };
}

/** 照片视觉理解：同一 Pet ID 的视觉档案来源 */
export async function analyzePetPhoto(params: {
  buffer: Buffer;
  mimeType: string;
  hint?: string;
}): Promise<{ analysis: VisionAnalysisPayload; meta: ModelCallMeta }> {
  const dataUrl = `data:${params.mimeType};base64,${params.buffer.toString("base64")}`;
  const { data, meta } = await callStructured({
    task: "vision_analysis",
    role: "vision",
    system: VISION_SYSTEM_PROMPT,
    user: `请观察这张宠物照片并输出外貌特征 JSON。${params.hint ? `主人补充：${params.hint}` : ""}`,
    schema: visionAnalysisSchema,
    schemaName: "everpaw_vision_analysis",
    images: [{ dataUrl }],
    maxTokens: 900,
  });

  return {
    analysis: {
      ...data,
      colors: dedupe(data.colors).slice(0, 8),
      face_features: dedupe(data.face_features).slice(0, 8),
      distinctive_marks: dedupe(data.distinctive_marks).slice(0, 8),
    },
    meta,
  };
}
