"use client";

import {
  Check,
  ImagePlus,
  Loader2,
  Pencil,
  RotateCcw,
  Send,
  Sparkles,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  emptyDraft,
  type ChatMessage,
  type LifeDraft,
  type MediaItem,
  type Suggestion,
  type VisionAnalysis,
} from "@everpaw/shared/types/life";
import { GENDER_LABEL, SPECIES_LABEL } from "@everpaw/shared/lib/utils";
import { apiFetch } from "@/lib/api-client";

const WELCOME =
  "Welcome. Let's start their story — tell me their name, age, breed, personality, or anything you feel like sharing. No fixed format.";

const EXAMPLE =
  "This is Mochi, my 5-year-old Shiba Inu. He's a boy, about 23 kg, a little chubby, loves food, and follows me everywhere.";

type AnalyzeResponse = {
  ok: boolean;
  error?: string;
  inputId?: string;
  reply?: string;
  draft?: LifeDraft;
  suggestions?: Suggestion[];
  safety_flags?: string[];
};

type MediaResponse = {
  ok: boolean;
  error?: string;
  media?: { id: string; path: string; kind?: "image" | "video" };
  analysis?: VisionAnalysis | null;
  warning?: string;
};

const ACCEPTED_MEDIA: Record<string, { kind: "image" | "video"; maxSize: number }> = {
  "image/jpeg": { kind: "image", maxSize: 8 * 1024 * 1024 },
  "image/png": { kind: "image", maxSize: 8 * 1024 * 1024 },
  "image/webp": { kind: "image", maxSize: 8 * 1024 * 1024 },
  "video/mp4": { kind: "video", maxSize: 50 * 1024 * 1024 },
  "video/quicktime": { kind: "video", maxSize: 50 * 1024 * 1024 },
  "video/webm": { kind: "video", maxSize: 50 * 1024 * 1024 },
};

function dedupe(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

export function CreateWorkspace({ aiReady }: { aiReady: boolean }) {
  const router = useRouter();
  const booted = useRef(false);
  const objectUrls = useRef<string[]>([]);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [petId, setPetId] = useState<string | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: "welcome", role: "assistant", text: WELCOME },
  ]);
  const [draft, setDraft] = useState<LifeDraft>(emptyDraft());
  const [photos, setPhotos] = useState<MediaItem[]>([]);
  const [coverId, setCoverId] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [safetyFlags, setSafetyFlags] = useState<string[]>([]);
  const [photoAnalysis, setPhotoAnalysis] = useState<VisionAnalysis | null>(null);
  const [lastInputId, setLastInputId] = useState<string | null>(null);

  const [composer, setComposer] = useState("");
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedText, setFailedText] = useState<string | null>(null);
  const [skippedPhotos, setSkippedPhotos] = useState(false);
  const [editing, setEditing] = useState(false);

  const boot = useCallback(async () => {
    setBootError(null);
    try {
      const response = await apiFetch("/api/lives", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "draft" }),
      });
      const json = (await response.json()) as { ok: boolean; petId?: string; error?: string };
      if (!response.ok || !json.ok || !json.petId) {
        throw new Error(json.error || "Couldn't start creating right now");
      }
      setPetId(json.petId);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : "Couldn't start creating right now");
    }
  }, []);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void boot();
    return () => {
      for (const url of objectUrls.current) URL.revokeObjectURL(url);
      objectUrls.current = [];
    };
  }, [boot]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending, suggestions]);

  const history = useMemo(
    () =>
      messages
        .filter((message) => message.role !== "system")
        .slice(-8)
        .map((message) => ({ role: message.role as "user" | "assistant", text: message.text })),
    [messages],
  );

  async function runAnalyze(text: string, options: { appendUser: boolean }) {
    if (!petId || pending || !text.trim()) return;

    setPending(true);
    setError(null);
    setFailedText(null);

    if (options.appendUser) {
      setMessages((current) => [
        ...current,
        { id: crypto.randomUUID(), role: "user", text: text.trim() },
      ]);
      setComposer("");
    }

    try {
      const response = await apiFetch("/api/create/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          petId,
          message: text.trim(),
          draft,
          photoAnalysis,
          history,
        }),
      });
      const json = (await response.json()) as AnalyzeResponse;
      if (!response.ok || !json.ok || !json.draft) {
        throw new Error(json.error || "The AI couldn't understand this yet");
      }

      setDraft(json.draft);
      setSuggestions(json.suggestions ?? []);
      setSafetyFlags(json.safety_flags ?? []);
      setLastInputId(json.inputId ?? null);
      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: json.reply ?? "I've noted that.",
        },
      ]);
    } catch (err) {
      const message = err instanceof Error ? err.message : "The AI couldn't understand this yet";
      setError(`${message}. Your text is saved, so you can try again.`);
      setFailedText(text.trim());
      if (options.appendUser) setComposer(text.trim());
    } finally {
      setPending(false);
    }
  }

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || !petId || uploading) return;
    const files = Array.from(fileList).slice(0, Math.max(0, 12 - photos.length));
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
        const json = (await response.json()) as MediaResponse;
        if (!response.ok || !json.ok || !json.media) {
          throw new Error(json.error || "Photo upload failed");
        }

        setPhotos((current) => [
          ...current,
          {
            id: json.media!.id,
            path: json.media!.path,
            previewUrl,
            kind: json.media!.kind ?? "image",
          },
        ]);
        setCoverId((current) => current ?? json.media!.id);
        setSkippedPhotos(false);

        if (json.analysis) {
          const analysis = json.analysis;
          setPhotoAnalysis(analysis);
          setDraft((current) => ({
            ...current,
            identity: {
              ...current.identity,
              breed: current.identity.breed ?? analysis.breed_guess ?? null,
            },
            appearance: {
              summary: analysis.summary ?? current.appearance?.summary ?? null,
              colors: dedupe([...(current.appearance?.colors ?? []), ...analysis.colors]),
              distinctive_marks: dedupe([
                ...(current.appearance?.distinctive_marks ?? []),
                ...analysis.distinctive_marks,
              ]),
              body_type: analysis.body_type ?? current.appearance?.body_type ?? null,
              coat: analysis.coat ?? current.appearance?.coat ?? null,
              source: "ai_vision",
            },
          }));

          const breedHint =
            analysis.breed_guess && analysis.breed_guess !== draft.identity.breed
              ? `From the photos, they might be ${analysis.breed_guess}${analysis.breed_confidence ? ` (${Math.round(analysis.breed_confidence * 100)}% sure)` : ""} — you can change that anytime.`
              : "";
          setMessages((current) => [
            ...current,
            {
              id: crypto.randomUUID(),
              role: "assistant",
              tone: "insight",
              text: [analysis.summary, breedHint].filter(Boolean).join(" "),
            },
          ]);
        } else if (json.warning) {
          setError(json.warning);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Photo upload failed");
      }
    }

    setUploading(false);
  }

  async function confirmCreation() {
    if (!petId || creating) return;
    setCreating(true);
    setError(null);

    try {
      const response = await apiFetch("/api/create/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          petId,
          draft,
          photoIds: photos.map((photo) => photo.id),
          coverMediaId: coverId,
          skipPhotos: photos.length === 0 && skippedPhotos,
          visibility: "private",
          lastInputId,
        }),
      });
      const json = (await response.json()) as { ok: boolean; id?: string; error?: string };
      if (!response.ok || !json.ok || !json.id) {
        throw new Error(json.error || "Couldn't create this life. Please try again.");
      }
      router.push(`/life/${json.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create this life. Please try again.");
      setCreating(false);
    }
  }

  const name = draft.identity.name;
  const hasUnderstanding =
    Boolean(name) ||
    Boolean(draft.identity.species) ||
    Boolean(draft.identity.breed) ||
    Boolean(draft.identity.estimated_age_years != null) ||
    Boolean(draft.weight) ||
    Boolean(draft.appearance) ||
    draft.personality.length > 0 ||
    draft.preferences.length > 0;

  const canCreate =
    Boolean(name && name.trim().length > 0) &&
    Boolean(draft.identity.species) &&
    (photos.length > 0 || skippedPhotos);

  const missing: string[] = [];
  if (!name) missing.push("a name");
  if (!draft.identity.species) missing.push("whether they're a dog, a cat or other");
  if (photos.length === 0 && !skippedPhotos) missing.push("a photo (or choose to skip)");

  if (bootError) {
    return (
      <div className="mx-auto max-w-2xl px-5 py-20 sm:px-8">
        <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Something is quiet</p>
        <h1 className="mt-3 font-display text-3xl text-ink">We couldn&apos;t open a door for them</h1>
        <p className="mt-4 text-sm leading-7 text-ink-soft">{bootError}</p>
        <button
          type="button"
          onClick={() => {
            booted.current = true;
            void boot();
          }}
          className="mt-7 inline-flex items-center gap-2 rounded-full bg-accent px-5 py-3 text-sm text-white transition hover:bg-accent-deep"
        >
          <RotateCcw className="size-4" /> Try again
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-5 pb-40 pt-10 sm:px-8 sm:pt-14">
      <p className="text-[11px] uppercase tracking-[0.28em] text-accent">New Life</p>
      <h1 className="mt-3 font-display text-3xl leading-snug text-ink sm:text-4xl">
        Let them begin with one sentence
      </h1>
      <p className="mt-3 text-sm leading-7 text-muted">
        No forms. Introduce them the way you would to a friend, say everything you remember, and Lifemori will understand — you decide what gets saved.
      </p>

      {!aiReady ? (
        <div className="mt-6 rounded-2xl border border-accent/25 bg-accent-soft/50 px-4 py-3 text-xs leading-6 text-accent-deep">
          The AI model isn&apos;t configured yet. Add{" "}
          <code className="font-mono">AI_API_KEY</code> to{" "}
          <code className="font-mono">.env.local</code> and restart; nothing you write will be
          lost.
        </div>
      ) : null}

      <div className="mt-10 space-y-7">
        {messages.map((message) =>
          message.role === "user" ? (
            <div key={message.id} className="flex justify-end">
              <div className="max-w-[85%] rounded-[22px] rounded-br-md bg-accent-soft px-4 py-3 text-[15px] leading-7 text-ink">
                {message.text}
              </div>
            </div>
          ) : (
            <div key={message.id} className="flex gap-3">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
              <div>
                {message.tone === "insight" ? (
                  <p className="text-[11px] uppercase tracking-[0.2em] text-muted">What I see</p>
                ) : null}
                <p className="mt-1 font-display text-[19px] leading-8 text-ink">{message.text}</p>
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
            {failedText ? (
              <button
                type="button"
                onClick={() => void runAnalyze(failedText, { appendUser: false })}
                className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium underline decoration-accent/40 underline-offset-4"
              >
                <RotateCcw className="size-3.5" /> Try again
              </button>
            ) : null}
          </div>
        ) : null}

        {suggestions.length > 0 ? (
          <div className="rounded-2xl border border-line/70 bg-surface/70 px-4 py-3.5">
            <p className="text-xs text-muted">You can also tell me…</p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion.label}
                  type="button"
                  onClick={() => void runAnalyze(suggestion.prompt, { appendUser: true })}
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

        {safetyFlags.length > 0 ? (
          <p className="rounded-2xl bg-leaf-soft px-4 py-3 text-xs leading-6 text-leaf">
            {safetyFlags.join("; ")} If this continues or gets worse, please talk to a vet. Lifemori records; it never diagnoses.
          </p>
        ) : null}

        {hasUnderstanding ? (
          <UnderstandingPanel
            draft={draft}
            editing={editing}
            onToggle={() => setEditing((value) => !value)}
            onChange={setDraft}
          />
        ) : null}

        {photos.length > 0 ? (
          <div>
            <p className="text-xs text-muted">Their photos and videos · tap one to set the cover</p>
            <div className="mt-2.5 flex flex-wrap gap-3">
              {photos.map((photo) => (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => setCoverId(photo.id)}
                  className={`relative size-20 overflow-hidden rounded-2xl border-2 transition ${
                    coverId === photo.id ? "border-accent" : "border-transparent opacity-80"
                  }`}
                >
                  {photo.kind === "video" ? (
                    <video
                      src={photo.previewUrl}
                      muted
                      playsInline
                      preload="metadata"
                      className="size-full object-cover"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photo.previewUrl} alt="Pet photo" className="size-full object-cover" />
                  )}
                  {coverId === photo.id ? (
                    <span className="absolute bottom-1 right-1 rounded-full bg-accent px-1.5 py-0.5 text-[10px] text-white">
                      Cover
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {(hasUnderstanding || photos.length > 0) && !pending ? (
          <div className="rounded-[24px] border border-line/80 bg-surface px-5 py-6 sm:px-6">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-muted">
              <Sparkles className="size-3.5" /> Ready
            </div>
            <p className="mt-2.5 font-display text-2xl text-ink">
              This is where their story begins.
            </p>
            <p className="mt-1.5 text-sm leading-6 text-muted">
              You can keep adding and correcting after creation. Still needed:
              {missing.length > 0 ? missing.join(", ") : "your confirmation"}
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void confirmCreation()}
                disabled={!canCreate || creating}
                className="inline-flex items-center gap-2 rounded-full bg-accent px-6 py-3 text-sm font-medium text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-45"
              >
                {creating ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                {creating ? "Bringing them to life…" : `Create ${name ? `${name}'s` : "their"} life`}
              </button>

              {photos.length === 0 && !skippedPhotos ? (
                <button
                  type="button"
                  onClick={() => setSkippedPhotos(true)}
                  className="text-xs text-muted underline decoration-line underline-offset-4 transition hover:text-ink"
                >
                  Skip photos for now
                </button>
              ) : null}

              {skippedPhotos ? (
                <span className="text-xs text-muted">No photos for now — the page will use a placeholder.</span>
              ) : null}
            </div>
          </div>
        ) : null}

        <div ref={bottomRef} />
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-background/92 backdrop-blur-md">
        <div className="mx-auto max-w-3xl px-5 pb-5 pt-3.5 sm:px-8">
          {messages.length <= 1 ? (
            <button
              type="button"
              onClick={() => setComposer(EXAMPLE)}
              className="mb-2.5 block max-w-full truncate rounded-full border border-line/70 bg-surface px-3.5 py-1.5 text-left text-xs text-muted transition hover:border-accent/40 hover:text-ink"
            >
              Try something like: {EXAMPLE}
            </button>
          ) : null}

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void runAnalyze(composer, { appendUser: true });
            }}
            className="rounded-[22px] border border-line bg-surface px-3 py-2.5 shadow-[0_18px_40px_-30px_rgba(80,52,28,0.5)]"
          >
            <textarea
              value={composer}
              onChange={(event) => setComposer(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void runAnalyze(composer, { appendUser: true });
                }
              }}
              rows={2}
              placeholder={petId ? "Tell me about them — any detail counts…" : "Making space for them…"}
              disabled={!petId || pending}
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
                  disabled={!petId || uploading || photos.length >= 12}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-2 text-xs text-muted transition hover:bg-accent-soft/60 hover:text-ink disabled:opacity-40"
                >
                  {uploading ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <ImagePlus className="size-4" />
                  )}
                  {uploading ? "Uploading" : "Photos / videos"}
                </button>
                <span className="text-[11px] text-muted/70">
                  Photos ≤8MB · Videos ≤50MB
                </span>
              </div>

              <button
                type="submit"
                disabled={!petId || pending || !composer.trim()}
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

function UnderstandingPanel({
  draft,
  editing,
  onToggle,
  onChange,
}: {
  draft: LifeDraft;
  editing: boolean;
  onToggle: () => void;
  onChange: (draft: LifeDraft) => void;
}) {
  const { identity, weight, appearance, personality, preferences } = draft;

  const inputClass =
    "w-full rounded-lg border border-line bg-background px-2.5 py-1.5 text-sm text-ink outline-none focus:border-accent/60";

  return (
    <section className="rounded-[24px] border border-line/70 bg-surface/60 px-5 py-5">
      <div className="flex items-center justify-between">
        <p className="text-[11px] uppercase tracking-[0.2em] text-muted">What I understood</p>
        <button
          type="button"
          onClick={onToggle}
          className="inline-flex items-center gap-1.5 text-xs text-muted transition hover:text-ink"
        >
          {editing ? <Check className="size-3.5" /> : <Pencil className="size-3.5" />}
          {editing ? "Done" : "Edit"}
        </button>
      </div>

      {editing ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-[11px] text-muted">Name</span>
            <input
              value={identity.name ?? ""}
              onChange={(event) =>
                onChange({
                  ...draft,
                  identity: { ...identity, name: event.target.value || null },
                })
              }
              className={`mt-1 ${inputClass}`}
              placeholder="Their name"
            />
          </label>
          <label className="block">
            <span className="text-[11px] text-muted">They are</span>
            <select
              value={identity.species ?? ""}
              onChange={(event) =>
                onChange({
                  ...draft,
                  identity: {
                    ...identity,
                    species: (event.target.value || null) as LifeDraft["identity"]["species"],
                  },
                })
              }
              className={`mt-1 ${inputClass}`}
            >
              <option value="">Not sure yet</option>
              <option value="dog">Dog</option>
              <option value="cat">Cat</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] text-muted">Breed</span>
            <input
              value={identity.breed ?? ""}
              onChange={(event) =>
                onChange({
                  ...draft,
                  identity: { ...identity, breed: event.target.value || null },
                })
              }
              className={`mt-1 ${inputClass}`}
              placeholder="e.g. Shiba Inu"
            />
          </label>
          <label className="block">
            <span className="text-[11px] text-muted">Gender</span>
            <select
              value={identity.gender ?? "unknown"}
              onChange={(event) =>
                onChange({
                  ...draft,
                  identity: {
                    ...identity,
                    gender: event.target.value as LifeDraft["identity"]["gender"],
                  },
                })
              }
              className={`mt-1 ${inputClass}`}
            >
              <option value="unknown">Not sure</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] text-muted">Age (years)</span>
            <input
              type="number"
              min={0}
              max={60}
              step={0.5}
              value={identity.estimated_age_years ?? ""}
              onChange={(event) =>
                onChange({
                  ...draft,
                  identity: {
                    ...identity,
                    estimated_age_years: event.target.value ? Number(event.target.value) : null,
                  },
                })
              }
              className={`mt-1 ${inputClass}`}
              placeholder="e.g. 5"
            />
          </label>
          <label className="block">
            <span className="text-[11px] text-muted">Weight</span>
            <div className="mt-1 flex gap-2">
              <input
                type="number"
                min={0}
                step={0.1}
                value={weight?.value ?? ""}
                onChange={(event) =>
                  onChange({
                    ...draft,
                    weight: event.target.value
                      ? {
                          value: Number(event.target.value),
                          unit: weight?.unit ?? "kg",
                          raw_input: weight?.raw_input ?? null,
                          confidence: weight?.confidence ?? 0.9,
                        }
                      : null,
                  })
                }
                className={inputClass}
                placeholder="e.g. 23"
              />
              <select
                value={weight?.unit ?? "kg"}
                onChange={(event) =>
                  onChange({
                    ...draft,
                    weight: weight
                      ? {
                          ...weight,
                          unit: event.target.value as NonNullable<LifeDraft["weight"]>["unit"],
                        }
                      : null,
                  })
                }
                disabled={!weight}
                className={`w-24 ${inputClass}`}
              >
                <option value="kg">kg</option>
                <option value="lb">lb</option>
                <option value="g">g</option>
              </select>
            </div>
          </label>
        </div>
      ) : (
        <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Row label="Name" value={identity.name} />
          <Row
            label="They are"
            value={
              identity.species
                ? [SPECIES_LABEL[identity.species], identity.breed].filter(Boolean).join(" · ")
                : identity.breed
            }
          />
          <Row
            label="Age"
            value={
              identity.estimated_age_years != null
                ? `About ${identity.estimated_age_years} years${identity.age_note ? ` (${identity.age_note})` : " (owner-reported)"}`
                : null
            }
          />
          <Row
            label="Weight"
            value={weight ? `${weight.value} ${weight.unit}` : null}
          />
          <Row
            label="Gender"
            value={identity.gender && identity.gender !== "unknown" ? GENDER_LABEL[identity.gender] : null}
          />
          <Row label="Personality" value={personality.map((item) => item.trait).join(" · ")} />
          {appearance?.summary ? (
            <div className="sm:col-span-2">
              <dt className="text-[11px] text-muted">Appearance</dt>
              <dd className="mt-0.5 text-sm leading-6 text-ink-soft">{appearance.summary}</dd>
            </div>
          ) : null}
          {preferences.length > 0 ? (
            <div className="sm:col-span-2">
              <dt className="text-[11px] text-muted">Likes</dt>
              <dd className="mt-0.5 text-sm leading-6 text-ink-soft">
                {preferences.map((item) => item.description).join(" · ")}
              </dd>
            </div>
          ) : null}
        </dl>
      )}

      {editing ? (
        <p className="mt-3 text-[11px] text-muted">Editing only changes this draft. Other records stay untouched.</p>
      ) : null}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt className="text-[11px] text-muted">{label}</dt>
      <dd className={`mt-0.5 text-sm ${value ? "text-ink-soft" : "text-muted/60"}`}>
        {value || "Not mentioned yet"}
      </dd>
    </div>
  );
}
