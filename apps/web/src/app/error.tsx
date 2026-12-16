"use client";

import { useEffect } from "react";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[web] page error", error);
  }, [error]);

  return (
    <div className="mx-auto max-w-2xl px-5 py-24 sm:px-8">
      <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Something went quiet</p>
      <h1 className="mt-3 font-display text-3xl text-ink">This page didn&apos;t load</h1>
      <p className="mt-4 text-sm leading-7 text-ink-soft">
        Nothing you saved was lost. You can try opening this page again.
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-7 inline-flex rounded-full bg-accent px-5 py-3 text-sm font-medium text-white transition hover:bg-accent-deep"
      >
        Try again
      </button>
    </div>
  );
}