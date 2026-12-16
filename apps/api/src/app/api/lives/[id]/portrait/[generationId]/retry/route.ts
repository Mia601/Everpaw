import { NextResponse } from "next/server";

import {
  GenerationNotFoundError,
  QuotaExceededError,
  retryGeneration,
} from "@everpaw/shared/lib/visual/generations";
import { VisualUnavailableError } from "@everpaw/shared/lib/visual/adapter";
import { dbErrorResponse, guardPortraitRequest } from "../../route-helpers";

export const runtime = "nodejs";
export const maxDuration = 60;

/** POST：失败任务手动重试（受限次数 + 计入配额） */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; generationId: string }> },
) {
  const { id: petId, generationId } = await context.params;
  const guard = await guardPortraitRequest(request, petId);
  if (guard) return guard;

  try {
    const generation = await retryGeneration(petId, generationId);
    return NextResponse.json({ ok: true, generation });
  } catch (error) {
    if (error instanceof VisualUnavailableError) {
      return NextResponse.json({ ok: false, code: "VISUAL_UNAVAILABLE", error: error.message }, { status: 503 });
    }
    if (error instanceof GenerationNotFoundError) {
      return NextResponse.json({ ok: false, code: "NOT_FOUND", error: error.message }, { status: 404 });
    }
    if (error instanceof QuotaExceededError) {
      return NextResponse.json(
        { ok: false, code: "RATE_LIMITED", error: error.message, nextAvailableAt: error.nextAvailableAt },
        { status: 429 },
      );
    }
    if (error instanceof Error && (error as Error & { code?: string }).code === "RETRY_LIMIT") {
      return NextResponse.json({ ok: false, code: "RETRY_LIMIT", error: error.message }, { status: 400 });
    }
    return dbErrorResponse(error);
  }
}
