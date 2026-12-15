import { z } from "zod";

import type { LifeDraft } from "@/types/life";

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

  if (!identity.name || identity.name.trim().length === 0) problems.push("还差一个名字");
  if (!identity.species) problems.push("还不知道它是狗狗还是猫咪");
  if (payload.photoIds.length === 0 && !payload.skipPhotos) {
    problems.push("上传一张照片，或者选择先不传照片");
  }
  if (payload.draft.weight) {
    const kg = weightToKilograms(payload.draft.weight.value, payload.draft.weight.unit);
    if (kg === null) problems.push("体重数值看起来不太对，请确认");
  }
  if (
    identity.estimated_age_years != null &&
    (identity.estimated_age_years < 0 || identity.estimated_age_years > 60)
  ) {
    problems.push("年龄数值看起来不太对，请确认");
  }
  if (identity.birthday) {
    const birthday = new Date(identity.birthday);
    if (Number.isNaN(birthday.getTime()) || birthday.getTime() > Date.now()) {
      problems.push("出生日期看起来不太对，请确认");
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
