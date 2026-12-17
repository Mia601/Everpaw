import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { CreateWorkspace } from "@/components/create/create-workspace";
import { apiGet } from "@/lib/api-server";
import { NO_INDEX } from "@/lib/seo";
import { getCurrentUser } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Create a life", ...NO_INDEX };

export default async function CreatePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/create");

  const status = await apiGet<{ configured: boolean }>("/api/ai/status");

  return <CreateWorkspace aiReady={status.ok ? status.data.configured : false} />;
}