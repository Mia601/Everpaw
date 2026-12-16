"use client";

import { createBrowserClient } from "@supabase/ssr";

import { getPublicSupabaseConfig } from "@everpaw/shared/lib/supabase/env";

export function createSupabaseBrowserClient() {
  const config = getPublicSupabaseConfig();
  if (!config) {
    throw new Error("Supabase isn't configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  }
  return createBrowserClient(config.url, config.anonKey);
}
