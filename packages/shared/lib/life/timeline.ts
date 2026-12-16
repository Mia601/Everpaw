import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createSupabaseServiceClient } from "../supabase/admin";
import { formatWeightFromKg, type WeightUnitPreference } from "../utils";
import type { LifeTimeline, TimelineEntry } from "../../types/life";
import { signedUrlMap } from "./queries";
import { EVENT_LABEL } from "./updates";

/** Phase 2 时间线筛选参数；所有参数都是可选的，缺省行为与旧 getLifeTimeline 一致 */
export type TimelineFilters = {
  kind?: "event" | "weight" | "condition" | "photo" | null;
  from?: string | null;
  to?: string | null;
  query?: string | null;
  cursor?: string | null;
  limit?: number;
};

export type TimelinePage = LifeTimeline & {
  nextCursor: string | null;
  filtered: boolean;
};

const VALID_KINDS = new Set(["event", "weight", "condition", "photo"]);
const MAX_LIMIT = 120;
const DEFAULT_LIMIT = 60;

function normKind(kind: string | null | undefined): TimelineFilters["kind"] {
  return kind && VALID_KINDS.has(kind) ? (kind as TimelineFilters["kind"]) : null;
}

/** 校验 ISO 日期，非法值忽略而不是报错 */
function normDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/**
 * 带筛选/区间/搜索/游标的时间线。
 * 权限语义与 getLifeTimeline 完全一致：主人看全部，访客只看公开事件与公开媒体，体重与健康只对主人可见。
 */
export async function getLifeTimelinePage(
  petId: string,
  viewerId: string | null,
  weightUnit: WeightUnitPreference,
  filters: TimelineFilters,
): Promise<TimelinePage | null> {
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

  const kind = normKind(filters.kind);
  const from = normDate(filters.from);
  const to = normDate(filters.to);
  const keyword = filters.query?.trim() ?? "";
  const cursor = normDate(filters.cursor);
  const limit = Math.min(Math.max(filters.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  const filtered = Boolean(kind || from || to || keyword || cursor);

  // 关键词只搜 life_events.description，避免跨表 or 复杂化
  let eventQuery = supabase
    .from("life_events")
    .select("id, event_type, description, occurred_at, data, visibility, source_input_id")
    .eq("pet_id", petId)
    .order("occurred_at", { ascending: false })
    .limit(isOwner ? 120 : 24);

  if (!isOwner) eventQuery = eventQuery.eq("visibility", "public");
  if (kind === "event") {
    if (from) eventQuery = eventQuery.gte("occurred_at", from);
    if (to) eventQuery = eventQuery.lte("occurred_at", to);
    if (cursor) eventQuery = eventQuery.lt("occurred_at", cursor);
    if (keyword) eventQuery = eventQuery.ilike("description", `%${keyword.replace(/[%,()]/g, " ")}%`);
  }

  let mediaQuery = supabase
    .from("pet_media")
    .select("id, file_path, media_type, visibility, alt_text, created_at")
    .eq("pet_id", petId)
    .order("created_at", { ascending: false })
    .limit(isOwner ? 24 : 24);

  if (!isOwner) mediaQuery = mediaQuery.eq("visibility", "public");
  if (kind === "photo") {
    if (from) mediaQuery = mediaQuery.gte("created_at", from);
    if (to) mediaQuery = mediaQuery.lte("created_at", to);
    if (cursor) mediaQuery = mediaQuery.lt("created_at", cursor);
  }

  // condition 类条目来自 current_conditions（主人专属），不在 getLifeTimeline 里；这里仅在主人视角提供
  const conditionQuery =
    isOwner && (kind === "condition" || kind === null)
      ? supabase
          .from("current_conditions")
          .select("id, condition, started_at")
          .eq("pet_id", petId)
          .order("started_at", { ascending: false })
          .limit(60)
      : null;

  let weightQuery: ReturnType<typeof buildWeightQuery> | null = null;
  if (isOwner && (kind === "weight" || kind === null)) {
    weightQuery = buildWeightQuery(supabase, petId, from, to, cursor);
  }

  const [eventsRes, mediaRes, conditionRes, weightRes] = await Promise.all([
    eventQuery,
    mediaQuery,
    conditionQuery ?? Promise.resolve({ data: [] as Array<{ id: string; condition: string; started_at: string }> }),
    weightQuery ??
      Promise.resolve({ data: [] as Array<{ id: string; value_number: number; unit: string; recorded_at: string }> }),
  ]);

  const eventRows = eventsRes.data ?? [];
  const inputTexts = await loadInputTexts(supabase, isOwner, eventRows);

  const entries: TimelineEntry[] = [];

  if (kind === null || kind === "event") {
    for (const row of eventRows) {
      entries.push({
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
      });
    }
  }

  if (kind === null || kind === "weight") {
    const rows = [...(weightRes.data ?? [])].sort(
      (a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime(),
    );
    rows.forEach((row, index) => {
      const previous = index > 0 ? rows[index - 1] : null;
      const delta = previous
        ? Math.round((Number(row.value_number) - Number(previous.value_number)) * 100) / 100
        : null;
      entries.push({
        id: `weight:${row.id}`,
        kind: "weight",
        title: `Weight ${formatWeightFromKg(Number(row.value_number), weightUnit)}`,
        detail:
          delta === null
            ? "First weight record"
            : `${delta >= 0 ? "Up" : "Down"} ${formatWeightFromKg(Math.abs(delta), weightUnit)} since last time`,
        occurred_at: row.recorded_at,
        visibility: "private",
        media: null,
      });
    });
  }

  if (kind === null || kind === "condition") {
    for (const row of conditionRes.data ?? []) {
      entries.push({
        id: `condition:${row.id}`,
        kind: "condition",
        title: "Health observation",
        detail: row.condition,
        occurred_at: row.started_at,
        visibility: "private",
        media: null,
      });
    }
  }

  if (kind === null || kind === "photo") {
    const mediaRows = mediaRes.data ?? [];
    const urls = await signedUrlMap(mediaRows.map((row) => row.file_path));
    for (const row of mediaRows) {
      entries.push({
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
      });
    }
  }

  entries.sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime());
  const page = entries.slice(0, limit);
  const last = page[page.length - 1];
  const nextCursor = filtered && entries.length > limit && last ? last.occurred_at : null;

  return {
    pet: { id: pet.id, name: pet.name, visibility: pet.visibility },
    isOwner,
    entries: page,
    snapshots: [],
    nextCursor,
    filtered,
  };
}

function buildWeightQuery(
  supabase: SupabaseClient,
  petId: string,
  from: string | null,
  to: string | null,
  cursor: string | null,
) {
  let query = supabase
    .from("state_records")
    .select("id, value_number, unit, recorded_at")
    .eq("pet_id", petId)
    .eq("field", "weight")
    .eq("is_valid", true)
    .order("recorded_at", { ascending: false })
    .limit(60);
  if (from) query = query.gte("recorded_at", from);
  if (to) query = query.lte("recorded_at", to);
  if (cursor) query = query.lt("recorded_at", cursor);
  return query;
}

async function loadInputTexts(
  supabase: SupabaseClient,
  isOwner: boolean,
  rows: Array<{ source_input_id: string | null }>,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!isOwner) return map;
  const ids = Array.from(
    new Set(rows.map((row) => row.source_input_id).filter((value): value is string => Boolean(value))),
  );
  if (ids.length === 0) return map;
  const { data } = await supabase.from("life_inputs").select("id, raw_text").in("id", ids);
  for (const row of data ?? []) map.set(row.id, row.raw_text);
  return map;
}
