import { NextResponse } from "next/server";

import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Email links land here: exchange the one-time code for a session, then continue. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const rawNext = url.searchParams.get("next") || "/create";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/create";

  const supabase = await createSupabaseServerClient();
  if (!supabase || !code) {
    return NextResponse.redirect(new URL("/auth/verified?error=link", url.origin));
  }

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(new URL("/auth/verified?error=link", url.origin));
  }

  // Password recovery has its own next step — go straight to the new-password form.
  if (next === "/auth/reset-password") {
    return NextResponse.redirect(new URL(next, url.origin));
  }

  // Email confirmation: show a clear success state before continuing.
  const confirmed = new URL("/auth/verified", url.origin);
  confirmed.searchParams.set("next", next);
  return NextResponse.redirect(confirmed);
}
