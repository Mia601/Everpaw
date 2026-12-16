import { NextResponse } from "next/server";
import { z } from "zod";

import {
  createGeneration,
  GenerationNotFoundError,
  listGenerations,
  QuotaExceededError,
} from "@everpaw/shared/lib/visual/generations";
import { VisualRequestError, VisualUnavailableError } from "@everpaw/shared/lib/visual/adapter";
import { rateLimit, rateLimitResponse } from "@everpaw/shared/lib/rate-limit";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";

import { dbErrorResponse, guardPortraitRequest } from "./route-helpers";

export const runtime = "nodejs";
export const maxDuration = 60;

const createSchema = z.object({
  sourceMediaId: z.string().uuid(),
  idempotencyKey: z.string().uuid().optional(),
});

function errorResponse(error: unknown) {
  if (error instanceof VisualUnavailableError) {
    return NextResponse.json(
      { ok: false, code: "VISUAL_UNAVAILABLE", error: error.message },
      { status: 503 },
    );
  }
  if (error instanceof QuotaExceededError) {
    return NextResponse.json(
      {
        ok: false,
        code: "RATE_LIMITED",
        error: error.message,
        nextAvailableAt: error.nextAvailableAt,
      },
      { status: 429 },
    );
  }
  if (error instanceof GenerationNotFoundError) {
    return NextResponse.json(
      { ok: false, code: "NOT_FOUND", error: error.message },
      { status: 404 },
    );
  }
  if (error instanceof VisualRequestError) {
    return NextResponse.json(
      { ok: false, code: "VISUAL_PROVIDER_ERROR", error: error.message },
      { status: 502 },
    );
  }
  return dbErrorResponse(error);
}

/** GET：列出该生命的生成肖像（受门卫保护，不可用时返回明确 code） */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id: petId } = await context.params;
  const guard = await guardPortraitRequest(request, petId);
  if (guard) return guard;

  try {
    const generations = await listGenerations(petId);
    return NextResponse.json({ ok: true, generations });
  } catch (error) {
    return errorResponse(error);
  }
}

/** POST：创建生成任务（幂等 + 服务端配额 + 供应商提交） */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id: petId } = await context.params;
  const guard = await guardPortraitRequest(request, petId);
  if (guard) return guard;

  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const limit = await rateLimit(`portrait-create:${user.id}`, 10, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const body = await request.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, code: "INVALID_REQUEST", error: "Invalid request" }, { status: 400 });
  }

  try {
    const generation = await createGeneration({
      petId,
      ownerId: user.id,
      sourceMediaId: parsed.data.sourceMediaId,
      idempotencyKey: parsed.data.idempotencyKey ?? null,
    });
    return NextResponse.json({ ok: true, generation }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
