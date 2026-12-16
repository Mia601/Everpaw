import Link from "next/link";

import { UserMenu } from "@/components/user-menu";
import { getCurrentUser } from "@/lib/supabase/server";

export async function SiteHeader() {
  const user = await getCurrentUser();

  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-8">
        <Link href="/" className="group flex items-baseline gap-2">
          <span className="font-display text-xl tracking-tight text-ink">Everpaw</span>
          <span className="hidden text-[11px] uppercase tracking-[0.18em] text-muted sm:inline">
            Every Paw Has a Story
          </span>
        </Link>

        <nav className="flex items-center gap-0.5 text-sm sm:gap-2">
          <Link
            href="/discover"
            className="rounded-full px-3 py-2 text-ink-soft transition hover:bg-accent-soft/60 hover:text-ink"
          >
            Discover
          </Link>
          {user ? (
            <>
              <Link
                href="/my-lives"
                className="hidden rounded-full px-3 py-2 text-ink-soft transition hover:bg-accent-soft/60 hover:text-ink sm:inline-flex"
              >
                My Lives
              </Link>
              <Link
                href="/create"
                className="rounded-full bg-accent px-4 py-2 font-medium text-white transition hover:bg-accent-deep"
              >
                New Life
              </Link>
              <UserMenu email={user.email ?? ""} />
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="rounded-full px-3 py-2 text-ink-soft transition hover:bg-accent-soft/60 hover:text-ink"
              >
                Sign in
              </Link>
              <Link
                href="/signup"
                className="rounded-full bg-accent px-4 py-2 font-medium text-white transition hover:bg-accent-deep"
              >
                Start free
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}