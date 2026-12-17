import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import type { LifeDetail } from "@everpaw/shared/lib/life/queries";
import { EVENT_LABEL } from "@everpaw/shared/lib/life/updates";
import type { ConsentState } from "@everpaw/shared/lib/training/consent";
import {
  formatAge,
  formatDate,
  formatWeightFromKg,
  GENDER_LABEL,
  getWeightUnitPreference,
  SPECIES_LABEL,
} from "@everpaw/shared/lib/utils";

import { LifeActions } from "@/components/life/life-actions";
import { MediaManager } from "@/components/life/media-manager";
import { MemoryCard } from "@/components/life/memory-card";
import { ShareButton } from "@/components/life/share-button";
import { TrainingConsent } from "@/components/life/training-consent";
import { apiGet } from "@/lib/api-server";
import { getCurrentUser } from "@/lib/supabase/server";

/** Share card for the public page: title, summary and cover all come from what the owner shared */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const detail = await apiGet<{ life: LifeDetail }>(`/api/lives/${id}`);
  // Resolve visibility before metadata streams: this is what lets a private page answer 404.
  if (!detail.ok) notFound();

  const { pet, identity, photos } = detail.data.life;
  const name = pet.name ?? "A beloved life";
  const age = formatAge({
    birthday: identity?.birthday ?? null,
    estimated_age_years: identity?.estimated_age_years ?? null,
  });
  const description =
    pet.summary ??
    ([identity?.breed, pet.species ? SPECIES_LABEL[pet.species] : null, age]
      .filter(Boolean)
      .join(" · ") || "A life story that keeps growing, on Lifemori.");
  const cover = photos[0]?.url;

  return {
    title: name,
    description,
    alternates: { canonical: `/life/${id}` },
    openGraph: {
      title: `${name} · Lifemori`,
      description,
      type: "profile",
      images: cover ? [{ url: cover }] : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title: `${name} · Lifemori`,
      description,
      images: cover ? [cover] : undefined,
    },
  };
}

export default async function LifePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const [detail, user] = await Promise.all([
    apiGet<{ life: LifeDetail }>(`/api/lives/${id}`),
    getCurrentUser(),
  ]);
  if (!detail.ok) notFound();
  const life = detail.data.life;
  const weightUnit = getWeightUnitPreference(user?.user_metadata);

  let consent: ConsentState | null = null;
  if (life.isOwner) {
    const consentResult = await apiGet<{ consent: ConsentState }>(`/api/lives/${id}/consent`);
    if (consentResult.ok) consent = consentResult.data.consent;
  }

  const { pet, identity, appearance, weight, weightHistory, personality, preferences, photos } = life;
  const age = formatAge({
    birthday: identity?.birthday ?? null,
    estimated_age_years: identity?.estimated_age_years ?? null,
  });
  const cover = photos[0] ?? null;
  const recentMemories = life.moments.slice(0, 6);
  const latestWeights = weightHistory.slice(0, 3);

  return (
    <article className="pb-16">
      <div className="relative mx-auto max-w-6xl px-0 sm:px-8 sm:pt-8">
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-accent-soft/70 sm:rounded-[32px]">
          {cover ? (
            cover.kind === "video" ? (
              <video
                src={cover.url}
                className="size-full object-cover"
                muted
                autoPlay
                loop
                playsInline
                preload="metadata"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={cover.url} alt={pet.name ?? "Pet photo"} className="size-full object-cover" />
            )
          ) : (
            <div className="grain flex size-full flex-col items-center justify-center gap-3">
              <span className="font-display text-[64px] text-accent/35">
                {(pet.name ?? "?").slice(0, 1)}
              </span>
              <span className="text-xs tracking-[0.2em] text-muted">Waiting for the first photo</span>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#302522]/70 via-[#302522]/15 to-transparent px-6 pb-6 pt-20 sm:px-10 sm:pb-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-4xl text-white drop-shadow-sm sm:text-5xl">
                  {pet.name ?? "Unnamed"}
                </h1>
                <p className="mt-2 text-sm text-white/85">
                  {[
                    identity?.breed,
                    pet.species ? SPECIES_LABEL[pet.species] : null,
                    age,
                    identity?.gender && identity.gender !== "unknown"
                      ? GENDER_LABEL[identity.gender]
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              {life.isOwner && pet.visibility === "private" ? (
                <span className="rounded-full bg-white/15 px-3 py-1.5 text-xs text-white/90 backdrop-blur">
                  Only you can see this
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {life.isOwner ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 px-5 sm:px-0">
            <Link
              href={`/life/${pet.id}/studio`}
              className="rounded-full bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-deep"
            >
              Record a moment
            </Link>
            <Link
              href={`/life/${pet.id}/timeline`}
              className="rounded-full border border-line bg-surface px-4 py-2 text-xs text-ink-soft transition hover:border-accent/45 hover:text-ink"
            >
              Life timeline
            </Link>
            <Link
              href={`/life/${pet.id}/evolution`}
              className="rounded-full border border-line bg-surface px-4 py-2 text-xs text-ink-soft transition hover:border-accent/45 hover:text-ink"
            >
              How they&apos;ve changed
            </Link>
            <Link
              href={`/life/${pet.id}/portrait`}
              className="rounded-full border border-line bg-surface px-4 py-2 text-xs text-ink-soft transition hover:border-accent/45 hover:text-ink"
            >
              Living Portrait
            </Link>
            <Link
              href="#photos"
              className="rounded-full border border-line bg-surface px-4 py-2 text-xs text-ink-soft transition hover:border-accent/45 hover:text-ink"
            >
              Photos &amp; videos
            </Link>
            <Link
              href="#share"
              className="rounded-full border border-line bg-surface px-4 py-2 text-xs text-ink-soft transition hover:border-accent/45 hover:text-ink"
            >
              Share this page
            </Link>
          </div>
        ) : null}

        {life.isOwner && life.pendingInputId ? (
          <div className="mt-4 mx-5 rounded-2xl border border-accent/30 bg-accent-soft/50 px-5 py-4 sm:mx-0">
            <p className="text-sm leading-6 text-accent-deep">
              You have an update waiting for your confirmation. Nothing has been saved yet.
            </p>
            <Link
              href={`/life/${pet.id}/studio`}
              className="mt-2 inline-flex text-xs font-medium underline decoration-accent/40 underline-offset-4"
            >
              Review it in Life Studio
            </Link>
          </div>
        ) : null}
      </div>

      <div className="mx-auto mt-12 grid max-w-6xl gap-12 px-5 sm:px-8 lg:grid-cols-[1.4fr_0.6fr]">
        <div className="space-y-12">
          {pet.summary ? (
            <section>
              <p className="text-[11px] uppercase tracking-[0.24em] text-accent">Life Story</p>
              <p className="mt-4 font-display text-[26px] leading-relaxed text-balance text-ink">
                {pet.summary}
              </p>
              <p className="mt-4 text-xs text-muted">
                Sorted by Lifemori from the owner&apos;s words, then confirmed by the owner.
              </p>
            </section>
          ) : null}

          <section>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[11px] uppercase tracking-[0.24em] text-accent">
                Recent memories
              </h2>
              <Link
                href={`/life/${pet.id}/timeline`}
                className="text-[11px] text-muted underline decoration-line underline-offset-4 transition hover:text-ink"
              >
                See the full timeline
              </Link>
            </div>

            {recentMemories.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-line bg-surface/60 px-5 py-8 text-center">
                <p className="text-sm text-ink-soft">No memories recorded yet</p>
                <p className="mx-auto mt-2 max-w-sm text-xs leading-6 text-muted">
                  {life.isOwner
                    ? "Open Life Studio and tell Lifemori about their day. You confirm everything before it's saved."
                    : "Their owner hasn't shared a memory yet."}
                </p>
              </div>
            ) : (
              <ul className="mt-4 space-y-3">
                {recentMemories.map((moment) => (
                  <li key={moment.id}>
                    <MemoryCard
                      petId={pet.id}
                      canManage={life.isOwner}
                      memory={{
                        id: moment.id,
                        title: EVENT_LABEL[moment.event_type] ?? "Moment",
                        description: moment.description,
                        occurredAt: moment.occurred_at,
                        visibility: moment.visibility,
                        isFeatured: moment.is_featured,
                        sourceText: moment.source_text,
                        dateLabel: formatDate(moment.occurred_at),
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

          {life.milestones.length > 0 || life.isOwner ? (
            <section>
              <h2 className="text-[11px] uppercase tracking-[0.24em] text-accent">Milestones</h2>
              {life.milestones.length === 0 ? (
                <p className="mt-4 rounded-2xl border border-dashed border-line bg-surface/60 px-5 py-6 text-xs leading-6 text-muted">
                  Not marked yet. On any memory below, choose &ldquo;Mark as milestone&rdquo; to keep
                  it here.
                </p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {life.milestones.map((milestone) => (
                    <li key={milestone.id}>
                      <MemoryCard
                        petId={pet.id}
                        canManage={life.isOwner}
                        memory={{
                          id: milestone.id,
                          title: EVENT_LABEL[milestone.event_type] ?? "Milestone",
                          description: milestone.description,
                          occurredAt: milestone.occurred_at,
                          visibility: milestone.visibility,
                          isFeatured: milestone.is_featured,
                          sourceText: milestone.source_text,
                          dateLabel: formatDate(milestone.occurred_at),
                        }}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          <section>
            <h2 className="text-[11px] uppercase tracking-[0.24em] text-accent">Current State</h2>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-line/80 bg-surface px-5 py-4">
                <p className="text-xs text-muted">Weight</p>
                <p className="mt-1.5 font-display text-2xl text-ink">
                  {weight
                    ? formatWeightFromKg(Number(weight.value), weightUnit)
                    : "Not recorded yet"}
                </p>
                {weight ? (
                  <p className="mt-1 text-[11px] text-muted">
                    Recorded {formatDate(weight.recorded_at)}
                  </p>
                ) : null}
              </div>
              <div className="rounded-2xl border border-line/80 bg-surface px-5 py-4">
                <p className="text-xs text-muted">Build</p>
                <p className="mt-1.5 font-display text-2xl text-ink">
                  {appearance?.body_type ?? "Not described yet"}
                </p>
                {appearance?.coat ? (
                  <p className="mt-1 text-[11px] text-muted">Coat: {appearance.coat}</p>
                ) : null}
              </div>
            </div>

            {life.isOwner ? (
              <div className="mt-3 rounded-2xl border border-line/80 bg-surface px-5 py-4">
                <p className="text-xs text-muted">Recent changes</p>
                {latestWeights.length === 0 && life.openConditions.length === 0 ? (
                  <p className="mt-1.5 text-sm text-ink-soft">Not recorded yet</p>
                ) : (
                  <ul className="mt-2 space-y-1.5 text-sm text-ink-soft">
                    {latestWeights.map((entry, index) => {
                      const previous = latestWeights[index + 1];
                      const delta = previous
                        ? Math.round((Number(entry.value) - Number(previous.value)) * 100) / 100
                        : null;
                      return (
                        <li key={`${entry.recorded_at}-${index}`} className="flex flex-wrap gap-x-2">
                          <span>{formatWeightFromKg(Number(entry.value), weightUnit)}</span>
                          {delta !== null ? (
                            <span className="text-xs text-muted">
                              {delta >= 0 ? "Up" : "Down"}{" "}
                              {formatWeightFromKg(Math.abs(delta), weightUnit)} since the previous
                              record
                            </span>
                          ) : (
                            <span className="text-xs text-muted">First weight record</span>
                          )}
                          <span className="text-[11px] text-muted/80">
                            {formatDate(entry.recorded_at)}
                          </span>
                        </li>
                      );
                    })}
                    {life.openConditions.map((condition) => (
                      <li key={condition.id} className="flex flex-wrap gap-x-2">
                        <span>{condition.condition}</span>
                        {condition.body_part ? (
                          <span className="text-xs text-muted">at {condition.body_part}</span>
                        ) : null}
                        <span className="text-[11px] text-muted/80">
                          watching since {formatDate(condition.started_at)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}

            {life.isOwner && life.openConditions.length > 0 ? (
              <div className="mt-3 rounded-2xl border border-accent/25 bg-accent-soft/40 px-5 py-4">
                <p className="text-xs text-accent-deep">Being watched</p>
                <ul className="mt-2 space-y-1.5 text-sm text-ink-soft">
                  {life.openConditions.map((condition) => (
                    <li key={condition.id} className="flex flex-wrap items-baseline gap-x-2">
                      <span>{condition.condition}</span>
                      {condition.body_part ? (
                        <span className="text-xs text-muted">at {condition.body_part}</span>
                      ) : null}
                      <span className="text-[11px] text-muted">
                        since {formatDate(condition.started_at)}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[11px] leading-5 text-muted">
                  These are your observations, not a diagnosis. Once recovered, close them in Life
                  Studio.
                </p>
              </div>
            ) : null}
          </section>

          {appearance ? (
            <section>
              <h2 className="text-[11px] uppercase tracking-[0.24em] text-accent">Appearance</h2>
              <p className="mt-4 text-sm leading-7 text-ink-soft">
                {appearance.summary ?? "Appearance details are still being filled in."}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {appearance.colors.map((color) => (
                  <span key={color} className="rounded-full bg-accent-soft/70 px-3 py-1.5 text-xs text-ink-soft">
                    {color}
                  </span>
                ))}
                {appearance.distinctive_marks.map((mark) => (
                  <span key={mark} className="rounded-full border border-line px-3 py-1.5 text-xs text-muted">
                    {mark}
                  </span>
                ))}
              </div>
            </section>
          ) : null}

          {personality.length > 0 ? (
            <section>
              <h2 className="text-[11px] uppercase tracking-[0.24em] text-accent">Personality</h2>
              <div className="mt-4 flex flex-wrap gap-2">
                {personality.map((trait) => (
                  <span key={trait} className="rounded-full bg-leaf-soft px-3.5 py-1.5 text-sm text-leaf">
                    {trait}
                  </span>
                ))}
              </div>
            </section>
          ) : null}

          {life.isOwner ? (
            <section>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-[11px] uppercase tracking-[0.24em] text-accent">
                  Living Portrait
                </h2>
                <Link
                  href={`/life/${pet.id}/portrait`}
                  className="text-[11px] text-muted underline decoration-line underline-offset-4 transition hover:text-ink"
                >
                  Open portraits
                </Link>
              </div>
              <div className="mt-4 rounded-[20px] border border-accent-soft/60 bg-accent-soft/25 px-5 py-5">
                <p className="text-sm leading-6 text-ink-soft">
                  Turn a favorite photo into a short, gentle animation. Portraits are generated with
                  AI and always kept separate from real memories.
                </p>
                <span className="mt-3 inline-block rounded-full border border-line bg-surface px-3 py-1 text-[10px] uppercase tracking-[0.12em] text-muted">
                  Not available yet
                </span>
              </div>
            </section>
          ) : null}

          {photos.length > 1 ? (
            <section id="photos">
              <h2 className="text-[11px] uppercase tracking-[0.24em] text-accent">Photos & Videos</h2>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {photos.slice(1).map((photo) =>
                  photo.kind === "video" ? (
                    <video
                      key={photo.id}
                      src={photo.url}
                      controls
                      playsInline
                      preload="metadata"
                      className="aspect-square w-full rounded-2xl bg-accent-soft/50 object-cover"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={photo.id}
                      src={photo.url}
                      alt={photo.alt ?? pet.name ?? "Pet photo"}
                      className="aspect-square w-full rounded-2xl object-cover"
                    />
                  ),
                )}
              </div>
            </section>
          ) : null}
        </div>

        <aside className="space-y-8">
          {pet.visibility === "public" ? (
            <div id="share">
              <ShareButton name={pet.name} />
            </div>
          ) : null}

          {preferences.length > 0 ? (
            <section className="rounded-2xl border border-line/80 bg-surface px-5 py-5">
              <h2 className="text-xs uppercase tracking-[0.2em] text-muted">Likes</h2>
              <ul className="mt-4 space-y-3 text-sm text-ink-soft">
                {preferences.map((item, index) => (
                  <li key={`${item.description}-${index}`} className="flex gap-2.5">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-accent/70" />
                    <span className="leading-6">{item.description}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="rounded-2xl border border-line/80 bg-surface px-5 py-5 text-sm">
            <h2 className="text-xs uppercase tracking-[0.2em] text-muted">Identity</h2>
            <dl className="mt-4 space-y-3">
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Breed</dt>
                <dd className="text-right text-ink-soft">{identity?.breed ?? "Unknown"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Gender</dt>
                <dd className="text-right text-ink-soft">
                  {identity?.gender ? GENDER_LABEL[identity.gender] : "Unknown"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Age</dt>
                <dd className="text-right text-ink-soft">{age ?? "Unknown"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">First hello</dt>
                <dd className="text-right text-ink-soft">{formatDate(pet.created_at)}</dd>
              </div>
            </dl>
          </section>

          {life.isOwner ? (
            <section className="rounded-2xl border border-line/80 bg-surface px-5 py-5">
              <h2 className="text-xs uppercase tracking-[0.2em] text-muted">Life Studio</h2>
              <p className="mt-3 text-xs leading-6 text-muted">
                Record their day, correct the profile, look back at the past. Every sentence
                becomes a preview you confirm first.
              </p>
              <div className="mt-3.5 flex flex-wrap gap-2">
                <Link
                  href={`/life/${pet.id}/studio`}
                  className="rounded-full bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-deep"
                >
                  Keep recording
                </Link>
                <Link
                  href={`/life/${pet.id}/timeline`}
                  className="rounded-full border border-line px-4 py-2 text-xs text-ink-soft transition hover:border-accent/45 hover:text-ink"
                >
                  Life timeline
                </Link>
              </div>
            </section>
          ) : null}

          {life.isOwner ? (
            <LifeActions petId={pet.id} visibility={pet.visibility} name={pet.name} />
          ) : null}

          {life.isOwner ? (
            <MediaManager
              petId={pet.id}
              photos={photos}
              isPublic={pet.visibility === "public"}
            />
          ) : null}

          {life.isOwner ? (
            <TrainingConsent petId={pet.id} initialGranted={consent?.granted ?? false} />
          ) : null}

          <Link
            href={life.isOwner ? "/my-lives" : "/"}
            className="inline-flex text-xs text-muted underline decoration-line underline-offset-4 hover:text-ink"
          >
            {life.isOwner ? "Back to My Lives" : "Back to Lifemori"}
          </Link>
        </aside>
      </div>
    </article>
  );
}