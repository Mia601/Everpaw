"use client";

import { createBrowserClient } from "@supabase/ssr";

import { getPublicSupabaseConfig } from "@everpaw/shared/lib/supabase/env";

export function createSupabaseBrowserClient() {
  const config = getPublicSupabaseConfig();
  if (!config) {
    throw new Error("Supabase 未配置：请设置 NEXT_PUBLIC_SUPABASE_URL 与 NEXT_PUBLIC_SUPABASE_ANON_KEY。");
  }
  return createBrowserClient(config.url, config.anonKey);
}
