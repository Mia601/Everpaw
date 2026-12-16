import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import type { LifeDetail } from "@everpaw/shared/lib/life/queries";
import { EVENT_LABEL } from "@everpaw/shared/lib/life/updates";
import type { ConsentState } from "@everpaw/shared/lib/training/consent";
import {
  formatAge,
  formatDate,
  GENDER_LABEL,
  SPECIES_LABEL,
} from "@everpaw/shared/lib/utils";

import { LifeActions } from "@/components/life/life-actions";
import { MediaManager } from "@/components/life/media-manager";
import { ShareButton } from "@/components/life/share-button";
import { TrainingConsent } from "@/components/life/training-consent";
import { apiGet } from "@/lib/api-server";

/** 公开主页的分享卡片：标题、简介与封面都来自主人公开的内容 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const detail = await apiGet<{ life: LifeDetail }>(`/api/lives/${id}`);
  if (!detail.ok) return { title: "数字生命" };

  const { pet, identity, photos } = detail.data.life;
  const name = pet.name ?? "一只小生命";
  const age = formatAge({
    birthday: identity?.birthday ?? null,
    estimated_age_years: identity?.estimated_age_years ?? null,
  });
  const description =
    pet.summary ??
    ([identity?.breed, pet.species ? SPECIES_LABEL[pet.species] : null, age]
      .filter(Boolean)
      .join(" · ") || "在 Everpaw 上，一段会继续生长的生命记忆。");
  const cover = photos[0]?.url;

  return {
    title: name,
    description,
    openGraph: {
      title: `${name} · Everpaw`,
      description,
      type: "profile",
      images: cover ? [{ url: cover }] : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title: `${name} · Everpaw`,
      description,
      images: cover ? [cover] : undefined,
    },
  };
}

export default async function LifePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const detail = await apiGet<{ life: LifeDetail }>(`/api/lives/${id}`);
  if (!detail.ok) notFound();
  const life = detail.data.life;

  let consent: ConsentState | null = null;
  if (life.isOwner) {
    const consentResult = await apiGet<{ consent: ConsentState }>(`/api/lives/${id}/consent`);
    if (consentResult.ok) consent = consentResult.data.consent;
  }

  const { pet, identity, appearance, weight, personality, preferences, photos } = life;
  const age = formatAge({
    birthday: identity?.birthday ?? null,
    estimated_age_years: identity?.estimated_age_years ?? null,
  });
  const cover = photos[0] ?? null;

  return (
    <article className="pb-16">
      <div className="relative mx-auto max-w-6xl px-0 sm:px-8 sm:pt-8">
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-accent-soft/70 sm:rounded-[32px]">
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
              <img src={cover.url} alt={pet.name ?? "宠物照片"} className="size-full object-cover" />
            )
          ) : (
            <div className="grain flex size-full flex-col items-center justify-center gap-3">
              <span className="font-display text-[64px] text-accent/35">
                {(pet.name ?? "?").slice(0, 1)}
              </span>
              <span className="text-xs tracking-[0.2em] text-muted">等待第一张照片</span>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#2c2016]/60 via-[#2c2016]/10 to-transparent px-6 pb-6 pt-20 sm:px-10 sm:pb-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-4xl text-white drop-shadow-sm sm:text-5xl">
                  {pet.name ?? "未命名"}
                </h1>
                <p className="mt-2 text-sm text-white/85">
                  {[
                    identity?.breed,
                    pet.species ? SPECIES_LABEL[pet.species] : null,
                    age,
                    identity?.gender && identity.gender !== "unknown"
                      ? GENDER_LABEL[identity.gender]
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              {life.isOwner && pet.visibility === "private" ? (
                <span className="rounded-full bg-white/15 px-3 py-1.5 text-xs text-white/90 backdrop-blur">
                  仅自己可见
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto mt-12 grid max-w-6xl gap-12 px-5 sm:px-8 lg:grid-cols-[1.4fr_0.6fr]">
        <div className="space-y-12">
          {pet.summary ? (
            <section>
              <p className="text-[11px] uppercase tracking-[0.24em] text-accent">Life Story</p>
              <p className="mt-4 font-display text-[26px] leading-relaxed text-balance text-ink">
                {pet.summary}
              </p>
              <p className="mt-4 text-xs text-muted">由 Everpaw 根据主人的描述整理，并经过主人确认。</p>
            </section>
          ) : null}

          {life.moments.length > 0 ? (
            <section>
              <h2 className="text-[11px] uppercase tracking-[0.24em] text-accent">Moments</h2>
              <ul className="mt-5 space-y-3">
                {life.moments.map((moment) => (
                  <li
                    key={moment.id}
                    className="rounded-2xl border border-line/80 bg-surface px-5 py-4"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-[11px] uppercase tracking-[0.18em] text-accent-deep">
                        {EVENT_LABEL[moment.event_type] ?? "记录"}
                      </span>
                      <span className="text-[11px] text-muted">{formatDate(moment.occurred_at)}</span>
                    </div>
                    <p className="mt-2 text-sm leading-7 text-ink-soft">
                      {moment.description ?? "主人留下了一段回忆。"}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section>
            <h2 className="text-[11px] uppercase tracking-[0.24em] text-accent">Current State</h2>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-line/80 bg-surface px-5 py-4">
                <p className="text-xs text-muted">体重</p>
                <p className="mt-1.5 font-display text-2xl text-ink">
                  {weight ? `${Number(weight.value)} kg` : "还没有记录"}
                </p>
                {weight ? (
                  <p className="mt-1 text-[11px] text-muted">
                    记录于 {formatDate(weight.recorded_at)}
                  </p>
                ) : null}
              </div>
              <div className="rounded-2xl border border-line/80 bg-surface px-5 py-4">
                <p className="text-xs text-muted">体型</p>
                <p className="mt-1.5 font-display text-2xl text-ink">
                  {appearance?.body_type ?? "等待补充"}
                </p>
                {appearance?.coat ? (
                  <p className="mt-1 text-[11px] text-muted">毛发：{appearance.coat}</p>
                ) : null}
              </div>
            </div>

            {life.isOwner && life.openConditions.length > 0 ? (
              <div className="mt-3 rounded-2xl border border-accent/25 bg-accent-soft/40 px-5 py-4">
                <p className="text-xs text-accent-deep">正在观察</p>
                <ul className="mt-2 space-y-1.5 text-sm text-ink-soft">
                  {life.openConditions.map((condition) => (
                    <li key={condition.id} className="flex flex-wrap items-baseline gap-x-2">
                      <span>{condition.condition}</span>
                      {condition.body_part ? (
                        <span className="text-xs text-muted">部位：{condition.body_part}</span>
                      ) : null}
                      <span className="text-[11px] text-muted">
                        开始于 {formatDate(condition.started_at)}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[11px] leading-5 text-muted">
                  这些只是你的观察记录，不是诊断。恢复后可以在 Life Studio 里关闭。
                </p>
              </div>
            ) : null}
          </section>

          {appearance ? (
            <section>
              <h2 className="text-[11px] uppercase tracking-[0.24em] text-accent">Appearance</h2>
              <p className="mt-4 text-sm leading-7 text-ink-soft">
                {appearance.summary ?? "外貌特征还在慢慢补充。"}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {appearance.colors.map((color) => (
                  <span key={color} className="rounded-full bg-accent-soft/70 px-3 py-1.5 text-xs text-ink-soft">
                    {color}
                  </span>
                ))}
                {appearance.distinctive_marks.map((mark) => (
                  <span key={mark} className="rounded-full border border-line px-3 py-1.5 text-xs text-muted">
                    {mark}
                  </span>
                ))}
              </div>
            </section>
          ) : null}

          {personality.length > 0 ? (
            <section>
              <h2 className="text-[11px] uppercase tracking-[0.24em] text-accent">Personality</h2>
              <div className="mt-4 flex flex-wrap gap-2">
                {personality.map((trait) => (
                  <span key={trait} className="rounded-full bg-leaf-soft px-3.5 py-1.5 text-sm text-leaf">
                    {trait}
                  </span>
                ))}
              </div>
            </section>
          ) : null}

          {photos.length > 1 ? (
            <section>
              <h2 className="text-[11px] uppercase tracking-[0.24em] text-accent">Photos & Videos</h2>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {photos.slice(1).map((photo) =>
                  photo.kind === "video" ? (
                    <video
                      key={photo.id}
                      src={photo.url}
                      controls
                      playsInline
                      preload="metadata"
                      className="aspect-square w-full rounded-2xl bg-accent-soft/50 object-cover"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={photo.id}
                      src={photo.url}
                      alt={photo.alt ?? pet.name ?? "宠物照片"}
                      className="aspect-square w-full rounded-2xl object-cover"
                    />
                  ),
                )}
              </div>
            </section>
          ) : null}
        </div>

        <aside className="space-y-8">
          {pet.visibility === "public" ? <ShareButton name={pet.name} /> : null}

          {preferences.length > 0 ? (
            <section className="rounded-2xl border border-line/80 bg-surface px-5 py-5">
              <h2 className="text-xs uppercase tracking-[0.2em] text-muted">Likes</h2>
              <ul className="mt-4 space-y-3 text-sm text-ink-soft">
                {preferences.map((item, index) => (
                  <li key={`${item.description}-${index}`} className="flex gap-2.5">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-accent/70" />
                    <span className="leading-6">{item.description}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="rounded-2xl border border-line/80 bg-surface px-5 py-5 text-sm">
            <h2 className="text-xs uppercase tracking-[0.2em] text-muted">Identity</h2>
            <dl className="mt-4 space-y-3">
              <div className="flex justify-between gap-3">
                <dt className="text-muted">品种</dt>
                <dd className="text-right text-ink-soft">{identity?.breed ?? "未知"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">性别</dt>
                <dd className="text-right text-ink-soft">
                  {identity?.gender ? GENDER_LABEL[identity.gender] : "未知"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">年龄</dt>
                <dd className="text-right text-ink-soft">{age ?? "未知"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">诞生</dt>
                <dd className="text-right text-ink-soft">{formatDate(pet.created_at)}</dd>
              </div>
            </dl>
          </section>

          {life.isOwner ? (
            <section className="rounded-2xl border border-line/80 bg-surface px-5 py-5">
              <h2 className="text-xs uppercase tracking-[0.2em] text-muted">Life Studio</h2>
              <p className="mt-3 text-xs leading-6 text-muted">
                记录它的今天、修正档案、翻查过去的记忆。每一句描述都会先变成可确认的预览。
              </p>
              <div className="mt-3.5 flex flex-wrap gap-2">
                <Link
                  href={`/life/${pet.id}/studio`}
                  className="rounded-full bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-deep"
                >
                  继续记录
                </Link>
                <Link
                  href={`/life/${pet.id}/memories`}
                  className="rounded-full border border-line px-4 py-2 text-xs text-ink-soft transition hover:border-accent/45 hover:text-ink"
                >
                  生命时间线
                </Link>
              </div>
            </section>
          ) : null}

          {life.isOwner ? (
            <LifeActions petId={pet.id} visibility={pet.visibility} name={pet.name} />
          ) : null}

          {life.isOwner ? (
            <MediaManager
              petId={pet.id}
              photos={photos}
              isPublic={pet.visibility === "public"}
            />
          ) : null}

          {life.isOwner ? (
            <TrainingConsent petId={pet.id} initialGranted={consent?.granted ?? false} />
          ) : null}

          <Link
            href={life.isOwner ? "/my-lives" : "/"}
            className="inline-flex text-xs text-muted underline decoration-line underline-offset-4 hover:text-ink"
          >
            {life.isOwner ? "返回我的数字生命" : "回到 Everpaw"}
          </Link>
        </aside>
      </div>
    </article>
  );
}
