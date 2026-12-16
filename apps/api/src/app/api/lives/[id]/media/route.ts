import { NextResponse } from "next/server";
import { z } from "zod";

import { analyzePetPhoto } from "@everpaw/shared/lib/ai/analyze";
import type { ModelCallError } from "@everpaw/shared/lib/ai/gateway";
import { hashRequest, recordAiCall } from "@everpaw/shared/lib/ai/logs";
import { AIRequestError } from "@everpaw/shared/lib/ai/provider";
import { createSupabaseServiceClient } from "@everpaw/shared/lib/supabase/admin";
import { getMediaBucket } from "@everpaw/shared/lib/supabase/env";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { requirePetOwner } from "@everpaw/shared/lib/life/access";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { rateLimit, rateLimitResponse } from "@everpaw/shared/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 60;

const IMAGE_MAX_SIZE = 8 * 1024 * 1024;
const VIDEO_MAX_SIZE = 50 * 1024 * 1024;

const ALLOWED: Record<string, { ext: string; kind: "image" | "video" }> = {
  "image/jpeg": { ext: "jpg", kind: "image" },
  "image/png": { ext: "png", kind: "image" },
  "image/webp": { ext: "webp", kind: "image" },
  "video/mp4": { ext: "mp4", kind: "video" },
  "video/quicktime": { ext: "mov", kind: "video" },
  "video/webm": { ext: "webm", kind: "video" },
};

/** 只信文件头，不信客户端声明的 Content-Type */
function sniffMime(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  // ISO BMFF：ftyp 盒位于偏移 4，brand 决定是 MP4 还是 MOV
  if (buffer.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = buffer.subarray(8, 12).toString("ascii");
    return brand === "qt  " ? "video/quicktime" : "video/mp4";
  }
  // WebM / Matroska EBML 头
  if (buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return "video/webm";
  return null;
}

/** 单张媒体的公开/私密切换：主页整体公开时，主人仍可逐张收回 */
const mediaVisibilitySchema = z.object({
  mediaId: z.string().uuid(),
  visibility: z.enum(["private", "public"]),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: petId } = await context.params;
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const limit = await rateLimit(`media-visibility:${user.id}`, 60, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const body = await request.json().catch(() => null);
  const parsed = mediaVisibilitySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid media parameters" }, { status: 400 });
  }

  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }

  const supabase = createSupabaseServiceClient();
  const { data, error } = await supabase
    .from("pet_media")
    .update({ visibility: parsed.data.visibility })
    .eq("id", parsed.data.mediaId)
    .eq("pet_id", petId)
    .select("id, visibility")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ ok: false, error: friendlyDbError(error.message) }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ ok: false, error: "Photo not found" }, { status: 404 });
  }

  // 封面被收回时同步清空，避免公开页指向一张访客看不到的图片
  if (parsed.data.visibility === "private" && pet.cover_media_id === data.id) {
    await supabase.from("pets").update({ cover_media_id: null }).eq("id", petId);
  }

  return NextResponse.json({ ok: true, media: data });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: petId } = await context.params;
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const limit = await rateLimit(`media:${user.id}`, 20, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const pet = await requirePetOwner(petId, user.id);
  if (!pet) {
    return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, error: "No photo received" }, { status: 400 });
  }
  if (file.size > VIDEO_MAX_SIZE) {
    return NextResponse.json({ ok: false, error: "Files must be under 50MB" }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const mime = sniffMime(buffer);
  const allowed = mime ? ALLOWED[mime] : undefined;
  if (!mime || !allowed) {
    return NextResponse.json(
      { ok: false, error: "Supported formats: JPG, PNG, WebP photos and MP4, MOV, WebM videos" },
      { status: 400 },
    );
  }
  if (allowed.kind === "image" && file.size > IMAGE_MAX_SIZE) {
    return NextResponse.json({ ok: false, error: "Photos must be under 8MB" }, { status: 400 });
  }

  const supabase = createSupabaseServiceClient();
  const bucket = getMediaBucket();

  const { count } = await supabase
    .from("pet_media")
    .select("id", { count: "exact", head: true })
    .eq("pet_id", petId);
  if ((count ?? 0) >= 12) {
    return NextResponse.json({ ok: false, error: "You've reached the limit of 12 media items" }, { status: 400 });
  }

  const filePath = `pets/${petId}/${crypto.randomUUID()}.${allowed.ext}`;
  const { error: uploadError } = await supabase.storage
    .from(bucket)
    .upload(filePath, buffer, { contentType: mime, upsert: false });

  if (uploadError) {
    return NextResponse.json(
      { ok: false, error: `Upload failed: ${uploadError.message}` },
      { status: 500 },
    );
  }

  const { data: media, error: insertError } = await supabase
    .from("pet_media")
    .insert({
      pet_id: petId,
      owner_id: user.id,
      file_path: filePath,
      media_type: allowed.kind,
      mime_type: mime,
      size_bytes: buffer.length,
      visibility: "private",
      alt_text: allowed.kind === "video" ? "Pet video" : null,
    })
    .select("id, file_path")
    .single();

  if (insertError || !media) {
    await supabase.storage.from(bucket).remove([filePath]);
    return NextResponse.json(
      { ok: false, error: friendlyDbError(insertError?.message ?? "Couldn't save the file") },
      { status: 500 },
    );
  }

  // 视频只做基础存档与播放，不做视觉分析。
  if (allowed.kind === "video") {
    return NextResponse.json({
      ok: true,
      media: { id: media.id, path: media.file_path, kind: "video" },
      analysis: null,
    });
  }

  // 视觉理解失败不影响照片保存；主人可以稍后重新识别。
  try {
    const { analysis, meta } = await analyzePetPhoto({ buffer, mimeType: mime });
    await supabase
      .from("pet_media")
      .update({ ai_analysis: { ...analysis, model: meta.model }, alt_text: analysis.summary })
      .eq("id", media.id);

    await recordAiCall({
      meta,
      status: "success",
      userId: user.id,
      petId,
      requestHash: hashRequest(filePath),
    });

    return NextResponse.json({
      ok: true,
      media: { id: media.id, path: media.file_path, kind: "image" },
      analysis,
      call: {
        provider: meta.provider,
        model: meta.model,
        modelVersion: meta.modelVersion,
        latencyMs: meta.latencyMs,
        costUsd: meta.costUsd,
        attempts: meta.attempts,
      },
    });
  } catch (error) {
    const callMeta = (error as ModelCallError).callMeta;
    if (callMeta) {
      await recordAiCall({
        meta: callMeta,
        status: "error",
        userId: user.id,
        petId,
        errorCode: error instanceof AIRequestError ? String(error.status) : "unknown",
        requestHash: hashRequest(filePath),
      });
    }

    const message = error instanceof Error ? error.message : "Vision recognition is temporarily unavailable";
    return NextResponse.json({
      ok: true,
      media: { id: media.id, path: media.file_path, kind: "image" },
      analysis: null,
      warning: `Photo saved, but the AI couldn't read it clearly yet: ${message}`,
    });
  }
}
