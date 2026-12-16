import { NextResponse } from "next/server";
import { z } from "zod";

import { createSupabaseServiceClient } from "@everpaw/shared/lib/supabase/admin";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { listOwnerLives } from "@everpaw/shared/lib/life/queries";
import { rateLimit, rateLimitResponse } from "@everpaw/shared/lib/rate-limit";

const createSchema = z.object({
  mode: z.literal("draft").default("draft"),
});

export async function GET(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  try {
    const lives = await listOwnerLives(user.id);
    return NextResponse.json({ ok: true, lives });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't load the data";
    return NextResponse.json({ ok: false, error: friendlyDbError(message) }, { status: 500 });
  }
}

/**
 * 进入创建流程时先建立一个 draft 生命体。
 * 这样照片从第一张开始就归属于同一个稳定 Pet ID，而不是先存临时目录再搬。
 */
export async function POST(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const limit = await rateLimit(`lives:draft:${user.id}`, 8, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const body = await request.json().catch(() => ({}));
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid request parameters" }, { status: 400 });
  }

  const supabase = createSupabaseServiceClient();
  const { data, error } = await supabase
    .from("pets")
    .insert({ owner_id: user.id, status: "draft" })
    .select("id")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { ok: false, error: friendlyDbError(error?.message ?? "Couldn't create the life") },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, petId: data.id });
}
