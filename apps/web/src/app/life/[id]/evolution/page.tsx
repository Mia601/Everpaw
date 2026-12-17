import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import type {
  LifeEvolution,
  WeightPoint,
  BehaviorRecord,
  PreferenceRecord,
  AppearanceRecord,
  EvolutionEvent,
} from "@everpaw/shared/lib/life/evolution";
import { formatDate } from "@everpaw/shared/lib/utils";

import { apiGet } from "@/lib/api-server";

/** Milestones and weight history are only shown when the owner made them public. */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return {
    title: "Life Evolution",
    description: "How a life changed over time, told only from real records.",
    alternates: { canonical: `/life/${id}/evolution` },
  };
}

const EMPTY = "Not recorded yet";

function EmptyLine({ children }: { children?: string }) {
  return <p className="mt-3 text-sm leading-7 text-muted">{children ?? EMPTY}</p>;
}

function Section({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[24px] border border-line/80 bg-surface px-6 py-7 sm:px-8">
      <p className="text-[11px] uppercase tracking-[0.22em] text-accent">{eyebrow}</p>
      <h2 className="mt-2 font-display text-2xl text-ink">{title}</h2>
      {children}
    </section>
  );
}

/** 体重折线：只画真实记录点，不插值、不补点；单点时给出说明 */
function WeightChart({ points }: { points: WeightPoint[] }) {
  if (points.length === 0) return <EmptyLine />;

  if (points.length === 1) {
    return (
      <div className="mt-4">
        <div className="flex items-baseline gap-3">
          <span className="font-display text-3xl text-ink">{points[0].label}</span>
          <span className="text-xs text-muted">{formatDate(points[0].recordedAt)}</span>
        </div>
        <p className="mt-3 text-sm leading-7 text-muted">
          One weight record so far. More entries will draw the line as they come in.
        </p>
      </div>
    );
  }

  const width = 560;
  const height = 180;
  const pad = 24;
  const values = points.map((point) => point.valueKg);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const coords = points.map((point, index) => ({
    x: pad + (index / (points.length - 1)) * (width - pad * 2),
    y: height - pad - ((point.valueKg - min) / span) * (height - pad * 2),
    point,
  }));
  const path = coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ");

  return (
    <div className="mt-5">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="Weight over time">
        <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="var(--color-line)" strokeWidth="1" />
        <polyline points={path.replace(/[ML]/g, "").trim()} fill="none" stroke="var(--color-accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {coords.map((c) => (
          <circle key={c.point.id} cx={c.x} cy={c.y} r="4" fill="var(--color-accent)" />
        ))}
      </svg>
      <div className="mt-2 flex items-baseline justify-between text-xs text-muted">
        <span>{points[0].label} · {formatDate(points[0].recordedAt)}</span>
        <span>{points[points.length - 1].label} · {formatDate(points[points.length - 1].recordedAt)}</span>
      </div>
      <p className="mt-3 text-xs leading-6 text-muted">
        Every dot is a real recorded weight. Nothing is filled in between.
      </p>
    </div>
  );
}

function AppearanceList({ records }: { records: AppearanceRecord[] }) {
  if (records.length === 0) return <EmptyLine />;
  return (
    <ol className="mt-4 space-y-4 border-l border-line/80 pl-5">
      {records.map((record) => (
        <li key={record.id} className="relative">
          <span className="absolute -left-[25px] top-2 size-2 rounded-full bg-accent" />
          <p className="text-sm leading-7 text-ink-soft">{record.summary ?? EMPTY}</p>
          {record.features.length > 0 ? (
            <p className="mt-1 text-xs text-muted">{record.features.join(" · ")}</p>
          ) : null}
          <p className="mt-1 text-[11px] text-muted/80">
            {formatDate(record.createdAt)} · {record.source === "ai_vision" ? "From a photo" : "From you"}
          </p>
        </li>
      ))}
    </ol>
  );
}

function BehaviorList({ records }: { records: BehaviorRecord[] }) {
  if (records.length === 0) return <EmptyLine />;
  return (
    <ol className="mt-4 space-y-3">
      {records.map((record) => (
        <li key={record.id} className="flex flex-wrap items-baseline justify-between gap-2 text-sm leading-7 text-ink-soft">
          <span>{record.description}</span>
          <span className="text-[11px] text-muted">{formatDate(record.recordedAt)}</span>
        </li>
      ))}
    </ol>
  );
}

function PreferenceList({ records }: { records: PreferenceRecord[] }) {
  if (records.length === 0) return <EmptyLine />;
  return (
    <ol className="mt-4 space-y-3">
      {records.map((record) => (
        <li key={record.id} className="flex flex-wrap items-baseline justify-between gap-2 text-sm leading-7 text-ink-soft">
          <span>
            <span className="text-xs uppercase tracking-[0.12em] text-muted">{record.category} · </span>
            {record.description}
            {!record.isActive ? <span className="ml-2 text-[11px] text-muted/80">past</span> : null}
          </span>
          <span className="text-[11px] text-muted">{formatDate(record.createdAt)}</span>
        </li>
      ))}
    </ol>
  );
}

function MilestoneList({ records }: { records: EvolutionEvent[] }) {
  if (records.length === 0) return <EmptyLine />;
  return (
    <ol className="mt-4 space-y-3">
      {records.map((record) => (
        <li key={record.id} className="rounded-xl bg-background/70 px-4 py-3">
          <p className="text-sm text-ink-soft">
            <span className="text-[11px] uppercase tracking-[0.14em] text-accent">{record.title} · </span>
            {record.description}
          </p>
          <p className="mt-1 text-[11px] text-muted">{formatDate(record.occurredAt)}</p>
        </li>
      ))}
    </ol>
  );
}

export default async function EvolutionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const result = await apiGet<{ evolution: LifeEvolution }>(`/api/lives/${id}/evolution`);
  if (!result.ok) notFound();

  const { evolution } = result.data;
  const name = evolution.pet.name ?? "Their";

  return (
    <div className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/life/${id}/home`}
          className="text-xs text-muted underline decoration-line underline-offset-4 transition hover:text-ink"
        >
          Back to their page
        </Link>
        <Link
          href={`/life/${id}/timeline`}
          className="text-xs text-muted underline decoration-line underline-offset-4 transition hover:text-ink"
        >
          Life timeline
        </Link>
      </div>

      <header className="mt-6">
        <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Life Evolution</p>
        <h1 className="mt-3 font-display text-4xl text-ink">
          {name}&apos;s story over time
        </h1>
        <p className="mt-3 text-sm leading-7 text-muted">
          {evolution.isOwner
            ? "Only what was actually recorded. Nothing here is filled in or guessed."
            : "The milestones and details their owner chose to share."}
        </p>
      </header>

      <div className="mt-10 space-y-6">
        {evolution.stage ? (
          <Section eyebrow="Life stage" title={evolution.stage.label}>
            <p className="mt-3 text-sm leading-7 text-ink-soft">{evolution.stage.detail}</p>
            <p className="mt-2 text-xs text-muted">
              Based on their birthday or estimated age — not an AI guess.
            </p>
          </Section>
        ) : null}

        <Section eyebrow="Body" title="Weight over time">
          <WeightChart points={evolution.weight.points} />
        </Section>

        <Section eyebrow="Appearance" title="How they looked">
          <AppearanceList records={evolution.appearance} />
        </Section>

        <Section eyebrow="Behavior" title="Little changes">
          <BehaviorList records={evolution.behavior} />
        </Section>

        <Section eyebrow="Preferences" title="What they love">
          <PreferenceList records={evolution.preferences} />
        </Section>

        <Section eyebrow="Milestones" title="Moments worth keeping">
          <MilestoneList records={evolution.milestones} />
        </Section>

        {evolution.isOwner && evolution.snapshots.length > 0 ? (
          <Section eyebrow="History" title="Life versions">
            <ul className="mt-4 space-y-2 text-sm text-ink-soft">
              {evolution.snapshots.map((snapshot) => (
                <li key={snapshot.version} className="flex flex-wrap items-baseline justify-between gap-2">
                  <span>V{snapshot.version} · {snapshot.reason ?? "Life update"}</span>
                  <span className="text-xs text-muted">{formatDate(snapshot.created_at)}</span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
    </div>
  );
}
