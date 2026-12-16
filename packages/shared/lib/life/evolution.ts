import "server-only";

import { createSupabaseServiceClient } from "../supabase/admin";
import { formatWeightFromKg, type WeightUnitPreference } from "../utils";
import { EVENT_LABEL } from "./updates";

export type WeightPoint = {
  id: string;
  valueKg: number;
  label: string;
  recordedAt: string;
};

export type AppearanceRecord = {
  id: string;
  summary: string | null;
  features: string[];
  source: string;
  createdAt: string;
};

export type BehaviorRecord = {
  id: string;
  description: string;
  recordedAt: string;
};

export type PreferenceRecord = {
  id: string;
  category: string;
  description: string;
  isActive: boolean;
  createdAt: string;
};

export type EvolutionEvent = {
  id: string;
  title: string;
  description: string;
  occurredAt: string;
};

export type LifeStage = {
  label: string;
  detail: string;
  derived: true;
};

export type LifeEvolution = {
  pet: { id: string; name: string | null; visibility: "private" | "public" };
  isOwner: boolean;
  weight: { points: WeightPoint[]; latest: WeightPoint | null };
  appearance: AppearanceRecord[];
  behavior: BehaviorRecord[];
  preferences: PreferenceRecord[];
  milestones: EvolutionEvent[];
  stage: LifeStage | null;
  snapshots: Array<{ version: number; reason: string | null; created_at: string }>;
};

const PREFERENCE_LABEL: Record<string, string> = {
  food: "Food",
  toy: "Toys",
  activity: "Activities",
  place: "Places",
  other: "Other",
};

/** 生命阶段由 birthday / estimated_age_years 派生，绝不落库，避免推断变成事实 */
function deriveStage(input: {
  birthday: string | null;
  estimatedAgeYears: number | null;
}): LifeStage | null {
  let years: number | null = null;

  if (input.birthday) {
    const birth = new Date(input.birthday).getTime();
    if (Number.isFinite(birth)) {
      const now = Date.now();
      if (birth <= now) years = Math.max(0, (now - birth) / (365.25 * 24 * 60 * 60 * 1000));
    }
  }
  if (years === null && typeof input.estimatedAgeYears === "number") {
    years = input.estimatedAgeYears;
  }
  if (years === null) return null;

  if (years < 1) return { label: "Early days", detail: "The first chapter is just beginning.", derived: true };
  if (years < 3) return { label: "Growing up", detail: "So much happens in these early years.", derived: true };
  if (years < 8) return { label: "In their prime", detail: "Full of habits, preferences, and personality.", derived: true };
  return { label: "Golden years", detail: "Every day together is worth keeping close.", derived: true };
}

/**
 * 生命进化聚合：全部来自真实表记录，无数据时返回空数组，由页面渲染 "Not recorded yet"。
 * 主人可读全部；访客只拿公开里程碑与最新一条体重（不暴露体重历史与健康记录）。
 */
export async function getLifeEvolution(
  petId: string,
  viewerId: string | null,
  weightUnit: WeightUnitPreference,
): Promise<LifeEvolution | null> {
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

  const [identityRes, weightRes, appearanceRes, behaviorRes, preferencesRes, milestonesRes, snapshotsRes] =
    await Promise.all([
      supabase
        .from("pet_identity")
        .select("birthday, estimated_age_years")
        .eq("pet_id", petId)
        .maybeSingle(),
      supabase
        .from("state_records")
        .select("id, value_number, unit, recorded_at")
        .eq("pet_id", petId)
        .eq("field", "weight")
        .eq("is_valid", true)
        .order("recorded_at", { ascending: false })
        .limit(isOwner ? 60 : 1),
      isOwner
        ? supabase
            .from("pet_appearance")
            .select("id, summary, features, source, created_at")
            .eq("pet_id", petId)
            .order("created_at", { ascending: false })
            .limit(30)
        : Promise.resolve({ data: [] as Array<{ id: string; summary: string | null; features: unknown; source: string; created_at: string }> }),
      isOwner
        ? supabase
            .from("state_records")
            .select("id, value_text, recorded_at")
            .eq("pet_id", petId)
            .eq("field", "behavior_observation")
            .eq("is_valid", true)
            .order("recorded_at", { ascending: false })
            .limit(30)
        : Promise.resolve({ data: [] as Array<{ id: string; value_text: string | null; recorded_at: string }> }),
      isOwner
        ? supabase
            .from("pet_preferences")
            .select("id, category, description, is_active, created_at")
            .eq("pet_id", petId)
            .order("created_at", { ascending: false })
            .limit(40)
        : Promise.resolve({ data: [] as Array<{ id: string; category: string; description: string; is_active: boolean; created_at: string }> }),
      (() => {
        const query = supabase
          .from("life_events")
          .select("id, event_type, description, occurred_at")
          .eq("pet_id", petId)
          .eq("data->>featured", "true")
          .order("occurred_at", { ascending: false })
          .limit(20);
        return isOwner ? query : query.eq("visibility", "public");
      })(),
      isOwner
        ? supabase
            .from("life_snapshots")
            .select("version, reason, created_at")
            .eq("pet_id", petId)
            .order("version", { ascending: false })
            .limit(20)
        : Promise.resolve({ data: [] as Array<{ version: number; reason: string | null; created_at: string }> }),
    ]);

  const toPoint = (row: { id: string; value_number: number; unit: string | null; recorded_at: string }): WeightPoint => ({
    id: row.id,
    valueKg: Number(row.value_number),
    label: formatWeightFromKg(Number(row.value_number), weightUnit),
    recordedAt: row.recorded_at,
  });

  const weightRows = [...(weightRes.data ?? [])].sort(
    (a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime(),
  );
  const weightPoints = weightRows.map(toPoint);

  const appearance: AppearanceRecord[] = (appearanceRes.data ?? []).map((row) => {
    const features = row.features as { colors?: string[]; distinctive_marks?: string[]; body_type?: string | null; coat?: string | null } | null;
    const list = [
      ...(features?.colors ?? []),
      ...(features?.distinctive_marks ?? []),
      features?.body_type ?? null,
      features?.coat ?? null,
    ].filter((value): value is string => Boolean(value));
    return {
      id: row.id,
      summary: row.summary,
      features: list,
      source: row.source,
      createdAt: row.created_at,
    };
  });

  const behavior: BehaviorRecord[] = (behaviorRes.data ?? [])
    .filter((row) => Boolean(row.value_text))
    .map((row) => ({ id: row.id, description: row.value_text as string, recordedAt: row.recorded_at }));

  const preferences: PreferenceRecord[] = (preferencesRes.data ?? []).map((row) => ({
    id: row.id,
    category: PREFERENCE_LABEL[row.category] ?? row.category,
    description: row.description,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
  }));

  const milestones: EvolutionEvent[] = (milestonesRes.data ?? []).map((row) => ({
    id: row.id,
    title: EVENT_LABEL[row.event_type] ?? "Moment",
    description: row.description,
    occurredAt: row.occurred_at,
  }));

  return {
    pet: { id: pet.id, name: pet.name, visibility: pet.visibility },
    isOwner,
    weight: { points: weightPoints, latest: weightPoints[weightPoints.length - 1] ?? null },
    appearance,
    behavior,
    preferences,
    milestones,
    stage: deriveStage({
      birthday: identityRes.data?.birthday ?? null,
      estimatedAgeYears: identityRes.data?.estimated_age_years ?? null,
    }),
    snapshots: (snapshotsRes.data ?? []).map((row) => ({
      version: row.version,
      reason: row.reason,
      created_at: row.created_at,
    })),
  };
}
