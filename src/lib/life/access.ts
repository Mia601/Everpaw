import "server-only";

import { createSupabaseServiceClient } from "@/lib/supabase/admin";

export type PetRecord = {
  id: string;
  owner_id: string;
  name: string | null;
  species: string | null;
  visibility: "private" | "public";
  status: "draft" | "active";
  summary: string | null;
  cover_media_id: string | null;
  created_at: string;
  updated_at: string;
};

export async function getPetForOwner(petId: string, userId: string) {
  const supabase = createSupabaseServiceClient();
  const { data, error } = await supabase
    .from("pets")
    .select("*")
    .eq("id", petId)
    .eq("owner_id", userId)
    .maybeSingle<PetRecord>();

  if (error) throw new Error(error.message);
  return data;
}

/** 对 API 的统一鉴权：不是主人一律按 404 处理，避免暴露私有宠物是否存在。 */
export async function requirePetOwner(petId: string, userId: string) {
  const pet = await getPetForOwner(petId, userId);
  return pet ?? null;
}

export async function countPetMedia(petId: string) {
  const supabase = createSupabaseServiceClient();
  const { count } = await supabase
    .from("pet_media")
    .select("id", { count: "exact", head: true })
    .eq("pet_id", petId);
  return count ?? 0;
}
