"use client";

import { Check, Loader2, Sparkles, Star, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { apiFetch } from "@/lib/api-client";
import { useToast } from "@/components/toast-provider";

export type MemoryCardData = {
  id: string;
  title: string;
  description: string | null;
  occurredAt: string;
  visibility: "private" | "public";
  isFeatured: boolean;
  sourceText: string | null;
  dateLabel: string;
};

/**
 * 一条生命记忆：主人可以改可见性、标记里程碑、删除，并回看原始输入。
 * 所有改动都走服务端接口，成功后刷新服务端数据，不做本地假更新。
 */
export function MemoryCard({
  petId,
  memory,
  canManage,
}: {
  petId: string;
  memory: MemoryCardData;
  canManage: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [visibility, setVisibility] = useState(memory.visibility);
  const [featured, setFeatured] = useState(memory.isFeatured);
  const [showSource, setShowSource] = useState(false);
  const [busy, setBusy] = useState<"visibility" | "featured" | "delete" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function patch(body: Record<string, unknown>, action: "visibility" | "featured") {
    if (busy) return false;
    setBusy(action);
    try {
      const response = await apiFetch(`/api/lives/${petId}/memories/${memory.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !json.ok) throw new Error(json.error || "Couldn't update this memory");
      router.refresh();
      toast.success(action === "visibility" ? "Memory visibility updated" : "Milestone updated");
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't update this memory");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (busy) return;
    setBusy("delete");
    try {
      const response = await apiFetch(`/api/lives/${petId}/memories/${memory.id}`, {
        method: "DELETE",
      });
      const json = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !json.ok) throw new Error(json.error || "Couldn't delete this memory");
      router.refresh();
      toast.success("Memory deleted");
      setBusy(null);
      setConfirmDelete(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't delete this memory");
      setBusy(null);
      setConfirmDelete(false);
    }
  }

  return (
    <article className="lift rounded-2xl border border-line/80 bg-surface px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] text-accent-deep">
          {featured ? <Star className="size-3 fill-current" /> : null}
          {memory.title}
        </span>
        <span className="text-[11px] text-muted">{memory.dateLabel}</span>
      </div>

      <p className="mt-2 text-sm leading-7 text-ink-soft">
        {memory.description ?? "The owner left a memory here."}
      </p>

      {canManage ? (
        <>
          {memory.sourceText ? (
            <div className="mt-2">
              <button
                type="button"
                onClick={() => setShowSource((value) => !value)}
                className="text-[11px] text-muted underline decoration-line underline-offset-4 transition hover:text-ink"
              >
                {showSource ? "Hide what you said" : "From your words"}
              </button>
              {showSource ? (
                <p className="mt-1.5 rounded-xl bg-background/70 px-3 py-2 text-xs leading-6 text-ink-soft">
                  {memory.sourceText}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line/60 pt-3 text-[11px]">
            <button
              type="button"
              onClick={async () => {
                const next = visibility === "public" ? "private" : "public";
                if (await patch({ visibility: next }, "visibility")) setVisibility(next);
              }}
              disabled={Boolean(busy)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-muted transition hover:border-accent/45 hover:text-ink disabled:opacity-50"
            >
              {busy === "visibility" ? <Loader2 className="size-3 animate-spin" /> : null}
              {visibility === "public" ? "Shared publicly · make private" : "Only you · share publicly"}
            </button>

            <button
              type="button"
              onClick={async () => {
                const next = !featured;
                if (await patch({ is_featured: next }, "featured")) setFeatured(next);
              }}
              disabled={Boolean(busy)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-muted transition hover:border-accent/45 hover:text-ink disabled:opacity-50"
            >
              {busy === "featured" ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Sparkles className="size-3" />
              )}
              {featured ? "Milestone" : "Mark as milestone"}
            </button>

            {confirmDelete ? (
              <span className="inline-flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void remove()}
                  disabled={busy === "delete"}
                  className="inline-flex items-center gap-1 text-accent-deep underline underline-offset-4"
                >
                  {busy === "delete" ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                  Delete for good
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="text-muted underline underline-offset-4"
                >
                  Keep
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                disabled={Boolean(busy)}
                className="inline-flex items-center gap-1 text-muted transition hover:text-accent-deep disabled:opacity-50"
              >
                <Trash2 className="size-3" /> Delete
              </button>
            )}
          </div>
        </>
      ) : null}
    </article>
  );
}