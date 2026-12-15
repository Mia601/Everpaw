import { redirect } from "next/navigation";

import { CreateWorkspace } from "@/components/create/create-workspace";
import { isAIConfigured } from "@/lib/ai/provider";
import { getCurrentUser } from "@/lib/supabase/server";

export const metadata = { title: "创建数字生命" };

export default async function CreatePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/create");

  return <CreateWorkspace aiReady={isAIConfigured()} />;
}
