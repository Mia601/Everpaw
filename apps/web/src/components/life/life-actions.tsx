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
      if (!response.ok || !json.ok) throw new Error(json.error || "可见性没有保存成功");

      setCurrent(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "可见性没有保存成功");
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
      if (!response.ok || !json.ok) throw new Error(json.error || "删除失败，请稍后再试");

      router.replace("/my-lives");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败，请稍后再试");
      setPending(null);
    }
  }

  return (
    <section className="rounded-2xl border border-line/80 bg-surface px-5 py-5 text-sm">
      <h2 className="text-xs uppercase tracking-[0.2em] text-muted">Privacy</h2>

      <p className="mt-3 text-xs leading-6 text-muted">
        {current === "public"
          ? "任何人拿到链接都能浏览这份主页，健康类记录不会公开。"
          : "目前只有你自己能看到这份档案。公开后，它的照片和视频也会一起公开。"}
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
        {current === "public" ? "设为私密" : "公开主页"}
      </button>

      <div className="mt-5 border-t border-line/70 pt-4">
        {confirming ? (
          <div>
            <p className="text-xs leading-6 text-ink-soft">
              删除后，「{name ?? "这个数字生命"}」的身份、当前状态、照片和视频都会一起移除，无法恢复。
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
                确认删除
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={pending !== null}
                className="text-xs text-muted underline decoration-line underline-offset-4 transition hover:text-ink disabled:opacity-50"
              >
                再想想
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
            删除这个数字生命
          </button>
        )}
      </div>

      {error ? <p className="mt-3 text-xs leading-6 text-accent-deep">{error}</p> : null}
    </section>
  );
}
