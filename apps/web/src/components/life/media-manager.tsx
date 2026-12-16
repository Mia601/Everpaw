"use client";

import { Eye, EyeOff, Loader2, Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import type { LifeDetail } from "@everpaw/shared/lib/life/queries";

import { apiFetch } from "@/lib/api-client";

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
  const [items, setItems] = useState<Photo[]>(photos);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function updateVisibility(photo: Photo, visibility: "private" | "public") {
    if (pending) return;
    setPending(`${photo.id}:visibility`);
    setError(null);

    try {
      const response = await apiFetch(`/api/lives/${petId}/media`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mediaId: photo.id, visibility }),
      });
      const json = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !json.ok) throw new Error(json.error || "可见范围没有保存成功");

      setItems((prev) =>
        prev.map((item) =>
          item.id === photo.id
            ? { ...item, visibility, isCover: visibility === "private" ? false : item.isCover }
            : item,
        ),
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "可见范围没有保存成功");
    } finally {
      setPending(null);
    }
  }

  async function updateCover(photo: Photo) {
    if (pending) return;
    setPending(`${photo.id}:cover`);
    setError(null);

    try {
      const response = await apiFetch(`/api/lives/${petId}/cover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mediaId: photo.id }),
      });
      const json = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !json.ok) throw new Error(json.error || "封面没有保存成功");

      setItems((prev) => prev.map((item) => ({ ...item, isCover: item.id === photo.id })));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "封面没有保存成功");
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="rounded-2xl border border-line/80 bg-surface px-5 py-5 text-sm">
      <h2 className="text-xs uppercase tracking-[0.2em] text-muted">Photos</h2>

      <p className="mt-3 text-xs leading-6 text-muted">
        {isPublic
          ? "主页已公开。只有标记为公开的照片会被访客看到，封面也只在公开的照片里选择。"
          : "主页目前是私密的。公开主页后，这些设置才会生效。"}
      </p>

      {items.length === 0 ? (
        <p className="mt-4 text-xs leading-6 text-muted">
          还没有照片。可以在创建流程或 Life Studio 里添加。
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
                      alt={photo.alt ?? "宠物照片"}
                      className="size-full object-cover"
                    />
                  )}
                  {photo.isCover ? (
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-white/85 px-2 py-0.5 text-[10px] text-accent-deep">
                      封面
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
                    {photo.visibility === "public" ? "公开中" : "仅自己"}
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
                    {photo.isCover ? "当前封面" : "设为封面"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {error ? <p className="mt-3 text-xs leading-6 text-accent-deep">{error}</p> : null}
    </section>
  );
}