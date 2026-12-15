import Link from "next/link";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/supabase/server";
import { friendlyDbError } from "@/lib/life/errors";
import { listOwnerLives } from "@/lib/life/queries";
import { formatAge, SPECIES_LABEL } from "@/lib/utils";

export const metadata = { title: "我的数字生命" };

export default async function MyLivesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/my-lives");

  try {
    const lives = await listOwnerLives(user.id);

    return (
      <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-20">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.28em] text-accent">My Lives</p>
            <h1 className="mt-3 font-display text-4xl text-ink">我的数字生命</h1>
            <p className="mt-3 text-sm text-muted">
              {lives.length > 0
                ? "它们的故事，都好好地留在这里。"
                : "还没有数字生命。第一只，可以从一句话开始。"}
            </p>
          </div>
          <Link
            href="/create"
            className="rounded-full bg-accent px-5 py-3 text-sm font-medium text-white transition hover:bg-accent-deep"
          >
            创建新的数字生命
          </Link>
        </div>

        {lives.length === 0 ? (
          <div className="mt-14 rounded-[28px] border border-dashed border-line bg-surface/60 px-6 py-16 text-center">
            <p className="font-display text-2xl text-ink">这里还很安静</p>
            <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-muted">
              你不需要准备照片，也不需要填任何表。先说一句「我家有一只……」就够了。
            </p>
            <Link
              href="/create"
              className="mt-7 inline-flex rounded-full bg-accent px-6 py-3 text-sm font-medium text-white transition hover:bg-accent-deep"
            >
              让第一个生命诞生
            </Link>
          </div>
        ) : (
          <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {lives.map((life) => {
              const age = formatAge({
                birthday: life.birthday,
                estimated_age_years: life.estimated_age_years,
              });
              return (
                <li key={life.id}>
                  <Link
                    href={`/life/${life.id}`}
                    className="group block overflow-hidden rounded-[24px] border border-line/80 bg-surface transition hover:-translate-y-0.5 hover:border-accent/35 hover:shadow-[0_24px_50px_-34px_rgba(80,52,28,0.45)]"
                  >
                    <div className="relative aspect-[4/3] overflow-hidden bg-accent-soft/60">
                      {life.coverUrl ? (
                        life.coverKind === "video" ? (
                          <video
                            src={life.coverUrl}
                            muted
                            playsInline
                            preload="metadata"
                            className="size-full object-cover transition duration-500 group-hover:scale-[1.03]"
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={life.coverUrl}
                            alt={life.name ?? "宠物照片"}
                            className="size-full object-cover transition duration-500 group-hover:scale-[1.03]"
                          />
                        )
                      ) : (
                        <div className="flex size-full items-center justify-center">
                          <span className="font-display text-5xl text-accent/40">
                            {(life.name ?? "?").slice(0, 1)}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="px-5 py-5">
                      <div className="flex items-baseline justify-between gap-3">
                        <h2 className="font-display text-2xl text-ink">{life.name ?? "未命名"}</h2>
                        {age ? <span className="text-xs text-muted">{age}</span> : null}
                      </div>
                      <p className="mt-1.5 text-sm text-muted">
                        {[life.breed, life.species ? SPECIES_LABEL[life.species] : null]
                          .filter(Boolean)
                          .join(" · ") || "等待更多描述"}
                      </p>
                      {life.summary ? (
                        <p className="mt-3 line-clamp-2 text-sm leading-6 text-ink-soft/80">
                          {life.summary}
                        </p>
                      ) : null}
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  } catch (error) {
    const message = friendlyDbError(
      error instanceof Error ? error.message : "读取失败",
    );

    return (
      <div className="mx-auto max-w-2xl px-5 py-20 sm:px-8">
        <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Setup</p>
        <h1 className="mt-3 font-display text-3xl text-ink">数据库还没有准备好</h1>
        <p className="mt-4 text-sm leading-7 text-ink-soft">{message}</p>
        <pre className="mt-6 overflow-x-auto rounded-2xl border border-line bg-surface p-4 text-xs leading-6 text-ink-soft">
          {`# 在项目根目录执行迁移\npsql "$SUPABASE_DB_URL" -f supabase/migrations/20261214090000_everpaw_m1.sql`}
        </pre>
        <p className="mt-4 text-xs leading-6 text-muted">
          迁移会创建 pets、life_inputs、state_records 等数据表、RLS 策略与媒体 Bucket。
        </p>
      </div>
    );
  }
}
