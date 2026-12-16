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
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const limit = await rateLimit(`memory-query:${user.id}`, 12, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const body = await request.json().catch(() => null);
  const parsed = memoryQuerySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "The question can't be empty" }, { status: 400 });
  }

  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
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
        ? "The AI service isn't configured, so this question can't be answered yet."
        : error instanceof Error
          ? error.message
          : "Couldn't answer that question right now";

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