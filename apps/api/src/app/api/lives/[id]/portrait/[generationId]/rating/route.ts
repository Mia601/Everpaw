import { NextResponse } from "next/server";
import { z } from "zod";

import { GenerationNotFoundError, rateGeneration } from "@everpaw/shared/lib/visual/generations";
import { VisualUnavailableError } from "@everpaw/shared/lib/visual/adapter";
import { dbErrorResponse, guardPortraitRequest } from "../../route-helpers";

export const runtime = "nodejs";

const ratingSchema = z.object({ rating: z.number().int().min(1).max(5) });

/** POST：主人给生成肖像评分 1–5 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; generationId: string }> },
) {
  const { id: petId, generationId } = await context.params;
  const guard = await guardPortraitRequest(request, petId);
  if (guard) return guard;

  const body = await request.json().catch(() => null);
  const parsed = ratingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, code: "INVALID_REQUEST", error: "Rating must be 1–5" }, { status: 400 });
  }

  try {
    const generation = await rateGeneration(petId, generationId, parsed.data.rating);
    return NextResponse.json({ ok: true, generation });
  } catch (error) {
    if (error instanceof VisualUnavailableError) {
      return NextResponse.json({ ok: false, code: "VISUAL_UNAVAILABLE", error: error.message }, { status: 503 });
    }
    if (error instanceof GenerationNotFoundError) {
      return NextResponse.json({ ok: false, code: "NOT_FOUND", error: error.message }, { status: 404 });
    }
    return dbErrorResponse(error);
  }
}
