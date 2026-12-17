import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import type { LifeDetail } from "@everpaw/shared/lib/life/queries";
import type { LifeTimeline } from "@everpaw/shared/types/life";
import { getWeightUnitPreference } from "@everpaw/shared/lib/utils";

import { StudioWorkspace } from "@/components/studio/studio-workspace";
import { apiGet } from "@/lib/api-server";
import { NO_INDEX } from "@/lib/seo";
import { getCurrentUser } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Life Studio", ...NO_INDEX };

export default async function LifeStudioPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/life/${id}/studio`);

  const [detail, timeline] = await Promise.all([
    apiGet<{ life: LifeDetail }>(`/api/lives/${id}`),
    apiGet<{ timeline: LifeTimeline }>(`/api/lives/${id}/timeline`),
  ]);

  if (!detail.ok) notFound();
  const life = detail.data.life;
  // Life Studio 是主人的工作空间，访客不可进入
  if (!life.isOwner) notFound();

  return (
    <StudioWorkspace
      life={life}
      timeline={timeline.ok ? timeline.data.timeline : null}
      weightUnit={getWeightUnitPreference(user.user_metadata)}
    />
  );
}