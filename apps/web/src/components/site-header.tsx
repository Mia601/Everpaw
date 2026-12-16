import Link from "next/link";

import { LifemoriLogo } from "@/components/lifemori-logo";
import { UserMenu } from "@/components/user-menu";
import { getCurrentUser } from "@/lib/supabase/server";

export async function SiteHeader() {
  const user = await getCurrentUser();

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-8">
        <LifemoriLogo />

        <nav className="flex items-center gap-0.5 text-sm sm:gap-2">
          <Link
            href="/discover"
            className="rounded-full px-3 py-2 text-ink-soft transition hover:bg-peach/50 hover:text-accent"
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
                className="rounded-full px-3 py-2 text-ink-soft transition hover:bg-peach/50 hover:text-accent"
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