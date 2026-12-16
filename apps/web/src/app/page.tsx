import Link from "next/link";

import { getCurrentUser } from "@/lib/supabase/server";

const PRINCIPLES = [
  {
    index: "01",
    title: "Start by talking",
    body: "No forms to fill in. Introduce your pet the way you would to a friend — one sentence is enough. Everpaw picks up the name, age, breed, weight and personality.",
  },
  {
    index: "02",
    title: "AI understands, you decide",
    body: "The model only interprets; the database only stores what you confirm. Every detail can be edited before it becomes part of the record.",
  },
  {
    index: "03",
    title: "One continuous memory",
    body: "Identity, current state, life moments and versions are kept apart. What happens today never erases what happened yesterday.",
  },
];

const UNDERSTOOD = [
  { label: "Name", value: "Mochi" },
  { label: "Breed · Species", value: "Shiba Inu · Dog" },
  { label: "Age", value: "About 5 years (owner-reported)" },
  { label: "Weight", value: "23 kg" },
  { label: "Personality", value: "Food-motivated · Clingy" },
];

export default async function LandingPage() {
  const user = await getCurrentUser();

  return (
    <div className="grain">
      <section className="mx-auto grid max-w-6xl gap-14 px-5 pb-16 pt-16 sm:px-8 sm:pt-24 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-16">
        <div className="animate-rise">
          <p className="text-[11px] uppercase tracking-[0.28em] text-accent">
            Digital life · A living record
          </p>
          <h1 className="mt-5 font-display text-[2.6rem] leading-[1.14] text-balance text-ink sm:text-6xl">
            Every paw
            <br />
            has a story.
          </h1>
          <p className="mt-5 font-display text-lg italic text-muted">
            And it deserves to be kept.
          </p>
          <p className="mt-6 max-w-xl text-[15px] leading-8 text-ink-soft">
            Everpaw is not another pet profile. Describe their life in your own words — Everpaw
            understands it, sorts it, and turns it into a memory that keeps growing with them.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link
              href={user ? "/create" : "/signup?next=/create"}
              className="rounded-full bg-accent px-6 py-3.5 text-sm font-medium text-white transition hover:bg-accent-deep"
            >
              Start their story
            </Link>
            <Link
              href={user ? "/my-lives" : "/login"}
              className="rounded-full border border-line bg-surface/70 px-6 py-3.5 text-sm text-ink-soft transition hover:border-accent/40 hover:text-ink"
            >
              {user ? "Go to My Lives" : "I already have an account"}
            </Link>
          </div>

          <p className="mt-4 text-xs text-muted">
            No questionnaire · One sentence to begin · Add more anytime
          </p>
        </div>

        <div className="animate-rise lg:justify-self-end" style={{ animationDelay: "120ms" }}>
          <div className="relative rounded-[28px] border border-line/80 bg-surface px-6 py-7 shadow-[0_28px_60px_-42px_rgba(80,52,28,0.4)] sm:px-8">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-muted">
              <span className="size-1.5 rounded-full bg-leaf" />
              Life Studio · understanding
            </div>

            <p className="mt-5 font-display text-[22px] leading-snug text-ink">
              Welcome. Tell me about them, and I&apos;ll start their story.
            </p>
            <p className="mt-2 text-sm leading-7 text-muted">
              Their name, age, breed, personality — anything you feel like sharing. There is no
              fixed format.
            </p>

            <div className="mt-7 rounded-2xl bg-accent-soft/55 px-4 py-3.5 text-sm leading-7 text-ink-soft">
              This is Mochi, my 5-year-old Shiba Inu. He&apos;s a boy, about 23 kg, a little
              chubby, loves food, and follows me everywhere.
            </div>

            <div className="mt-6 space-y-2.5 border-l-2 border-accent/45 pl-4">
              <p className="text-[11px] uppercase tracking-[0.18em] text-muted">
                What I understood
              </p>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
                {UNDERSTOOD.map((item) => (
                  <div
                    key={item.label}
                    className={item.label === "Personality" ? "col-span-2" : undefined}
                  >
                    <dt className="text-xs text-muted">{item.label}</dt>
                    <dd className="mt-0.5 text-ink">{item.value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <p className="mt-6 text-sm leading-7 text-muted">
              Anything unclear stays unknown. Everpaw only asks one gentle question at a time.
            </p>
          </div>
        </div>
      </section>

      <section className="border-y border-line/70 bg-surface/50">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 sm:px-8 md:grid-cols-3">
          {PRINCIPLES.map((item) => (
            <div key={item.index}>
              <p className="font-display text-sm text-accent">{item.index}</p>
              <h2 className="mt-3 font-display text-xl text-ink">{item.title}</h2>
              <p className="mt-3 text-sm leading-7 text-muted">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
        <div className="rounded-[28px] border border-line/80 bg-surface px-6 py-10 sm:px-10 sm:py-12">
          <p className="font-display text-2xl leading-relaxed text-balance text-ink-soft sm:text-[28px]">
            &ldquo;They may never say it out loud, but every small thing you remember
            <br className="hidden sm:block" /> is worth keeping well.&rdquo;
          </p>
          <p className="mt-4 text-sm text-muted">That is all Everpaw wants to do.</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href={user ? "/create" : "/signup?next=/create"}
              className="rounded-full bg-accent px-6 py-3 text-sm font-medium text-white transition hover:bg-accent-deep"
            >
              Create a life
            </Link>
            <Link
              href="/discover"
              className="rounded-full border border-line px-6 py-3 text-sm text-ink-soft transition hover:border-accent/40 hover:text-ink"
            >
              Read public stories
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}