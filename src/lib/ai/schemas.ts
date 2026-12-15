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
  label: z.string().trim().min(1).max(12),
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

/** 视觉档案的受控枚举：避免同一只宠物在不同照片里被写成互相矛盾的自由文本 */
export const coatEnum = z.enum(["短毛", "中长毛", "长毛", "卷毛", "无毛", "不确定"]);
export const bodyTypeEnum = z.enum(["小型", "中型", "大型", "不确定"]);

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
