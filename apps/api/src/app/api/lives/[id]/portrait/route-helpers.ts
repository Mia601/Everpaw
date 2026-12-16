import { NextResponse } from "next/server";

import { requirePetOwner } from "@everpaw/shared/lib/life/access";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { checkPortraitAvailability } from "@everpaw/shared/lib/visual/service";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";

export const PORTRAIT_UNAVAILABLE_BODY = {
  ok: false,
  code: "VISUAL_UNAVAILABLE",
  error: "Portrait generation isn't available yet. Check back soon.",
};

/** 门卫：未登录 401、非主人 404、功能不可用 503。返回 null 表示可以继续。 */
export async function guardPortraitRequest(
  request: Request,
  petId: string,
): Promise<NextResponse | null> {
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }
  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }
  const availability = await checkPortraitAvailability();
  if (!availability.available) {
    return NextResponse.json(PORTRAIT_UNAVAILABLE_BODY, { status: 503 });
  }
  return null;
}

export function dbErrorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "Couldn't complete the request";
  return NextResponse.json(
    { ok: false, code: "DB_ERROR", error: friendlyDbError(message) },
    { status: 500 },
  );
}
