import { NextResponse } from "next/server";

import type { ModelCallError, ModelCallMeta } from "@everpaw/shared/lib/ai/gateway";
import { hashRequest, recordAiCall } from "@everpaw/shared/lib/ai/logs";
import { AIRequestError, AIUnavailableError } from "@everpaw/shared/lib/ai/provider";
import { createSupabaseServiceClient } from "@everpaw/shared/lib/supabase/admin";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { requirePetOwner } from "@everpaw/shared/lib/life/access";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import {
  analyzeUpdateInput,
  answerMemoryQuery,
  getUpdateContext,
  prepareUpdateItems,
} from "@everpaw/shared/lib/life/updates";
import { studioAnalyzeSchema } from "@everpaw/shared/lib/life/validation";
import { rateLimit, rateLimitResponse } from "@everpaw/shared/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Life Studio 的一次输入：
 * 先落库原文，再由模型判断是「更新记录」「提问」还是「闲聊」。
 * 更新不会直接写业务表，只返回可编辑的确认预览。
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: petId } = await context.params;
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const limit = await rateLimit(`studio:${user.id}`, 20, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const body = await request.json().catch(() => null);
  const parsed = studioAnalyzeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request parameters" },
      { status: 400 },
    );
  }

  const { message, history, photoNotes, attachmentIds } = parsed.data;

  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }
  if (pet.status !== "active") {
    return NextResponse.json(
      { ok: false, error: "Finish creating this life before recording everyday moments." },
      { status: 400 },
    );
  }

  const supabase = createSupabaseServiceClient();

  // 输入先落库：模型失败也不会丢掉主人写下的内容，之后可以重试。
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
    const updateContext = await getUpdateContext(petId);
    const { analysis, meta } = await analyzeUpdateInput({
      context: updateContext,
      message,
      // 照片本身已由 media 接口保存并理解，这里只把摘要作为上下文
      photoNotes:
        photoNotes.length > 0
          ? photoNotes
          : attachmentIds.length > 0
            ? ["The owner uploaded a new photo"]
            : [],
      history,
    });

    await recordAiCall({
      meta,
      status: "success",
      userId: user.id,
      petId,
      inputId: inputRow.id,
      requestHash: hashRequest(message),
    });

    if (analysis.intent === "query") {
      const question = analysis.query ?? message;
      const memory = await answerMemoryQuery({ petId, question });

      if (memory.meta) {
        await recordAiCall({
          meta: memory.meta,
          status: "success",
          userId: user.id,
          petId,
          inputId: inputRow.id,
          requestHash: hashRequest(question),
        });
      }

      await supabase
        .from("life_inputs")
        .update({
          status: "processed",
          ai_output: { analysis, answer: memory.answer },
          model: meta.model,
          processed_at: new Date().toISOString(),
        })
        .eq("id", inputRow.id);

      return NextResponse.json({
        ok: true,
        inputId: inputRow.id,
        intent: "query",
        reply: analysis.reply,
        answer: memory.answer,
        suggestions: analysis.suggestions,
        safety_flags: analysis.safety_flags,
      });
    }

    const prepared = prepareUpdateItems(analysis.items, updateContext.openConditions);
    const questions = [...analysis.questions, ...prepared.questions];

    await supabase
      .from("life_inputs")
      .update({
        status: "processed",
        ai_output: { ...analysis, items: prepared.items, questions },
        model: meta.model,
        processed_at: new Date().toISOString(),
      })
      .eq("id", inputRow.id);

    return NextResponse.json({
      ok: true,
      inputId: inputRow.id,
      intent: prepared.items.length > 0 ? "update" : "chat",
      reply: analysis.reply,
      summary: analysis.summary,
      items: prepared.items,
      questions,
      suggestions: analysis.suggestions,
      safety_flags: analysis.safety_flags,
      model: meta.model,
    });
  } catch (error) {
    const messageText =
      error instanceof AIUnavailableError
        ? "The AI service isn't configured, so this can't be understood yet. Your text is saved — try again once it's set up."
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