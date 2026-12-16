import { NextResponse } from "next/server";

import type { ModelCallError, ModelCallMeta } from "@everpaw/shared/lib/ai/gateway";
import { hashRequest, recordAiCall } from "@everpaw/shared/lib/ai/logs";
import { AIRequestError, AIUnavailableError } from "@everpaw/shared/lib/ai/provider";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { requirePetOwner } from "@everpaw/shared/lib/life/access";
import { answerMemoryQuery } from "@everpaw/shared/lib/life/updates";
import { memoryQuerySchema } from "@everpaw/shared/lib/life/validation";
import { rateLimit, rateLimitResponse } from "@everpaw/shared/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 60;

/** 记忆查询：只读取主人自己的结构化记录，答案必须带可核对的证据 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: petId } = await context.params;
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "请先登录" }, { status: 401 });
  }

  const limit = rateLimit(`memory-query:${user.id}`, 12, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const body = await request.json().catch(() => null);
  const parsed = memoryQuerySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "问题不能为空" }, { status: 400 });
  }

  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "没有找到这个数字生命" }, { status: 404 });
  }

  try {
    const { answer, meta } = await answerMemoryQuery({
      petId,
      question: parsed.data.question,
    });

    if (meta) {
      await recordAiCall({
        meta,
        status: "success",
        userId: user.id,
        petId,
        requestHash: hashRequest(parsed.data.question),
      });
    }

    return NextResponse.json({ ok: true, answer });
  } catch (error) {
    const message =
      error instanceof AIUnavailableError
        ? "AI 服务还没有配置，暂时无法回答这个问题。"
        : error instanceof Error
          ? error.message
          : "暂时无法回答这个问题";

    const callMeta = (error as ModelCallError).callMeta as ModelCallMeta | undefined;
    if (callMeta) {
      await recordAiCall({
        meta: callMeta,
        status: "error",
        userId: user.id,
        petId,
        errorCode: error instanceof AIRequestError ? String(error.status) : "unknown",
        requestHash: hashRequest(parsed.data.question),
      });
    }

    const status = error instanceof AIRequestError ? error.status : 502;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}