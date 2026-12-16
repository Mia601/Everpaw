import { NextResponse } from "next/server";

import { createSupabaseServiceClient } from "@everpaw/shared/lib/supabase/admin";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { requirePetOwner } from "@everpaw/shared/lib/life/access";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { applyLifeUpdate } from "@everpaw/shared/lib/life/updates";
import { studioConfirmSchema } from "@everpaw/shared/lib/life/validation";
import { rateLimit, rateLimitResponse } from "@everpaw/shared/lib/rate-limit";
import type { LifeUpdateItem } from "@everpaw/shared/types/life";

export const runtime = "nodejs";
export const maxDuration = 30;

/** 主人确认后写入：所有条目在一个数据库事务里完成 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: petId } = await context.params;
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "请先登录" }, { status: 401 });
  }

  const limit = rateLimit(`studio-confirm:${user.id}`, 20, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const body = await request.json().catch(() => null);
  const parsed = studioConfirmSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "请求参数不正确" },
      { status: 400 },
    );
  }

  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "没有找到这个数字生命" }, { status: 404 });
  }

  const supabase = createSupabaseServiceClient();
  const { data: inputRow, error: inputError } = await supabase
    .from("life_inputs")
    .select("id, applied_at")
    .eq("id", parsed.data.inputId)
    .eq("pet_id", petId)
    .maybeSingle();

  if (inputError) {
    return NextResponse.json({ ok: false, error: friendlyDbError(inputError.message) }, { status: 500 });
  }
  if (!inputRow) {
    return NextResponse.json({ ok: false, error: "没有找到这次记录" }, { status: 404 });
  }

  // 幂等：已经确认过的输入不重复写入
  if (inputRow.applied_at) {
    return NextResponse.json({ ok: true, alreadyApplied: true });
  }

  const result = await applyLifeUpdate({
    petId,
    inputId: inputRow.id,
    items: parsed.data.items as unknown as LifeUpdateItem[],
  });

  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  }

  return NextResponse.json({
    ok: true,
    version: result.version,
    eventCount: result.eventCount,
    conditionCount: result.conditionCount,
    resolvedCount: result.resolvedCount,
    state: result.state,
  });
}