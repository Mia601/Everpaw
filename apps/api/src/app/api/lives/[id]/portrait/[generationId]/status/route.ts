import { NextResponse } from "next/server";

import { GenerationNotFoundError, pollGeneration } from "@everpaw/shared/lib/visual/generations";
import { VisualRequestError, VisualUnavailableError } from "@everpaw/shared/lib/visual/adapter";
import { dbErrorResponse, guardPortraitRequest } from "../../route-helpers";

export const runtime = "nodejs";
export const maxDuration = 60;

/** GET：轮询并推进任务状态；成功时服务端完成临时 URL → 私有 Storage 转存 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; generationId: string }> },
) {
  const { id: petId, generationId } = await context.params;
  const guard = await guardPortraitRequest(request, petId);
  if (guard) return guard;

  try {
    const generation = await pollGeneration(petId, generationId);
    return NextResponse.json({ ok: true, generation });
  } catch (error) {
    if (error instanceof VisualUnavailableError) {
      return NextResponse.json({ ok: false, code: "VISUAL_UNAVAILABLE", error: error.message }, { status: 503 });
    }
    if (error instanceof GenerationNotFoundError) {
      return NextResponse.json({ ok: false, code: "NOT_FOUND", error: error.message }, { status: 404 });
    }
    if (error instanceof VisualRequestError) {
      return NextResponse.json({ ok: false, code: "VISUAL_PROVIDER_ERROR", error: error.message }, { status: 502 });
    }
    return dbErrorResponse(error);
  }
}
