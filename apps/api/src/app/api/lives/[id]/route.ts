import { NextResponse } from "next/server";
import { z } from "zod";

import { createSupabaseServiceClient } from "@everpaw/shared/lib/supabase/admin";
import { getMediaBucket } from "@everpaw/shared/lib/supabase/env";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { requirePetOwner } from "@everpaw/shared/lib/life/access";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { getLifeDetail } from "@everpaw/shared/lib/life/queries";
import { rateLimit, rateLimitResponse } from "@everpaw/shared/lib/rate-limit";

export const runtime = "nodejs";

const visibilitySchema = z.object({
  visibility: z.enum(["private", "public"]),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getUserFromRequest(request);

  try {
    const detail = await getLifeDetail(id, user?.id ?? null);
    if (!detail) {
      return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, life: detail });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't load the data";
    return NextResponse.json({ ok: false, error: friendlyDbError(message) }, { status: 500 });
  }
}

/** 公开 / 私密切换：媒体可见性与主页保持一致 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: petId } = await context.params;
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const limit = await rateLimit(`visibility:${user.id}`, 20, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const body = await request.json().catch(() => null);
  const parsed = visibilitySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid visibility value" }, { status: 400 });
  }

  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }

  const supabase = createSupabaseServiceClient();
  const { error } = await supabase
    .from("pets")
    .update({ visibility: parsed.data.visibility })
    .eq("id", petId)
    .eq("owner_id", user.id);

  if (error) {
    return NextResponse.json({ ok: false, error: friendlyDbError(error.message) }, { status: 500 });
  }

  // 媒体没有单独的公开开关：主页公开即公开其媒体，收回时一并收回。
  await supabase
    .from("pet_media")
    .update({ visibility: parsed.data.visibility })
    .eq("pet_id", petId);

  return NextResponse.json({ ok: true, visibility: parsed.data.visibility });
}

/** 删除数字生命：数据库级联 + 媒体对象清理 */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: petId } = await context.params;
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const limit = await rateLimit(`delete:${user.id}`, 10, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }

  const supabase = createSupabaseServiceClient();

  // 先取出媒体路径：pet_media 会随 pets 级联删除，删完就查不到了。
  const { data: mediaRows, error: mediaError } = await supabase
    .from("pet_media")
    .select("file_path")
    .eq("pet_id", petId);

  if (mediaError) {
    return NextResponse.json({ ok: false, error: friendlyDbError(mediaError.message) }, { status: 500 });
  }

  const { error } = await supabase.from("pets").delete().eq("id", petId).eq("owner_id", user.id);
  if (error) {
    return NextResponse.json({ ok: false, error: friendlyDbError(error.message) }, { status: 500 });
  }

  const paths = (mediaRows ?? []).map((row) => row.file_path).filter(Boolean);
  if (paths.length > 0) {
    // 对象清理失败不回滚删除：数据库记录已不可恢复，残留对象由后续清理任务处理。
    await supabase.storage.from(getMediaBucket()).remove(paths);
  }

  return NextResponse.json({ ok: true });
}
