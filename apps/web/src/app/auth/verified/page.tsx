"use client";

import { Suspense, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { InlineSkeleton } from "@/components/page-loading";

function safeNext(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/create";
  return value;
}

function VerifiedContent() {
  const searchParams = useSearchParams();
  const failed = searchParams.get("error") === "link";
  const next = useMemo(() => safeNext(searchParams.get("next")), [searchParams]);

  if (failed) {
    return (
      <div className="mx-auto w-full max-w-md px-5 py-16 sm:py-24">
        <div className="rounded-[24px] border border-line bg-surface px-7 py-10">
          <span className="flex size-12 items-center justify-center rounded-full bg-yellow font-display text-2xl text-ink">
            !
          </span>
          <h1 className="mt-6 font-display text-3xl leading-tight text-ink">
            That link didn&apos;t work
          </h1>
          <p className="mt-4 text-sm leading-7 text-ink-soft">
            The link may have expired or was already used. Request a fresh one and we&apos;ll take
            you straight back here.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/login"
              className="rounded-full bg-accent px-6 py-3 text-sm font-medium text-white transition hover:bg-accent-deep"
            >
              Back to sign in
            </Link>
            <Link
              href="/forgot-password"
              className="rounded-full border border-line px-6 py-3 text-sm text-ink-soft transition hover:border-accent hover:text-accent"
            >
              Get a new link
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md px-5 py-16 sm:py-24">
      <div className="animate-rise rounded-[24px] border border-line bg-surface px-7 py-10">
        <span className="flex size-12 items-center justify-center rounded-full bg-accent font-display text-2xl text-white">
          ✓
        </span>
        <p className="mt-7 text-[11px] font-medium uppercase tracking-[0.28em] text-accent">
          All set
        </p>
        <h1 className="mt-3 font-display text-3xl leading-tight text-ink">
          Your email is confirmed.
        </h1>
        <p className="mt-4 text-sm leading-7 text-ink-soft">
          Welcome to Lifemori. Your space is ready — start keeping the moments that make their
          life uniquely theirs.
        </p>
        <Link
          href={next}
          className="mt-8 inline-flex rounded-full bg-accent px-7 py-3.5 text-sm font-medium text-white transition hover:-translate-y-0.5 hover:bg-accent-deep"
        >
          Continue to your story
        </Link>
        <p className="mt-6 text-xs leading-6 text-muted">
          You can always come back and add more memories, little by little.
        </p>
      </div>
    </div>
  );
}

export default function VerifiedPage() {
  return (
    <Suspense fallback={<InlineSkeleton label="Checking your verification link…" />}>
      <VerifiedContent />
    </Suspense>
  );
}
