import { NextResponse } from "next/server";

import {
  deleteGeneration,
  GenerationNotFoundError,
  getGeneration,
} from "@everpaw/shared/lib/visual/generations";
import { VisualUnavailableError } from "@everpaw/shared/lib/visual/adapter";

import { dbErrorResponse, guardPortraitRequest } from "../route-helpers";

export const runtime = "nodejs";

function errorResponse(error: unknown) {
  if (error instanceof VisualUnavailableError) {
    return NextResponse.json({ ok: false, code: "VISUAL_UNAVAILABLE", error: error.message }, { status: 503 });
  }
  if (error instanceof GenerationNotFoundError) {
    return NextResponse.json({ ok: false, code: "NOT_FOUND", error: error.message }, { status: 404 });
  }
  return dbErrorResponse(error);
}

/** GET：单条状态详情 */
export async function GET(request: Request, context: { params: Promise<{ id: string; generationId: string }> }) {
  const { id: petId, generationId } = await context.params;
  const guard = await guardPortraitRequest(request, petId);
  if (guard) return guard;
  try {
    const generation = await getGeneration(petId, generationId);
    return NextResponse.json({ ok: true, generation });
  } catch (error) {
    return errorResponse(error);
  }
}

/** DELETE：软删记录 + 私有对象清理 */
export async function DELETE(request: Request, context: { params: Promise<{ id: string; generationId: string }> }) {
  const { id: petId, generationId } = await context.params;
  const guard = await guardPortraitRequest(request, petId);
  if (guard) return guard;
  try {
    await deleteGeneration(petId, generationId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
