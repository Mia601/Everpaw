"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { InlineSkeleton } from "@/components/page-loading";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

function safeNext(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/create";
  return value;
}

function SignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNext(searchParams.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);

    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
        },
      });
      if (signUpError) throw new Error(signUpError.message);

      if (!data.session) {
        setNotice("Verification email sent. Confirm your address, then come back and sign in.");
        return;
      }

      router.replace(next);
      router.refresh();
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Couldn't create your account. Please try again.";
      const friendly = /already registered|already exists/i.test(raw)
        ? "There's already an account with this email. Try signing in instead."
        : /at least 6 characters/i.test(raw)
          ? "Passwords need at least 6 characters."
          : raw;
      setError(friendly);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md px-5 py-16 sm:py-24">
      <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Lifemori</p>
      <h1 className="mt-4 font-display text-3xl text-ink">Make room for them</h1>
      <p className="mt-3 text-sm leading-7 text-muted">
        Create an account, then introduce your pet the way you would to a friend. No forms.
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
            minLength={6}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            placeholder="At least 6 characters"
            className="mt-1.5 w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink outline-none transition placeholder:text-muted/60 focus:border-accent/60"
          />
        </label>

        {error ? <p className="text-sm text-accent-deep">{error}</p> : null}
        {notice ? <p className="text-sm leading-6 text-leaf">{notice}</p> : null}

        <button
          type="submit"
          disabled={busy || !email || password.length < 6}
          className="w-full rounded-full bg-accent px-4 py-3.5 text-sm font-medium text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "Creating your account…" : "Create account"}
        </button>
      </form>

      <p className="mt-5 text-xs text-muted">
        Already have an account?{" "}
        <Link href="/login" className="text-accent underline decoration-line underline-offset-4">
          Sign in
        </Link>
      </p>

      <p className="mt-8 text-xs leading-6 text-muted">
        By continuing you understand that Lifemori records observations described by owners.
        Health-related content is not a diagnosis or medical advice.
      </p>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense fallback={<InlineSkeleton label="Opening the sign-up page…" />}>
      <SignupForm />
    </Suspense>
  );
}