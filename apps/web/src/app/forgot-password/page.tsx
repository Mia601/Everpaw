"use client";

import { useState } from "react";
import Link from "next/link";

import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);

    try {
      const supabase = createSupabaseBrowserClient();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(
          "/auth/reset-password",
        )}`,
      });
      if (resetError) throw new Error(resetError.message);
      setSent(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Couldn't send the reset email. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md px-5 py-16 sm:py-24">
      <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Lifemori</p>
      <h1 className="mt-4 font-display text-3xl text-ink">Reset your password</h1>
      <p className="mt-3 text-sm leading-7 text-muted">
        Enter the email you use for Lifemori and we&apos;ll send you a link to set a new password.
      </p>

      {sent ? (
        <div className="mt-8 rounded-2xl border border-leaf/30 bg-leaf-soft/60 px-5 py-4 text-sm leading-7 text-ink-soft">
          If an account exists for {email}, a reset link is on its way. It expires in about an
          hour.
        </div>
      ) : (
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

          {error ? <p className="text-sm text-accent-deep">{error}</p> : null}

          <button
            type="submit"
            disabled={busy || !email}
            className="w-full rounded-full bg-accent px-4 py-3.5 text-sm font-medium text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Sending…" : "Send reset link"}
          </button>
        </form>
      )}

      <p className="mt-5 text-xs text-muted">
        <Link href="/login" className="underline decoration-line underline-offset-4 hover:text-ink">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}