import Link from "next/link";

import type { DiscoverLife } from "@everpaw/shared/lib/life/queries";
import { formatAge, SPECIES_LABEL } from "@everpaw/shared/lib/utils";

/** Shared card renderer for the server-rendered first page and "load more" */
export function DiscoverCard({ life }: { life: DiscoverLife }) {
  const age = formatAge({
    birthday: life.birthday,
    estimated_age_years: life.estimated_age_years,
  });

  return (
    <Link
      href={`/life/${life.id}`}
      className="group block overflow-hidden rounded-[24px] border border-line/80 bg-surface transition hover:-translate-y-0.5 hover:border-accent/35 hover:shadow-[0_24px_50px_-34px_rgba(80,52,28,0.45)]"
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-accent-soft/60">
        {life.coverUrl ? (
          life.coverKind === "video" ? (
            <video
              src={life.coverUrl}
              muted
              playsInline
              preload="metadata"
              className="size-full object-cover transition duration-500 group-hover:scale-[1.03]"
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={life.coverUrl}
              alt={life.name ?? "Pet photo"}
              className="size-full object-cover transition duration-500 group-hover:scale-[1.03]"
            />
          )
        ) : (
          <div className="flex size-full items-center justify-center">
            <span className="font-display text-5xl text-accent/40">
              {(life.name ?? "?").slice(0, 1)}
            </span>
          </div>
        )}
      </div>
      <div className="px-5 py-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-display text-2xl text-ink">{life.name ?? "Unnamed"}</h2>
          {age ? <span className="text-xs text-muted">{age}</span> : null}
        </div>
        <p className="mt-1.5 text-sm text-muted">
          {[life.breed, life.species ? SPECIES_LABEL[life.species] : null]
            .filter(Boolean)
            .join(" · ") || "Waiting for more details"}
        </p>
        {life.summary ? (
          <p className="mt-3 line-clamp-2 text-sm leading-6 text-ink-soft/80">{life.summary}</p>
        ) : null}
      </div>
    </Link>
  );
}