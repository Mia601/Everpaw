import Link from "next/link";
import { notFound } from "next/navigation";

import type { LifeTimeline, TimelineEntry } from "@everpaw/shared/types/life";
import { formatDate } from "@everpaw/shared/lib/utils";

import { apiGet } from "@/lib/api-server";

export const metadata = { title: "生命时间线" };

const SNAPSHOT_REASON: Record<string, string> = {
  initial_creation: "初始档案",
  weight: "体重变化",
  identity: "档案修正",
  appearance: "外貌更新",
  health_recovered: "健康恢复",
  life_update: "生命更新",
};

function groupEntries(entries: TimelineEntry[]) {
  const formatter = new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    timeZone: "Asia/Shanghai",
  });
  const groups = new Map<string, TimelineEntry[]>();
  for (const entry of entries) {
    const key = formatter.format(new Date(entry.occurred_at));
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return Array.from(groups.entries());
}

function reasonLabel(reason: string | null) {
  if (!reason) return "生命更新";
  return reason
    .split("+")
    .map((part) => SNAPSHOT_REASON[part] ?? part)
    .join("、");
}

export default async function MemoriesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const result = await apiGet<{ timeline: LifeTimeline }>(`/api/lives/${id}/memories`);
  if (!result.ok) notFound();

  const { timeline } = result.data;
  const groups = groupEntries(timeline.entries);

  return (
    <div className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/life/${id}`}
          className="text-xs text-muted underline decoration-line underline-offset-4 transition hover:text-ink"
        >
          回到它的主页
        </Link>
        {timeline.isOwner ? (
          <Link
            href={`/life/${id}/studio`}
            className="rounded-full bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-deep"
          >
            继续记录
          </Link>
        ) : null}
      </div>

      <header className="mt-6">
        <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Life Memories</p>
        <h1 className="mt-3 font-display text-4xl text-ink">
          {timeline.pet.name ?? "它"}的生命时间线
        </h1>
        <p className="mt-3 text-sm leading-7 text-muted">
          {timeline.isOwner
            ? "发生过的事情不会因为状态改变而消失。健康类记录只有你能看到。"
            : "这里展示的是主人愿意公开的生活片段。"}
        </p>
      </header>

      {groups.length === 0 ? (
        <div className="mt-12 rounded-[28px] border border-dashed border-line bg-surface/60 px-6 py-16 text-center">
          <p className="font-display text-2xl text-ink">时间线还很安静</p>
          <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-muted">
            去 Life Studio 说一句「今天……」就可以留下第一段记忆。
          </p>
        </div>
      ) : (
        <div className="mt-10 space-y-10">
          {groups.map(([month, entries]) => (
            <section key={month}>
              <h2 className="text-xs uppercase tracking-[0.22em] text-muted">{month}</h2>
              <ol className="mt-4 space-y-4 border-l border-line/80 pl-5">
                {entries.map((entry) => (
                  <li key={entry.id} className="relative">
                    <span
                      className={`absolute -left-[25.5px] top-2 size-2 rounded-full ${
                        entry.kind === "weight"
                          ? "bg-leaf"
                          : entry.kind === "photo"
                            ? "bg-muted"
                            : "bg-accent"
                      }`}
                    />
                    <div className="rounded-2xl border border-line/80 bg-surface px-5 py-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] uppercase tracking-[0.18em] text-muted">
                          {entry.title}
                        </p>
                        <span className="text-[11px] text-muted/80">
                          {formatDate(entry.occurred_at, true)}
                        </span>
                      </div>

                      {entry.detail ? (
                        <p className="mt-2 text-sm leading-7 text-ink-soft">{entry.detail}</p>
                      ) : null}

                      {entry.media && entry.media.url ? (
                        <div className="mt-3 overflow-hidden rounded-xl">
                          {entry.media.kind === "video" ? (
                            <video
                              src={entry.media.url}
                              controls
                              playsInline
                              preload="metadata"
                              className="max-h-80 w-full rounded-xl bg-accent-soft/50 object-cover"
                            />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={entry.media.url}
                              alt={entry.detail ?? "生命记忆照片"}
                              className="max-h-80 w-full rounded-xl object-cover"
                            />
                          )}
                        </div>
                      ) : null}

                      {timeline.isOwner && entry.visibility === "private" ? (
                        <p className="mt-2 text-[11px] text-muted/80">仅自己可见</p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}

      {timeline.isOwner && timeline.snapshots.length > 0 ? (
        <section className="mt-12 rounded-2xl border border-line/80 bg-surface px-5 py-5">
          <h2 className="text-xs uppercase tracking-[0.2em] text-muted">生命版本</h2>
          <ul className="mt-3 space-y-2 text-sm text-ink-soft">
            {timeline.snapshots.map((snapshot) => (
              <li key={snapshot.version} className="flex flex-wrap items-baseline justify-between gap-2">
                <span>
                  V{snapshot.version} · {reasonLabel(snapshot.reason)}
                </span>
                <span className="text-xs text-muted">{formatDate(snapshot.created_at)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs leading-6 text-muted">
            每次重要变化都会留下一个版本快照，旧的状态不会被覆盖。
          </p>
        </section>
      ) : null}
    </div>
  );
}