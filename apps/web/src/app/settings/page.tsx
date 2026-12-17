import type { Metadata } from "next";
import { redirect } from "next/navigation";

import type { LifeCard } from "@everpaw/shared/lib/life/queries";
import { getWeightUnitPreference } from "@everpaw/shared/lib/utils";

import { SettingsPanel } from "@/components/settings/settings-panel";
import { apiGet } from "@/lib/api-server";
import { NO_INDEX } from "@/lib/seo";
import { getCurrentUser } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Settings", ...NO_INDEX };

type ProfilePayload = {
  profile: {
    id: string;
    email: string | null;
    displayName: string | null;
    memberSince: string | null;
    weightUnit: "kg" | "lb";
  };
};

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/settings");

  const [profileResult, livesResult] = await Promise.all([
    apiGet<ProfilePayload>("/api/account/profile"),
    apiGet<{ lives: LifeCard[] }>("/api/lives"),
  ]);

  const profile = profileResult.ok
    ? profileResult.data.profile
    : {
        id: user.id,
        email: user.email ?? null,
        displayName: null,
        memberSince: user.created_at ?? null,
        weightUnit: getWeightUnitPreference(user.user_metadata),
      };

  return (
    <SettingsPanel
      email={profile.email}
      initialDisplayName={profile.displayName}
      memberSince={profile.memberSince}
      initialWeightUnit={profile.weightUnit}
      lives={livesResult.ok ? livesResult.data.lives : []}
      livesError={livesResult.ok ? null : livesResult.error}
      profileError={profileResult.ok ? null : profileResult.error}
    />
  );
}