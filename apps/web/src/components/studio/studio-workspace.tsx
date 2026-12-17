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
import {
  formatDate,
  formatWeightFromKg,
  type WeightUnitPreference,
} from "@everpaw/shared/lib/utils";
import { apiFetch } from "@/lib/api-client";
import { useToast } from "@/components/toast-provider";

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

type Decision = "accept" | "reject" | "skip";

type Preview = {
  inputId: string;
  rawText: string | null;
  summary: string | null;
  items: LifeUpdateItem[];
  questions: string[];
  safetyFlags: string[];
  decisions: Record<string, Decision>;
  /** 从服务端恢复的预览：刷新页面后还能继续确认 */
  restored: boolean;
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
  written?: number;
  skipped?: number;
  rejected?: number;
  state?: {
    weight: { value: number; unit: string; recorded_at: string } | null;
    deltaKg: number | null;
  };
};

type PendingResponse = {
  ok: boolean;
  pending: {
    inputId: string;
    rawText: string;
    summary: string | null;
    items: LifeUpdateItem[];
    questions: string[];
    safetyFlags: string[];
    createdAt: string;
  } | null;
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
  { label: "Recent moments", prompt: "What has happened lately?" },
  { label: "Weight trend", prompt: "How has their weight changed?" },
  { label: "Health history", prompt: "What health issues have come up before?" },
];

export function StudioWorkspace({
  life,
  timeline,
  weightUnit = "kg",
}: {
  life: LifeDetail;
  timeline: LifeTimeline | null;
  weightUnit?: WeightUnitPreference;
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
        `I'm here. ${name ? `What would you like to note about ${name} today?` : "What would you like to note today?"}`,
        openConditions.length > 0
          ? `I can see ${openConditions.map((item) => item.condition).join(", ")} is still being watched — tell me when it has recovered.`
          : "You can also ask about their past, like “when did they first go to the park?”.",
      ].join(" "),
    },
  ]);
  const toast = useToast();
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

  // 刷新后恢复：服务端还留着上次解析结果，主人可以接着逐条确认
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await apiFetch(`/api/lives/${petId}/studio/pending`);
        if (!response.ok) return;
        const json = (await response.json()) as PendingResponse;
        if (cancelled || !json.pending) return;
        const pending = json.pending;
        setPreview((current) =>
          current ?? {
            inputId: pending.inputId,
            rawText: pending.rawText,
            summary: pending.summary,
            items: pending.items,
            questions: pending.questions,
            safetyFlags: pending.safetyFlags,
            decisions: Object.fromEntries(
              pending.items.map((item) => [item.id, "accept" as Decision]),
            ),
            restored: true,
            confirming: false,
            error: null,
          },
        );
      } catch {
        // 恢复失败不影响新的输入
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [petId]);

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
      setError("Confirm or cancel the update above before recording something new.");
      return;
    }

    const text = rawText.trim() || (attachments.length > 0 ? "I just uploaded a photo." : "");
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
        throw new Error(json.error || "The AI couldn't understand this yet");
      }

      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: json.reply ?? "I've noted that.",
          answer: json.intent === "query" ? json.answer : undefined,
        },
      ]);

      if (json.intent === "update" && json.inputId && (json.items?.length ?? 0) > 0) {
        const items = json.items ?? [];
        setPreview({
          inputId: json.inputId,
          rawText: text,
          summary: json.summary ?? null,
          items,
          questions: json.questions ?? [],
          safetyFlags: json.safety_flags ?? [],
          decisions: Object.fromEntries(items.map((item) => [item.id, "accept" as Decision])),
          restored: false,
          confirming: false,
          error: null,
        });
      }

      setSuggestions(json.suggestions ?? []);
      setAttachments([]);
    } catch (err) {
      const message = err instanceof Error ? err.message : "The AI couldn't understand this yet";
      setError(`${message}. Your text is saved, so you can try again.`);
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
        setError("Supported formats: JPG, PNG, WebP photos and MP4, MOV, WebM videos.");
        continue;
      }
      if (file.size > rule.maxSize) {
        setError(rule.kind === "video" ? "Videos must be under 50MB." : "Photos must be under 8MB.");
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
          throw new Error(json.error || "Upload failed");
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
        setError(err instanceof Error ? err.message : "Upload failed");
      }
    }

    setUploading(false);
  }

  async function confirmUpdate() {
    if (!preview || preview.confirming) return;

    const accepted = preview.items.filter(
      (item) => (preview.decisions[item.id] ?? "accept") === "accept",
    );
    const skippedItemIds = preview.items
      .filter((item) => preview.decisions[item.id] === "skip")
      .map((item) => item.id);
    const rejectedItemIds = preview.items
      .filter((item) => preview.decisions[item.id] === "reject")
      .map((item) => item.id);

    if (accepted.length === 0 && skippedItemIds.length === 0) {
      setPreview((current) =>
        current
          ? { ...current, error: "Choose at least one detail to save, or keep them for later." }
          : current,
      );
      return;
    }

    setPreview((current) => (current ? { ...current, confirming: true, error: null } : current));

    try {
      const response = await apiFetch(`/api/lives/${petId}/studio/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inputId: preview.inputId,
          items: accepted,
          skippedItemIds,
          rejectedItemIds,
        }),
      });
      const json = (await response.json()) as ConfirmResponse;
      if (!response.ok || !json.ok) {
        throw new Error(json.error || "Couldn't save. Please try again.");
      }

      const receipts: string[] = [];
      if (json.state?.weight) {
        const delta = json.state.deltaKg;
        receipts.push(
          `Current weight ${formatWeightFromKg(Number(json.state.weight.value), weightUnit)}${
            typeof delta === "number"
              ? ` (${delta >= 0 ? "up" : "down"} ${formatWeightFromKg(Math.abs(delta), weightUnit)} from last time)`
              : ""
          }`,
        );
      }
      if (json.eventCount) receipts.push(`Added ${json.eventCount} life ${json.eventCount === 1 ? "memory" : "memories"}`);
      if (json.resolvedCount) receipts.push(`Closed ${json.resolvedCount} health ${json.resolvedCount === 1 ? "observation" : "observations"}`);
      if (json.version) receipts.push(`Created life version V${json.version}`);
      if (json.skipped) {
        receipts.push(
          `Kept ${json.skipped} ${json.skipped === 1 ? "detail" : "details"} for later — nothing saved from ${json.skipped === 1 ? "it" : "them"} yet`,
        );
      }
      if (json.rejected) {
        receipts.push(`Left out ${json.rejected} ${json.rejected === 1 ? "detail" : "details"} you didn't confirm`);
      }

      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: json.written ? "Noted — thank you for telling me." : "I've kept that for later.",
          receipts: receipts.length > 0 ? receipts : undefined,
        },
      ]);
      setPreview(null);
      setSuggestions([]);
      router.refresh();
      toast.success(json.written ? "Your update has been saved" : "Kept for later");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't save. Please try again.";
      setPreview((current) => (current ? { ...current, confirming: false, error: message } : current));
    }
  }

  function decide(id: string, action: Decision) {
    setPreview((current) =>
      current
        ? { ...current, decisions: { ...current.decisions, [id]: action }, error: null }
        : current,
    );
  }

  function cancelPreview() {
    setPreview(null);
    setMessages((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        role: "assistant",
        text: "Let's leave it for now — it stays here, so you can finish it whenever you come back.",
      },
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
          href={`/life/${petId}/home`}
          className="inline-flex items-center gap-1.5 text-xs text-muted transition hover:text-ink"
        >
          <ArrowLeft className="size-3.5" /> Back to their page
        </Link>
        <Link
          href={`/life/${petId}/timeline`}
          className="inline-flex items-center gap-1.5 text-xs text-muted transition hover:text-ink"
        >
          <History className="size-3.5" /> Life timeline
        </Link>
      </div>

      <header className="mt-4 flex items-center gap-4 rounded-[24px] border border-line/80 bg-surface px-5 py-4">
        <div className="size-14 shrink-0 overflow-hidden rounded-2xl bg-accent-soft/70">
          {cover ? (
            cover.kind === "video" ? (
              <video src={cover.url} muted playsInline preload="metadata" className="size-full object-cover" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={cover.url} alt={name ?? "Pet photo"} className="size-full object-cover" />
            )
          ) : (
            <span className="flex size-full items-center justify-center font-display text-2xl text-accent/60">
              {(name ?? "?").slice(0, 1)}
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] uppercase tracking-[0.22em] text-accent">Life Studio</p>
          <h1 className="truncate font-display text-2xl text-ink">{name ?? "Unnamed"}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span>
              Weight{" "}
              {life.weight
                ? formatWeightFromKg(Number(life.weight.value), weightUnit)
                : "not recorded yet"}
            </span>
            {openConditions.length > 0 ? (
              <span className="text-accent-deep">{openConditions.length} being watched</span>
            ) : null}
            {version ? <span>Life version V{version}</span> : null}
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
                          <img src={item.previewUrl} alt="Just uploaded" className="size-full object-cover" />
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
                  <p className="text-[11px] uppercase tracking-[0.2em] text-muted">What I see</p>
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
            Understanding what you said…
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
                <RotateCcw className="size-3.5" /> Try again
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
            onDecision={decide}
            onConfirm={() => void confirmUpdate()}
            onCancel={cancelPreview}
          />
        ) : null}

        {suggestions.length > 0 && !preview ? (
          <div className="rounded-2xl border border-line/70 bg-surface/70 px-4 py-3.5">
            <p className="text-xs text-muted">You can also tell me…</p>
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
                Not now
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
                      <img src={item.previewUrl} alt="Photo to send" className="size-full object-cover" />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((current) => current.filter((entry) => entry.id !== item.id))
                    }
                    className="absolute -right-1.5 -top-1.5 rounded-full bg-ink/80 p-0.5 text-white"
                    aria-label="Remove this photo"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {preview ? (
            <p className="mb-2 text-[11px] text-muted">Confirm or cancel the update above before recording something new.</p>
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
                  ? "Confirm the update above first…"
                  : "Note their day, or ask about their past…"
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
                  {uploading ? "Uploading" : "Photos / videos"}
                </button>
                <span className="text-[11px] text-muted/70">Photos ≤8MB · Videos ≤50MB</span>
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
                Send
              </button>
            </div>
          </form>

          <p className="mt-2 text-center text-[11px] text-muted/80">
            Lifemori records what you describe. Health-related content is not a diagnosis or medical advice.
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
        {answer.found ? "From real records" : "Nothing found"}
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
        <p className="mt-3 text-xs text-muted">You could also: {answer.follow_up}</p>
      ) : null}
    </div>
  );
}

function UpdatePreview({
  preview,
  openConditions,
  onChange,
  onRemove,
  onDecision,
  onConfirm,
  onCancel,
}: {
  preview: Preview;
  openConditions: OpenCondition[];
  onChange: (item: LifeUpdateItem) => void;
  onRemove: (id: string) => void;
  onDecision: (id: string, action: Decision) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const accepted = preview.items.filter(
    (item) => (preview.decisions[item.id] ?? "accept") === "accept",
  ).length;
  const skipped = preview.items.filter((item) => preview.decisions[item.id] === "skip").length;
  const rejected = preview.items.filter((item) => preview.decisions[item.id] === "reject").length;

  return (
    <section className="rounded-[24px] border border-accent/25 bg-surface px-5 py-5 sm:px-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-accent">
            <Sparkles className="size-3.5" /> What I understood
          </div>
          <p className="mt-2 font-display text-xl leading-8 text-ink">
            {preview.summary ?? "Here's what to save"}
          </p>
          {preview.restored ? (
            <div className="mt-2">
              <p className="text-[11px] leading-5 text-muted">
                Picked up from where you left off. Nothing has been saved yet.
              </p>
              {preview.rawText ? (
                <p className="mt-1.5 rounded-xl bg-background/70 px-3 py-2 text-xs leading-6 text-ink-soft">
                  You said: “{preview.rawText}”
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => setEditing((value) => !value)}
          className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted transition hover:text-ink"
        >
          {editing ? <Check className="size-3.5" /> : <Pencil className="size-3.5" />}
          {editing ? "Done" : "Edit"}
        </button>
      </div>

      <ul className="mt-4 space-y-2.5">
        {preview.items.map((item) => {
          const decision = preview.decisions[item.id] ?? "accept";
          return (
            <li
              key={item.id}
              className={`rounded-2xl border px-4 py-3 transition ${
                decision === "accept"
                  ? "border-line/70 bg-background/60"
                  : decision === "skip"
                    ? "border-line/60 bg-background/30 opacity-80"
                    : "border-line/40 bg-background/20 opacity-55"
              }`}
            >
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
                    aria-label="Remove this item"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line/50 pt-2 text-[11px]">
                {(
                  [
                    ["accept", "Accept"],
                    ["skip", "Keep for later"],
                    ["reject", "Don't save"],
                  ] as Array<[Decision, string]>
                ).map(([action, label]) => (
                  <button
                    key={action}
                    type="button"
                    onClick={() => onDecision(item.id, action)}
                    aria-pressed={decision === action}
                    className={`rounded-full px-2.5 py-1 transition ${
                      decision === action
                        ? action === "accept"
                          ? "bg-accent text-white"
                          : action === "skip"
                            ? "bg-accent-soft text-accent-deep"
                            : "bg-line/60 text-ink-soft"
                        : "border border-line text-muted hover:border-accent/45 hover:text-ink"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>

      {preview.questions.length > 0 ? (
        <div className="mt-3 rounded-2xl bg-accent-soft/50 px-4 py-3 text-xs leading-6 text-accent-deep">
          {preview.questions.map((question) => (
            <p key={question}>Needs your confirmation: {question}</p>
          ))}
        </div>
      ) : null}

      {preview.safetyFlags.length > 0 ? (
        <p className="mt-3 rounded-2xl bg-leaf-soft px-4 py-3 text-xs leading-6 text-leaf">
          {preview.safetyFlags.join("; ")} If this continues or gets worse, please talk to a vet. Lifemori records; it never diagnoses.
        </p>
      ) : null}

      {preview.error ? (
        <p className="mt-3 text-xs leading-6 text-accent-deep">{preview.error}</p>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onConfirm}
          disabled={preview.confirming || (accepted === 0 && skipped === 0)}
          className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-45"
        >
          {preview.confirming ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
          {preview.confirming
            ? "Saving…"
            : accepted > 0
              ? `Confirm ${accepted} ${accepted === 1 ? "detail" : "details"}`
              : "Keep for later"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={preview.confirming}
          className="text-xs text-muted underline decoration-line underline-offset-4 transition hover:text-ink disabled:opacity-50"
        >
          Not now
        </button>
      </div>

      <p className="mt-2.5 text-[11px] leading-5 text-muted">
        {accepted} to save · {skipped} kept for later · {rejected} left out. Only accepted details
        are saved to this life.
      </p>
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
          <p className="text-[11px] text-muted">Weight</p>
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
              <option value="lb">lb</option>
              <option value="g">g</option>
            </select>
          </div>
          {item.note ? <p className="mt-1 text-[11px] text-muted">Original: {item.note}</p> : null}
        </div>
      );

    case "health_observation":
      return (
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-muted">Health observation</p>
          <input
            value={item.body_part ?? ""}
            onChange={(event) =>
              onChange({ ...item, body_part: event.target.value || null } as LifeUpdateItem)
            }
            placeholder="Body part (optional)"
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
          <p className="mt-1 text-[11px] text-muted">A record only, never a diagnosis. Tell me when it recovers and I&apos;ll close this observation.</p>
        </div>
      );

    case "health_recovered": {
      const target = openConditions.find((condition) => condition.id === item.target_condition_id);
      return (
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-muted">Recovery</p>
          <p className="mt-1 text-xs text-ink-soft">
            Matching observation: {target ? `${target.condition}${target.body_part ? ` (${target.body_part})` : ""}` : "not matched"}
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
          <p className="text-[11px] text-muted">Life moment</p>
          <select
            value={item.event_type}
            onChange={(event) =>
              onChange({ ...item, event_type: event.target.value as typeof item.event_type } as LifeUpdateItem)
            }
            className={inputClass}
          >
            <option value="daily">Daily life</option>
            <option value="outing">Outing</option>
            <option value="travel">Travel</option>
            <option value="growth">Growing up</option>
            <option value="anniversary">Anniversary</option>
            <option value="health_event">Health event</option>
            <option value="other">Other</option>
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
            Allow this in the public timeline
          </label>
        </div>
      );

    case "behavior":
      return (
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-muted">Behavior</p>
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
          <p className="text-[11px] text-muted">Likes</p>
          <select
            value={item.category}
            onChange={(event) =>
              onChange({ ...item, category: event.target.value as typeof item.category } as LifeUpdateItem)
            }
            className={inputClass}
          >
            <option value="food">Food</option>
            <option value="toy">Toy</option>
            <option value="activity">Activity</option>
            <option value="place">Place</option>
            <option value="other">Other</option>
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
          <p className="text-[11px] text-muted">Profile correction</p>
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
          <p className="text-[11px] text-muted">Appearance update</p>
          <textarea
            value={item.summary ?? ""}
            onChange={(event) =>
              onChange({ ...item, summary: event.target.value || null } as LifeUpdateItem)
            }
            rows={2}
            className={inputClass}
          />
          <input
            value={item.colors.join(", ")}
            onChange={(event) =>
              onChange({
                ...item,
                colors: event.target.value
                  .split(/[,，、]/)
                  .map((color) => color.trim())
                  .filter(Boolean),
              } as LifeUpdateItem)
            }
            placeholder="Coat colors, comma separated"
            className={inputClass}
          />
        </div>
      );
  }
}

function identityLabel(field: string) {
  const labels: Record<string, string> = {
    name: "Name",
    species: "Species",
    breed: "Breed",
    gender: "Gender",
    birthday: "Birthday",
    estimated_age_years: "Age",
    base_appearance: "Base appearance",
  };
  return labels[field] ?? field;
}

function itemLabel(item: LifeUpdateItem) {
  switch (item.kind) {
    case "weight":
      return "Weight";
    case "health_observation":
      return "Health observation";
    case "health_recovered":
      return "Recovery";
    case "event":
      return "Life moment";
    case "behavior":
      return "Behavior";
    case "preference":
      return "Likes";
    case "identity":
      return "Profile correction";
    case "appearance":
      return "Appearance update";
  }
}

function itemText(item: LifeUpdateItem, openConditions: OpenCondition[]) {
  switch (item.kind) {
    case "weight":
      return `${item.value} ${item.unit} (a new measurement)${item.note ? ` · ${item.note}` : ""}`;
    case "health_observation":
      return [item.body_part, item.description].filter(Boolean).join(" · ");
    case "health_recovered": {
      const target = openConditions.find((condition) => condition.id === item.target_condition_id);
      return `${item.description}${target ? ` (closing “${target.condition}”)` : ""}`;
    }
    case "event":
      return item.description;
    case "behavior":
      return item.description;
    case "preference":
      return item.description;
    case "identity":
      return `Update ${identityLabel(item.field)} to ${item.value ?? "unknown"}`;
    case "appearance":
      return [item.summary, item.colors.join(", ")].filter(Boolean).join(" · ") || "Appearance update";
  }
}