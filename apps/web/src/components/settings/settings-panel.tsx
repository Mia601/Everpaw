"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import type { LifeCard } from "@everpaw/shared/lib/life/queries";
import {
  formatDate,
  type WeightUnitPreference,
} from "@everpaw/shared/lib/utils";

import { apiFetch } from "@/lib/api-client";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type Props = {
  email: string | null;
  initialDisplayName: string | null;
  memberSince: string | null;
  initialWeightUnit: WeightUnitPreference;
  lives: LifeCard[];
  livesError?: string | null;
  profileError?: string | null;
};

const inputClass =
  "mt-1.5 w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink outline-none transition placeholder:text-muted/60 focus:border-accent/60";

const primaryButton =
  "inline-flex items-center justify-center rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-50";

export function SettingsPanel({
  email,
  initialDisplayName,
  memberSince,
  initialWeightUnit,
  lives,
  livesError = null,
  profileError = null,
}: Props) {
  const router = useRouter();

  const [displayName, setDisplayName] = useState(initialDisplayName ?? "");
  const [savingName, setSavingName] = useState(false);
  const [nameNotice, setNameNotice] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const [weightUnit, setWeightUnit] = useState<WeightUnitPreference>(initialWeightUnit);
  const [savingUnit, setSavingUnit] = useState(false);
  const [unitNotice, setUnitNotice] = useState<string | null>(null);
  const [unitError, setUnitError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportedAt, setExportedAt] = useState<string | null>(null);

  const [signingOut, setSigningOut] = useState(false);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setNameError(null);
    setNameNotice(null);
    setSavingName(true);

    try {
      const response = await apiFetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: displayName.trim() || null }),
      });
      const json = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !json.ok) throw new Error(json.error || "Couldn't save your profile");

      setNameNotice("Saved.");
      router.refresh();
    } catch (err) {
      setNameError(err instanceof Error ? err.message : "Couldn't save your profile");
    } finally {
      setSavingName(false);
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordNotice(null);

    if (!email) {
      setPasswordError("This account has no email on file.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Those new passwords don't match.");
      return;
    }

    setSavingPassword(true);
    try {
      const supabase = createSupabaseBrowserClient();

      // Re-authenticate first: a stolen session shouldn't be able to change the password.
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password: currentPassword,
      });
      if (signInError) throw new Error("Your current password doesn't match.");

      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) throw new Error(updateError.message);

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordNotice("Password updated.");
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : "Couldn't update your password");
    } finally {
      setSavingPassword(false);
    }
  }

  async function changeWeightUnit(next: WeightUnitPreference) {
    if (savingUnit || next === weightUnit) return;
    setUnitError(null);
    setUnitNotice(null);
    setSavingUnit(true);

    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.updateUser({ data: { weight_unit: next } });
      if (error) throw new Error(error.message);

      setWeightUnit(next);
      setUnitNotice(`Weights will now be shown in ${next}.`);
      router.refresh();
    } catch (err) {
      setUnitError(err instanceof Error ? err.message : "Couldn't save this preference");
    } finally {
      setSavingUnit(false);
    }
  }

  async function exportData() {
    setExportError(null);
    setExporting(true);

    try {
      const response = await apiFetch("/api/account/export");
      if (!response.ok) {
        const json = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(json?.error || "Couldn't prepare your export");
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `lifemori-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);

      setExportedAt(new Date().toISOString());
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Couldn't prepare your export");
    } finally {
      setExporting(false);
    }
  }

  async function signOut() {
    setSigningOut(true);
    try {
      await createSupabaseBrowserClient().auth.signOut();
      router.replace("/");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-5 py-14 sm:px-8 sm:py-20">
      <header>
        <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Account</p>
        <h1 className="mt-3 font-display text-4xl text-ink">Settings</h1>
        <p className="mt-3 text-sm leading-7 text-muted">
          Your profile, sign-in, display preferences and a full copy of your data.
        </p>
      </header>

      <div className="mt-10 space-y-6">
        <section className="rounded-[24px] border border-line/80 bg-surface px-5 py-6 sm:px-6">
          <h2 className="font-display text-xl text-ink">Profile</h2>
          <p className="mt-1.5 text-xs leading-6 text-muted">
            Used to greet you inside Lifemori. Your life pages never expose your email.
          </p>
          {profileError ? (
            <p className="mt-3 text-xs text-accent-deep">{profileError}</p>
          ) : null}

          <form onSubmit={saveProfile} className="mt-5 space-y-4">
            <label className="block">
              <span className="text-xs text-muted">Display name</span>
              <input
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                maxLength={60}
                placeholder="How should we call you?"
                className={inputClass}
              />
            </label>

            <div>
              <span className="text-xs text-muted">Email</span>
              <p className="mt-1.5 rounded-xl border border-line/70 bg-background/60 px-4 py-3 text-sm text-ink-soft">
                {email ?? "No email on file"}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted">
                Member since {memberSince ? formatDate(memberSince) : "—"}
              </p>
              <button type="submit" disabled={savingName} className={primaryButton}>
                {savingName ? "Saving…" : "Save profile"}
              </button>
            </div>

            {nameError ? <p className="text-xs text-accent-deep">{nameError}</p> : null}
            {nameNotice ? <p className="text-xs text-leaf">{nameNotice}</p> : null}
          </form>
        </section>

        <section className="rounded-[24px] border border-line/80 bg-surface px-5 py-6 sm:px-6">
          <h2 className="font-display text-xl text-ink">Security</h2>
          <p className="mt-1.5 text-xs leading-6 text-muted">
            Changing your password signs out other devices. Forgot it instead?{" "}
            <Link
              href="/forgot-password"
              className="text-accent underline decoration-line underline-offset-4"
            >
              Send a reset link
            </Link>
            .
          </p>

          <form onSubmit={changePassword} className="mt-5 space-y-4">
            <label className="block">
              <span className="text-xs text-muted">Current password</span>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                autoComplete="current-password"
                className={inputClass}
              />
            </label>

            <label className="block">
              <span className="text-xs text-muted">New password</span>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                placeholder="At least 6 characters"
                className={inputClass}
              />
            </label>

            <label className="block">
              <span className="text-xs text-muted">Confirm new password</span>
              <input
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                className={inputClass}
              />
            </label>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={
                  savingPassword ||
                  !currentPassword ||
                  newPassword.length < 6 ||
                  !confirmPassword
                }
                className={primaryButton}
              >
                {savingPassword ? "Updating…" : "Update password"}
              </button>
            </div>

            {passwordError ? <p className="text-xs text-accent-deep">{passwordError}</p> : null}
            {passwordNotice ? <p className="text-xs text-leaf">{passwordNotice}</p> : null}
          </form>
        </section>

        <section className="rounded-[24px] border border-line/80 bg-surface px-5 py-6 sm:px-6">
          <h2 className="font-display text-xl text-ink">Preferences</h2>
          <p className="mt-1.5 text-xs leading-6 text-muted">
            Weights are always stored in kilograms; this only changes how they are shown to you.
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            {(["kg", "lb"] as const).map((unit) => (
              <button
                key={unit}
                type="button"
                onClick={() => void changeWeightUnit(unit)}
                disabled={savingUnit}
                aria-pressed={weightUnit === unit}
                className={
                  weightUnit === unit
                    ? "rounded-full bg-accent px-4 py-2 text-sm text-white"
                    : "rounded-full border border-line px-4 py-2 text-sm text-ink-soft transition hover:border-accent/45 hover:text-ink disabled:opacity-50"
                }
              >
                {unit === "kg" ? "Kilograms (kg)" : "Pounds (lb)"}
              </button>
            ))}
          </div>

          {unitError ? <p className="mt-3 text-xs text-accent-deep">{unitError}</p> : null}
          {unitNotice ? <p className="mt-3 text-xs text-leaf">{unitNotice}</p> : null}
        </section>

        <section className="rounded-[24px] border border-line/80 bg-surface px-5 py-6 sm:px-6">
          <h2 className="font-display text-xl text-ink">Privacy</h2>
          <p className="mt-1.5 text-xs leading-6 text-muted">
            Visibility is controlled per life: a public page only shows what you choose, while
            health records, weight history and raw inputs stay private. Each life also has its own
            training-data consent.
          </p>

          {livesError ? (
            <p className="mt-4 text-sm text-accent-deep">{livesError}</p>
          ) : lives.length === 0 ? (
            <p className="mt-4 text-sm text-muted">You don&apos;t have any lives yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-line/70">
              {lives.map((life) => (
                <li key={life.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm text-ink">{life.name ?? "Unnamed"}</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {life.visibility === "public" ? "Public page" : "Private"} · updated{" "}
                      {formatDate(life.updated_at)}
                    </p>
                  </div>
                  <Link
                    href={`/life/${life.id}/home`}
                    className="rounded-full border border-line px-4 py-1.5 text-xs text-ink-soft transition hover:border-accent/45 hover:text-ink"
                  >
                    Manage visibility
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-[24px] border border-line/80 bg-surface px-5 py-6 sm:px-6">
          <h2 className="font-display text-xl text-ink">Your data</h2>
          <p className="mt-1.5 text-xs leading-6 text-muted">
            Download everything Lifemori stores for this account: profile, every life, identity,
            appearance, moments, inputs, weights, health observations, preferences, snapshots,
            training consents and AI usage logs. Photos and videos are included as metadata with
            temporary download links (valid for one hour).
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void exportData()}
              disabled={exporting}
              className={primaryButton}
            >
              {exporting ? "Preparing your export…" : "Export my data (JSON)"}
            </button>
            {exportedAt ? (
              <span className="text-xs text-muted">
                Exported {formatDate(exportedAt, true)}
              </span>
            ) : null}
          </div>

          {exportError ? <p className="mt-3 text-xs text-accent-deep">{exportError}</p> : null}
        </section>

        <section className="rounded-[24px] border border-line/80 bg-surface px-5 py-6 sm:px-6">
          <h2 className="font-display text-xl text-ink">Account</h2>
          <p className="mt-1.5 text-xs leading-6 text-muted">
            Signed in as {email ?? "an account without email"}. Account deletion isn&apos;t
            available in the app yet — use the export above if you want a copy of everything
            first.
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={signingOut}
            className="mt-4 rounded-full border border-line px-5 py-2.5 text-sm text-ink-soft transition hover:border-accent/45 hover:text-ink disabled:opacity-50"
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </section>
      </div>
    </div>
  );
}