import Link from "next/link";

import { getCurrentUser } from "@/lib/supabase/server";

const PRINCIPLES = [
  {
    index: "01",
    title: "用说话的方式开始",
    body: "不用逐项填表。像跟朋友介绍它一样，说一句话就够了。AI 会自己听懂名字、年龄、品种、体重和性格。",
  },
  {
    index: "02",
    title: "AI 理解，主人确认",
    body: "模型只负责理解，数据库只接受校验过的内容。它理解到的每一项，你都可以修改，再决定是否写进档案。",
  },
  {
    index: "03",
    title: "一条连续的生命记忆",
    body: "身份、当前状态、生命记忆和版本分开保存。今天的变化不会抹掉昨天发生过的事。",
  },
];

export default async function LandingPage() {
  const user = await getCurrentUser();

  return (
    <div className="grain">
      <section className="mx-auto grid max-w-6xl gap-14 px-5 pb-16 pt-16 sm:px-8 sm:pt-24 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-16">
        <div className="animate-rise">
          <p className="text-[11px] uppercase tracking-[0.28em] text-accent">
            Digital life · 数字生命档案
          </p>
          <h1 className="mt-5 font-display text-[2.6rem] leading-[1.16] text-balance text-ink sm:text-6xl">
            每一只小生命，
            <br />
            都有自己的故事。
          </h1>
          <p className="mt-5 font-display text-lg italic text-muted">Every Paw Has a Story.</p>
          <p className="mt-6 max-w-xl text-[15px] leading-8 text-ink-soft">
            Everpaw 不是一份宠物资料表。你只需要描述它的生活，AI 会理解、整理，并把它变成一段会持续生长的数字生命记忆。
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link
              href={user ? "/create" : "/login?mode=signup&next=/create"}
              className="rounded-full bg-accent px-6 py-3.5 text-sm font-medium text-white transition hover:bg-accent-deep"
            >
              开始讲述它的故事
            </Link>
            <Link
              href={user ? "/my-lives" : "/login"}
              className="rounded-full border border-line bg-surface/70 px-6 py-3.5 text-sm text-ink-soft transition hover:border-accent/40 hover:text-ink"
            >
              {user ? "回到我的数字生命" : "我已有账号"}
            </Link>
          </div>

          <p className="mt-4 text-xs text-muted">
            无需填写问卷 · 一句话就能建档 · 随时可以补充
          </p>
        </div>

        <div className="animate-rise lg:justify-self-end" style={{ animationDelay: "120ms" }}>
          <div className="relative rounded-[28px] border border-line/80 bg-surface px-6 py-7 shadow-[0_28px_60px_-42px_rgba(80,52,28,0.4)] sm:px-8">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-muted">
              <span className="size-1.5 rounded-full bg-leaf" />
              life studio · 正在理解
            </div>

            <p className="mt-5 font-display text-[22px] leading-snug text-ink">
              欢迎创建你的数字生命。先跟我介绍一下它吧。
            </p>
            <p className="mt-2 text-sm leading-7 text-muted">
              可以告诉我它的名字、年龄、品种、性格，或者任何你想分享的事情。不需要按照固定格式。
            </p>

            <div className="mt-7 rounded-2xl bg-accent-soft/55 px-4 py-3.5 text-sm leading-7 text-ink-soft">
              我家有一只 5 岁的柴犬，叫胖胖，男孩子，体重 23kg，特别胖，很喜欢吃东西，平时比较粘人。
            </div>

            <div className="mt-6 space-y-2.5 border-l-2 border-accent/45 pl-4">
              <p className="text-[11px] uppercase tracking-[0.18em] text-muted">我理解到</p>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
                <div>
                  <dt className="text-xs text-muted">名字</dt>
                  <dd className="mt-0.5 text-ink">胖胖</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">品种 · 类型</dt>
                  <dd className="mt-0.5 text-ink">柴犬 · 狗狗</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">年龄</dt>
                  <dd className="mt-0.5 text-ink">约 5 岁（主人报告）</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">体重</dt>
                  <dd className="mt-0.5 text-ink">23 kg</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-muted">性格</dt>
                  <dd className="mt-0.5 text-ink">贪吃 · 粘人</dd>
                </div>
              </dl>
            </div>

            <p className="mt-6 text-sm leading-7 text-muted">
              对模糊的部分，它会保持未知，只轻轻问一句要不要补充。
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
        <p className="font-display text-2xl leading-relaxed text-balance text-ink-soft sm:text-[28px]">
          「它可能不会说话，但你记得的每一件小事，
          <br className="hidden sm:block" />
          都值得被好好留下。」
        </p>
        <p className="mt-4 text-sm text-muted">—— Everpaw 想做的事，仅此而已。</p>
      </section>
    </div>
  );
}
