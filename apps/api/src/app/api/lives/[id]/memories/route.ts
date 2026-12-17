import { NextResponse } from "next/server";

export const runtime = "nodejs";

/**
 * 时间线 API 已统一为 /api/lives/:id/timeline。
 * 旧路径保留 308 永久重定向（保留 query 与 Authorization，method/body 不变）。
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const url = new URL(request.url);
  return NextResponse.redirect(
    new URL(`/api/lives/${id}/timeline${url.search}`, url.origin),
    308,
  );
}
