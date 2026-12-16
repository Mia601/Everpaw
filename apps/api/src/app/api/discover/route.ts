import { NextResponse } from "next/server";

import { discoverLives } from "@everpaw/shared/lib/life/queries";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";

export const runtime = "nodejs";

/**
 * 发现页：只返回主人公开的生命体，匿名也能浏览。
 * 每张卡片只带公开字段，健康与体重历史不出现在这里。
 */
export async function GET(request: Request) {
  // 保留登录态解析：当前不区分身份，但让后续个性化排序有统一入口
  await getUserFromRequest(request);

  const url = new URL(request.url);
  const query = url.searchParams.get("q");
  const species = url.searchParams.get("species");
  const cursor = url.searchParams.get("cursor");

  try {
    const page = await discoverLives({ query, species, cursor });
    return NextResponse.json({ ok: true, ...page });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't load the data";
    return NextResponse.json({ ok: false, error: friendlyDbError(message) }, { status: 500 });
  }
}