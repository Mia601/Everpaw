"use client";

import { Eye, EyeOff, Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { apiFetch } from "@/lib/api-client";

type Visibility = "private" | "public";

export function LifeActions({
  petId,
  visibility,
  name,
}: {
  petId: string;
  visibility: Visibility;
  name: string | null;
}) {
  const router = useRouter();
  const [current, setCurrent] = useState<Visibility>(visibility);
  const [pending, setPending] = useState<"visibility" | "delete" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggleVisibility() {
    if (pending) return;
    const next: Visibility = current === "public" ? "private" : "public";
    setPending("visibility");
    setError(null);

    try {
      const response = await apiFetch(`/api/lives/${petId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visibility: next }),
      });
      const json = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !json.ok) throw new Error(json.error || "Couldn't save the visibility setting");

      setCurrent(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the visibility setting");
    } finally {
      setPending(null);
    }
  }

  async function remove() {
    if (pending) return;
    setPending("delete");
    setError(null);

    try {
      const response = await apiFetch(`/api/lives/${petId}`, { method: "DELETE" });
      const json = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !json.ok) throw new Error(json.error || "Couldn't delete this. Please try again.");

      router.replace("/my-lives");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't delete this. Please try again.");
      setPending(null);
    }
  }

  return (
    <section className="rounded-2xl border border-line/80 bg-surface px-5 py-5 text-sm">
      <h2 className="text-xs uppercase tracking-[0.2em] text-muted">Privacy</h2>

      <p className="mt-3 text-xs leading-6 text-muted">
        {current === "public"
          ? "Anyone with the link can see this page. Health records stay private."
          : "Only you can see this profile right now. When you make it public, its photos and videos become public too."}
      </p>

      <button
        type="button"
        onClick={() => void toggleVisibility()}
        disabled={pending !== null}
        className="mt-3 inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-xs text-ink-soft transition hover:border-accent/45 hover:text-ink disabled:opacity-50"
      >
        {pending === "visibility" ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : current === "public" ? (
          <EyeOff className="size-3.5" />
        ) : (
          <Eye className="size-3.5" />
        )}
        {current === "public" ? "Make private" : "Make public"}
      </button>

      <div className="mt-5 border-t border-line/70 pt-4">
        {confirming ? (
          <div>
            <p className="text-xs leading-6 text-ink-soft">
              Deleting removes {name ?? "this life"}&apos;s identity, current state, photos and
              videos. This cannot be undone.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void remove()}
                disabled={pending !== null}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-deep disabled:opacity-50"
              >
                {pending === "delete" ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Trash2 className="size-3.5" />
                )}
                Delete permanently
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={pending !== null}
                className="text-xs text-muted underline decoration-line underline-offset-4 transition hover:text-ink disabled:opacity-50"
              >
                Keep it
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setConfirming(true);
            }}
            className="inline-flex items-center gap-2 text-xs text-muted transition hover:text-ink"
          >
            <Trash2 className="size-3.5" />
            Delete this life
          </button>
        )}
      </div>

      {error ? <p className="mt-3 text-xs leading-6 text-accent-deep">{error}</p> : null}
    </section>
  );
}
