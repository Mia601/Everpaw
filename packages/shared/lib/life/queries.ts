import "server-only";

import { createSupabaseServiceClient } from "../supabase/admin";
import { getMediaBucket } from "../supabase/env";
import type { OpenCondition } from "../../types/life";

export type LifeCard = {
  id: string;
  name: string | null;
  species: string | null;
  breed: string | null;
  estimated_age_years: number | null;
  birthday: string | null;
  summary: string | null;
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
      "id, name, species, summary, updated_at, cover_media_id, pet_identity(breed, birthday, estimated_age_years), pet_media!pets_cover_media_id_fkey(file_path, media_type)",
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
      updated_at: row.updated_at,
      breed: identity?.breed ?? null,
      birthday: identity?.birthday ?? null,
      estimated_age_years: identity?.estimated_age_years ?? null,
      coverUrl: media?.file_path ? urls.get(media.file_path) ?? null : null,
      coverKind: media?.media_type === "video" ? "video" : media?.file_path ? "image" : null,
    };
  });
}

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
  photos: Array<{ id: string; url: string; alt: string | null; kind: "image" | "video" }>;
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

  const [
    identityRes,
    appearanceRes,
    weightRes,
    preferencesRes,
    personalityRes,
    mediaRes,
    conditionsRes,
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
    })),
    isOwner,
  };
}
