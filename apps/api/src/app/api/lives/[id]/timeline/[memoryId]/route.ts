import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePetOwner } from "@everpaw/shared/lib/life/access";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { deleteLifeMemory, updateLifeMemory } from "@everpaw/shared/lib/life/memories";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { rateLimit, rateLimitResponse } from "@everpaw/shared/lib/rate-limit";

export const runtime = "nodejs";

const memoryPatchSchema = z
  .object({
    description: z.string().trim().min(1).max(600).optional(),
    visibility: z.enum(["private", "public"]).optional(),
    is_featured: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update" });

/** 单条记忆：编辑文字、单独公开、标记为重要生命事件 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; memoryId: string }> },
) {
  const { id: petId, memoryId } = await context.params;
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const limit = await rateLimit(`memory:${user.id}`, 40, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const body = await request.json().catch(() => null);
  const parsed = memoryPatchSchema.safeParse(body);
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

  const result = await updateLifeMemory({
    petId,
    memoryId,
    description: parsed.data.description,
    visibility: parsed.data.visibility,
    isFeatured: parsed.data.is_featured,
  });

  if (!result.ok) {
    const status = result.error === "That memory wasn't found." ? 404 : 400;
    return NextResponse.json(
      { ok: false, error: status === 404 ? result.error : friendlyDbError(result.error) },
      { status },
    );
  }

  return NextResponse.json({ ok: true });
}

/** 删除一条记忆：不影响其他记录与版本历史 */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; memoryId: string }> },
) {
  const { id: petId, memoryId } = await context.params;
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const limit = await rateLimit(`memory:${user.id}`, 40, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }

  const result = await deleteLifeMemory({ petId, memoryId });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: friendlyDbError(result.error) }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}