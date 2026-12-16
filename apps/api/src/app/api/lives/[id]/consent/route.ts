import { NextResponse } from "next/server";
import { z } from "zod";

import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { requirePetOwner } from "@everpaw/shared/lib/life/access";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { getTrainingConsent, setTrainingConsent } from "@everpaw/shared/lib/training/consent";
import { TRAINING_POLICY_VERSION } from "@everpaw/shared/lib/training/policy";

export const runtime = "nodejs";

const bodySchema = z.object({
  granted: z.boolean(),
});

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const { id: petId } = await context.params;
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }

  const consent = await getTrainingConsent(petId);
  return NextResponse.json({ ok: true, consent, policyVersion: TRAINING_POLICY_VERSION });
}

export async function POST(request: Request, context: Context) {
  const { id: petId } = await context.params;
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid consent value" }, { status: 400 });
  }

  try {
    const consent = await setTrainingConsent({
      petId,
      ownerId: user.id,
      granted: parsed.data.granted,
    });
    return NextResponse.json({ ok: true, consent, policyVersion: TRAINING_POLICY_VERSION });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't save your consent setting";
    return NextResponse.json({ ok: false, error: friendlyDbError(message) }, { status: 500 });
  }
}
