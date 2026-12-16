import { NextResponse } from "next/server";
import { z } from "zod";

import { createSupabaseServiceClient } from "@everpaw/shared/lib/supabase/admin";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { requirePetOwner } from "@everpaw/shared/lib/life/access";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { rateLimit, rateLimitResponse } from "@everpaw/shared/lib/rate-limit";

export const runtime = "nodejs";

const coverSchema = z.object({
  mediaId: z.string().uuid(),
});

/** 指定封面：公开主页和发现页都会优先使用它 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: petId } = await context.params;
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const limit = await rateLimit(`cover:${user.id}`, 30, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const body = await request.json().catch(() => null);
  const parsed = coverSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid cover parameters" }, { status: 400 });
  }

  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }

  const supabase = createSupabaseServiceClient();
  const { data: media } = await supabase
    .from("pet_media")
    .select("id, visibility")
    .eq("id", parsed.data.mediaId)
    .eq("pet_id", petId)
    .maybeSingle();

  if (!media) {
    return NextResponse.json({ ok: false, error: "Photo not found" }, { status: 404 });
  }
  if (media.visibility !== "public") {
    return NextResponse.json(
      { ok: false, error: "Only public photos and videos can be the cover" },
      { status: 400 },
    );
  }

  const { error } = await supabase
    .from("pets")
    .update({ cover_media_id: media.id })
    .eq("id", petId);

  if (error) {
    return NextResponse.json({ ok: false, error: friendlyDbError(error.message) }, { status: 500 });
  }

  return NextResponse.json({ ok: true, coverMediaId: media.id });
}