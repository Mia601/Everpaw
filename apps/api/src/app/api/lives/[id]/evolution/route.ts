import { NextResponse } from "next/server";

import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { getLifeEvolution } from "@everpaw/shared/lib/life/evolution";
import { getWeightUnitPreference } from "@everpaw/shared/lib/utils";

export const runtime = "nodejs";

/** 生命进化：主人读全部，访客只读公开里程碑与最新一条体重 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getUserFromRequest(request);

  try {
    const evolution = await getLifeEvolution(
      id,
      user?.id ?? null,
      getWeightUnitPreference(user?.user_metadata),
    );
    if (!evolution) {
      return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, evolution });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't load the data";
    return NextResponse.json({ ok: false, error: friendlyDbError(message) }, { status: 500 });
  }
}
