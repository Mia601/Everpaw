import { NextResponse } from "next/server";

import { requirePetOwner } from "@everpaw/shared/lib/life/access";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { getPendingUpdate } from "@everpaw/shared/lib/life/studio";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";

export const runtime = "nodejs";

/**
 * 刷新后恢复待确认的更新。
 * 未登录、非主人一律 404，和其余主人专属接口保持一致。
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id: petId } = await context.params;
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }

  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }

  try {
    const pending = await getPendingUpdate(petId);
    return NextResponse.json({ ok: true, pending });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't load the pending update";
    return NextResponse.json({ ok: false, error: friendlyDbError(message) }, { status: 500 });
  }
}