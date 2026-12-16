import { NextResponse } from "next/server";

import { createSupabaseServiceClient } from "@everpaw/shared/lib/supabase/admin";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { requirePetOwner } from "@everpaw/shared/lib/life/access";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import {
  confirmLifeSchema,
  normalizeDraftForStorage,
  validateForCreation,
} from "@everpaw/shared/lib/life/validation";
import { rateLimit, rateLimitResponse } from "@everpaw/shared/lib/rate-limit";
import { captureCreationSample } from "@everpaw/shared/lib/training/samples";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const rate = await rateLimit(`confirm:${user.id}`, 10, 60_000);
  if (!rate.allowed) return rateLimitResponse(rate.retryAfterMs ?? 60_000);

  const body = await request.json().catch(() => null);
  const parsed = confirmLifeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request parameters" },
      { status: 400 },
    );
  }

  const payload = parsed.data;
  const pet = await requirePetOwner(payload.petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }

  // 幂等：已创建的草稿再次确认时直接返回，不重复写入。
  if (pet.status === "active") {
    return NextResponse.json({ ok: true, id: pet.id, alreadyCreated: true });
  }

  const problems = validateForCreation(payload);
  if (problems.length > 0) {
    return NextResponse.json({ ok: false, error: problems[0], issues: problems }, { status: 400 });
  }

  const supabase = createSupabaseServiceClient();

  let photoIds = payload.photoIds;
  if (photoIds.length > 0) {
    const { data: mediaRows, error: mediaError } = await supabase
      .from("pet_media")
      .select("id")
      .eq("pet_id", pet.id)
      .in("id", photoIds);

    if (mediaError) {
      return NextResponse.json({ ok: false, error: friendlyDbError(mediaError.message) }, { status: 500 });
    }
    const owned = new Set((mediaRows ?? []).map((row) => row.id));
    photoIds = photoIds.filter((id) => owned.has(id));
    if (photoIds.length === 0 && !payload.skipPhotos) {
      return NextResponse.json({ ok: false, error: "Those photos don't belong to this life. Please upload them again" }, { status: 400 });
    }
  }

  // 并发确认防护：用 draft → active 的原子状态迁移抢占建档权。
  // 双击或重试时两个请求可能都通过前面的 status 检查，这里只有一个能拿到行，
  // 另一个按幂等语义返回 alreadyCreated，避免 finalize_life 重复写入初始档案/事件/快照。
  const { data: claimedPet, error: claimError } = await supabase
    .from("pets")
    .update({ status: "active" })
    .eq("id", pet.id)
    .eq("status", "draft")
    .select("id");

  if (claimError) {
    return NextResponse.json({ ok: false, error: friendlyDbError(claimError.message) }, { status: 500 });
  }
  if (!claimedPet || claimedPet.length === 0) {
    return NextResponse.json({ ok: true, id: pet.id, alreadyCreated: true });
  }

  const draft = normalizeDraftForStorage(payload.draft);
  const coverMediaId =
    payload.coverMediaId && photoIds.includes(payload.coverMediaId)
      ? payload.coverMediaId
      : photoIds[0] ?? null;

  const rpcPayload = {
    name: draft.identity.name,
    species: payload.draft.identity.species,
    summary: draft.summary,
    visibility: payload.visibility,
    cover_media_id: coverMediaId,
    identity: {
      breed: draft.identity.breed,
      gender: draft.identity.gender ?? "unknown",
      birthday: draft.identity.birthday,
      estimated_age_years: draft.identity.estimated_age_years,
      base_appearance: draft.identity.base_appearance,
    },
    appearance: draft.appearance
      ? {
          summary: draft.appearance.summary,
          features: {
            colors: draft.appearance.colors,
            distinctive_marks: draft.appearance.distinctive_marks,
            body_type: draft.appearance.body_type,
            coat: draft.appearance.coat,
            source: draft.appearance.source,
          },
          confidence: 0.8,
        }
      : null,
    weight: draft.weight
      ? {
          value: draft.weight.value,
          unit: "kg",
          raw_input: draft.weight.raw_input,
          confidence: draft.weight.confidence,
        }
      : null,
    preferences: draft.preferences,
    personality: draft.personality,
    input_id: payload.lastInputId,
  };

  const { data, error } = await supabase.rpc("finalize_life", {
    p_pet_id: pet.id,
    p_payload: rpcPayload,
  });

  if (error) {
    // 建档失败：把抢占用 status 恢复为 draft，允许主人修正后重新确认
    await supabase.from("pets").update({ status: "draft" }).eq("id", pet.id).eq("status", "active");
    const message =
      error.message === "name_required"
        ? "A name is still missing"
        : error.message === "species_required"
          ? "The species is still unknown"
          : error.message === "pet_not_found"
            ? "Life not found"
            : friendlyDbError(error.message);
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }

  if (photoIds.length > 0 && draft.summary) {
    await supabase.from("pet_media").update({ alt_text: draft.summary }).in("id", photoIds);
  }

  // 已授权时留一份完整链路样本（原始输入 / AI 初始提取 / 最终确认）。
  await captureCreationSample({
    petId: pet.id,
    ownerId: user.id,
    inputId: payload.lastInputId,
    draft,
    mediaIds: photoIds,
  });

  return NextResponse.json({ ok: true, id: pet.id, version: (data as { version?: number })?.version });
}
