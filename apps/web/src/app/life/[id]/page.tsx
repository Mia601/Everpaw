import type { Metadata } from "next";
import { notFound } from "next/navigation";

import type { LifeDetail } from "@everpaw/shared/lib/life/queries";
import { EVENT_LABEL } from "@everpaw/shared/lib/life/updates";
import { formatAge, formatWeightFromKg, GENDER_LABEL, SPECIES_LABEL } from "@everpaw/shared/lib/utils";

import {
  PublicAbout,
  PublicAnchorNav,
  PublicCta,
  PublicHero,
  PublicManifesto,
  PublicMemories,
  PublicStory,
  PublicTimeline,
  type PublicEvent,
  type PublicFact,
  type PublicPhoto,
} from "@/components/public/public-life";
import { apiGetPublic } from "@/lib/api-server";
import { getCurrentUser } from "@/lib/supabase/server";

/**
 * Public life profile: storytelling, display and sharing only.
 * Always loads the anonymous view of the data so the owner sees exactly what a visitor sees.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const detail = await apiGetPublic<{ life: LifeDetail }>(`/api/lives/${id}`);
  // Resolve visibility before metadata streams: this is what lets a private page answer 404.
  if (!detail.ok) notFound();

  const { pet, identity, photos } = detail.data.life;
  const name = pet.name ?? "A beloved life";
  const age = formatAge({
    birthday: identity?.birthday ?? null,
    estimated_age_years: identity?.estimated_age_years ?? null,
  });
  const facts = [identity?.breed, pet.species ? SPECIES_LABEL[pet.species] : null, age]
    .filter(Boolean)
    .join(" · ");
  const description = pet.summary ?? (facts || "A life story that keeps growing, on Lifemori.");
  const cover = photos.find((photo) => photo.isCover)?.url ?? photos[0]?.url;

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
    apiGetPublic<{ life: LifeDetail }>(`/api/lives/${id}`),
    getCurrentUser(),
  ]);
  if (!detail.ok) notFound();

  // Anonymous view: only owner-published media and public events are present.
  const life = detail.data.life;
  const { pet, identity, appearance, weight, personality, photos } = life;

  const age = formatAge({
    birthday: identity?.birthday ?? null,
    estimated_age_years: identity?.estimated_age_years ?? null,
  });
  const gender =
    identity?.gender && identity.gender !== "unknown" ? GENDER_LABEL[identity.gender] : null;
  const factsLine = [identity?.breed, pet.species ? SPECIES_LABEL[pet.species] : null, age]
    .filter(Boolean)
    .join(" · ");

  const toPhoto = (photo: (typeof photos)[number]): PublicPhoto => ({
    id: photo.id,
    url: photo.url,
    alt: photo.alt,
    kind: photo.kind,
  });

  const cover = photos.find((photo) => photo.isCover) ?? photos[0] ?? null;
  // The gallery never repeats the hero portrait; with only one photo it becomes an empty state.
  const galleryPhotos = photos
    .filter((photo) => photo.id !== cover?.id)
    .map(toPhoto)
    .filter((photo) => Boolean(photo.url));

  // life.moments is already the visitor-safe set: public moments only,
  // with identity_updated events excluded. Reuse it instead of a second API call.
  const events: PublicEvent[] = life.moments
    .filter((moment) => moment.visibility === "public")
    .slice()
    .sort((a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime())
    .map((moment) => ({
      id: moment.id,
      title: EVENT_LABEL[moment.event_type] ?? "Moment",
      detail: moment.description,
      occurredAt: moment.occurred_at,
      isFeatured: moment.is_featured,
    }));

  const tags = Array.from(
    new Set(
      [
        ...personality,
        ...(appearance?.colors ?? []),
        ...(appearance?.distinctive_marks ?? []),
      ].filter((value): value is string => Boolean(value)),
    ),
  );

  const facts: PublicFact[] = [];
  if (identity?.breed) facts.push({ label: "Breed", value: identity.breed });
  if (age) facts.push({ label: "Age", value: age });
  // Public pages use a fixed unit: the owner's private display preference must not change the story.
  if (weight) facts.push({ label: "Weight", value: formatWeightFromKg(Number(weight.value), "kg") });
  if (appearance?.coat) facts.push({ label: "Coat", value: appearance.coat });

  const startHref = user ? "/create" : "/signup?next=/create";

  return (
    <article>
      <PublicHero
        name={pet.name}
        lead={pet.summary ?? (factsLine || null)}
        pills={[identity?.breed, age, gender].filter((value): value is string => Boolean(value))}
        cover={cover ? toPhoto(cover) : null}
      />
      <PublicAnchorNav name={pet.name} startHref={startHref} />
      <PublicStory name={pet.name} summary={pet.summary} detail={null} />
      <PublicMemories photos={galleryPhotos} />
      <PublicTimeline events={events} />
      <PublicAbout name={pet.name} tags={tags} facts={facts} />
      <PublicManifesto />
      <PublicCta startHref={startHref} />
    </article>
  );
}
