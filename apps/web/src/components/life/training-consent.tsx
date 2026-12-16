"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

import {
  TRAINING_POLICY_POINTS,
  TRAINING_POLICY_SUMMARY,
} from "@everpaw/shared/lib/training/policy";
import { apiFetch } from "@/lib/api-client";
import { useToast } from "@/components/toast-provider";

export function TrainingConsent({
  petId,
  initialGranted,
}: {
  petId: string;
  initialGranted: boolean;
}) {
  const toast = useToast();
  const [granted, setGranted] = useState(initialGranted);
  const [saving, setSaving] = useState(false);

  async function update(next: boolean) {
    setSaving(true);
    try {
      const response = await apiFetch(`/api/lives/${petId}/consent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ granted: next }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error ?? "Couldn't save. Please try again.");
      }
      setGranted(Boolean(data.consent?.granted));
      toast.success(next ? "Training data is on" : "Training data is off");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Couldn't save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-line/80 bg-surface px-5 py-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xs uppercase tracking-[0.2em] text-muted">Training Data</h2>
          <p className="mt-3 text-sm leading-6 text-ink-soft">
            Allow Lifemori to use this pet&apos;s records, de-identified, to improve how well it
            understands.
          </p>
        </div>
        <button
          type="button"
          onClick={() => update(!granted)}
          disabled={saving}
          aria-pressed={granted}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
            granted ? "bg-leaf" : "bg-line"
          }`}
        >
          <span
            className={`inline-block size-5 rounded-full bg-white shadow-sm transition-transform ${
              granted ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </button>
      </div>

      <p className="mt-4 text-xs leading-6 text-muted">{TRAINING_POLICY_SUMMARY}</p>

      <ul className="mt-3 space-y-2 text-xs leading-6 text-muted">
        {TRAINING_POLICY_POINTS.map((point) => (
          <li key={point} className="flex gap-2">
            <span className="mt-2.5 size-1 shrink-0 rounded-full bg-accent/60" />
            <span>{point}</span>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex items-center gap-2 text-xs">
        {saving ? (
          <span className="inline-flex items-center gap-1.5 text-muted">
            <Loader2 className="size-3.5 animate-spin" /> Saving
          </span>
        ) : (
          <span className={granted ? "text-leaf" : "text-muted"}>
            {granted ? "On: future records can join the training candidate set" : "Off: no training samples are collected"}
          </span>
        )}
      </div>
    </section>
  );
}
