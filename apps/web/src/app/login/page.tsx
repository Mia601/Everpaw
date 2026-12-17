"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { InlineSkeleton } from "@/components/page-loading";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

function safeNext(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/my-lives";
  return value;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNext(searchParams.get("next"));
  const linkProblem = searchParams.get("error") === "link";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    linkProblem ? "That link has expired. Please sign in again or reset your password." : null,
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);

    try {
      const supabase = createSupabaseBrowserClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) throw new Error(signInError.message);

      router.replace(next);
      router.refresh();
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Couldn't sign in. Please try again.";
      const friendly = /Invalid login credentials/i.test(raw)
        ? "That email and password don't match."
        : /Email not confirmed/i.test(raw)
          ? "Your email isn't confirmed yet. Check your inbox for the verification link."
          : raw;
      setError(friendly);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md px-5 py-16 sm:py-24">
      <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Lifemori</p>
      <h1 className="mt-4 font-display text-3xl text-ink">Welcome back</h1>
      <p className="mt-3 text-sm leading-7 text-muted">
        Sign in to pick up where you left off.
      </p>

      <form onSubmit={submit} className="mt-8 space-y-4">
        <label className="block">
          <span className="text-xs text-muted">Email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            placeholder="you@example.com"
            className="mt-1.5 w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink outline-none transition placeholder:text-muted/60 focus:border-accent/60"
          />
        </label>

        <label className="block">
          <span className="text-xs text-muted">Password</span>
          <input
            type="password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            placeholder="Your password"
            className="mt-1.5 w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink outline-none transition placeholder:text-muted/60 focus:border-accent/60"
          />
        </label>

        {error ? <p className="text-sm text-accent-deep">{error}</p> : null}

        <button
          type="submit"
          disabled={busy || !email || !password}
          className="w-full rounded-full bg-accent px-4 py-3.5 text-sm font-medium text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <Link
          href="/forgot-password"
          className="text-muted underline decoration-line underline-offset-4 hover:text-ink"
        >
          Forgot your password?
        </Link>
        <span className="text-muted">
          New here?{" "}
          <Link href="/signup" className="text-accent underline decoration-line underline-offset-4">
            Create an account
          </Link>
        </span>
      </div>

      <p className="mt-8 text-xs leading-6 text-muted">
        By continuing you understand that Lifemori records observations described by owners.
        Health-related content is not a diagnosis or medical advice.
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<InlineSkeleton label="Opening the sign-in page…" />}>
      <LoginForm />
    </Suspense>
  );
}