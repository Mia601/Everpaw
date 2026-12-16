import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-2xl px-5 py-24 sm:px-8">
      <p className="text-[11px] uppercase tracking-[0.28em] text-accent">404</p>
      <h1 className="mt-3 font-display text-3xl text-ink">We couldn&apos;t find that page</h1>
      <p className="mt-4 text-sm leading-7 text-ink-soft">
        The link may be old, or this life may have been made private.
      </p>
      <div className="mt-7 flex flex-wrap gap-3">
        <Link
          href="/discover"
          className="rounded-full bg-accent px-5 py-3 text-sm font-medium text-white transition hover:bg-accent-deep"
        >
          Browse public stories
        </Link>
        <Link
          href="/"
          className="rounded-full border border-line px-5 py-3 text-sm text-ink-soft transition hover:border-accent/40 hover:text-ink"
        >
          Back home
        </Link>
      </div>
    </div>
  );
}