import "server-only";

import {
  createAnalysisSchema,
  lifeUpdateAnalysisSchema,
  memoryAnswerSchema,
  visionAnalysisSchema,
  type CreateAnalysisPayload,
  type LifeUpdateAnalysisPayload,
  type MemoryAnswerPayload,
  type VisionAnalysisPayload,
} from "./schemas";
import { callStructured, type ModelCallMeta } from "./gateway";
import {
  CREATION_SYSTEM_PROMPT,
  LIFE_UPDATE_PROMPT_VERSION,
  LIFE_UPDATE_SYSTEM_PROMPT,
  MEMORY_ANSWER_SYSTEM_PROMPT,
  MEMORY_PROMPT_VERSION,
  VISION_SYSTEM_PROMPT,
  buildCreationUserPrompt,
  buildLifeUpdateUserPrompt,
  buildMemoryUserPrompt,
} from "./prompts";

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

/** 日常更新：自然语言 → 「更新 / 提问 / 闲聊」+ 多条结构化记录 */
export async function analyzeLifeUpdate(params: {
  pet: { name: string | null; species: string | null; breed: string | null; age: string | null };
  currentState: {
    weight: { value: number; unit: string; recorded_at: string } | null;
    previousWeight: { value: number; unit: string; recorded_at: string } | null;
    openConditions: Array<{
      id: string;
      condition: string;
      body_part: string | null;
      started_at: string;
    }>;
    preferences: string[];
  };
  recentEvents: Array<{
    id: string;
    event_type: string;
    description: string;
    occurred_at: string;
  }>;
  photoNotes: string[];
  history: Array<{ role: "user" | "assistant"; text: string }>;
  message: string;
}): Promise<{ analysis: LifeUpdateAnalysisPayload; meta: ModelCallMeta }> {
  const { data, meta } = await callStructured({
    task: "life_update",
    role: "understanding",
    system: LIFE_UPDATE_SYSTEM_PROMPT,
    user: buildLifeUpdateUserPrompt(params),
    schema: lifeUpdateAnalysisSchema,
    schemaName: "everpaw_life_update",
    maxTokens: 2200,
    promptVersion: LIFE_UPDATE_PROMPT_VERSION,
  });

  const analysis: LifeUpdateAnalysisPayload = {
    ...data,
    weights: data.weights.slice(0, 4),
    health_observations: data.health_observations.slice(0, 4),
    health_recoveries: data.health_recoveries.slice(0, 2),
    events: data.events.slice(0, 4),
    behaviors: data.behaviors.slice(0, 3),
    preferences: data.preferences.slice(0, 3),
    identity_updates: data.identity_updates.slice(0, 4),
    appearance_updates: data.appearance_updates.slice(0, 2),
    questions: data.questions.slice(0, 3),
    suggestions: data.suggestions.slice(0, 3),
    safety_flags: dedupe(data.safety_flags).slice(0, 4),
  };

  return { analysis, meta };
}

/** 记忆检索回答：模型只负责组织语言，证据由服务端根据记录核对 */
export async function answerMemoryQuestion(params: {
  question: string;
  records: unknown;
}): Promise<{ answer: MemoryAnswerPayload; meta: ModelCallMeta }> {
  const { data, meta } = await callStructured({
    task: "memory_answer",
    role: "understanding",
    system: MEMORY_ANSWER_SYSTEM_PROMPT,
    user: buildMemoryUserPrompt(params),
    schema: memoryAnswerSchema,
    schemaName: "everpaw_memory_answer",
    maxTokens: 1000,
    promptVersion: MEMORY_PROMPT_VERSION,
  });

  return { answer: data, meta };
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
    user: `Observe this pet photo and output the appearance JSON.${params.hint ? ` Owner adds: ${params.hint}` : ""}`,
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
