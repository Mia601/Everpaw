import { NextResponse } from "next/server";

import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { getLifeTimeline } from "@everpaw/shared/lib/life/updates";
import { getWeightUnitPreference } from "@everpaw/shared/lib/utils";

export const runtime = "nodejs";

/** 生命时间线：主人看全部，访客只看到主人公开的生活事件与媒体 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getUserFromRequest(request);

  try {
    const timeline = await getLifeTimeline(
      id,
      user?.id ?? null,
      getWeightUnitPreference(user?.user_metadata),
    );
    if (!timeline) {
      return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, timeline });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't load the data";
    return NextResponse.json({ ok: false, error: friendlyDbError(message) }, { status: 500 });
  }
}