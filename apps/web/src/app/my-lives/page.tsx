import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import type { LifeCard } from "@everpaw/shared/lib/life/queries";
import { formatAge, SPECIES_LABEL } from "@everpaw/shared/lib/utils";

import { apiGet } from "@/lib/api-server";
import { NO_INDEX } from "@/lib/seo";
import { getCurrentUser } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My Lives", ...NO_INDEX };

export default async function MyLivesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/my-lives");

  const result = await apiGet<{ lives: LifeCard[] }>("/api/lives");

  if (!result.ok) {
    return (
      <div className="mx-auto max-w-2xl px-5 py-20 sm:px-8">
        <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Setup</p>
        <h1 className="mt-3 font-display text-3xl text-ink">Your lives aren&apos;t loading</h1>
        <p className="mt-4 text-sm leading-7 text-ink-soft">{result.error}</p>
        <p className="mt-4 text-xs leading-6 text-muted">
          Running locally? Make sure the API is up (npm run dev:api) and that
          NEXT_PUBLIC_API_BASE_URL plus your Supabase keys are set.
        </p>
      </div>
    );
  }

  const lives = result.data.lives;

  return (
    <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-20">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="text-[11px] uppercase tracking-[0.28em] text-accent">My Lives</p>
          <h1 className="mt-3 font-display text-4xl text-ink">The lives you keep</h1>
          <p className="mt-3 text-sm text-muted">
            {lives.length > 0
              ? "Their stories are all here, safe and growing."
              : "No lives yet. The first one can start with a single sentence."}
          </p>
        </div>
        <Link
          href="/create"
          className="rounded-full bg-accent px-5 py-3 text-sm font-medium text-white transition hover:bg-accent-deep"
        >
          Create a new life
        </Link>
      </div>

      {lives.length === 0 ? (
        <div className="mt-14 rounded-[28px] border border-dashed border-line bg-surface/60 px-6 py-16 text-center">
          <p className="font-display text-2xl text-ink">It&apos;s quiet here</p>
          <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-muted">
            No photos needed, no forms to fill in. Just start with &ldquo;I have a
            &hellip;&rdquo; — the rest can come later.
          </p>
          <Link
            href="/create"
            className="mt-7 inline-flex rounded-full bg-accent px-6 py-3 text-sm font-medium text-white transition hover:bg-accent-deep"
          >
            Bring the first life to life
          </Link>
        </div>
      ) : (
        <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {lives.map((life) => {
            const age = formatAge({
              birthday: life.birthday,
              estimated_age_years: life.estimated_age_years,
            });
            return (
              <li key={life.id}>
                <Link
                  href={`/life/${life.id}/home`}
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
                      <p className="mt-3 line-clamp-2 text-sm leading-6 text-ink-soft/80">
                        {life.summary}
                      </p>
                    ) : null}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}