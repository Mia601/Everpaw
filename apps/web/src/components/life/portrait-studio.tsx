"use client";

import { Loader2, Sparkles, Star, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { apiFetch } from "@/lib/api-client";

type Generation = {
  id: string;
  status: string;
  output_path: string | null;
  rating: number | null;
  error_code: string | null;
  attempts: number;
  created_at: string;
  completed_at: string | null;
};

type SourcePhoto = { id: string; url: string; kind: string };

const STATUS_LABEL: Record<string, string> = {
  queued: "Queued",
  processing: "Bringing them to life…",
  succeeded: "Ready",
  failed: "Didn't work out",
  canceled: "Canceled",
};

function Unavailable() {
  return (
    <div className="rounded-[24px] border border-dashed border-line bg-surface/60 px-6 py-14 text-center sm:px-10">
      <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent-soft/60">
        <Sparkles className="size-5 text-accent-deep" />
      </span>
      <h2 className="mt-5 font-display text-2xl text-ink">Portraits are coming soon</h2>
      <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-muted">
        This feature isn&apos;t available yet. Their photos and memories are safe and untouched —
        check back once portraits are ready.
      </p>
      <span className="mt-6 inline-block rounded-full border border-line bg-surface px-4 py-1.5 text-xs text-muted">
        Currently unavailable
      </span>
    </div>
  );
}

function GenerationCard({
  generation,
  canManage,
  onChanged,
  petId,
}: {
  generation: Generation;
  canManage: boolean;
  onChanged: () => void;
  petId: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function action(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`/api/lives/${petId}/portrait/${generation.id}${path}`, {
        method: "POST",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !json.ok) throw new Error(json.error || "Something went wrong");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`/api/lives/${petId}/portrait/${generation.id}`, {
        method: "DELETE",
      });
      const json = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !json.ok) throw new Error(json.error || "Couldn't remove the portrait");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove the portrait");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-[20px] border border-line/80 bg-surface px-5 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-ink">
            {STATUS_LABEL[generation.status] ?? generation.status}
          </p>
          <p className="mt-1 text-[11px] text-muted">
            {new Date(generation.created_at).toLocaleString("en-US")}
            {generation.attempts > 1 ? ` · attempt ${generation.attempts}` : ""}
          </p>
        </div>
        <span className="rounded-full bg-accent-soft/50 px-3 py-1 text-[10px] uppercase tracking-[0.12em] text-accent-deep">
          AI-generated
        </span>
      </div>

      {generation.status === "failed" ? (
        <p className="mt-3 text-xs text-muted">
          {generation.error_code ?? "The generation didn't finish."}
        </p>
      ) : null}

      {generation.status === "queued" || generation.status === "processing" ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => action("/status")}
          className="mt-4 inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-xs text-ink-soft transition hover:border-accent/45 disabled:opacity-50"
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
          Check status
        </button>
      ) : null}

      {generation.status === "failed" && canManage ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => action("/retry")}
          className="mt-4 rounded-full bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-deep disabled:opacity-50"
        >
          Try again
        </button>
      ) : null}

      {generation.status === "succeeded" && canManage ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                disabled={busy}
                aria-label={`Rate ${value} stars`}
                onClick={() => action("/rating", { rating: value })}
                className="disabled:opacity-50"
              >
                <Star
                  className={`size-4 ${generation.rating && value <= generation.rating ? "fill-accent text-accent" : "text-line"}`}
                />
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={remove}
            className="inline-flex items-center gap-1.5 text-xs text-muted transition hover:text-accent disabled:opacity-50"
          >
            <Trash2 className="size-3.5" /> Remove
          </button>
        </div>
      ) : null}

      {error ? <p className="mt-3 text-xs text-accent-deep">{error}</p> : null}
    </li>
  );
}

/** Living Portrait 交互骨架：选源照片 → 生成 → 状态 → 预览 / 评分 / 删除。
 *  unavailable=true 时所有生成入口禁用，只显示说明，绝不展示伪造结果。 */
export function PortraitStudio({
  petId,
  canManage,
  available,
  initialGenerations,
  sourcePhotos,
}: {
  petId: string;
  canManage: boolean;
  available: boolean;
  initialGenerations: Generation[];
  sourcePhotos: SourcePhoto[];
}) {
  const router = useRouter();
  const [generations, setGenerations] = useState(initialGenerations);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const imageSources = useMemo(
    () => sourcePhotos.filter((photo) => photo.kind === "image"),
    [sourcePhotos],
  );

  function refresh() {
    apiFetch(`/api/lives/${petId}/portrait`)
      .then((r) => r.json())
      .then((json) => {
        if (json?.ok && Array.isArray(json.generations)) setGenerations(json.generations);
      })
      .catch(() => {});
    router.refresh();
  }

  async function create() {
    if (!selected || busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`/api/lives/${petId}/portrait`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceMediaId: selected }),
      });
      const json = (await response.json()) as {
        ok: boolean;
        error?: string;
        nextAvailableAt?: string | null;
      };
      if (!response.ok || !json.ok) {
        if (json.nextAvailableAt) {
          throw new Error(
            `You've reached the portrait limit. Next available: ${new Date(json.nextAvailableAt).toLocaleString("en-US")}`,
          );
        }
        throw new Error(json.error || "Couldn't start the portrait");
      }
      setSelected(null);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't start the portrait");
    } finally {
      setBusy(false);
    }
  }

  if (!available) return <Unavailable />;

  return (
    <div className="space-y-8">
      {canManage ? (
        <section className="rounded-[24px] border border-line/80 bg-surface px-6 py-7 sm:px-8">
          <p className="text-[11px] uppercase tracking-[0.22em] text-accent">Start a portrait</p>
          <h2 className="mt-2 font-display text-2xl text-ink">Choose a photo</h2>
          {imageSources.length === 0 ? (
            <p className="mt-4 text-sm leading-7 text-muted">
              Add a photo first, then you can turn it into a portrait.
            </p>
          ) : (
            <>
              <div className="mt-5 grid grid-cols-3 gap-3 sm:grid-cols-5">
                {imageSources.map((photo) => (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() => setSelected(photo.id)}
                    aria-label="Choose this photo"
                    className={`aspect-square overflow-hidden rounded-xl border-2 transition ${
                      selected === photo.id ? "border-accent" : "border-transparent hover:border-line"
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.url} alt="" className="size-full object-cover" />
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={!selected || busy}
                onClick={create}
                className="mt-6 inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-xs font-medium text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                Create portrait
              </button>
              <p className="mt-3 text-[11px] leading-5 text-muted">
                Up to 4 portraits a month, 2 a day. Generated portraits are always labelled and
                never added to their real memories.
              </p>
            </>
          )}
          {error ? <p className="mt-4 text-xs text-accent-deep">{error}</p> : null}
        </section>
      ) : null}

      <section>
        <h2 className="text-[11px] uppercase tracking-[0.24em] text-accent">Portraits</h2>
        {generations.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-dashed border-line bg-surface/60 px-5 py-8 text-center text-sm text-muted">
            No portraits yet
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {generations.map((generation) => (
              <GenerationCard
                key={generation.id}
                generation={generation}
                canManage={canManage}
                onChanged={refresh}
                petId={petId}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
