import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import type { DiscoverPage } from "@everpaw/shared/lib/life/queries";

import { DiscoverCard } from "@/components/discover/discover-card";
import { DiscoverMore } from "@/components/discover/discover-more";
import { CardGridSkeleton } from "@/components/page-loading";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = {
  title: "Discover",
  description: "Public life stories shared by their owners on Lifemori.",
  alternates: { canonical: "/discover" },
};

const SPECIES_TABS = [
  { value: "", label: "All" },
  { value: "dog", label: "Dogs" },
  { value: "cat", label: "Cats" },
  { value: "other", label: "Other companions" },
];

function buildHref(params: { q?: string; species?: string }) {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.species) search.set("species", params.species);
  const query = search.toString();
  return query ? `/discover?${query}` : "/discover";
}

/**
 * 页内 Suspense 边界：页头与筛选表单先到达，公开故事列表流式填充。
 * 边界只在公开页引入；life 权限路由不新增边界，以免破坏 notFound() 的 404 语义。
 */
async function DiscoverResults({ query, species }: { query: string; species: string }) {
  const search = new URLSearchParams();
  if (query) search.set("q", query);
  if (species) search.set("species", species);
  const searchQuery = search.toString();
  const result = await apiGet<DiscoverPage>(
    `/api/discover${searchQuery ? `?${searchQuery}` : ""}`,
  );

  const lives = result.ok ? result.data.lives : [];
  const nextCursor = result.ok ? result.data.nextCursor ?? "" : "";

  if (!result.ok) {
    return (
      <div className="mt-12 rounded-[24px] border border-dashed border-line bg-surface/60 px-6 py-14 text-center">
        <p className="font-display text-2xl text-ink">Public stories aren&apos;t loading</p>
        <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-muted">{result.error}</p>
      </div>
    );
  }

  if (lives.length === 0) {
    return (
      <div className="mt-12 rounded-[24px] border border-dashed border-line bg-surface/60 px-6 py-14 text-center">
        <p className="font-display text-2xl text-ink">
          {query || species ? "No stories matched" : "It's quiet here for now"}
        </p>
        <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-muted">
          {query || species
            ? "Try another word, or browse all public lives."
            : "When the first owner shares a story, this page will start to fill up."}
        </p>
        {query || species ? (
          <Link
            href="/discover"
            className="mt-7 inline-flex rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-white transition hover:bg-accent-deep"
          >
            Browse everything
          </Link>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {lives.map((life) => (
          <li key={life.id}>
            <DiscoverCard life={life} />
          </li>
        ))}
      </ul>
      {nextCursor ? (
        <DiscoverMore query={query} species={species} initialCursor={nextCursor} />
      ) : (
        <p className="mt-10 text-center text-xs text-muted">
          That&apos;s every public story so far.
        </p>
      )}
    </>
  );
}

export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; species?: string }>;
}) {
  const params = await searchParams;
  const query = params.q?.trim() ?? "";
  const species = params.species?.trim() ?? "";

  return (
    <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-20">
      <header className="max-w-2xl">
        <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Discover</p>
        <h1 className="mt-3 font-display text-4xl text-ink">Lives being told</h1>
        <p className="mt-4 text-sm leading-7 text-muted">
          These are the stories their owners chose to share. Health records and everyday details
          stay at home, with them.
        </p>
      </header>

      <form action="/discover" method="get" className="mt-9 flex flex-wrap items-center gap-3">
        {species ? <input type="hidden" name="species" value={species} /> : null}
        <input
          type="search"
          name="q"
          defaultValue={query}
          placeholder="Search a name, a breed or a line about them"
          className="min-w-0 flex-1 rounded-full border border-line bg-surface px-5 py-3 text-sm text-ink outline-none transition placeholder:text-muted/80 focus:border-accent/50 sm:max-w-md"
        />
        <button
          type="submit"
          className="rounded-full bg-accent px-5 py-3 text-sm font-medium text-white transition hover:bg-accent-deep"
        >
          Search
        </button>
        {query ? (
          <Link
            href={buildHref({ species })}
            className="text-xs text-muted underline decoration-line underline-offset-4 transition hover:text-ink"
          >
            Clear search
          </Link>
        ) : null}
      </form>

      <div className="mt-5 flex flex-wrap gap-2">
        {SPECIES_TABS.map((tab) => {
          const active = species === tab.value;
          return (
            <Link
              key={tab.value || "all"}
              href={buildHref({ q: query, species: tab.value })}
              className={
                active
                  ? "rounded-full bg-accent px-4 py-1.5 text-xs text-white"
                  : "rounded-full border border-line px-4 py-1.5 text-xs text-ink-soft transition hover:border-accent/45 hover:text-ink"
              }
            >
              {tab.label}
            </Link>
          );
        })}
      </div>

      <Suspense
        key={`${query}|${species}`}
        fallback={<CardGridSkeleton label="Loading public stories…" />}
      >
        <DiscoverResults query={query} species={species} />
      </Suspense>
    </div>
  );
}
