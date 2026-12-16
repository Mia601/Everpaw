import Link from "next/link";

import type { DiscoverPage } from "@everpaw/shared/lib/life/queries";

import { DiscoverCard } from "@/components/discover/discover-card";
import { DiscoverMore } from "@/components/discover/discover-more";
import { apiGet } from "@/lib/api-server";

export const metadata = { title: "发现" };

const SPECIES_TABS = [
  { value: "", label: "全部" },
  { value: "dog", label: "狗狗" },
  { value: "cat", label: "猫咪" },
  { value: "other", label: "其他小生命" },
];

function buildHref(params: { q?: string; species?: string }) {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.species) search.set("species", params.species);
  const query = search.toString();
  return query ? `/discover?${query}` : "/discover";
}

export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; species?: string }>;
}) {
  const params = await searchParams;
  const query = params.q?.trim() ?? "";
  const species = params.species?.trim() ?? "";

  const search = new URLSearchParams();
  if (query) search.set("q", query);
  if (species) search.set("species", species);
  const searchQuery = search.toString();
  const result = await apiGet<DiscoverPage>(
    `/api/discover${searchQuery ? `?${searchQuery}` : ""}`,
  );

  const lives = result.ok ? result.data.lives : [];
  const nextCursor = result.ok ? result.data.nextCursor ?? "" : "";

  return (
    <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-20">
      <header className="max-w-2xl">
        <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Discover</p>
        <h1 className="mt-3 font-display text-4xl text-ink">正在被讲述的小生命</h1>
        <p className="mt-4 text-sm leading-7 text-muted">
          这些都是主人愿意公开的故事。健康记录和日常细节仍然留在它们自己的家里。
        </p>
      </header>

      <form action="/discover" method="get" className="mt-9 flex flex-wrap items-center gap-3">
        {species ? <input type="hidden" name="species" value={species} /> : null}
        <input
          type="search"
          name="q"
          defaultValue={query}
          placeholder="搜索名字、品种或一句简介"
          className="min-w-0 flex-1 rounded-full border border-line bg-surface px-5 py-3 text-sm text-ink outline-none transition placeholder:text-muted/80 focus:border-accent/50 sm:max-w-md"
        />
        <button
          type="submit"
          className="rounded-full bg-accent px-5 py-3 text-sm font-medium text-white transition hover:bg-accent-deep"
        >
          寻找
        </button>
        {query ? (
          <Link
            href={buildHref({ species })}
            className="text-xs text-muted underline decoration-line underline-offset-4 transition hover:text-ink"
          >
            清除搜索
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

      {!result.ok ? (
        <div className="mt-12 rounded-[24px] border border-dashed border-line bg-surface/60 px-6 py-14 text-center">
          <p className="font-display text-2xl text-ink">暂时没能读到公开的故事</p>
          <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-muted">{result.error}</p>
        </div>
      ) : lives.length === 0 ? (
        <div className="mt-12 rounded-[24px] border border-dashed border-line bg-surface/60 px-6 py-14 text-center">
          <p className="font-display text-2xl text-ink">
            {query || species ? "没有找到匹配的故事" : "这里还很安静"}
          </p>
          <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-muted">
            {query || species
              ? "换一个关键词，或者看看全部公开的数字生命。"
              : "等第一位主人愿意把它的故事分享出来，这里就会热闹起来。"}
          </p>
          {query || species ? (
            <Link
              href="/discover"
              className="mt-7 inline-flex rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-white transition hover:bg-accent-deep"
            >
              看看全部
            </Link>
          ) : null}
        </div>
      ) : (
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
            <p className="mt-10 text-center text-xs text-muted">到这里就是全部公开的故事了。</p>
          )}
        </>
      )}
    </div>
  );
}