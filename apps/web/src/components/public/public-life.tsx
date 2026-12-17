import Link from "next/link";

import { formatDate } from "@everpaw/shared/lib/utils";

import { ShareButton } from "@/components/life/share-button";

export type PublicPhoto = {
  id: string;
  url: string;
  alt: string | null;
  kind: "image" | "video";
};

export type PublicEvent = {
  id: string;
  title: string;
  detail: string | null;
  occurredAt: string;
  isFeatured: boolean;
};

export type PublicFact = { label: string; value: string };

const SECTION = "px-[8vw] py-24 max-md:px-[22px] max-md:py-16";
const KICKER = "text-[11px] font-medium uppercase tracking-[0.28em]";
const HEADING =
  "font-display text-[clamp(2.5rem,5vw,4rem)] leading-[1.02] tracking-[-0.02em] text-ink";

/** Page-level anchor rail. The site header owns the top navigation. */
export function PublicAnchorNav({
  name,
  startHref,
}: {
  name: string | null;
  startHref: string;
}) {
  const links = [
    { href: "#story", label: "Our story" },
    { href: "#memories", label: "Memories" },
    { href: "#timeline", label: "Timeline" },
    { href: "#about", label: name ? `About ${name}` : "About" },
  ];

  return (
    <nav className="sticky top-16 z-30 border-b border-line bg-surface/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3 px-[8vw] py-3 max-md:px-[22px]">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-ink-soft">
          {links.map((link) => (
            <a key={link.href} href={link.href} className="transition hover:text-accent">
              {link.label}
            </a>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <ShareButton name={name} />
          <Link
            href={startHref}
            className="rounded-full bg-ink px-4 py-2 text-xs font-medium text-surface transition hover:bg-accent"
          >
            Create your page ↗
          </Link>
        </div>
      </div>
    </nav>
  );
}

function ArchEmpty({
  title,
  line,
  tone = "light",
}: {
  title: string;
  line: string;
  tone?: "light" | "onRed";
}) {
  const onRed = tone === "onRed";
  return (
    <div
      className={`flex size-full flex-col items-center justify-center gap-3 px-8 text-center ${
        onRed ? "bg-white/10" : "bg-background/50"
      }`}
    >
      <span
        className={`grid size-14 place-items-center rounded-full font-display text-2xl ${
          onRed ? "bg-surface text-accent" : "bg-surface text-accent"
        }`}
      >
        ✳
      </span>
      <p className={`font-display text-[26px] leading-tight ${onRed ? "text-white" : "text-ink"}`}>
        {title}
      </p>
      <p className={`text-sm leading-6 ${onRed ? "text-white/80" : "text-ink-soft"}`}>{line}</p>
      <p className={`text-[11px] tracking-[0.12em] ${onRed ? "text-white/60" : "text-muted"}`}>
        Not recorded yet
      </p>
    </div>
  );
}

/** A designed empty state that keeps the section's own colour and rhythm. */
export function PublicEmpty({ title, line }: { title: string; line: string }) {
  return (
    <div className="rounded-[24px] border border-dashed border-line bg-surface/70 px-6 py-12">
      <div className="mx-auto h-40 w-32 rounded-[48%_48%_18px_18px] border border-dashed border-line bg-background/60">
        <div className="flex size-full flex-col items-center justify-center gap-2">
          <span className="grid size-11 place-items-center rounded-full bg-surface font-display text-xl text-accent">
            ✳
          </span>
        </div>
      </div>
      <p className="mt-6 text-center font-display text-[28px] text-ink">{title}</p>
      <p className="mx-auto mt-2 max-w-md text-center text-sm leading-7 text-ink-soft">{line}</p>
      <p className="mt-3 text-center text-[11px] tracking-[0.12em] text-muted">Not recorded yet</p>
    </div>
  );
}

export function PublicHero({
  name,
  lead,
  pills,
  cover,
}: {
  name: string | null;
  lead: string | null;
  pills: string[];
  cover: PublicPhoto | null;
}) {
  return (
    <section className="relative overflow-hidden bg-accent">
      <div
        className="pointer-events-none absolute -right-[160px] -top-[230px] size-[500px] rounded-full border border-white/20 shadow-[0_0_0_55px_rgba(255,255,255,0.04),0_0_0_110px_rgba(255,255,255,0.03)]"
        aria-hidden="true"
      />
      <div className="relative mx-auto grid max-w-[1180px] items-center gap-16 px-[8vw] py-[70px] max-md:px-[22px] max-md:py-12 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="animate-rise">
          <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-white/80">
            A little life, a thousand stories
          </p>
          {name ? (
            <h1 className="mt-6 font-display text-[clamp(3.6rem,9vw,7.25rem)] leading-[0.9] tracking-[-0.05em] text-white">
              Meet<br />
              <span className="text-yellow">{name}.</span>
            </h1>
          ) : (
            <h1 className="mt-6 font-display text-[clamp(3.6rem,9vw,7.25rem)] leading-[0.9] tracking-[-0.05em] text-white">
              A life<br />
              <span className="text-yellow">worth keeping.</span>
            </h1>
          )}
          {lead ? (
            <p className="mt-7 max-w-[450px] text-[17px] leading-[1.75] text-white/90">{lead}</p>
          ) : null}
          {pills.length > 0 ? (
            <div className="mt-7 flex flex-wrap gap-2">
              {pills.map((pill) => (
                <span
                  key={pill}
                  className="rounded-full border border-white/60 px-3.5 py-2 text-xs text-white"
                >
                  {pill}
                </span>
              ))}
            </div>
          ) : null}
          <p className="mt-6 text-xs text-white/70">A life story, lovingly kept with Lifemori.</p>
        </div>

        <div className="relative mx-auto w-full max-w-[490px] max-md:w-[88%]">
          <div className="relative h-[470px] overflow-hidden rounded-[48%_48%_22px_22px] bg-accent-soft/60 max-md:h-[360px]">
            {cover ? (
              cover.kind === "video" ? (
                <video
                  src={cover.url}
                  className="size-full object-cover"
                  muted
                  autoPlay
                  loop
                  playsInline
                  preload="metadata"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={cover.url}
                  alt={cover.alt ?? name ?? "A pet photo"}
                  className="size-full object-cover"
                />
              )
            ) : (
              <ArchEmpty
                tone="onRed"
                title="A space for their favorite photo."
                line="This is where a real moment will live."
              />
            )}
          </div>
          {name ? (
            <div className="absolute bottom-4 left-4 rounded-xl bg-ink/75 px-4 py-3 text-xs text-white backdrop-blur-sm">
              {name} · one of a kind
            </div>
          ) : null}
          <div
            className="absolute -right-5 top-9 grid size-24 rotate-[9deg] place-items-center rounded-full bg-yellow text-center font-display text-[17px] leading-[1.05] text-ink max-md:size-[85px] max-md:text-sm"
            aria-hidden="true"
          >
            one<br />of a<br />kind ✳
          </div>
        </div>
      </div>
    </section>
  );
}

export function PublicStory({
  name,
  summary,
  detail,
}: {
  name: string | null;
  summary: string | null;
  detail: string | null;
}) {
  return (
    <section id="story" className={`bg-background ${SECTION}`}>
      <div className="mx-auto grid max-w-[1120px] gap-16 lg:grid-cols-[0.8fr_1.2fr] max-lg:gap-6">
        <div>
          <p className={`${KICKER} text-accent`}>{name ? `A little about ${name}` : "A little about them"}</p>
          <h2 className={`mt-4 ${HEADING}`}>
            Big personality.<br />Little moments.
          </h2>
        </div>
        {summary || detail ? (
          <div>
            {summary ? (
              <p className="max-w-[670px] text-[18px] leading-[1.85] text-ink-soft">
                <strong className="font-medium text-ink">{summary}</strong>
              </p>
            ) : null}
            {detail ? (
              <p className="mt-4 max-w-[670px] text-sm leading-7 text-muted">{detail}</p>
            ) : null}
            <p className="mt-6 font-display text-2xl italic text-ink-soft">
              Told by the people who love them.
            </p>
          </div>
        ) : (
          <PublicEmpty
            title="A story told in their own words."
            line="The little details are already here. The words will find their place soon."
          />
        )}
      </div>
    </section>
  );
}

function PhotoTile({ photo, className = "" }: { photo: PublicPhoto; className?: string }) {
  return (
    <div className={`relative overflow-hidden rounded-[18px] bg-accent-soft/50 ${className}`}>
      {photo.kind === "video" ? (
        <video
          src={photo.url}
          className="size-full object-cover"
          muted
          playsInline
          preload="metadata"
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photo.url}
          alt={photo.alt ?? "A shared photo"}
          className="size-full object-cover transition duration-500 hover:scale-[1.04]"
        />
      )}
      {photo.alt && photo.alt.length <= 48 ? (
        <>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-ink/70 to-transparent" />
          <p className="absolute bottom-4 left-4 z-10 pr-4 text-[13px] font-medium leading-snug text-white">
            {photo.alt}
          </p>
        </>
      ) : null}
    </div>
  );
}

export function PublicMemories({ photos }: { photos: PublicPhoto[] }) {
  const many = photos.length >= 4;
  return (
    <section id="memories" className={`bg-surface ${SECTION}`}>
      <div className="mx-auto max-w-[1120px]">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className={`${KICKER} text-accent`}>Little moments, kept forever</p>
            <h2 className={`mt-4 ${HEADING}`}>Life lately.</h2>
          </div>
          <p className="max-w-[350px] text-sm leading-[1.6] text-muted">
            The frames their person chose to share.
          </p>
        </div>

        <div className="mt-9">
          {photos.length === 0 ? (
            <PublicEmpty
              title="Every real moment finds a place here."
              line="A gallery grows one shared photo at a time."
            />
          ) : many ? (
            <div className="grid grid-cols-3 grid-auto-rows-[190px] gap-3.5 max-md:grid-cols-2">
              {photos.map((photo, index) => (
                <PhotoTile
                  key={photo.id}
                  photo={photo}
                  className={index === 0 ? "row-span-2" : ""}
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3.5">
              {photos.map((photo, index) => (
                <PhotoTile
                  key={photo.id}
                  photo={photo}
                  className={photos.length === 1 ? "col-span-2 aspect-[16/9]" : "aspect-[4/3]"}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function PublicTimeline({ events }: { events: PublicEvent[] }) {
  return (
    <section id="timeline" className={`bg-peach ${SECTION}`}>
      <div className="mx-auto grid max-w-[1120px] gap-20 lg:grid-cols-[0.8fr_1.2fr] max-lg:gap-6">
        <div>
          <p className={`${KICKER} text-accent`}>The story so far</p>
          <h2 className={`mt-4 ${HEADING}`}>
            One moment<br />at a time.
          </h2>
          <p className="mt-6 max-w-[350px] text-sm leading-[1.7] text-[#76594f]">
            A life timeline grows with the moments their person chooses to keep.
          </p>
        </div>
        <div className="border-t border-[#d8a596]">
          {events.length === 0 ? (
            <div className="mt-5">
              <PublicEmpty
                title="Their story is still taking shape."
                line="Each shared moment will find its place here, in its own time."
              />
            </div>
          ) : (
            events.map((event) => (
              <div
                key={event.id}
                className="grid grid-cols-[100px_1fr] gap-5 border-b border-[#d8a596] py-6 max-sm:grid-cols-[78px_1fr] max-sm:gap-3"
              >
                <p className="pt-1 text-[10px] font-medium uppercase tracking-[0.12em] text-[#91695c]">
                  {formatDate(event.occurredAt)}
                </p>
                <div>
                  <h3 className="font-display text-[23px] leading-snug text-ink">
                    {event.isFeatured ? (
                      <span className="mr-2 inline-block size-2 rounded-full bg-accent align-middle" />
                    ) : null}
                    {event.title}
                  </h3>
                  {event.detail ? (
                    <p className="mt-2 text-[13px] leading-[1.6] text-[#76594f]">{event.detail}</p>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}

export function PublicAbout({
  name,
  tags,
  facts,
}: {
  name: string | null;
  tags: string[];
  facts: PublicFact[];
}) {
  return (
    <section id="about" className={`bg-background ${SECTION}`}>
      <div className="mx-auto max-w-[1120px]">
        <p className={`${KICKER} text-accent`}>The little details</p>
        <h2 className={`mt-4 ${HEADING}`}>
          {name ? `Getting to know ${name}.` : "Getting to know them."}
        </h2>

        {tags.length === 0 && facts.length === 0 ? (
          <div className="mt-9">
            <PublicEmpty
              title="The little details gather here."
              line="What makes them who they are, kept in one place."
            />
          </div>
        ) : (
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            <div className="rounded-[20px] border border-line bg-surface px-7 py-7">
              <h3 className="font-display text-[25px] text-ink">Things that make them, them.</h3>
              {tags.length > 0 ? (
                <div className="mt-5 flex flex-wrap gap-2">
                  {tags.map((tag) => (
                    <span key={tag} className="rounded-full bg-background px-3.5 py-2.5 text-xs text-ink-soft">
                      {tag}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-5 text-xs text-muted">Not recorded yet</p>
              )}
            </div>
            <div className="rounded-[20px] border border-line bg-surface px-7 py-7">
              <h3 className="font-display text-[25px] text-ink">Their profile</h3>
              {facts.length > 0 ? (
                <dl className="mt-4">
                  {facts.map((fact) => (
                    <div
                      key={fact.label}
                      className="flex justify-between border-b border-line py-2.5 text-[13px] last:border-0"
                    >
                      <dt className="text-muted">{fact.label}</dt>
                      <dd className="font-medium text-ink-soft">{fact.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mt-5 text-xs text-muted">Not recorded yet</p>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export function PublicManifesto() {
  return (
    <section className="bg-ink px-6 py-20 text-center">
      <p className={`${KICKER} text-yellow`}>More than a profile</p>
      <h2 className="mx-auto mt-4 max-w-[740px] font-display text-[clamp(2.5rem,5vw,4rem)] leading-[1.05] text-surface">
        Because a life is made of more than facts.
      </h2>
      <p className="mx-auto mt-5 max-w-[570px] text-sm leading-[1.7] text-[#d7c7bd]">
        Lifemori helps families keep real moments together, rediscover the little details, and see a
        beloved companion&apos;s story take shape over time.
      </p>
    </section>
  );
}

export function PublicCta({ startHref }: { startHref: string }) {
  return (
    <section id="create" className="bg-accent px-6 py-[75px] text-center">
      <h2 className="mx-auto max-w-[800px] font-display text-[clamp(2.5rem,5vw,4rem)] leading-[1.05] text-white">
        Every Life Has a Story Worth Keeping.
      </h2>
      <p className="mt-4 text-sm text-white/85">
        Start creating a life story for the one who makes yours brighter.
      </p>
      <Link
        href={startHref}
        className="mt-7 inline-flex rounded-full bg-yellow px-6 py-3.5 text-[13px] font-medium text-ink transition hover:-translate-y-0.5"
      >
        Create your pet&apos;s Lifemori page ↗
      </Link>
    </section>
  );
}
