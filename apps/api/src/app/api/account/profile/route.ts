import { NextResponse } from "next/server";
import { z } from "zod";

import { createSupabaseServiceClient } from "@everpaw/shared/lib/supabase/admin";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { rateLimit, rateLimitResponse } from "@everpaw/shared/lib/rate-limit";
import { getWeightUnitPreference } from "@everpaw/shared/lib/utils";

export const runtime = "nodejs";

const patchSchema = z.object({
  displayName: z.string().trim().max(60).nullable(),
});

async function readProfile(userId: string) {
  const supabase = createSupabaseServiceClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, display_name, created_at, updated_at")
    .eq("id", userId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data;
}

export async function GET(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  try {
    const profile = await readProfile(user.id);
    return NextResponse.json({
      ok: true,
      profile: {
        id: user.id,
        email: user.email ?? null,
        displayName: profile?.display_name ?? null,
        memberSince: profile?.created_at ?? user.created_at ?? null,
        weightUnit: getWeightUnitPreference(user.user_metadata),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't load your profile";
    return NextResponse.json({ ok: false, error: friendlyDbError(message) }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const limit = await rateLimit(`account:profile:${user.id}`, 20, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid profile values" }, { status: 400 });
  }

  const displayName = parsed.data.displayName?.trim() || null;

  try {
    const supabase = createSupabaseServiceClient();
    const { data, error } = await supabase
      .from("profiles")
      .upsert({ id: user.id, display_name: displayName }, { onConflict: "id" })
      .select("id, display_name, created_at")
      .single();

    if (error || !data) {
      return NextResponse.json(
        { ok: false, error: friendlyDbError(error?.message ?? "Couldn't save your profile") },
        { status: 500 },
      );
    }

    return NextResponse.json({
      ok: true,
      profile: {
        id: data.id,
        email: user.email ?? null,
        displayName: data.display_name,
        memberSince: data.created_at,
        weightUnit: getWeightUnitPreference(user.user_metadata),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't save your profile";
    return NextResponse.json({ ok: false, error: friendlyDbError(message) }, { status: 500 });
  }
}