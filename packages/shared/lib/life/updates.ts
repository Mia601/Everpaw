import "server-only";

import { answerMemoryQuestion, analyzeLifeUpdate } from "../ai/analyze";
import type { ModelCallMeta } from "../ai/gateway";
import type { LifeUpdateAnalysisPayload } from "../ai/schemas";
import { createSupabaseServiceClient } from "../supabase/admin";
import { formatAge, formatWeightFromKg, type WeightUnitPreference } from "../utils";
import type {
  ConditionRef,
  IdentityField,
  LifeTimeline,
  LifeUpdateAnalysis,
  LifeUpdateItem,
  MemoryAnswer,
  MemoryEvidence,
  TimelineEntry,
} from "../../types/life";
import { signedUrlMap } from "./queries";
import { weightToKilograms } from "./validation";

export const EVENT_LABEL: Record<string, string> = {
  daily: "Daily life",
  outing: "Outing",
  travel: "Travel",
  growth: "Growing up",
  anniversary: "Anniversary",
  health_event: "Health event",
  other: "Moment",
  life_created: "First hello",
  identity_updated: "Profile update",
  health_observation: "Health observation",
  health_recovered: "Recovered",
};

const IDENTITY_LABEL: Record<IdentityField, string> = {
  name: "Name",
  species: "Species",
  breed: "Breed",
  gender: "Gender",
  birthday: "Birthday",
  estimated_age_years: "Age",
  base_appearance: "Base appearance",
};

export type UpdateContext = {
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
  openConditions: ConditionRef[];
};

/** 解析前的上下文：让模型知道它现在是谁、上次多重、有哪些还没恢复的观察 */
export async function getUpdateContext(petId: string): Promise<UpdateContext> {
  const supabase = createSupabaseServiceClient();

  const { data: pet, error } = await supabase
    .from("pets")
    .select(
      "id, name, species, pet_identity(breed, birthday, estimated_age_years), current_conditions(id, condition, body_part, status, started_at, resolved_at, note)",
    )
    .eq("id", petId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!pet) throw new Error("Life not found");

  const [weightsRes, preferencesRes, eventsRes] = await Promise.all([
    supabase
      .from("state_records")
      .select("value_number, unit, recorded_at")
      .eq("pet_id", petId)
      .eq("field", "weight")
      .eq("is_valid", true)
      .order("recorded_at", { ascending: false })
      .limit(2),
    supabase
      .from("pet_preferences")
      .select("description")
      .eq("pet_id", petId)
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(8),
    supabase
      .from("life_events")
      .select("id, event_type, description, occurred_at")
      .eq("pet_id", petId)
      .order("occurred_at", { ascending: false })
      .limit(8),
  ]);

  const identity = (
    Array.isArray(pet.pet_identity) ? pet.pet_identity[0] : pet.pet_identity
  ) as {
    breed?: string | null;
    birthday?: string | null;
    estimated_age_years?: number | null;
  } | null;

  const weightRows = weightsRes.data ?? [];
  const openConditions = ((pet.current_conditions ?? []) as ConditionRef[]).filter(
    (item) => item.status === "observing",
  );

  const mapWeight = (row: (typeof weightRows)[number] | undefined) =>
    row
      ? {
          value: Number(row.value_number),
          unit: row.unit ?? "kg",
          recorded_at: row.recorded_at,
        }
      : null;

  return {
    pet: {
      name: pet.name,
      species: pet.species,
      breed: identity?.breed ?? null,
      age: formatAge({
        birthday: identity?.birthday ?? null,
        estimated_age_years: identity?.estimated_age_years ?? null,
      }),
    },
    currentState: {
      weight: mapWeight(weightRows[0]),
      previousWeight: mapWeight(weightRows[1]),
      openConditions: openConditions.map((item) => ({
        id: item.id,
        condition: item.condition,
        body_part: item.body_part,
        started_at: item.started_at,
      })),
      preferences: (preferencesRes.data ?? []).map((row) => row.description),
    },
    recentEvents: (eventsRes.data ?? []).map((row) => ({
      id: row.id,
      event_type: row.event_type,
      description: row.description,
      occurred_at: row.occurred_at,
    })),
    openConditions,
  };
}

function cleanText(value: string | null | undefined) {
  const text = value?.trim();
  return text ? text : null;
}

/**
 * 模型按类别输出的数组 → 统一领域条目。
 * 缺少关键字段的内容直接丢弃，不带着半个对象进入写入流程。
 */
export function normalizeAiItems(analysis: LifeUpdateAnalysisPayload): LifeUpdateItem[] {
  const result: LifeUpdateItem[] = [];
  const push = (item: LifeUpdateItem) => {
    if (result.length < 10) result.push(item);
  };

  for (const weight of analysis.weights) {
    push({
      id: crypto.randomUUID(),
      kind: "weight",
      value: weight.value,
      unit: weight.unit,
      note: cleanText(weight.note),
      confidence: weight.confidence,
    });
  }

  for (const observation of analysis.health_observations) {
    push({
      id: crypto.randomUUID(),
      kind: "health_observation",
      body_part: cleanText(observation.body_part),
      description: observation.description,
      severity: observation.severity,
      confidence: observation.confidence,
    });
  }

  for (const recovery of analysis.health_recoveries) {
    push({
      id: crypto.randomUUID(),
      kind: "health_recovered",
      target_condition_id: cleanText(recovery.target_condition_id),
      description: recovery.description,
      note: cleanText(recovery.note),
    });
  }

  for (const event of analysis.events) {
    push({
      id: crypto.randomUUID(),
      kind: "event",
      event_type: event.event_type,
      description: event.description,
      occurred_at: cleanText(event.occurred_at),
      visibility: event.visibility,
    });
  }

  for (const behavior of analysis.behaviors) {
    push({
      id: crypto.randomUUID(),
      kind: "behavior",
      description: behavior.description,
      confidence: behavior.confidence,
    });
  }

  for (const preference of analysis.preferences) {
    push({
      id: crypto.randomUUID(),
      kind: "preference",
      category: preference.category,
      description: preference.description,
      confidence: preference.confidence,
    });
  }

  for (const update of analysis.identity_updates) {
    push({
      id: crypto.randomUUID(),
      kind: "identity",
      field: update.field,
      value: update.value ?? null,
      note: cleanText(update.note),
    });
  }

  for (const appearance of analysis.appearance_updates) {
    const summary = cleanText(appearance.summary);
    if (!summary && appearance.colors.length === 0 && appearance.distinctive_marks.length === 0) {
      continue;
    }
    push({
      id: crypto.randomUUID(),
      kind: "appearance",
      summary,
      colors: appearance.colors,
      distinctive_marks: appearance.distinctive_marks,
      body_type: cleanText(appearance.body_type),
      coat: cleanText(appearance.coat),
      confidence: appearance.confidence,
    });
  }

  return result;
}

/** 语义解析：模型只负责理解，不写数据库 */
export async function analyzeUpdateInput(params: {
  context: UpdateContext;
  message: string;
  photoNotes: string[];
  history: Array<{ role: "user" | "assistant"; text: string }>;
}): Promise<{ analysis: LifeUpdateAnalysis; meta: ModelCallMeta }> {
  const { analysis, meta } = await analyzeLifeUpdate({
    pet: params.context.pet,
    currentState: params.context.currentState,
    recentEvents: params.context.recentEvents,
    photoNotes: params.photoNotes,
    history: params.history,
    message: params.message,
  });

  return {
    analysis: {
      intent: analysis.intent,
      reply: analysis.reply,
      summary: analysis.summary,
      items: normalizeAiItems(analysis),
      questions: analysis.questions,
      suggestions: analysis.suggestions,
      safety_flags: analysis.safety_flags,
      query: analysis.query,
    },
    meta,
  };
}

/**
 * 给条目补稳定 id，并处理两件必须由业务规则决定的事：
 * 1. 恢复必须命中真实存在的观察记录，否则转成向主人确认的问题；
 * 2. 同一次输入里的多条外貌描述只保留最后一条。
 */
export function prepareUpdateItems(
  items: LifeUpdateItem[],
  openConditions: ConditionRef[],
): { items: LifeUpdateItem[]; questions: string[] } {
  const questions: string[] = [];
  const allowed = new Map(openConditions.map((item) => [item.id, item]));
  const prepared: LifeUpdateItem[] = [];

  for (const item of items) {
    if (item.kind === "appearance" && prepared.some((entry) => entry.kind === "appearance")) {
      continue;
    }
    if (item.kind !== "health_recovered") {
      prepared.push(item);
      continue;
    }

    if (item.target_condition_id && allowed.has(item.target_condition_id)) {
      prepared.push(item);
      continue;
    }

    if (!item.target_condition_id && openConditions.length === 1) {
      prepared.push({ ...item, target_condition_id: openConditions[0].id });
      continue;
    }

    if (openConditions.length > 1) {
      const options = openConditions
        .map((condition) => `${condition.condition}${condition.body_part ? ` (${condition.body_part})` : ""}`)
        .join(", ");
      questions.push(`Which observation do you mean? Still being watched: ${options}`);
    } else if (openConditions.length === 0) {
      questions.push("There is no open health observation right now, so this recovery wasn't saved.");
    }
  }

  return {
    // id 由服务端统一分配：模型给出的 id 不可信，也不能用来影响写入
    items: prepared.map((item) => ({ ...item, id: crypto.randomUUID() })),
    questions,
  };
}

function normalizeIdentityValue(
  field: IdentityField,
  value: unknown,
): { ok: true; value: string | number } | { ok: false } {
  if (value == null) return { ok: false };
  const text = String(value).trim();

  switch (field) {
    case "name":
      return text.length > 0 && text.length <= 40 ? { ok: true, value: text } : { ok: false };
    case "species":
      return value === "dog" || value === "cat" || value === "other"
        ? { ok: true, value }
        : { ok: false };
    case "gender":
      return value === "male" || value === "female" || value === "unknown"
        ? { ok: true, value }
        : { ok: false };
    case "birthday": {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return { ok: false };
      const date = new Date(text);
      if (Number.isNaN(date.getTime()) || date.getTime() > Date.now()) return { ok: false };
      return { ok: true, value: text };
    }
    case "estimated_age_years": {
      const age = Number(value);
      if (!Number.isFinite(age) || age < 0 || age > 60) return { ok: false };
      return { ok: true, value: Math.round(age * 10) / 10 };
    }
    default:
      return text.length > 0 && text.length <= 200 ? { ok: true, value: text } : { ok: false };
  }
}

function normalizeOccurredAt(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  // 未来时间不可信，按记录时间处理
  if (date.getTime() > Date.now() + 24 * 60 * 60 * 1000) return null;
  return date.toISOString();
}

export type ApplyLifeUpdateResult =
  | {
      ok: true;
      version: number | null;
      eventCount: number;
      conditionCount: number;
      resolvedCount: number;
      state: {
        weight: { value: number; unit: string; recorded_at: string } | null;
        previousWeight: { value: number; unit: string; recorded_at: string } | null;
        deltaKg: number | null;
      };
    }
  | { ok: false; error: string };

/** 主人确认后写入：所有条目在一个数据库事务内完成 */
export async function applyLifeUpdate(params: {
  petId: string;
  inputId: string | null;
  items: LifeUpdateItem[];
}): Promise<ApplyLifeUpdateResult> {
  const weights: Array<{ value: number; raw_input: string | null; confidence: number }> = [];
  const behaviors: Array<{ description: string; confidence: number }> = [];
  const conditions: Array<{
    condition: string;
    body_part: string | null;
    note: string | null;
    description: string;
  }> = [];
  const resolutions: Array<{ condition_id: string | null; note: string | null; description: string }> = [];
  const preferences: Array<{ category: string; description: string; confidence: number }> = [];
  const events: Array<{
    event_type: string;
    description: string;
    occurred_at: string | null;
    visibility: "private" | "public";
  }> = [];
  const identity: Record<string, string | number> = {};
  let appearance: {
    summary: string | null;
    features: Record<string, unknown>;
    confidence: number;
  } | null = null;

  for (const item of params.items) {
    switch (item.kind) {
      case "weight": {
        const kg = weightToKilograms(item.value, item.unit);
        if (kg === null) {
          return { ok: false, error: "That weight doesn't look right. Please check it and save again." };
        }
        weights.push({
          value: kg,
          raw_input: item.note ?? `${item.value}${item.unit}`,
          confidence: item.confidence,
        });
        break;
      }
      case "health_observation":
        conditions.push({
          condition: item.description,
          body_part: item.body_part,
          note: item.severity === "unknown" ? null : `Owner-reported severity: ${item.severity}`,
          description: item.body_part ? `${item.body_part}：${item.description}` : item.description,
        });
        break;
      case "health_recovered":
        if (!item.target_condition_id) {
          return { ok: false, error: "Choose which health observation has recovered first." };
        }
        resolutions.push({
          condition_id: item.target_condition_id,
          note: item.note,
          description: item.description,
        });
        break;
      case "event":
        events.push({
          event_type: item.event_type,
          description: item.description,
          occurred_at: normalizeOccurredAt(item.occurred_at),
          // 生活记忆默认私密，公开与否由主人之后在时间线里决定
          visibility: item.visibility,
        });
        break;
      case "behavior":
        behaviors.push({ description: item.description, confidence: item.confidence });
        break;
      case "preference":
        preferences.push({
          category: item.category,
          description: item.description,
          confidence: item.confidence,
        });
        break;
      case "identity": {
        const normalized = normalizeIdentityValue(item.field, item.value);
        if (!normalized.ok) {
          return {
            ok: false,
            error: `${IDENTITY_LABEL[item.field]} doesn't look right. Please check it and save again.`,
          };
        }
        identity[item.field] = normalized.value;
        break;
      }
      case "appearance":
        appearance = {
          summary: item.summary,
          features: {
            colors: Array.from(new Set(item.colors.map((color) => color.trim()).filter(Boolean))).slice(0, 8),
            distinctive_marks: Array.from(
              new Set(item.distinctive_marks.map((mark) => mark.trim()).filter(Boolean)),
            ).slice(0, 8),
            body_type: item.body_type,
            coat: item.coat,
            source: "owner_confirmed",
          },
          confidence: item.confidence,
        };
        break;
    }
  }

  const meaningfulKinds = new Set(params.items.map((item) => item.kind));
  const createSnapshot = ["weight", "identity", "appearance", "health_recovered"].some((kind) =>
    meaningfulKinds.has(kind as LifeUpdateItem["kind"]),
  );

  const payload: Record<string, unknown> = {
    input_id: params.inputId,
    identity,
    weights,
    behaviors,
    conditions,
    condition_resolutions: resolutions,
    preferences,
    events,
    create_snapshot: createSnapshot,
    snapshot_reason: Array.from(meaningfulKinds).join("+"),
  };
  if (appearance) payload.appearance = appearance;

  const supabase = createSupabaseServiceClient();
  const { data, error } = await supabase.rpc("apply_life_update", {
    p_pet_id: params.petId,
    p_payload: payload,
  });

  if (error) {
    if (error.message.includes("condition_not_found")) {
      return { ok: false, error: "That health observation has already recovered or no longer exists. Pick another one." };
    }
    if (error.message.includes("pet_not_found")) {
      return { ok: false, error: "Life not found." };
    }
    return { ok: false, error: error.message };
  }

  const result = (data ?? {}) as {
    version?: number | null;
    event_ids?: string[];
    condition_ids?: string[];
    resolved_condition_ids?: string[];
  };

  const { data: weightRows } = await supabase
    .from("state_records")
    .select("value_number, unit, recorded_at")
    .eq("pet_id", params.petId)
    .eq("field", "weight")
    .eq("is_valid", true)
    .order("recorded_at", { ascending: false })
    .limit(2);

  const rows = weightRows ?? [];
  const current = rows[0]
    ? { value: Number(rows[0].value_number), unit: rows[0].unit ?? "kg", recorded_at: rows[0].recorded_at }
    : null;
  const previous = rows[1]
    ? { value: Number(rows[1].value_number), unit: rows[1].unit ?? "kg", recorded_at: rows[1].recorded_at }
    : null;

  return {
    ok: true,
    version: result.version ?? null,
    eventCount: result.event_ids?.length ?? 0,
    conditionCount: result.condition_ids?.length ?? 0,
    resolvedCount: result.resolved_condition_ids?.length ?? 0,
    state: {
      weight: current,
      previousWeight: previous,
      deltaKg:
        current && previous
          ? Math.round((current.value - previous.value) * 100) / 100
          : null,
    },
  };
}

/** 生命时间线：主人看全部，访客只看主人公开的生活事件与媒体 */
export async function getLifeTimeline(
  petId: string,
  viewerId: string | null,
  weightUnit: WeightUnitPreference = "kg",
): Promise<LifeTimeline | null> {
  const supabase = createSupabaseServiceClient();

  const { data: pet, error } = await supabase
    .from("pets")
    .select("id, owner_id, name, visibility, status")
    .eq("id", petId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!pet) return null;

  const isOwner = Boolean(viewerId && pet.owner_id === viewerId);
  if (!isOwner && !(pet.visibility === "public" && pet.status === "active")) return null;

  const eventsQuery = supabase
    .from("life_events")
    .select("id, event_type, description, occurred_at, data, visibility, source_input_id")
    .eq("pet_id", petId)
    .order("occurred_at", { ascending: false })
    .limit(120);

  const mediaQuery = supabase
    .from("pet_media")
    .select("id, file_path, media_type, visibility, alt_text, created_at")
    .eq("pet_id", petId)
    .order("created_at", { ascending: false })
    .limit(24);

  const [eventsRes, mediaRes, weightsRes, snapshotsRes] = await Promise.all([
    isOwner ? eventsQuery : eventsQuery.eq("visibility", "public"),
    isOwner ? mediaQuery : mediaQuery.eq("visibility", "public"),
    isOwner
      ? supabase
          .from("state_records")
          .select("id, value_number, unit, recorded_at")
          .eq("pet_id", petId)
          .eq("field", "weight")
          .eq("is_valid", true)
          .order("recorded_at", { ascending: false })
          .limit(60)
      : Promise.resolve({ data: [] as Array<{ id: string; value_number: number; unit: string; recorded_at: string }> }),
    isOwner
      ? supabase
          .from("life_snapshots")
          .select("version, reason, created_at")
          .eq("pet_id", petId)
          .order("version", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: [] as Array<{ version: number; reason: string | null; created_at: string }> }),
  ]);

  const eventRows = eventsRes.data ?? [];

  // 原始输入只对主人开放：主人可以逐条回溯「这句话是怎么来的」
  const inputTexts = new Map<string, string>();
  if (isOwner) {
    const inputIds = Array.from(
      new Set(
        eventRows
          .map((row) => row.source_input_id)
          .filter((value): value is string => Boolean(value)),
      ),
    );
    if (inputIds.length > 0) {
      const { data: inputRows } = await supabase
        .from("life_inputs")
        .select("id, raw_text")
        .in("id", inputIds);
      for (const row of inputRows ?? []) inputTexts.set(row.id, row.raw_text);
    }
  }

  const eventEntries: TimelineEntry[] = eventRows.map((row) => ({
    id: `event:${row.id}`,
    kind: "event",
    title: EVENT_LABEL[row.event_type] ?? "Moment",
    detail:
      row.event_type === "identity_updated"
        ? "Profile details were updated; the previous values stay in history."
        : row.description,
    occurred_at: row.occurred_at,
    visibility: row.visibility === "public" ? "public" : "private",
    media: null,
    is_featured: Boolean((row.data as { featured?: boolean } | null)?.featured),
    source_input_id: row.source_input_id,
    source_text: row.source_input_id ? inputTexts.get(row.source_input_id) ?? null : null,
  }));

  // 体重按时间正序计算差值，再放回时间线
  const weightRows = [...(weightsRes.data ?? [])].sort(
    (a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime(),
  );
  const weightEntries: TimelineEntry[] = weightRows.map((row, index) => {
    const previous = index > 0 ? weightRows[index - 1] : null;
    const delta = previous
      ? Math.round((Number(row.value_number) - Number(previous.value_number)) * 100) / 100
      : null;
    return {
      id: `weight:${row.id}`,
      kind: "weight",
      title: `Weight ${formatWeightFromKg(Number(row.value_number), weightUnit)}`,
      detail:
        delta === null
          ? "First weight record"
          : `${delta >= 0 ? "Up" : "Down"} ${formatWeightFromKg(
              Math.abs(delta),
              weightUnit,
            )} since last time`,
      occurred_at: row.recorded_at,
      visibility: "private",
      media: null,
    };
  });

  const mediaRows = mediaRes.data ?? [];
  const urls = await signedUrlMap(mediaRows.map((row) => row.file_path));
  const photoEntries: TimelineEntry[] = mediaRows.map((row) => ({
    id: `photo:${row.id}`,
    kind: "photo",
    title: row.media_type === "video" ? "Video memory" : "Photo memory",
    detail: row.alt_text ?? null,
    occurred_at: row.created_at,
    visibility: row.visibility === "public" ? "public" : "private",
    media: {
      url: urls.get(row.file_path) ?? "",
      kind: row.media_type === "video" ? "video" : "image",
    },
  }));

  const entries = [...eventEntries, ...weightEntries, ...photoEntries]
    .sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())
    .slice(0, 120);

  return {
    pet: { id: pet.id, name: pet.name, visibility: pet.visibility },
    isOwner,
    entries,
    snapshots: (snapshotsRes.data ?? []).map((row) => ({
      version: row.version,
      reason: row.reason,
      created_at: row.created_at,
    })),
  };
}

/**
 * 记忆查询：先把结构化记录整理成带 id 的检索上下文，
 * 模型只组织语言，evidence 由服务端按真实记录核对后再返回。
 */
export async function answerMemoryQuery(params: {
  petId: string;
  question: string;
}): Promise<{ answer: MemoryAnswer; meta: ModelCallMeta | null }> {
  const supabase = createSupabaseServiceClient();

  const [petRes, identityRes, weightsRes, eventsRes, conditionsRes, preferencesRes, snapshotsRes] =
    await Promise.all([
      supabase.from("pets").select("id, name, species, visibility").eq("id", params.petId).maybeSingle(),
      supabase
        .from("pet_identity")
        .select("breed, gender, birthday, estimated_age_years, base_appearance")
        .eq("pet_id", params.petId)
        .maybeSingle(),
      supabase
        .from("state_records")
        .select("id, value_number, unit, recorded_at")
        .eq("pet_id", params.petId)
        .eq("field", "weight")
        .eq("is_valid", true)
        .order("recorded_at", { ascending: false })
        .limit(200),
      supabase
        .from("life_events")
        .select("id, event_type, description, occurred_at, visibility")
        .eq("pet_id", params.petId)
        .order("occurred_at", { ascending: false })
        .limit(200),
      supabase
        .from("current_conditions")
        .select("id, condition, body_part, status, started_at, resolved_at, note")
        .eq("pet_id", params.petId)
        .order("started_at", { ascending: false })
        .limit(60),
      supabase
        .from("pet_preferences")
        .select("id, category, description, is_active, created_at")
        .eq("pet_id", params.petId)
        .order("created_at", { ascending: false })
        .limit(60),
      supabase
        .from("life_snapshots")
        .select("id, version, reason, created_at")
        .eq("pet_id", params.petId)
        .order("version", { ascending: false })
        .limit(30),
    ]);

  if (!petRes.data) throw new Error("Life not found");

  const weights = weightsRes.data ?? [];
  const events = eventsRes.data ?? [];
  const conditions = conditionsRes.data ?? [];
  const preferences = preferencesRes.data ?? [];
  const snapshots = snapshotsRes.data ?? [];

  const evidenceMap = new Map<string, MemoryEvidence>();
  for (const row of weights) {
    evidenceMap.set(`weight:${row.id}`, {
      kind: "weight",
      id: `weight:${row.id}`,
      label: `Weight ${Number(row.value_number)} ${row.unit ?? "kg"}`,
      occurred_at: row.recorded_at,
    });
  }
  for (const row of events) {
    evidenceMap.set(`event:${row.id}`, {
      kind: "event",
      id: `event:${row.id}`,
      label: row.description,
      occurred_at: row.occurred_at,
    });
  }
  for (const row of conditions) {
    evidenceMap.set(`condition:${row.id}`, {
      kind: "condition",
      id: `condition:${row.id}`,
      label: [row.body_part, row.condition].filter(Boolean).join(" · "),
      occurred_at: row.started_at,
    });
  }
  for (const row of preferences) {
    evidenceMap.set(`preference:${row.id}`, {
      kind: "preference",
      id: `preference:${row.id}`,
      label: row.description,
      occurred_at: row.created_at,
    });
  }
  for (const row of snapshots) {
    evidenceMap.set(`snapshot:${row.id}`, {
      kind: "snapshot",
      id: `snapshot:${row.id}`,
      label: `V${row.version}${row.reason ? ` · ${row.reason}` : ""}`,
      occurred_at: row.created_at,
    });
  }

  if (evidenceMap.size === 0) {
    return {
      answer: {
        found: false,
        answer: "There are no records to search yet. Add a few everyday moments in Life Studio and I can answer this.",
        evidence: [],
        follow_up: null,
      },
      meta: null,
    };
  }

  const records = {
    identity: identityRes.data ?? null,
    weights: weights.map((row) => ({
      id: `weight:${row.id}`,
      value: Number(row.value_number),
      unit: row.unit ?? "kg",
      recorded_at: row.recorded_at,
    })),
    events: events.map((row) => ({
      id: `event:${row.id}`,
      event_type: row.event_type,
      description: row.description,
      occurred_at: row.occurred_at,
      visibility: row.visibility,
    })),
    conditions: conditions.map((row) => ({
      id: `condition:${row.id}`,
      condition: row.condition,
      body_part: row.body_part,
      status: row.status,
      started_at: row.started_at,
      resolved_at: row.resolved_at,
      note: row.note,
    })),
    preferences: preferences.map((row) => ({
      id: `preference:${row.id}`,
      category: row.category,
      description: row.description,
      active: row.is_active,
      recorded_at: row.created_at,
    })),
    snapshots: snapshots.map((row) => ({
      id: `snapshot:${row.id}`,
      version: row.version,
      reason: row.reason,
      created_at: row.created_at,
    })),
  };

  const { answer, meta } = await answerMemoryQuestion({
    question: params.question,
    records,
  });

  const seen = new Set<string>();
  const evidence: MemoryEvidence[] = [];
  for (const item of answer.evidence) {
    if (evidence.length >= 5) break;
    const found = evidenceMap.get(item.id);
    if (!found || seen.has(found.id)) continue;
    seen.add(found.id);
    evidence.push(found);
  }

  return {
    answer: {
      found: answer.found,
      answer: answer.answer,
      evidence,
      follow_up: answer.follow_up,
    },
    meta,
  };
}