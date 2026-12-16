import Link from "next/link";

import { getCurrentUser } from "@/lib/supabase/server";

const STEPS = [
  {
    index: "01",
    title: "Capture",
    body: "Save photos, videos, stories, and everyday moments.",
  },
  {
    index: "02",
    title: "Understand",
    body: "Let AI organize memories, recognize meaningful connections, and help you rediscover the past.",
  },
  {
    index: "03",
    title: "Bring to Life",
    body: "Turn selected memories into living portraits, memory cards, and life stories.",
  },
];

const STORY = [
  { label: "Daily life", value: "The little things, kept close." },
  { label: "Milestones", value: "Every chapter, in its place." },
  { label: "Habits & quirks", value: "What makes them who they are." },
  { label: "Over the years", value: "A life that keeps unfolding." },
];

export default async function LandingPage() {
  const user = await getCurrentUser();
  const startHref = user ? "/create" : "/signup?next=/create";

  return (
    <div>
      {/* Section 1 — Hero · Vivid Red */}
      <section className="relative overflow-hidden bg-accent">
        <div
          className="pointer-events-none absolute inset-0 opacity-30"
          style={{
            backgroundImage: "radial-gradient(rgba(255,252,248,0.5) 1px, transparent 1px)",
            backgroundSize: "22px 22px",
          }}
          aria-hidden="true"
        />
        <div className="relative mx-auto grid max-w-6xl gap-14 px-5 pb-20 pt-16 sm:px-8 sm:pb-24 sm:pt-24 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-16">
          <div className="animate-rise">
            <p className="text-[11px] font-medium uppercase tracking-[0.3em] text-white/80">
              A living memory, kept for life
            </p>
            <h1 className="mt-6 font-display text-[2.9rem] leading-[1.08] text-balance text-white sm:text-[4.4rem]">
              Every Life Has a Story Worth Keeping.
            </h1>
            <p className="mt-7 max-w-xl text-base leading-8 text-white/85">
              Your pet&apos;s life is full of little moments. Lifemori helps you capture them,
              understand their journey, and keep every memory close.
            </p>

            <div className="mt-10 flex flex-wrap items-center gap-3">
              <Link
                href={startHref}
                className="rounded-full bg-surface px-7 py-3.5 text-sm font-semibold text-accent shadow-[0_12px_30px_-14px_rgba(48,37,34,0.5)] transition hover:-translate-y-0.5 hover:bg-white"
              >
                Start Your Pet&apos;s Story
              </Link>
              <Link
                href="#discover-lifemori"
                className="rounded-full border border-white/60 px-7 py-3.5 text-sm font-medium text-white transition hover:bg-white/10"
              >
                Discover Lifemori
              </Link>
            </div>

            <p className="mt-5 text-xs text-white/70">
              No questionnaire · One sentence to begin · Add more anytime
            </p>
          </div>

          <div className="animate-rise lg:justify-self-end" style={{ animationDelay: "140ms" }}>
            <div className="relative rounded-[28px] bg-surface px-6 py-7 shadow-[0_36px_70px_-34px_rgba(48,37,34,0.55)] sm:px-8">
              <span className="absolute -right-3 -top-3 size-10 rounded-full bg-yellow" aria-hidden="true" />
              <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.2em] text-accent">
                <span className="size-1.5 rounded-full bg-accent animate-breathe" />
                Life Studio · understanding
              </div>

              <p className="mt-5 font-display text-[23px] leading-snug text-ink">
                Welcome. Tell me about them, and I&apos;ll start their story.
              </p>
              <p className="mt-2 text-sm leading-7 text-ink-soft">
                Their name, age, breed, personality — anything you feel like sharing. There is no
                fixed format.
              </p>

              <div className="mt-7 rounded-2xl bg-peach/45 px-4 py-3.5 text-sm leading-7 text-ink">
                This is Mochi, my 5-year-old Shiba Inu. He&apos;s a boy, about 23 kg, a little
                chubby, loves food, and follows me everywhere.
              </div>

              <div className="mt-6 space-y-2.5 border-l-2 border-accent/50 pl-4">
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-ink-soft">
                  What I understood
                </p>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
                  <div>
                    <dt className="text-xs text-muted">Name</dt>
                    <dd className="mt-0.5 font-medium text-ink">Mochi</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Breed · Species</dt>
                    <dd className="mt-0.5 font-medium text-ink">Shiba Inu · Dog</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Age</dt>
                    <dd className="mt-0.5 font-medium text-ink">About 5 years (owner-reported)</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Weight</dt>
                    <dd className="mt-0.5 font-medium text-ink">23 kg</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-xs text-muted">Personality</dt>
                    <dd className="mt-0.5 font-medium text-ink">Food-motivated · Clingy</dd>
                  </div>
                </dl>
              </div>

              <p className="mt-6 text-sm leading-7 text-ink-soft">
                Anything unclear stays unknown. Lifemori only asks one gentle question at a time.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2 — The Story of a Life · Warm Ivory */}
      <section id="discover-lifemori" className="bg-background">
        <div className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
          <p className="text-[11px] font-medium uppercase tracking-[0.3em] text-accent">
            The story of a life
          </p>
          <h2 className="mt-5 max-w-3xl font-display text-4xl leading-[1.15] text-balance text-ink sm:text-5xl">
            A Life Is More Than a Collection of Photos.
          </h2>
          <p className="mt-6 max-w-2xl text-[15px] leading-8 text-ink-soft">
            Every photo holds a moment. Every little habit tells a story. Every year brings
            something new. Lifemori brings those moments together into a living memory of your
            pet&apos;s life.
          </p>
          <div className="mt-12 grid gap-5 sm:grid-cols-2">
            {STORY.map((item, i) => (
              <div
                key={item.label}
                className="animate-reveal lift rounded-[22px] border border-line bg-surface px-7 py-8"
                style={{ animationDelay: `${i * 70}ms` }}
              >
                <p className="font-display text-2xl text-accent">{item.label}</p>
                <p className="mt-3 text-sm leading-7 text-ink-soft">{item.value}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 3 — How Lifemori Works · Peach */}
      <section className="bg-peach">
        <div className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
          <p className="text-[11px] font-medium uppercase tracking-[0.3em] text-ink-soft">
            How Lifemori works
          </p>
          <h2 className="mt-5 max-w-3xl font-display text-4xl leading-[1.15] text-balance text-ink sm:text-5xl">
            Your Pet&apos;s Life, Beautifully Remembered.
          </h2>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {STEPS.map((step, i) => (
              <div
                key={step.index}
                className="animate-reveal rounded-[24px] bg-surface px-7 py-9 shadow-[0_20px_50px_-40px_rgba(48,37,34,0.45)]"
                style={{ animationDelay: `${i * 90}ms` }}
              >
                <p className="font-display text-4xl text-accent">{step.index}</p>
                <h3 className="mt-6 font-display text-2xl text-ink">{step.title}</h3>
                <p className="mt-3 text-sm leading-7 text-ink-soft">{step.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 4 — Life Timeline · Soft White */}
      <section className="bg-surface">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 py-24 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.3em] text-accent">
              Life timeline
            </p>
            <h2 className="mt-5 font-display text-4xl leading-[1.15] text-balance text-ink sm:text-5xl">
              Every Moment Becomes Part of Their Story.
            </h2>
            <p className="mt-6 max-w-xl text-[15px] leading-8 text-ink-soft">
              Moments, growth and changes, gathered on one clear timeline — each one kept as it
              happened, never rewritten.
            </p>
          </div>
          <div className="relative rounded-[24px] border border-line bg-background px-7 py-9">
            <div className="relative border-l-2 border-peach pl-7">
              {[
                { when: "Early days", what: "The first days, remembered." },
                { when: "A small habit", what: "The thing that always makes you smile." },
                { when: "This year", what: "A new chapter, still unfolding." },
              ].map((item) => (
                <div key={item.when} className="relative pb-9 last:pb-0">
                  <span className="absolute -left-[35px] top-1.5 size-3 rounded-full border-[3px] border-background bg-accent" />
                  <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-accent">
                    {item.when}
                  </p>
                  <p className="mt-1 font-display text-lg text-ink">{item.what}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 5 — Living Portrait · Warm Ivory */}
      <section className="bg-background">
        <div className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
          <div className="rounded-[28px] border border-line bg-surface px-6 py-12 sm:px-12">
            <p className="text-[11px] font-medium uppercase tracking-[0.3em] text-accent">
              Living portrait
            </p>
            <h2 className="mt-5 font-display text-4xl leading-[1.15] text-balance text-ink sm:text-5xl">
              A Memory That Moves.
            </h2>
            <p className="mt-6 max-w-2xl text-[15px] leading-8 text-ink-soft">
              Select a real photo and see it reimagined as a short, moving portrait. Original
              memories always stay distinct from what AI creates.
            </p>
            <div className="mt-10 grid gap-5 sm:grid-cols-2">
              <div className="rounded-[20px] bg-peach/40 px-6 py-8">
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-ink-soft">
                  Original photo
                </p>
                <p className="mt-3 font-display text-xl text-ink">A real moment you saved</p>
              </div>
              <div className="rounded-[20px] bg-accent px-6 py-8">
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-white/75">
                  AI-generated portrait
                </p>
                <p className="mt-3 font-display text-xl text-white">
                  That same moment, set in motion
                </p>
              </div>
            </div>
            <p className="mt-6 text-xs text-muted">
              AI portraits are generated interpretations, not real footage of your pet.
            </p>
          </div>
        </div>
      </section>

      {/* Section 6 — Final CTA · Dark Cocoa */}
      <section className="bg-ink">
        <div className="mx-auto max-w-6xl px-5 py-24 text-center sm:px-8">
          <span className="mx-auto mb-8 block size-12 rounded-full bg-yellow" aria-hidden="true" />
          <h2 className="font-display text-4xl leading-[1.15] text-balance text-surface sm:text-5xl">
            Their Story Deserves to Be Remembered.
          </h2>
          <p className="mx-auto mt-6 max-w-xl text-[15px] leading-8 text-surface/75">
            Start preserving the moments that make their life uniquely theirs.
          </p>
          <Link
            href={startHref}
            className="mt-10 inline-flex rounded-full bg-accent px-8 py-4 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:bg-accent-deep"
          >
            Create Your Pet&apos;s Life Story
          </Link>
        </div>
      </section>
    </div>
  );
}
