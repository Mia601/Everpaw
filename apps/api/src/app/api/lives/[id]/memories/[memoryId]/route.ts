import { NextResponse } from "next/server";

export const runtime = "nodejs";

/**
 * 单条记忆 API 已统一为 /api/lives/:id/timeline/:memoryId。
 * 旧路径保留 308 永久重定向，PATCH/DELETE 的 method 与 body 会被客户端原样重放。
 */
function legacyRedirect(request: Request, id: string, memoryId: string) {
  const url = new URL(request.url);
  return NextResponse.redirect(
    new URL(`/api/lives/${id}/timeline/${memoryId}${url.search}`, url.origin),
    308,
  );
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; memoryId: string }> },
) {
  const { id, memoryId } = await context.params;
  return legacyRedirect(request, id, memoryId);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; memoryId: string }> },
) {
  const { id, memoryId } = await context.params;
  return legacyRedirect(request, id, memoryId);
}
