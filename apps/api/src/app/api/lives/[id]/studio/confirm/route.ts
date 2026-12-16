import { NextResponse } from "next/server";

import { createSupabaseServiceClient } from "@everpaw/shared/lib/supabase/admin";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { requirePetOwner } from "@everpaw/shared/lib/life/access";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { carryOverSkippedItems, markInputHandled } from "@everpaw/shared/lib/life/studio";
import { applyLifeUpdate } from "@everpaw/shared/lib/life/updates";
import { studioConfirmSchema } from "@everpaw/shared/lib/life/validation";
import { rateLimit, rateLimitResponse } from "@everpaw/shared/lib/rate-limit";
import type { LifeUpdateItem } from "@everpaw/shared/types/life";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * 主人确认后写入：所有条目在一个数据库事务里完成。
 * 逐条决定：接受 → 写入；拒绝 → 丢弃；稍后再说 → 复制成下一次待确认。
 *
 * 并发保护：同一输入的重复/并发确认，先通过 applied_at 的条件更新做原子抢占，
 * 只有一个请求能进入写入流程，落败方按幂等语义返回 alreadyApplied。
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id: petId } = await context.params;
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const limit = await rateLimit(`studio-confirm:${user.id}`, 20, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const body = await request.json().catch(() => null);
  const parsed = studioConfirmSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request parameters" },
      { status: 400 },
    );
  }

  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }

  const { inputId, items, skippedItemIds, rejectedItemIds } = parsed.data;

  const supabase = createSupabaseServiceClient();
  const { data: inputRow, error: inputError } = await supabase
    .from("life_inputs")
    .select("id, applied_at, raw_text, ai_output, model")
    .eq("id", inputId)
    .eq("pet_id", petId)
    .maybeSingle();

  if (inputError) {
    return NextResponse.json({ ok: false, error: friendlyDbError(inputError.message) }, { status: 500 });
  }
  if (!inputRow) {
    return NextResponse.json({ ok: false, error: "That entry wasn't found" }, { status: 404 });
  }
  const inputRowId = inputRow.id;

  // 幂等：已经确认过的输入不重复写入
  if (inputRow.applied_at) {
    return NextResponse.json({ ok: true, alreadyApplied: true });
  }

  const aiOutput = (inputRow.ai_output ?? {}) as {
    summary?: string | null;
    items?: LifeUpdateItem[];
    questions?: string[];
    safety_flags?: string[];
  };
  const storedItems = Array.isArray(aiOutput.items) ? aiOutput.items : [];
  const skippedItems = storedItems.filter((item) => skippedItemIds.includes(item.id));

  if (items.length === 0 && skippedItems.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Choose at least one detail to save, or keep them for later." },
      { status: 400 },
    );
  }

  const accepted = items as unknown as LifeUpdateItem[];

  // 并发确认防护：用 applied_at 做原子 CAS 抢占。
  // 底层是单条 UPDATE ... WHERE id=? AND pet_id=? AND applied_at IS NULL RETURNING id；
  // 并发请求会在行锁上串行化，只有一个请求能拿到行，其余返回空数组。
  const claimAt = new Date().toISOString();
  const { data: claimedRows, error: claimError } = await supabase
    .from("life_inputs")
    .update({ applied_at: claimAt })
    .eq("id", inputRow.id)
    .eq("pet_id", petId)
    .is("applied_at", null)
    .select("id");

  if (claimError) {
    return NextResponse.json({ ok: false, error: friendlyDbError(claimError.message) }, { status: 500 });
  }
  if (!claimedRows || claimedRows.length === 0) {
    return NextResponse.json({ ok: true, alreadyApplied: true });
  }

  // 失败时释放抢占：只清除本请求写入的那个时间戳，
  // 若 apply_life_update 已经成功把 applied_at 改成 now()，这里的条件匹配不上，不会误清。
  async function releaseClaim() {
    await supabase
      .from("life_inputs")
      .update({ applied_at: null })
      .eq("id", inputRowId)
      .eq("pet_id", petId)
      .eq("applied_at", claimAt);
  }

  let result: Awaited<ReturnType<typeof applyLifeUpdate>> | null = null;

  try {
    if (accepted.length > 0) {
      result = await applyLifeUpdate({ petId, inputId: inputRow.id, items: accepted });
      if (!result.ok) {
        await releaseClaim();
        return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
      }
    }

    // 稍后再说：原始文字与未处理的条目一起保留，下次刷新还能继续
    const skippedInputId =
      skippedItems.length > 0
        ? await carryOverSkippedItems({
            petId,
            inputId: inputRow.id,
            rawText: inputRow.raw_text,
            model: inputRow.model,
            aiOutput,
            items: skippedItems,
          })
        : null;

    const decisions = storedItems.map((item) => ({
      id: item.id,
      action: accepted.some((entry) => entry.id === item.id)
        ? ("accept" as const)
        : skippedItemIds.includes(item.id)
          ? ("skip" as const)
          : ("reject" as const),
    }));

    if (accepted.length === 0) {
      const marked = await markInputHandled({
        inputId: inputRow.id,
        petId,
        decisions,
        claimedAt: claimAt,
      });
      if (!marked) {
        await releaseClaim();
        return NextResponse.json(
          { ok: false, error: "Couldn't update this entry. Please try again." },
          { status: 500 },
        );
      }
    }

    return NextResponse.json({
      ok: true,
      alreadyApplied: false,
      version: result?.ok ? result.version : null,
      eventCount: result?.ok ? result.eventCount : 0,
      conditionCount: result?.ok ? result.conditionCount : 0,
      resolvedCount: result?.ok ? result.resolvedCount : 0,
      state: result?.ok ? result.state : null,
      written: accepted.length,
      skipped: skippedItems.length,
      rejected: rejectedItemIds.length,
      skippedInputId,
    });
  } catch {
    await releaseClaim();
    return NextResponse.json(
      { ok: false, error: "Couldn't save this update. Please try again." },
      { status: 500 },
    );
  }
}
