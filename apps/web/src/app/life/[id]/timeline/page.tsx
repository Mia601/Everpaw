import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import type { LifeTimeline, TimelineEntry } from "@everpaw/shared/types/life";
import { formatDate } from "@everpaw/shared/lib/utils";

import { MemoryCard } from "@/components/life/memory-card";
import { TimelineControls } from "@/components/life/timeline-controls";
import { apiGet } from "@/lib/api-server";

/** Filter query strings must not create duplicate indexed pages. */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return {
    title: "Life Timeline",
    description: "The moments that make up a life, in the order they happened.",
    alternates: { canonical: `/life/${id}/timeline` },
  };
}

const SNAPSHOT_REASON: Record<string, string> = {
  initial_creation: "Initial profile",
  weight: "Weight change",
  identity: "Profile correction",
  appearance: "Appearance update",
  health_recovered: "Recovery",
  life_update: "Life update",
};

function groupEntries(entries: TimelineEntry[]) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  const groups = new Map<string, TimelineEntry[]>();
  for (const entry of entries) {
    const key = formatter.format(new Date(entry.occurred_at));
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return Array.from(groups.entries());
}

function reasonLabel(reason: string | null) {
  if (!reason) return "Life update";
  return reason
    .split("+")
    .map((part) => SNAPSHOT_REASON[part] ?? part)
    .join(" · ");
}

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function TimelinePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const sp = await searchParams;

  const filters = new URLSearchParams();
  for (const key of ["kind", "from", "to", "query", "cursor"] as const) {
    const value = first(sp[key]);
    if (value) filters.set(key, value);
  }
  const suffix = filters.toString();
  const result = await apiGet<{ timeline: LifeTimeline }>(
    `/api/lives/${id}/timeline${suffix ? `?${suffix}` : ""}`,
  );
  if (!result.ok) notFound();

  const { timeline } = result.data;
  const groups = groupEntries(timeline.entries);
  const hasActiveFilters = Boolean(
    first(sp.kind) || first(sp.from) || first(sp.to) || first(sp.query),
  );

  return (
    <div className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/life/${id}/home`}
          className="text-xs text-muted underline decoration-line underline-offset-4 transition hover:text-ink"
        >
          Back to their page
        </Link>
        {timeline.isOwner ? (
          <Link
            href={`/life/${id}/studio`}
            className="rounded-full bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-deep"
          >
            Keep recording
          </Link>
        ) : null}
      </div>

      <header className="mt-6">
        <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Life Memories</p>
        <h1 className="mt-3 font-display text-4xl text-ink">
          {timeline.pet.name ? `${timeline.pet.name}'s timeline` : "Their timeline"}
        </h1>
        <p className="mt-3 text-sm leading-7 text-muted">
          {timeline.isOwner
            ? "What happened never disappears when the state changes. Health records stay visible only to you."
            : "These are the moments their owner chose to share."}
        </p>
      </header>

      <Suspense fallback={null}>
        <TimelineControls isOwner={timeline.isOwner} />
      </Suspense>

      {groups.length === 0 ? (
        <div className="mt-12 rounded-[28px] border border-dashed border-line bg-surface/60 px-6 py-16 text-center">
          {hasActiveFilters ? (
            <>
              <p className="font-display text-2xl text-ink">No memories match these filters</p>
              <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-muted">
                Try a different word or date range — their story is still all here.
              </p>
            </>
          ) : timeline.isOwner ? (
            <>
              <p className="font-display text-2xl text-ink">The timeline is still quiet</p>
              <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-muted">
                Open Life Studio and say &ldquo;today&hellip;&rdquo; to leave the first memory.
              </p>
            </>
          ) : (
            <>
              <p className="font-display text-2xl text-ink">Nothing shared just yet</p>
              <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-muted">
                The moments their owner chooses to share will appear here.
              </p>
            </>
          )}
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
                    <div className={entry.kind === "event" ? "" : "rounded-2xl border border-line/80 bg-surface px-5 py-4"}>
                      {entry.kind === "event" ? (
                        <MemoryCard
                          petId={id}
                          canManage={timeline.isOwner}
                          memory={{
                            id: entry.id.replace("event:", ""),
                            title: entry.title,
                            description: entry.detail,
                            occurredAt: entry.occurred_at,
                            visibility: entry.visibility,
                            isFeatured: Boolean(entry.is_featured),
                            sourceText: entry.source_text ?? null,
                            dateLabel: formatDate(entry.occurred_at, true),
                          }}
                        />
                      ) : (
                        <>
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
                                  alt={entry.detail ?? "A memory photo"}
                                  className="max-h-80 w-full rounded-xl object-cover"
                                />
                              )}
                            </div>
                          ) : null}

                          {timeline.isOwner && entry.visibility === "private" ? (
                            <p className="mt-2 text-[11px] text-muted/80">Only you can see this</p>
                          ) : null}
                        </>
                      )}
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
          <h2 className="text-xs uppercase tracking-[0.2em] text-muted">Life versions</h2>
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
            Every meaningful change leaves a snapshot behind, so older states are never
            overwritten.
          </p>
        </section>
      ) : null}
    </div>
  );
}