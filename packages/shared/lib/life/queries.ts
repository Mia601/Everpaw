import "server-only";

import { createSupabaseServiceClient } from "../supabase/admin";
import { getMediaBucket } from "../supabase/env";
import type { OpenCondition } from "../../types/life";
import { getPendingUpdate } from "./studio";

export type LifeCard = {
  id: string;
  name: string | null;
  species: string | null;
  breed: string | null;
  estimated_age_years: number | null;
  birthday: string | null;
  summary: string | null;
  visibility: "private" | "public";
  coverUrl: string | null;
  coverKind: "image" | "video" | null;
  updated_at: string;
};

export async function signedUrlMap(paths: string[]) {
  if (paths.length === 0) return new Map<string, string>();
  const supabase = createSupabaseServiceClient();
  const bucket = getMediaBucket();
  const { data } = await supabase.storage.from(bucket).createSignedUrls(paths, 60 * 60);
  const map = new Map<string, string>();
  for (const item of data ?? []) {
    if (item.signedUrl && item.path) map.set(item.path, item.signedUrl);
  }
  return map;
}

export async function listOwnerLives(userId: string): Promise<LifeCard[]> {
  const supabase = createSupabaseServiceClient();
  const { data, error } = await supabase
    .from("pets")
    .select(
      "id, name, species, summary, visibility, updated_at, cover_media_id, pet_identity(breed, birthday, estimated_age_years), pet_media!pets_cover_media_id_fkey(file_path, media_type)",
    )
    .eq("owner_id", userId)
    .eq("status", "active")
    .order("updated_at", { ascending: false });

  if (error) throw new Error(error.message);

  const rows = data ?? [];
  const paths = rows
    .map((row) => {
      const media = row.pet_media as { file_path?: string } | null;
      return media?.file_path;
    })
    .filter((path): path is string => Boolean(path));

  const urls = await signedUrlMap(paths);

  return rows.map((row) => {
    const identity = row.pet_identity as
      | { breed?: string | null; birthday?: string | null; estimated_age_years?: number | null }
      | null;
    const media = row.pet_media as { file_path?: string; media_type?: string } | null;
    return {
      id: row.id,
      name: row.name,
      species: row.species,
      summary: row.summary,
      visibility: row.visibility === "public" ? "public" : "private",
      updated_at: row.updated_at,
      breed: identity?.breed ?? null,
      birthday: identity?.birthday ?? null,
      estimated_age_years: identity?.estimated_age_years ?? null,
      coverUrl: media?.file_path ? urls.get(media.file_path) ?? null : null,
      coverKind: media?.media_type === "video" ? "video" : media?.file_path ? "image" : null,
    };
  });
}

export type DiscoverLife = {
  id: string;
  name: string | null;
  species: string | null;
  breed: string | null;
  birthday: string | null;
  estimated_age_years: number | null;
  summary: string | null;
  coverUrl: string | null;
  coverKind: "image" | "video" | null;
  updated_at: string;
};

export type DiscoverPage = {
  lives: DiscoverLife[];
  nextCursor: string | null;
};

/**
 * 发现页：只列出主人主动公开的生命体。
 * 搜索覆盖名字、简介和品种（品种在 pet_identity，先换出一批 pet_id 再一起 or）。
 */
export async function discoverLives(params: {
  query?: string | null;
  species?: string | null;
  cursor?: string | null;
  limit?: number;
}): Promise<DiscoverPage> {
  const supabase = createSupabaseServiceClient();
  const limit = Math.min(Math.max(params.limit ?? 12, 1), 24);
  const keyword = params.query?.trim() ?? "";

  let base = supabase
    .from("pets")
    .select("id, name, species, summary, updated_at, cover_media_id")
    .eq("visibility", "public")
    .eq("status", "active");

  if (params.species && ["dog", "cat", "other"].includes(params.species)) {
    base = base.eq("species", params.species);
  }

  if (keyword) {
    const escaped = keyword.replace(/[%,()]/g, " ");
    const { data: breedHits } = await supabase
      .from("pet_identity")
      .select("pet_id")
      .ilike("breed", `%${escaped}%`)
      .limit(50);

    const orParts = [`name.ilike.%${escaped}%`, `summary.ilike.%${escaped}%`];
    const breedIds = (breedHits ?? []).map((row) => row.pet_id);
    if (breedIds.length > 0) orParts.push(`id.in.(${breedIds.join(",")})`);
    base = base.or(orParts.join(","));
  }

  if (params.cursor) {
    base = base.lt("updated_at", params.cursor);
  }

  const { data, error } = await base
    .order("updated_at", { ascending: false })
    .limit(limit + 1);

  if (error) throw new Error(error.message);

  const rows = (data ?? []).slice(0, limit);
  if (rows.length === 0) return { lives: [], nextCursor: null };

  const petIds = rows.map((row) => row.id);

  const [{ data: identityRows }, { data: mediaRows }] = await Promise.all([
    supabase.from("pet_identity").select("pet_id, breed, birthday, estimated_age_years").in("pet_id", petIds),
    supabase
      .from("pet_media")
      .select("id, pet_id, file_path, media_type")
      .in("pet_id", petIds)
      .eq("visibility", "public")
      .order("created_at", { ascending: false }),
  ]);

  const identities = new Map((identityRows ?? []).map((row) => [row.pet_id, row]));
  const mediaByPet = new Map<string, Array<{ id: string; file_path: string; media_type: string }>>();
  for (const row of mediaRows ?? []) {
    const list = mediaByPet.get(row.pet_id) ?? [];
    list.push(row);
    mediaByPet.set(row.pet_id, list);
  }

  // 封面优先使用主人指定的 cover_media_id，其次用最近一张公开媒体
  const chosen: Array<{ pet_id: string; file_path: string; media_type: string } | null> = rows.map((row) => {
    const list = mediaByPet.get(row.id) ?? [];
    const cover = row.cover_media_id ? list.find((item) => item.id === row.cover_media_id) : null;
    const picked = cover ?? list[0] ?? null;
    return picked ? { pet_id: row.id, file_path: picked.file_path, media_type: picked.media_type } : null;
  });

  const urls = await signedUrlMap(
    chosen.filter((item): item is NonNullable<typeof item> => Boolean(item)).map((item) => item.file_path),
  );

  const lives: DiscoverLife[] = rows.map((row, index) => {
    const identity = identities.get(row.id);
    const media = chosen[index];
    return {
      id: row.id,
      name: row.name,
      species: row.species,
      breed: identity?.breed ?? null,
      birthday: identity?.birthday ?? null,
      estimated_age_years: identity?.estimated_age_years ?? null,
      summary: row.summary,
      coverUrl: media ? urls.get(media.file_path) ?? null : null,
      coverKind: media ? (media.media_type === "video" ? "video" : "image") : null,
      updated_at: row.updated_at,
    };
  });

  const last = rows[rows.length - 1];
  return {
    lives,
    nextCursor: data && data.length > limit ? last.updated_at : null,
  };
}

export type LifeMoment = {
  id: string;
  event_type: string;
  description: string | null;
  occurred_at: string;
  visibility: "private" | "public";
  is_featured: boolean;
  source_input_id: string | null;
  /** 主人视角下这条记忆来自哪段原始文字；访客始终为 null */
  source_text: string | null;
};

export type LifeDetail = {
  pet: {
    id: string;
    owner_id: string;
    name: string | null;
    species: string | null;
    visibility: "private" | "public";
    status: "draft" | "active";
    summary: string | null;
    created_at: string;
    updated_at: string;
  };
  identity: {
    breed: string | null;
    gender: string | null;
    birthday: string | null;
    estimated_age_years: number | null;
    base_appearance: string | null;
  } | null;
  appearance: {
    summary: string | null;
    colors: string[];
    distinctive_marks: string[];
    body_type: string | null;
    coat: string | null;
    source: string;
  } | null;
  weight: { value: number; unit: string; recorded_at: string } | null;
  weightHistory: Array<{ value: number; unit: string; recorded_at: string }>;
  openConditions: OpenCondition[];
  personality: string[];
  preferences: Array<{ category: string; description: string }>;
  photos: Array<{
    id: string;
    url: string;
    alt: string | null;
    kind: "image" | "video";
    visibility: "private" | "public";
    isCover: boolean;
  }>;
  /** 主人视角：最近的生活记忆（含私密）；访客只看到公开的 */
  moments: LifeMoment[];
  /** 主人标记为重要的生命事件 */
  milestones: LifeMoment[];
  /** 已解析但尚未确认的输入：刷新后仍可继续确认 */
  pendingInputId: string | null;
  isOwner: boolean;
};

export async function getLifeDetail(petId: string, viewerId: string | null): Promise<LifeDetail | null> {
  const supabase = createSupabaseServiceClient();

  const { data: pet, error } = await supabase
    .from("pets")
    .select(
      "id, owner_id, name, species, visibility, status, summary, cover_media_id, created_at, updated_at",
    )
    .eq("id", petId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!pet) return null;

  const isOwner = Boolean(viewerId && pet.owner_id === viewerId);
  if (!isOwner && !(pet.visibility === "public" && pet.status === "active")) return null;

  const momentsQuery = supabase
    .from("life_events")
    .select("id, event_type, description, occurred_at, visibility, data, source_input_id")
    .eq("pet_id", petId)
    .neq("event_type", "identity_updated")
    .order("occurred_at", { ascending: false })
    .limit(isOwner ? 8 : 6);

  const milestonesQuery = supabase
    .from("life_events")
    .select("id, event_type, description, occurred_at, visibility, data, source_input_id")
    .eq("pet_id", petId)
    .neq("event_type", "identity_updated")
    .eq("data->>featured", "true")
    .order("occurred_at", { ascending: false })
    .limit(5);

  const [
    identityRes,
    appearanceRes,
    weightRes,
    preferencesRes,
    personalityRes,
    mediaRes,
    conditionsRes,
    momentsRes,
    milestonesRes,
  ] = await Promise.all([
      supabase
        .from("pet_identity")
        .select("breed, gender, birthday, estimated_age_years, base_appearance")
        .eq("pet_id", petId)
        .maybeSingle(),
      supabase
        .from("pet_appearance")
        .select("summary, features, source, created_at")
        .eq("pet_id", petId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("state_records")
        .select("value_number, unit, recorded_at")
        .eq("pet_id", petId)
        .eq("field", "weight")
        .eq("is_valid", true)
        .order("recorded_at", { ascending: false })
        .limit(12),
      supabase
        .from("pet_preferences")
        .select("category, description")
        .eq("pet_id", petId)
        .eq("is_active", true)
        .order("created_at", { ascending: true }),
      supabase
        .from("state_records")
        .select("value_text")
        .eq("pet_id", petId)
        .eq("field", "personality_trait")
        .eq("is_valid", true)
        .order("created_at", { ascending: true }),
      supabase
        .from("pet_media")
        .select("id, file_path, alt_text, media_type, visibility")
        .eq("pet_id", petId)
        .order("created_at", { ascending: true }),
      supabase
        .from("current_conditions")
        .select("id, condition, body_part, started_at, note")
        .eq("pet_id", petId)
        .eq("status", "observing")
        .order("started_at", { ascending: false }),
      // 公开主页只展示主人标记为公开的生活事件，身份修正类事件不进精选回忆
      isOwner ? momentsQuery : momentsQuery.eq("visibility", "public"),
      isOwner ? milestonesQuery : milestonesQuery.eq("visibility", "public"),
    ]);

  const allMedia = mediaRes.data ?? [];
  // 公开视图只返回已公开的媒体；喜好在公开主页不展示，健康类记录本就不在此查询中。
  const visibleMedia = isOwner ? allMedia : allMedia.filter((item) => item.visibility === "public");
  const coverIndex = visibleMedia.findIndex((item) => item.id === pet.cover_media_id);
  const orderedMedia =
    coverIndex > 0
      ? [visibleMedia[coverIndex], ...visibleMedia.filter((_, index) => index !== coverIndex)]
      : visibleMedia;
  const urls = await signedUrlMap(orderedMedia.map((item) => item.file_path));

  const features = (appearanceRes.data?.features ?? {}) as {
    colors?: string[];
    distinctive_marks?: string[];
    body_type?: string | null;
    coat?: string | null;
  };

  const momentRows = momentsRes.data ?? [];
  const milestoneRows = milestonesRes.data ?? [];

  // 原始输入只给主人看：每条记忆都能点到「这句话是我说的」
  const inputTexts = new Map<string, string>();
  if (isOwner) {
    const inputIds = Array.from(
      new Set(
        [...momentRows, ...milestoneRows]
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

  const toMoment = (row: (typeof momentRows)[number]): LifeMoment => ({
    id: row.id,
    event_type: row.event_type,
    description: row.description,
    occurred_at: row.occurred_at,
    visibility: row.visibility === "public" ? "public" : "private",
    is_featured: Boolean((row.data as { featured?: boolean } | null)?.featured),
    source_input_id: row.source_input_id,
    source_text: row.source_input_id ? inputTexts.get(row.source_input_id) ?? null : null,
  });

  const pendingInputId = isOwner ? (await getPendingUpdate(petId))?.inputId ?? null : null;

  return {
    pet: {
      id: pet.id,
      owner_id: pet.owner_id,
      name: pet.name,
      species: pet.species,
      visibility: pet.visibility,
      status: pet.status,
      summary: pet.summary,
      created_at: pet.created_at,
      updated_at: pet.updated_at,
    },
    identity: identityRes.data ?? null,
    appearance: appearanceRes.data
      ? {
          summary: appearanceRes.data.summary,
          colors: features.colors ?? [],
          distinctive_marks: features.distinctive_marks ?? [],
          body_type: features.body_type ?? null,
          coat: features.coat ?? null,
          source: appearanceRes.data.source,
        }
      : null,
    weight: weightRes.data?.[0]
      ? {
          value: weightRes.data[0].value_number,
          unit: weightRes.data[0].unit ?? "kg",
          recorded_at: weightRes.data[0].recorded_at,
        }
      : null,
    // 体重历史与正在观察的健康记录只对主人开放
    weightHistory: isOwner
      ? (weightRes.data ?? []).map((row) => ({
          value: row.value_number,
          unit: row.unit ?? "kg",
          recorded_at: row.recorded_at,
        }))
      : [],
    openConditions: isOwner ? conditionsRes.data ?? [] : [],
    personality: (personalityRes.data ?? [])
      .map((row) => row.value_text)
      .filter((value): value is string => Boolean(value)),
    preferences: isOwner ? preferencesRes.data ?? [] : [],
    photos: orderedMedia.map((item) => ({
      id: item.id,
      url: urls.get(item.file_path) ?? "",
      alt: item.alt_text,
      kind: item.media_type === "video" ? "video" : "image",
      visibility: item.visibility === "public" ? "public" : "private",
      isCover: item.id === pet.cover_media_id,
    })),
    moments: momentRows.map(toMoment),
    milestones: milestoneRows.map(toMoment),
    pendingInputId,
    isOwner,
  };
}
