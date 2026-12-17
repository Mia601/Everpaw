import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import type { LifeDetail } from "@everpaw/shared/lib/life/queries";

import { PortraitStudio } from "@/components/life/portrait-studio";
import { apiGet } from "@/lib/api-server";
import { NO_INDEX } from "@/lib/seo";
import { getCurrentUser } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Living Portrait", ...NO_INDEX };

type Generation = {
  id: string;
  status: string;
  output_path: string | null;
  rating: number | null;
  error_code: string | null;
  attempts: number;
  created_at: string;
  completed_at: string | null;
};

export default async function PortraitPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const [detail, portrait, user] = await Promise.all([
    apiGet<{ life: LifeDetail }>(`/api/lives/${id}`),
    apiGet<{ generations: Generation[] }>(`/api/lives/${id}/portrait`),
    getCurrentUser(),
  ]);
  if (!detail.ok) notFound();

  const life = detail.data.life;
  const isOwner = Boolean(user && life.isOwner);
  const available = portrait.ok;
  const generations = available ? portrait.data.generations : [];

  return (
    <div className="mx-auto max-w-5xl px-5 py-12 sm:px-8 sm:py-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/life/${id}/home`}
          className="text-xs text-muted underline decoration-line underline-offset-4 transition hover:text-ink"
        >
          Back to their page
        </Link>
        <Link
          href={`/life/${id}/timeline`}
          className="text-xs text-muted underline decoration-line underline-offset-4 transition hover:text-ink"
        >
          Life timeline
        </Link>
      </div>

      <header className="mt-6 max-w-2xl">
        <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Living Portrait</p>
        <h1 className="mt-3 font-display text-4xl text-ink sm:text-5xl">
          A little motion, from one photo
        </h1>
        <p className="mt-4 text-sm leading-7 text-muted">
          Every portrait is generated with AI from a photo you choose. It stays separate from the
          real memories on their timeline and is always labelled as generated.
        </p>
      </header>

      <div className="mt-10">
        <PortraitStudio
          petId={id}
          canManage={isOwner}
          available={available}
          initialGenerations={generations}
          sourcePhotos={life.photos.map((photo) => ({
            id: photo.id,
            url: photo.url,
            kind: photo.kind,
          }))}
        />
      </div>
    </div>
  );
}
