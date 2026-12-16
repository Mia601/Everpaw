"use client";

import { Eye, EyeOff, Loader2, Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import type { LifeDetail } from "@everpaw/shared/lib/life/queries";

import { apiFetch } from "@/lib/api-client";
import { useToast } from "@/components/toast-provider";

type Photo = LifeDetail["photos"][number];

/** 主人逐张控制照片/视频的公开范围，并指定公开主页的封面 */
export function MediaManager({
  petId,
  photos,
  isPublic,
}: {
  petId: string;
  photos: Photo[];
  isPublic: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [items, setItems] = useState<Photo[]>(photos);
  const [pending, setPending] = useState<string | null>(null);

  async function updateVisibility(photo: Photo, visibility: "private" | "public") {
    if (pending) return;
    setPending(`${photo.id}:visibility`);

    try {
      const response = await apiFetch(`/api/lives/${petId}/media`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mediaId: photo.id, visibility }),
      });
      const json = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !json.ok) throw new Error(json.error || "Couldn't save the visibility setting");

      setItems((prev) =>
        prev.map((item) =>
          item.id === photo.id
            ? { ...item, visibility, isCover: visibility === "private" ? false : item.isCover }
            : item,
        ),
      );
      router.refresh();
      toast.success(visibility === "public" ? "Photo is now public" : "Photo is private again");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save the visibility setting");
    } finally {
      setPending(null);
    }
  }

  async function updateCover(photo: Photo) {
    if (pending) return;
    setPending(`${photo.id}:cover`);

    try {
      const response = await apiFetch(`/api/lives/${petId}/cover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mediaId: photo.id }),
      });
      const json = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !json.ok) throw new Error(json.error || "Couldn't save the cover");

      setItems((prev) => prev.map((item) => ({ ...item, isCover: item.id === photo.id })));
      router.refresh();
      toast.success("Cover photo updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save the cover");
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="rounded-2xl border border-line/80 bg-surface px-5 py-5 text-sm">
      <h2 className="text-xs uppercase tracking-[0.2em] text-muted">Photos</h2>

      <p className="mt-3 text-xs leading-6 text-muted">
        {isPublic
          ? "This page is public. Visitors only see photos marked public, and the cover can only be chosen from public media."
          : "This page is private right now. These settings apply once you make it public."}
      </p>

      {items.length === 0 ? (
        <p className="mt-4 text-xs leading-6 text-muted">
          No photos yet. Add some when you create the life or in Life Studio.
        </p>
      ) : (
        <ul className="mt-4 grid grid-cols-2 gap-3">
          {items.map((photo) => {
            const busy = pending?.startsWith(`${photo.id}:`) ?? false;
            return (
              <li key={photo.id} className="overflow-hidden rounded-xl border border-line/70">
                <div className="relative aspect-square bg-accent-soft/50">
                  {photo.kind === "video" ? (
                    <video
                      src={photo.url}
                      muted
                      playsInline
                      preload="metadata"
                      className="size-full object-cover"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={photo.url}
                      alt={photo.alt ?? "Pet photo"}
                      className="size-full object-cover"
                    />
                  )}
                  {photo.isCover ? (
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-white/85 px-2 py-0.5 text-[10px] text-accent-deep">
                      Cover
                    </span>
                  ) : null}
                </div>

                <div className="space-y-1.5 bg-surface px-2 py-2">
                  <button
                    type="button"
                    onClick={() =>
                      void updateVisibility(photo, photo.visibility === "public" ? "private" : "public")
                    }
                    disabled={pending !== null}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-line px-2 py-1.5 text-[11px] text-ink-soft transition hover:border-accent/45 hover:text-ink disabled:opacity-50"
                  >
                    {busy && pending?.endsWith("visibility") ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : photo.visibility === "public" ? (
                      <Eye className="size-3" />
                    ) : (
                      <EyeOff className="size-3" />
                    )}
                    {photo.visibility === "public" ? "Public" : "Only you"}
                  </button>

                  <button
                    type="button"
                    onClick={() => void updateCover(photo)}
                    disabled={pending !== null || photo.isCover || photo.visibility !== "public"}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-full px-2 py-1.5 text-[11px] text-muted transition hover:text-ink disabled:opacity-40"
                  >
                    {busy && pending?.endsWith("cover") ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Star className="size-3" />
                    )}
                    {photo.isCover ? "Current cover" : "Set as cover"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}