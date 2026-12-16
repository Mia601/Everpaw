import { NextResponse } from "next/server";
import { z } from "zod";

import { analyzeCreation } from "@everpaw/shared/lib/ai/analyze";
import type { ModelCallMeta, ModelCallError } from "@everpaw/shared/lib/ai/gateway";
import { hashRequest, recordAiCall } from "@everpaw/shared/lib/ai/logs";
import { AIUnavailableError, AIRequestError } from "@everpaw/shared/lib/ai/provider";
import { createSupabaseServiceClient } from "@everpaw/shared/lib/supabase/admin";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { requirePetOwner } from "@everpaw/shared/lib/life/access";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { lifeDraftSchema } from "@everpaw/shared/lib/life/validation";
import { rateLimit, rateLimitResponse } from "@everpaw/shared/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z.object({
  petId: z.string().uuid(),
  message: z.string().trim().min(1).max(2000),
  draft: lifeDraftSchema,
  photoAnalysis: z.unknown().nullable().optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().max(2000),
      }),
    )
    .max(12)
    .default([]),
});

export async function POST(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const rate = await rateLimit(`analyze:${user.id}`, 12, 60_000);
  if (!rate.allowed) return rateLimitResponse(rate.retryAfterMs ?? 60_000);

  const body = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request parameters" },
      { status: 400 },
    );
  }

  const { petId, message, draft, photoAnalysis, history } = parsed.data;
  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }

  const supabase = createSupabaseServiceClient();

  // 先落库原始输入：模型失败也不会丢失主人写下的内容。
  const { data: inputRow, error: inputError } = await supabase
    .from("life_inputs")
    .insert({
      pet_id: petId,
      raw_text: message,
      status: "processing",
      input_time: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (inputError || !inputRow) {
    return NextResponse.json(
      { ok: false, error: friendlyDbError(inputError?.message ?? "Couldn't save your input") },
      { status: 500 },
    );
  }

  try {
    const { analysis, meta } = await analyzeCreation({ draft, message, photoAnalysis, history });

    await supabase
      .from("life_inputs")
      .update({
        status: "processed",
        ai_output: analysis,
        model: meta.model,
        processed_at: new Date().toISOString(),
      })
      .eq("id", inputRow.id);

    await recordAiCall({
      meta,
      status: "success",
      userId: user.id,
      petId,
      inputId: inputRow.id,
      requestHash: hashRequest(message),
    });

    return NextResponse.json({
      ok: true,
      inputId: inputRow.id,
      model: meta.model,
      call: {
        provider: meta.provider,
        model: meta.model,
        modelVersion: meta.modelVersion,
        promptVersion: meta.promptVersion,
        latencyMs: meta.latencyMs,
        inputTokens: meta.inputTokens,
        outputTokens: meta.outputTokens,
        costUsd: meta.costUsd,
        attempts: meta.attempts,
      },
      reply: analysis.reply,
      draft: {
        identity: analysis.identity,
        weight: analysis.weight,
        appearance: analysis.appearance,
        personality: analysis.personality,
        preferences: analysis.preferences,
        unknowns: analysis.unknowns,
        summary: analysis.summary,
      },
      suggestions: analysis.suggestions,
      safety_flags: analysis.safety_flags,
    });
  } catch (error) {
    const messageText =
      error instanceof AIUnavailableError
        ? "The AI service isn't configured, so this description can't be understood yet. Your text is saved — try again once it's set up."
        : error instanceof Error
          ? error.message
          : "The AI couldn't understand this yet";

    const callMeta = (error as ModelCallError).callMeta as ModelCallMeta | undefined;
    if (callMeta) {
      await recordAiCall({
        meta: callMeta,
        status: "error",
        userId: user.id,
        petId,
        inputId: inputRow.id,
        errorCode: error instanceof AIRequestError ? String(error.status) : "unknown",
        requestHash: hashRequest(message),
      });
    }

    await supabase
      .from("life_inputs")
      .update({ status: "failed", error: messageText })
      .eq("id", inputRow.id);

    const status = error instanceof AIRequestError ? error.status : 502;
    return NextResponse.json(
      { ok: false, error: messageText, inputId: inputRow.id, retryable: true },
      { status },
    );
  }
}
