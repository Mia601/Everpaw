import { z } from "zod";

const nullableString = z.string().trim().min(1).nullable();

export const identitySchema = z.object({
  name: nullableString,
  species: z.enum(["dog", "cat", "other"]).nullable(),
  breed: nullableString,
  gender: z.enum(["male", "female", "unknown"]).nullable(),
  birthday: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  estimated_age_years: z.number().min(0).max(60).nullable(),
  age_note: nullableString,
  base_appearance: nullableString,
});

export const appearanceSchema = z.object({
  summary: nullableString,
  colors: z.array(z.string().trim().min(1)).max(10).default([]),
  distinctive_marks: z.array(z.string().trim().min(1)).max(10).default([]),
  body_type: nullableString,
  coat: nullableString,
  source: z.enum(["owner_text", "ai_vision"]).default("owner_text"),
});

export const weightSchema = z.object({
  value: z.number().positive().max(500),
  unit: z.enum(["kg", "g", "lb", "斤"]),
  raw_input: nullableString,
  confidence: z.number().min(0).max(1).default(0.9),
});

export const personalitySchema = z.object({
  trait: z.string().trim().min(1).max(40),
  evidence: nullableString,
  confidence: z.number().min(0).max(1).default(0.7),
});

export const preferenceSchema = z.object({
  category: z.enum(["food", "toy", "activity", "place", "other"]),
  description: z.string().trim().min(1).max(120),
  confidence: z.number().min(0).max(1).default(0.7),
});

export const suggestionSchema = z.object({
  label: z.string().trim().min(1).max(40),
  prompt: z.string().trim().min(1).max(120),
});

/** AI 对创建对话的结构化理解（模型输出，必须校验） */
export const createAnalysisSchema = z.object({
  reply: z.string().trim().min(1).max(600),
  identity: identitySchema,
  weight: weightSchema.nullable(),
  appearance: appearanceSchema.nullable(),
  personality: z.array(personalitySchema).max(12).default([]),
  preferences: z.array(preferenceSchema).max(12).default([]),
  unknowns: z.array(z.string().trim().min(1)).max(12).default([]),
  suggestions: z.array(suggestionSchema).max(3).default([]),
  safety_flags: z.array(z.string()).max(6).default([]),
  summary: nullableString,
});

export type CreateAnalysisPayload = z.infer<typeof createAnalysisSchema>;

/** Controlled vocabulary for the visual profile, so the same pet never gets contradictory free text */
export const coatEnum = z.enum(["Short", "Medium-length", "Long", "Curly", "Hairless", "Unknown"]);
export const bodyTypeEnum = z.enum(["Small", "Medium", "Large", "Unknown"]);

/** 照片视觉理解结果 */
export const visionAnalysisSchema = z.object({
  summary: nullableString,
  breed_guess: nullableString,
  breed_confidence: z.number().min(0).max(1).nullable(),
  colors: z.array(z.string().trim().min(1)).max(8).default([]),
  face_features: z.array(z.string().trim().min(1)).max(8).default([]),
  ear_features: nullableString,
  eye_features: nullableString,
  body_type: bodyTypeEnum.nullable(),
  coat: coatEnum.nullable(),
  distinctive_marks: z.array(z.string().trim().min(1)).max(8).default([]),
  confidence: z.number().min(0).max(1),
});

export type VisionAnalysisPayload = z.infer<typeof visionAnalysisSchema>;

/* ───────────────────────── M2：日常更新与记忆检索 ───────────────────────── */

/**
 * 更新结果按类型分数组输出，而不是让模型在一个数组里挑选 kind。
 * 8B 模型在判别式联合上容易选错分支（体重被写成“恢复”），
 * 分数组后模型只需要把内容放进对应类别，服务端再统一转换与校验。
 */
export const updateWeightSchema = z.object({
  value: z.number().positive().max(500),
  unit: z.enum(["kg", "g", "lb", "斤"]),
  note: nullableString.default(null),
  confidence: z.number().min(0).max(1).default(0.95),
});

export const updateHealthObservationSchema = z.object({
  body_part: nullableString.default(null),
  description: z.string().trim().min(1).max(300),
  severity: z.enum(["mild", "moderate", "severe", "unknown"]).default("unknown"),
  confidence: z.number().min(0).max(1).default(0.8),
});

export const updateHealthRecoverySchema = z.object({
  target_condition_id: z.string().trim().max(80).nullable().default(null),
  description: z.string().trim().min(1).max(300),
  note: nullableString.default(null),
});

export const updateEventSchema = z.object({
  event_type: z
    .enum(["daily", "outing", "travel", "growth", "anniversary", "health_event", "other"])
    .default("other"),
  description: z.string().trim().min(1).max(300),
  occurred_at: nullableString.default(null),
  visibility: z.enum(["private", "public"]).default("private"),
});

export const updateBehaviorSchema = z.object({
  description: z.string().trim().min(1).max(300),
  confidence: z.number().min(0).max(1).default(0.7),
});

export const updateIdentitySchema = z.object({
  field: z.enum([
    "name",
    "species",
    "breed",
    "gender",
    "birthday",
    "estimated_age_years",
    "base_appearance",
  ]),
  value: z.union([z.string().trim().max(120), z.number(), z.null()]),
  note: nullableString.default(null),
});

export const updateAppearanceSchema = z.object({
  summary: nullableString.default(null),
  colors: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
  distinctive_marks: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  body_type: nullableString.default(null),
  coat: nullableString.default(null),
  confidence: z.number().min(0).max(1).default(0.8),
});

/** 一段自然语言输入的结构化理解结果 */
export const lifeUpdateAnalysisSchema = z.object({
  intent: z.enum(["update", "query", "chat"]),
  reply: z.string().trim().min(1).max(600),
  summary: nullableString,
  weights: z.array(updateWeightSchema).max(4).default([]),
  health_observations: z.array(updateHealthObservationSchema).max(4).default([]),
  health_recoveries: z.array(updateHealthRecoverySchema).max(2).default([]),
  events: z.array(updateEventSchema).max(4).default([]),
  behaviors: z.array(updateBehaviorSchema).max(3).default([]),
  preferences: z.array(preferenceSchema).max(3).default([]),
  identity_updates: z.array(updateIdentitySchema).max(4).default([]),
  appearance_updates: z.array(updateAppearanceSchema).max(2).default([]),
  questions: z.array(z.string().trim().min(1).max(120)).max(3).default([]),
  suggestions: z.array(suggestionSchema).max(3).default([]),
  safety_flags: z.array(z.string()).max(6).default([]),
  query: nullableString,
});

export type LifeUpdateAnalysisPayload = z.infer<typeof lifeUpdateAnalysisSchema>;

/** 记忆检索回答：只允许引用检索上下文里真实存在的记录 id */
export const memoryAnswerSchema = z.object({
  found: z.boolean(),
  answer: z.string().trim().min(1).max(900),
  evidence: z
    .array(
      z.object({
        kind: z.enum(["event", "weight", "condition", "preference", "snapshot"]),
        id: z.string().trim().min(1).max(80),
      }),
    )
    .max(8)
    .default([]),
  follow_up: nullableString,
});

export type MemoryAnswerPayload = z.infer<typeof memoryAnswerSchema>;
