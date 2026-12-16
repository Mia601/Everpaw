"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

import type { DiscoverLife } from "@everpaw/shared/lib/life/queries";

import { getApiBaseUrl } from "@/lib/api-config";

import { DiscoverCard } from "./discover-card";

type Page = { ok: boolean; lives?: DiscoverLife[]; nextCursor?: string | null; error?: string };

/** 游标分页：首屏由服务端渲染，后续页在浏览器里按 cursor 追加 */
export function DiscoverMore({
  query,
  species,
  initialCursor,
}: {
  query: string;
  species: string;
  initialCursor: string;
}) {
  const [items, setItems] = useState<DiscoverLife[]>([]);
  const [cursor, setCursor] = useState(initialCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadMore() {
    if (loading || !cursor) return;
    setLoading(true);
    setError(null);

    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (species) params.set("species", species);
    params.set("cursor", cursor);

    try {
      const response = await fetch(`${getApiBaseUrl()}/api/discover?${params.toString()}`);
      const json = (await response.json()) as Page;
      if (!response.ok || !json.ok) throw new Error(json.error || "Couldn't load more. Please try again.");

      setItems((prev) => [...prev, ...(json.lives ?? [])]);
      setCursor(json.nextCursor ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load more. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {items.length > 0 ? (
        <ul className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((life) => (
            <li key={life.id}>
              <DiscoverCard life={life} />
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-10 flex flex-col items-center gap-3">
        {cursor ? (
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/70 px-5 py-2.5 text-sm text-ink-soft transition hover:border-accent/45 hover:text-ink disabled:opacity-50"
          >
            {loading ? <Loader2 className="size-4 animate-spin" /> : null}
            {loading ? "Finding more stories" : "See more"}
          </button>
        ) : items.length > 0 ? (
          <p className="text-xs text-muted">That&apos;s every public story so far.</p>
        ) : null}
        {error ? <p className="text-xs text-accent-deep">{error}</p> : null}
      </div>
    </>
  );
}