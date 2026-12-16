"use client";

import {
  ArrowLeft,
  Check,
  History,
  ImagePlus,
  Loader2,
  Pencil,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import type { LifeDetail } from "@everpaw/shared/lib/life/queries";
import type {
  LifeTimeline,
  LifeUpdateItem,
  MemoryAnswer,
  OpenCondition,
  Suggestion,
} from "@everpaw/shared/types/life";
import { formatDate } from "@everpaw/shared/lib/utils";
import { apiFetch } from "@/lib/api-client";

type Attachment = {
  id: string;
  previewUrl: string;
  kind: "image" | "video";
  note: string | null;
};

type StudioMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  tone?: "normal" | "insight";
  answer?: MemoryAnswer;
  attachments?: Attachment[];
  receipts?: string[];
};

type Preview = {
  inputId: string;
  summary: string | null;
  items: LifeUpdateItem[];
  questions: string[];
  safetyFlags: string[];
  confirming: boolean;
  error: string | null;
};

type StudioResponse = {
  ok: boolean;
  error?: string;
  inputId?: string;
  intent?: "update" | "query" | "chat";
  reply?: string;
  summary?: string | null;
  items?: LifeUpdateItem[];
  questions?: string[];
  suggestions?: Suggestion[];
  safety_flags?: string[];
  answer?: MemoryAnswer;
  retryable?: boolean;
};

type ConfirmResponse = {
  ok: boolean;
  error?: string;
  alreadyApplied?: boolean;
  version?: number | null;
  eventCount?: number;
  conditionCount?: number;
  resolvedCount?: number;
  state?: {
    weight: { value: number; unit: string; recorded_at: string } | null;
    deltaKg: number | null;
  };
};

const ACCEPTED_MEDIA: Record<string, { kind: "image" | "video"; maxSize: number }> = {
  "image/jpeg": { kind: "image", maxSize: 8 * 1024 * 1024 },
  "image/png": { kind: "image", maxSize: 8 * 1024 * 1024 },
  "image/webp": { kind: "image", maxSize: 8 * 1024 * 1024 },
  "video/mp4": { kind: "video", maxSize: 50 * 1024 * 1024 },
  "video/quicktime": { kind: "video", maxSize: 50 * 1024 * 1024 },
  "video/webm": { kind: "video", maxSize: 50 * 1024 * 1024 },
};

const INITIAL_SUGGESTIONS: Suggestion[] = [
  { label: "最近记录", prompt: "最近都发生了什么？" },
  { label: "体重变化", prompt: "它的体重变化如何？" },
  { label: "健康观察", prompt: "之前发生过哪些健康问题？" },
];

export function StudioWorkspace({
  life,
  timeline,
}: {
  life: LifeDetail;
  timeline: LifeTimeline | null;
}) {
  const router = useRouter();
  const objectUrls = useRef<string[]>([]);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const petId = life.pet.id;
  const name = life.pet.name;
  const cover = life.photos[0] ?? null;
  const openConditions = life.openConditions;
  const version = timeline?.snapshots[0]?.version ?? null;

  const [messages, setMessages] = useState<StudioMessage[]>(() => [
    {
      id: "welcome",
      role: "assistant",
      text: [
        `我在。${name ? `关于${name}的` : ""}今天，想记点什么？`,
        openConditions.length > 0
          ? `我注意到 ${openConditions.map((item) => item.condition).join("、")} 还在观察中，恢复的时候告诉我。`
          : "也可以问我它的过去，比如「它第一次去公园是什么时候」。",
      ].join(" "),
    },
  ]);
  const [composer, setComposer] = useState("");
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>(INITIAL_SUGGESTIONS);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ text: string; attachments: Attachment[] } | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending, preview]);

  useEffect(() => {
    return () => {
      for (const url of objectUrls.current) URL.revokeObjectURL(url);
      objectUrls.current = [];
    };
  }, []);

  const history = useMemo(
    () =>
      messages
        .filter((message) => message.id !== "welcome")
        .slice(-8)
        .map((message) => ({
          role: message.role,
          text: message.text,
        })),
    [messages],
  );

  async function send(rawText: string, options: { appendUser?: boolean } = {}) {
    if (pending) return;
    if (preview) {
      setError("先确认或取消上面这次的更新，再继续记录。");
      return;
    }

    const text = rawText.trim() || (attachments.length > 0 ? "我刚上传了一张照片。" : "");
    if (!text) return;

    const sentAttachments = attachments;
    setPending(true);
    setError(null);
    setFailed(null);

    if (options.appendUser !== false) {
      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "user",
          text,
          attachments: sentAttachments.length > 0 ? sentAttachments : undefined,
        },
      ]);
      setComposer("");
    }

    try {
      const response = await apiFetch(`/api/lives/${petId}/studio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          history,
          photoNotes: sentAttachments
            .map((item) => item.note)
            .filter((note): note is string => Boolean(note)),
          attachmentIds: sentAttachments.map((item) => item.id),
        }),
      });
      const json = (await response.json()) as StudioResponse;
      if (!response.ok || !json.ok) {
        throw new Error(json.error || "AI 暂时没有理解这段内容");
      }

      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: json.reply ?? "我记下了。",
          answer: json.intent === "query" ? json.answer : undefined,
        },
      ]);

      if (json.intent === "update" && json.inputId && (json.items?.length ?? 0) > 0) {
        setPreview({
          inputId: json.inputId,
          summary: json.summary ?? null,
          items: json.items ?? [],
          questions: json.questions ?? [],
          safetyFlags: json.safety_flags ?? [],
          confirming: false,
          error: null,
        });
      }

      setSuggestions(json.suggestions ?? []);
      setAttachments([]);
    } catch (err) {
      const message = err instanceof Error ? err.message : "AI 暂时没有理解这段内容";
      setError(`${message}。你写的内容已经保留，可以重试。`);
      setFailed({ text, attachments: sentAttachments });
      if (options.appendUser === false) setComposer(text);
    } finally {
      setPending(false);
    }
  }

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || uploading) return;
    const files = Array.from(fileList).slice(0, Math.max(0, 6 - attachments.length));
    if (files.length === 0) return;

    setUploading(true);
    setError(null);

    for (const file of files) {
      const rule = ACCEPTED_MEDIA[file.type];
      if (!rule) {
        setError("目前支持 JPG、PNG、WebP 照片，以及 MP4、MOV、WebM 视频。");
        continue;
      }
      if (file.size > rule.maxSize) {
        setError(rule.kind === "video" ? "视频请控制在 50MB 以内。" : "照片请控制在 8MB 以内。");
        continue;
      }

      const previewUrl = URL.createObjectURL(file);
      objectUrls.current.push(previewUrl);

      try {
        const form = new FormData();
        form.append("file", file);
        const response = await apiFetch(`/api/lives/${petId}/media`, {
          method: "POST",
          body: form,
        });
        const json = (await response.json()) as {
          ok: boolean;
          error?: string;
          media?: { id: string; kind?: "image" | "video" };
          analysis?: { summary: string | null } | null;
          warning?: string;
        };
        if (!response.ok || !json.ok || !json.media) {
          throw new Error(json.error || "上传失败");
        }

        setAttachments((current) => [
          ...current,
          {
            id: json.media!.id,
            previewUrl,
            kind: json.media!.kind ?? "image",
            note: json.analysis?.summary ?? null,
          },
        ]);

        const summary = json.analysis?.summary;
        if (summary) {
          setMessages((current) => [
            ...current,
            {
              id: crypto.randomUUID(),
              role: "assistant",
              tone: "insight",
              text: summary,
            },
          ]);
        } else if (json.warning) {
          setError(json.warning);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "上传失败");
      }
    }

    setUploading(false);
  }

  async function confirmUpdate() {
    if (!preview || preview.confirming) return;
    setPreview((current) => (current ? { ...current, confirming: true, error: null } : current));

    try {
      const response = await apiFetch(`/api/lives/${petId}/studio/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inputId: preview.inputId, items: preview.items }),
      });
      const json = (await response.json()) as ConfirmResponse;
      if (!response.ok || !json.ok) {
        throw new Error(json.error || "保存失败，请稍后再试");
      }

      const receipts: string[] = [];
      if (json.state?.weight) {
        const delta = json.state.deltaKg;
        receipts.push(
          `当前体重 ${json.state.weight.value} ${json.state.weight.unit}${
            typeof delta === "number"
              ? `（比上次${delta >= 0 ? "增加" : "减少"} ${Math.abs(delta)} kg）`
              : ""
          }`,
        );
      }
      if (json.eventCount) receipts.push(`新增 ${json.eventCount} 条生命记忆`);
      if (json.resolvedCount) receipts.push(`关闭 ${json.resolvedCount} 条健康观察`);
      if (json.version) receipts.push(`生成生命版本 V${json.version}`);

      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: "已经记下了，谢谢你告诉我。",
          receipts: receipts.length > 0 ? receipts : undefined,
        },
      ]);
      setPreview(null);
      setSuggestions([]);
      router.refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : "保存失败，请稍后再试";
      setPreview((current) => (current ? { ...current, confirming: false, error: message } : current));
    }
  }

  function cancelPreview() {
    setPreview(null);
    setMessages((current) => [
      ...current,
      { id: crypto.randomUUID(), role: "assistant", text: "那先不记，等你想好再告诉我。" },
    ]);
  }

  function updateItem(next: LifeUpdateItem) {
    setPreview((current) =>
      current
        ? { ...current, items: current.items.map((item) => (item.id === next.id ? next : item)) }
        : current,
    );
  }

  function removeItem(id: string) {
    setPreview((current) =>
      current ? { ...current, items: current.items.filter((item) => item.id !== id) } : current,
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-5 pb-44 pt-8 sm:px-8 sm:pt-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/life/${petId}`}
          className="inline-flex items-center gap-1.5 text-xs text-muted transition hover:text-ink"
        >
          <ArrowLeft className="size-3.5" /> 回到它的主页
        </Link>
        <Link
          href={`/life/${petId}/memories`}
          className="inline-flex items-center gap-1.5 text-xs text-muted transition hover:text-ink"
        >
          <History className="size-3.5" /> 生命时间线
        </Link>
      </div>

      <header className="mt-4 flex items-center gap-4 rounded-[24px] border border-line/80 bg-surface px-5 py-4">
        <div className="size-14 shrink-0 overflow-hidden rounded-2xl bg-accent-soft/70">
          {cover ? (
            cover.kind === "video" ? (
              <video src={cover.url} muted playsInline preload="metadata" className="size-full object-cover" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={cover.url} alt={name ?? "宠物照片"} className="size-full object-cover" />
            )
          ) : (
            <span className="flex size-full items-center justify-center font-display text-2xl text-accent/60">
              {(name ?? "?").slice(0, 1)}
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] uppercase tracking-[0.22em] text-accent">Life Studio</p>
          <h1 className="truncate font-display text-2xl text-ink">{name ?? "未命名"}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span>
              体重{" "}
              {life.weight ? `${Number(life.weight.value)} ${life.weight.unit}` : "还没有记录"}
            </span>
            {openConditions.length > 0 ? (
              <span className="text-accent-deep">观察中 {openConditions.length} 项</span>
            ) : null}
            {version ? <span>生命版本 V{version}</span> : null}
          </div>
        </div>
      </header>

      <div className="mt-9 space-y-7">
        {messages.map((message) =>
          message.role === "user" ? (
            <div key={message.id} className="flex justify-end">
              <div className="max-w-[85%]">
                {message.attachments && message.attachments.length > 0 ? (
                  <div className="mb-2 flex justify-end gap-2">
                    {message.attachments.map((item) => (
                      <div key={item.id} className="size-16 overflow-hidden rounded-xl border border-line">
                        {item.kind === "video" ? (
                          <video src={item.previewUrl} muted className="size-full object-cover" />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={item.previewUrl} alt="刚上传的照片" className="size-full object-cover" />
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}
                <div className="rounded-[22px] rounded-br-md bg-accent-soft px-4 py-3 text-[15px] leading-7 text-ink">
                  {message.text}
                </div>
              </div>
            </div>
          ) : (
            <div key={message.id} className="flex gap-3">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
              <div className="min-w-0 flex-1">
                {message.tone === "insight" ? (
                  <p className="text-[11px] uppercase tracking-[0.2em] text-muted">它看起来</p>
                ) : null}
                <p className="mt-1 font-display text-[19px] leading-8 text-ink">{message.text}</p>

                {message.answer ? <MemoryCard answer={message.answer} /> : null}

                {message.receipts ? (
                  <ul className="mt-2.5 space-y-1 text-xs leading-6 text-muted">
                    {message.receipts.map((line) => (
                      <li key={line} className="flex gap-1.5">
                        <Check className="mt-1 size-3 shrink-0 text-leaf" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          ),
        )}

        {pending ? (
          <div className="flex items-center gap-2.5 text-sm text-muted">
            <Loader2 className="size-4 animate-spin" />
            正在理解你说的…
          </div>
        ) : null}

        {error ? (
          <div className="rounded-2xl border border-accent/30 bg-accent-soft/40 px-4 py-3.5 text-sm leading-6 text-accent-deep">
            <p>{error}</p>
            {failed ? (
              <button
                type="button"
                onClick={() => void send(failed.text, { appendUser: false })}
                className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium underline decoration-accent/40 underline-offset-4"
              >
                <RotateCcw className="size-3.5" /> 重新理解
              </button>
            ) : null}
          </div>
        ) : null}

        {preview ? (
          <UpdatePreview
            preview={preview}
            openConditions={openConditions}
            onChange={updateItem}
            onRemove={removeItem}
            onConfirm={() => void confirmUpdate()}
            onCancel={cancelPreview}
          />
        ) : null}

        {suggestions.length > 0 && !preview ? (
          <div className="rounded-2xl border border-line/70 bg-surface/70 px-4 py-3.5">
            <p className="text-xs text-muted">还可以告诉我…</p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion.label}
                  type="button"
                  onClick={() => void send(suggestion.prompt, { appendUser: true })}
                  disabled={pending}
                  className="rounded-full border border-line bg-background px-3.5 py-1.5 text-sm text-ink-soft transition hover:border-accent/45 hover:text-ink disabled:opacity-50"
                >
                  {suggestion.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSuggestions([])}
                className="rounded-full px-3 py-1.5 text-xs text-muted transition hover:text-ink"
              >
                以后再说
              </button>
            </div>
          </div>
        ) : null}

        <div ref={bottomRef} />
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-background/92 backdrop-blur-md">
        <div className="mx-auto max-w-3xl px-5 pb-5 pt-3.5 sm:px-8">
          {attachments.length > 0 ? (
            <div className="mb-2.5 flex flex-wrap gap-2">
              {attachments.map((item) => (
                <div key={item.id} className="relative">
                  <div className="size-16 overflow-hidden rounded-xl border border-line bg-surface">
                    {item.kind === "video" ? (
                      <video src={item.previewUrl} muted className="size-full object-cover" />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.previewUrl} alt="待发送的照片" className="size-full object-cover" />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((current) => current.filter((entry) => entry.id !== item.id))
                    }
                    className="absolute -right-1.5 -top-1.5 rounded-full bg-ink/80 p-0.5 text-white"
                    aria-label="移除这张照片"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {preview ? (
            <p className="mb-2 text-[11px] text-muted">先确认或取消上面这次的更新，再继续记录。</p>
          ) : null}

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void send(composer, { appendUser: true });
            }}
            className="rounded-[22px] border border-line bg-surface px-3 py-2.5 shadow-[0_18px_40px_-30px_rgba(80,52,28,0.5)]"
          >
            <textarea
              value={composer}
              onChange={(event) => setComposer(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send(composer, { appendUser: true });
                }
              }}
              rows={2}
              placeholder={
                preview
                  ? "先确认上面这次的更新…"
                  : "记下它的今天，或者问我它的过去…"
              }
              disabled={pending || Boolean(preview)}
              className="max-h-40 w-full resize-none bg-transparent px-2 py-1 text-[15px] leading-7 text-ink outline-none placeholder:text-muted/60 disabled:opacity-60"
            />
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
                  multiple
                  className="hidden"
                  onChange={(event) => {
                    void handleFiles(event.target.files);
                    event.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading || attachments.length >= 6 || Boolean(preview)}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-2 text-xs text-muted transition hover:bg-accent-soft/60 hover:text-ink disabled:opacity-40"
                >
                  {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
                  {uploading ? "上传中" : "照片 / 视频"}
                </button>
                <span className="text-[11px] text-muted/70">照片 ≤8MB · 视频 ≤50MB</span>
              </div>

              <button
                type="submit"
                disabled={
                  pending ||
                  Boolean(preview) ||
                  (!composer.trim() && attachments.length === 0)
                }
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-medium text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-40"
              >
                {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                发送
              </button>
            </div>
          </form>

          <p className="mt-2 text-center text-[11px] text-muted/80">
            Everpaw 只记录你的描述，健康相关内容不构成诊断或用药建议。
          </p>
        </div>
      </div>
    </div>
  );
}

function MemoryCard({ answer }: { answer: MemoryAnswer }) {
  return (
    <div className="mt-3 rounded-2xl border border-line/80 bg-surface px-4 py-3.5">
      <p className="text-[11px] uppercase tracking-[0.2em] text-muted">
        {answer.found ? "来自真实记录" : "没有找到"}
      </p>
      <p className="mt-2 text-sm leading-7 text-ink-soft">{answer.answer}</p>

      {answer.evidence.length > 0 ? (
        <ul className="mt-3 space-y-1.5 border-t border-line/60 pt-3 text-xs text-muted">
          {answer.evidence.map((item) => (
            <li key={item.id} className="flex flex-wrap gap-x-2">
              <span className="text-ink-soft">{item.label}</span>
              {item.occurred_at ? <span>{formatDate(item.occurred_at)}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {answer.follow_up ? (
        <p className="mt-3 text-xs text-muted">还可以：{answer.follow_up}</p>
      ) : null}
    </div>
  );
}

function UpdatePreview({
  preview,
  openConditions,
  onChange,
  onRemove,
  onConfirm,
  onCancel,
}: {
  preview: Preview;
  openConditions: OpenCondition[];
  onChange: (item: LifeUpdateItem) => void;
  onRemove: (id: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [editing, setEditing] = useState(false);

  return (
    <section className="rounded-[24px] border border-accent/25 bg-surface px-5 py-5 sm:px-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-accent">
            <Sparkles className="size-3.5" /> 我理解到的
          </div>
          <p className="mt-2 font-display text-xl leading-8 text-ink">
            {preview.summary ?? "这次要记下这些"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditing((value) => !value)}
          className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted transition hover:text-ink"
        >
          {editing ? <Check className="size-3.5" /> : <Pencil className="size-3.5" />}
          {editing ? "完成" : "修改"}
        </button>
      </div>

      <ul className="mt-4 space-y-2.5">
        {preview.items.map((item) => (
          <li key={item.id} className="rounded-2xl border border-line/70 bg-background/60 px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <ItemBody
                item={item}
                editing={editing}
                openConditions={openConditions}
                onChange={onChange}
              />
              {editing ? (
                <button
                  type="button"
                  onClick={() => onRemove(item.id)}
                  className="shrink-0 rounded-full p-1 text-muted transition hover:bg-accent-soft hover:text-accent-deep"
                  aria-label="去掉这一条"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      {preview.questions.length > 0 ? (
        <div className="mt-3 rounded-2xl bg-accent-soft/50 px-4 py-3 text-xs leading-6 text-accent-deep">
          {preview.questions.map((question) => (
            <p key={question}>需要你确认：{question}</p>
          ))}
        </div>
      ) : null}

      {preview.safetyFlags.length > 0 ? (
        <p className="mt-3 rounded-2xl bg-leaf-soft px-4 py-3 text-xs leading-6 text-leaf">
          {preview.safetyFlags.join("；")} 如果情况持续或加重，请及时咨询兽医。Everpaw 只做记录，不做诊断。
        </p>
      ) : null}

      {preview.error ? (
        <p className="mt-3 text-xs leading-6 text-accent-deep">{preview.error}</p>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onConfirm}
          disabled={preview.confirming || preview.items.length === 0}
          className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-45"
        >
          {preview.confirming ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
          {preview.confirming ? "正在保存…" : "确认更新"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={preview.confirming}
          className="text-xs text-muted underline decoration-line underline-offset-4 transition hover:text-ink disabled:opacity-50"
        >
          取消
        </button>
      </div>
    </section>
  );
}

function ItemBody({
  item,
  editing,
  openConditions,
  onChange,
}: {
  item: LifeUpdateItem;
  editing: boolean;
  openConditions: OpenCondition[];
  onChange: (item: LifeUpdateItem) => void;
}) {
  const inputClass =
    "mt-1 w-full rounded-lg border border-line bg-background px-2.5 py-1.5 text-sm text-ink outline-none focus:border-accent/60";

  if (!editing) {
    return (
      <div className="min-w-0">
        <p className="text-[11px] text-muted">{itemLabel(item)}</p>
        <p className="mt-0.5 text-sm leading-6 text-ink-soft">{itemText(item, openConditions)}</p>
      </div>
    );
  }

  switch (item.kind) {
    case "weight":
      return (
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-muted">体重</p>
          <div className="mt-1 flex gap-2">
            <input
              type="number"
              min={0}
              step={0.01}
              value={item.value}
              onChange={(event) =>
                onChange({ ...item, value: Number(event.target.value) } as LifeUpdateItem)
              }
              className={inputClass.replace("mt-1 ", "")}
            />
            <select
              value={item.unit}
              onChange={(event) =>
                onChange({
                  ...item,
                  unit: event.target.value as typeof item.unit,
                } as LifeUpdateItem)
              }
              className="mt-0 w-24 rounded-lg border border-line bg-background px-2 py-1.5 text-sm text-ink outline-none focus:border-accent/60"
            >
              <option value="kg">kg</option>
              <option value="斤">斤</option>
              <option value="lb">lb</option>
              <option value="g">g</option>
            </select>
          </div>
          {item.note ? <p className="mt-1 text-[11px] text-muted">原话：{item.note}</p> : null}
        </div>
      );

    case "health_observation":
      return (
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-muted">健康观察</p>
          <input
            value={item.body_part ?? ""}
            onChange={(event) =>
              onChange({ ...item, body_part: event.target.value || null } as LifeUpdateItem)
            }
            placeholder="部位（可以留空）"
            className={inputClass}
          />
          <textarea
            value={item.description}
            onChange={(event) =>
              onChange({ ...item, description: event.target.value } as LifeUpdateItem)
            }
            rows={2}
            className={inputClass}
          />
          <p className="mt-1 text-[11px] text-muted">只做记录，不做诊断。恢复时告诉我，我会关闭这条观察。</p>
        </div>
      );

    case "health_recovered": {
      const target = openConditions.find((condition) => condition.id === item.target_condition_id);
      return (
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-muted">健康恢复</p>
          <p className="mt-1 text-xs text-ink-soft">
            对应观察：{target ? `${target.condition}${target.body_part ? `（${target.body_part}）` : ""}` : "未匹配"}
          </p>
          <textarea
            value={item.description}
            onChange={(event) =>
              onChange({ ...item, description: event.target.value } as LifeUpdateItem)
            }
            rows={2}
            className={inputClass}
          />
        </div>
      );
    }

    case "event":
      return (
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-muted">生活记忆</p>
          <select
            value={item.event_type}
            onChange={(event) =>
              onChange({ ...item, event_type: event.target.value as typeof item.event_type } as LifeUpdateItem)
            }
            className={inputClass}
          >
            <option value="daily">日常</option>
            <option value="outing">外出</option>
            <option value="travel">旅行</option>
            <option value="growth">成长</option>
            <option value="anniversary">纪念日</option>
            <option value="health_event">健康事件</option>
            <option value="other">其他</option>
          </select>
          <textarea
            value={item.description}
            onChange={(event) =>
              onChange({ ...item, description: event.target.value } as LifeUpdateItem)
            }
            rows={2}
            className={inputClass}
          />
          <label className="mt-2 flex items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={item.visibility === "public"}
              onChange={(event) =>
                onChange({
                  ...item,
                  visibility: event.target.checked ? "public" : "private",
                } as LifeUpdateItem)
              }
            />
            允许出现在公开时间线
          </label>
        </div>
      );

    case "behavior":
      return (
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-muted">行为观察</p>
          <textarea
            value={item.description}
            onChange={(event) =>
              onChange({ ...item, description: event.target.value } as LifeUpdateItem)
            }
            rows={2}
            className={inputClass}
          />
        </div>
      );

    case "preference":
      return (
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-muted">喜好</p>
          <select
            value={item.category}
            onChange={(event) =>
              onChange({ ...item, category: event.target.value as typeof item.category } as LifeUpdateItem)
            }
            className={inputClass}
          >
            <option value="food">食物</option>
            <option value="toy">玩具</option>
            <option value="activity">活动</option>
            <option value="place">地方</option>
            <option value="other">其他</option>
          </select>
          <input
            value={item.description}
            onChange={(event) =>
              onChange({ ...item, description: event.target.value } as LifeUpdateItem)
            }
            className={inputClass}
          />
        </div>
      );

    case "identity":
      return (
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-muted">档案修正</p>
          <label className="mt-1 block text-xs text-muted">{identityLabel(item.field)}</label>
          <input
            value={item.value == null ? "" : String(item.value)}
            onChange={(event) =>
              onChange({ ...item, value: event.target.value || null } as LifeUpdateItem)
            }
            className={inputClass}
          />
        </div>
      );

    case "appearance":
      return (
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-muted">外貌更新</p>
          <textarea
            value={item.summary ?? ""}
            onChange={(event) =>
              onChange({ ...item, summary: event.target.value || null } as LifeUpdateItem)
            }
            rows={2}
            className={inputClass}
          />
          <input
            value={item.colors.join("、")}
            onChange={(event) =>
              onChange({
                ...item,
                colors: event.target.value
                  .split(/[、,，]/)
                  .map((color) => color.trim())
                  .filter(Boolean),
              } as LifeUpdateItem)
            }
            placeholder="毛色，用顿号分隔"
            className={inputClass}
          />
        </div>
      );
  }
}

function identityLabel(field: string) {
  const labels: Record<string, string> = {
    name: "名字",
    species: "宠物类型",
    breed: "品种",
    gender: "性别",
    birthday: "出生日期",
    estimated_age_years: "年龄",
    base_appearance: "基础外貌",
  };
  return labels[field] ?? field;
}

function itemLabel(item: LifeUpdateItem) {
  switch (item.kind) {
    case "weight":
      return "体重";
    case "health_observation":
      return "健康观察";
    case "health_recovered":
      return "健康恢复";
    case "event":
      return "生活记忆";
    case "behavior":
      return "行为观察";
    case "preference":
      return "喜好";
    case "identity":
      return "档案修正";
    case "appearance":
      return "外貌更新";
  }
}

function itemText(item: LifeUpdateItem, openConditions: OpenCondition[]) {
  switch (item.kind) {
    case "weight":
      return `${item.value} ${item.unit}（新增一次测量）${item.note ? ` · ${item.note}` : ""}`;
    case "health_observation":
      return [item.body_part, item.description].filter(Boolean).join(" · ");
    case "health_recovered": {
      const target = openConditions.find((condition) => condition.id === item.target_condition_id);
      return `${item.description}${target ? `（关闭「${target.condition}」）` : ""}`;
    }
    case "event":
      return item.description;
    case "behavior":
      return item.description;
    case "preference":
      return item.description;
    case "identity":
      return `更新${identityLabel(item.field)}为 ${item.value ?? "未知"}`;
    case "appearance":
      return [item.summary, item.colors.join("、")].filter(Boolean).join(" · ") || "外貌特征更新";
  }
}