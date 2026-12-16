"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (password !== confirm) {
      setError("Those passwords don't match.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw new Error(updateError.message);

      router.replace("/my-lives");
      router.refresh();
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Couldn't update your password.";
      setError(
        /session|token/i.test(raw)
          ? "This reset link has expired. Request a new one from the sign-in page."
          : raw,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md px-5 py-16 sm:py-24">
      <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Lifemori</p>
      <h1 className="mt-4 font-display text-3xl text-ink">Set a new password</h1>
      <p className="mt-3 text-sm leading-7 text-muted">
        Choose a password you&apos;ll remember. At least 6 characters.
      </p>

      <form onSubmit={submit} className="mt-8 space-y-4">
        <label className="block">
          <span className="text-xs text-muted">New password</span>
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            className="mt-1.5 w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink outline-none transition focus:border-accent/60"
          />
        </label>

        <label className="block">
          <span className="text-xs text-muted">Confirm password</span>
          <input
            type="password"
            required
            minLength={6}
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            autoComplete="new-password"
            className="mt-1.5 w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink outline-none transition focus:border-accent/60"
          />
        </label>

        {error ? <p className="text-sm text-accent-deep">{error}</p> : null}

        <button
          type="submit"
          disabled={busy || password.length < 6 || !confirm}
          className="w-full rounded-full bg-accent px-4 py-3.5 text-sm font-medium text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "Saving…" : "Save new password"}
        </button>
      </form>

      <p className="mt-5 text-xs text-muted">
        <Link
          href="/forgot-password"
          className="underline decoration-line underline-offset-4 hover:text-ink"
        >
          Request a new link
        </Link>
      </p>
    </div>
  );
}