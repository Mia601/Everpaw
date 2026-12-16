import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import { isVisualConfigured } from "@everpaw/shared/lib/visual/env";

export const runtime = "nodejs";

/**
 * 供应商回调验签骨架。
 * 当前供应商（wan2.6-i2v-flash）为「提交 + 轮询」模式，不推送 webhook，
 * 且真实回调密钥 / 事件格式未接入，因此路由默认关闭，一律 404。
 * 未来接入时：解开下面的验签分支，并让回调只做「校验 external_job_id 归属 + 幂等更新」，
 * 不得绕过服务端配额，也不得把供应商 URL 直接写库。
 */
function signatureValid(raw: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  // 未配置真实 Key = 供应商未接入 = 路由不开放。
  if (!isVisualConfigured()) {
    return NextResponse.json({ ok: false, code: "NOT_FOUND" }, { status: 404 });
  }
  const secret = process.env.VISUAL_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return NextResponse.json({ ok: false, code: "NOT_FOUND" }, { status: 404 });
  }

  const raw = await request.text();
  const signature = request.headers.get("x-visual-signature");
  if (!signatureValid(raw, signature, secret)) {
    return NextResponse.json({ ok: false, code: "INVALID_SIGNATURE" }, { status: 401 });
  }

  // 接入占位：验签通过也暂不处理，等待真实回调事件格式确认后再实现幂等更新。
  // 绝不在此处返回任何伪造的成功结果。
  return NextResponse.json({ ok: false, code: "NOT_FOUND" }, { status: 404 });
}
