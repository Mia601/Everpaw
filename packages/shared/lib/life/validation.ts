import { z } from "zod";

import type { LifeDraft } from "../../types/life";

const trimmed = z.string().trim().max(200);

export const lifeDraftSchema = z.object({
  identity: z.object({
    name: trimmed.max(40).nullable(),
    species: z.enum(["dog", "cat", "other"]).nullable(),
    breed: trimmed.nullable(),
    gender: z.enum(["male", "female", "unknown"]).nullable(),
    birthday: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    estimated_age_years: z.number().min(0).max(60).nullable(),
    age_note: trimmed.nullable(),
    base_appearance: trimmed.nullable(),
  }),
  weight: z
    .object({
      value: z.number().positive().max(500),
      unit: z.enum(["kg", "g", "lb", "斤"]),
      raw_input: z.string().max(300).nullable(),
      confidence: z.number().min(0).max(1),
    })
    .nullable(),
  appearance: z
    .object({
      summary: trimmed.nullable(),
      colors: z.array(z.string().trim().min(1).max(30)).max(10),
      distinctive_marks: z.array(z.string().trim().min(1).max(60)).max(10),
      body_type: trimmed.nullable(),
      coat: trimmed.nullable(),
      source: z.enum(["owner_text", "ai_vision"]),
    })
    .nullable(),
  personality: z
    .array(
      z.object({
        trait: z.string().trim().min(1).max(40),
        evidence: z.string().trim().max(300).nullable(),
        confidence: z.number().min(0).max(1),
      }),
    )
    .max(12),
  preferences: z
    .array(
      z.object({
        category: z.enum(["food", "toy", "activity", "place", "other"]),
        description: z.string().trim().min(1).max(120),
        confidence: z.number().min(0).max(1),
      }),
    )
    .max(12),
  unknowns: z.array(z.string().trim().min(1).max(60)).max(12),
  summary: z.string().trim().max(600).nullable(),
});

export const confirmLifeSchema = z.object({
  petId: z.string().uuid(),
  draft: lifeDraftSchema,
  photoIds: z.array(z.string().uuid()).max(12).default([]),
  coverMediaId: z.string().uuid().nullable().default(null),
  skipPhotos: z.boolean().default(false),
  visibility: z.enum(["private", "public"]).default("private"),
  lastInputId: z.string().uuid().nullable().default(null),
});

export type ConfirmLifePayload = z.infer<typeof confirmLifeSchema>;

/**
 * M2 · 确认时提交的条目：这是服务端与前端共享的严格结构，
 * 与模型侧的扁平结构分开，避免模型字段漂移影响业务写入。
 */
const itemId = z.string().trim().min(1).max(64).optional();
const itemDescription = z.string().trim().min(1).max(300);

export const lifeUpdateItemSchema = z.discriminatedUnion("kind", [
  z.object({
    id: itemId,
    kind: z.literal("weight"),
    value: z.number().positive().max(500),
    unit: z.enum(["kg", "g", "lb", "斤"]),
    note: z.string().trim().max(300).nullable(),
    confidence: z.number().min(0).max(1),
  }),
  z.object({
    id: itemId,
    kind: z.literal("health_observation"),
    body_part: z.string().trim().max(60).nullable(),
    description: itemDescription,
    severity: z.enum(["mild", "moderate", "severe", "unknown"]),
    confidence: z.number().min(0).max(1),
  }),
  z.object({
    id: itemId,
    kind: z.literal("health_recovered"),
    target_condition_id: z.string().uuid().nullable(),
    description: itemDescription,
    note: z.string().trim().max(300).nullable(),
  }),
  z.object({
    id: itemId,
    kind: z.literal("event"),
    event_type: z.enum([
      "daily",
      "outing",
      "travel",
      "growth",
      "anniversary",
      "health_event",
      "other",
    ]),
    description: itemDescription,
    occurred_at: z.string().trim().max(60).nullable(),
    visibility: z.enum(["private", "public"]),
  }),
  z.object({
    id: itemId,
    kind: z.literal("behavior"),
    description: itemDescription,
    confidence: z.number().min(0).max(1),
  }),
  z.object({
    id: itemId,
    kind: z.literal("preference"),
    category: z.enum(["food", "toy", "activity", "place", "other"]),
    description: z.string().trim().min(1).max(120),
    confidence: z.number().min(0).max(1),
  }),
  z.object({
    id: itemId,
    kind: z.literal("identity"),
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
    note: z.string().trim().max(300).nullable(),
  }),
  z.object({
    id: itemId,
    kind: z.literal("appearance"),
    summary: z.string().trim().max(300).nullable(),
    colors: z.array(z.string().trim().min(1).max(30)).max(10),
    distinctive_marks: z.array(z.string().trim().min(1).max(60)).max(10),
    body_type: z.string().trim().max(60).nullable(),
    coat: z.string().trim().max(60).nullable(),
    confidence: z.number().min(0).max(1),
  }),
]);

/** M2 · Life Studio 的一次输入 */
export const studioAnalyzeSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().max(2000),
      }),
    )
    .max(12)
    .default([]),
  photoNotes: z.array(z.string().trim().min(1).max(300)).max(5).default([]),
  attachmentIds: z.array(z.string().uuid()).max(6).default([]),
});

/** M2 · 主人确认（可能已经改过条目内容；也可以逐条拒绝或稍后再说） */
export const studioConfirmSchema = z.object({
  inputId: z.string().uuid(),
  items: z.array(lifeUpdateItemSchema).max(10).default([]),
  /** 主人选择「稍后再说」的条目：不写入，但保留成下一次待确认 */
  skippedItemIds: z.array(z.string().trim().min(1).max(64)).max(10).default([]),
  rejectedItemIds: z.array(z.string().trim().min(1).max(64)).max(10).default([]),
});

export const memoryQuerySchema = z.object({
  question: z.string().trim().min(1).max(300),
});

const KG_FACTOR: Record<string, number> = {
  kg: 1,
  g: 0.001,
  lb: 0.45359237,
  斤: 0.5,
};

/** 单位校验统一在服务端完成，AI 只负责理解。返回 kg，保留两位小数。 */
export function weightToKilograms(value: number, unit: string) {
  const factor = KG_FACTOR[unit];
  if (!factor) return null;
  const kg = Math.round(value * factor * 100) / 100;
  if (!Number.isFinite(kg) || kg <= 0 || kg > 250) return null;
  return kg;
}

/** 确认创建的最小完整度：名称、类型，以及照片或明确跳过 */
export function validateForCreation(payload: ConfirmLifePayload) {
  const problems: string[] = [];
  const { identity } = payload.draft;

  if (!identity.name || identity.name.trim().length === 0) problems.push("still needs a name");
  if (!identity.species) problems.push("still needs a species (dog, cat or other)");
  if (payload.photoIds.length === 0 && !payload.skipPhotos) {
    problems.push("a photo, or choose to skip photos for now");
  }
  if (payload.draft.weight) {
    const kg = weightToKilograms(payload.draft.weight.value, payload.draft.weight.unit);
    if (kg === null) problems.push("the weight doesn't look right");
  }
  if (
    identity.estimated_age_years != null &&
    (identity.estimated_age_years < 0 || identity.estimated_age_years > 60)
  ) {
    problems.push("the age doesn't look right");
  }
  if (identity.birthday) {
    const birthday = new Date(identity.birthday);
    if (Number.isNaN(birthday.getTime()) || birthday.getTime() > Date.now()) {
      problems.push("the birthday doesn't look right");
    }
  }

  return problems;
}

export function normalizeDraftForStorage(draft: LifeDraft) {
  const weight = draft.weight
    ? weightToKilograms(draft.weight.value, draft.weight.unit)
    : null;

  return {
    identity: {
      ...draft.identity,
      breed: draft.identity.breed || null,
      name: draft.identity.name?.trim() || null,
    },
    weight: draft.weight && weight !== null
      ? {
          value: weight,
          unit: "kg" as const,
          raw_input: draft.weight.raw_input,
          confidence: draft.weight.confidence,
          reported_value: draft.weight.value,
          reported_unit: draft.weight.unit,
        }
      : null,
    appearance: draft.appearance,
    personality: draft.personality,
    preferences: draft.preferences,
    unknowns: draft.unknowns,
    summary: draft.summary,
  };
}
