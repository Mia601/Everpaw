"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

const KINDS = [
  { value: "", label: "All" },
  { value: "event", label: "Moments" },
  { value: "weight", label: "Weight" },
  { value: "condition", label: "Health" },
  { value: "photo", label: "Photos" },
] as const;

export function TimelineControls({ isOwner }: { isOwner: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const kind = searchParams.get("kind") ?? "";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const [query, setQuery] = useState(searchParams.get("query") ?? "");
  const lastPushed = useRef(searchParams.toString());

  // 搜索框 debounce 写入 URL，避免每次按键都触发 RSC 请求
  useEffect(() => {
    const current = searchParams.get("query") ?? "";
    if (query === current) return;
    const timer = setTimeout(() => apply({ query }), 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // 外部（浏览器前进/后退）改变 URL 时同步搜索框
  useEffect(() => {
    setQuery(searchParams.get("query") ?? "");
  }, [searchParams]);

  function apply(patch: Record<string, string>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    params.delete("cursor");
    const next = params.toString();
    if (next === lastPushed.current) return;
    lastPushed.current = next;
    router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
  }

  const visibleKinds = isOwner ? KINDS : KINDS.filter((item) => ["", "event", "photo"].includes(item.value));

  return (
    <div className="mt-8 rounded-2xl border border-line/80 bg-surface px-4 py-4 sm:px-5">
      <div className="flex flex-wrap gap-2">
        {visibleKinds.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => apply({ kind: item.value })}
            aria-pressed={kind === item.value}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              kind === item.value
                ? "bg-accent text-white"
                : "bg-accent-soft/50 text-ink-soft hover:bg-accent-soft hover:text-ink"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex-1">
          <span className="block text-[11px] uppercase tracking-[0.16em] text-muted">Search memories</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="A word from a memory…"
            className="mt-1.5 w-full rounded-xl border border-line bg-background px-3.5 py-2.5 text-sm text-ink outline-none transition placeholder:text-muted/70 focus:border-accent"
          />
        </label>
        <label className="sm:w-40">
          <span className="block text-[11px] uppercase tracking-[0.16em] text-muted">From</span>
          <input
            type="date"
            value={from}
            onChange={(event) => apply({ from: event.target.value })}
            className="mt-1.5 w-full rounded-xl border border-line bg-background px-3 py-2.5 text-sm text-ink outline-none transition focus:border-accent"
          />
        </label>
        <label className="sm:w-40">
          <span className="block text-[11px] uppercase tracking-[0.16em] text-muted">To</span>
          <input
            type="date"
            value={to}
            onChange={(event) => apply({ to: event.target.value })}
            className="mt-1.5 w-full rounded-xl border border-line bg-background px-3 py-2.5 text-sm text-ink outline-none transition focus:border-accent"
          />
        </label>
      </div>

      {kind || from || to || query ? (
        <button
          type="button"
          onClick={() => {
            lastPushed.current = "";
            setQuery("");
            router.replace(pathname, { scroll: false });
          }}
          className="mt-3 text-xs text-accent underline decoration-accent/40 underline-offset-4 transition hover:text-accent-deep"
        >
          Clear filters
        </button>
      ) : null}
    </div>
  );
}
