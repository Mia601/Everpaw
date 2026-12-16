import { NextResponse } from "next/server";

import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { getLifeTimeline } from "@everpaw/shared/lib/life/updates";
import { getLifeTimelinePage, type TimelineFilters } from "@everpaw/shared/lib/life/timeline";
import { getWeightUnitPreference } from "@everpaw/shared/lib/utils";

export const runtime = "nodejs";

function param(searchParams: URLSearchParams, key: string) {
  const value = searchParams.get(key);
  return value && value.trim() ? value.trim() : null;
}

/** 生命时间线：主人看全部，访客只看到主人公开的生活事件与媒体 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getUserFromRequest(request);
  const unit = getWeightUnitPreference(user?.user_metadata);

  try {
    const url = new URL(request.url);

    // Studio 等内部调用不带任何筛选参数：保留旧行为，返回完整时间线（含 snapshots）
    const hasFilters = ["kind", "from", "to", "query", "cursor", "limit"].some((key) =>
      Boolean(param(url.searchParams, key)),
    );

    if (!hasFilters) {
      const timeline = await getLifeTimeline(id, user?.id ?? null, unit);
      if (!timeline) {
        return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
      }
      return NextResponse.json({ ok: true, timeline, nextCursor: null, filtered: false });
    }

    const filters: TimelineFilters = {
      kind: param(url.searchParams, "kind") as TimelineFilters["kind"],
      from: param(url.searchParams, "from"),
      to: param(url.searchParams, "to"),
      query: param(url.searchParams, "query"),
      cursor: param(url.searchParams, "cursor"),
      limit: Number(param(url.searchParams, "limit") ?? 0) || undefined,
    };
    const page = await getLifeTimelinePage(id, user?.id ?? null, unit, filters);
    if (!page) {
      return NextResponse.json({ ok: false, error: "Life not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, timeline: page, nextCursor: page.nextCursor, filtered: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't load the data";
    return NextResponse.json({ ok: false, error: friendlyDbError(message) }, { status: 500 });
  }
}
