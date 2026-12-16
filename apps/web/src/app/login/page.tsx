"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { createSupabaseBrowserClient } from "@/lib/supabase/client";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialMode = searchParams.get("mode") === "signup" ? "signup" : "signin";
  const next = searchParams.get("next") || "/my-lives";

  const [mode, setMode] = useState<"signin" | "signup">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);

    try {
      const supabase = createSupabaseBrowserClient();

      if (mode === "signup") {
        const { data, error: signUpError } = await supabase.auth.signUp({ email, password });
        if (signUpError) throw new Error(signUpError.message);

        if (!data.session) {
          setNotice("验证邮件已经发出。完成验证后再回来登录，就可以开始创建了。");
          setMode("signin");
          return;
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (signInError) throw new Error(signInError.message);
      }

      router.replace(next);
      router.refresh();
    } catch (err) {
      const raw = err instanceof Error ? err.message : "登录失败，请稍后再试";
      const friendly = /Invalid login credentials/i.test(raw)
        ? "邮箱或密码不正确"
        : /Email not confirmed/i.test(raw)
          ? "邮箱还没有验证，请先查收验证邮件"
          : /at least 6 characters/i.test(raw)
            ? "密码至少需要 6 位"
            : raw;
      setError(friendly);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md px-5 py-16 sm:py-24">
      <p className="text-[11px] uppercase tracking-[0.28em] text-accent">Everpaw</p>
      <h1 className="mt-4 font-display text-3xl text-ink">
        {mode === "signin" ? "欢迎回来" : "为它留下一个位置"}
      </h1>
      <p className="mt-3 text-sm leading-7 text-muted">
        {mode === "signin"
          ? "登录后继续记录它的生活。"
          : "创建账号，然后像聊天一样介绍你的宠物。不需要填表。"}
      </p>

      <div className="mt-8 flex gap-1 rounded-full border border-line bg-surface/80 p-1 text-sm">
        <button
          type="button"
          onClick={() => {
            setMode("signin");
            setError(null);
          }}
          className={`flex-1 rounded-full px-4 py-2 transition ${
            mode === "signin" ? "bg-accent text-white" : "text-muted hover:text-ink"
          }`}
        >
          登录
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("signup");
            setError(null);
          }}
          className={`flex-1 rounded-full px-4 py-2 transition ${
            mode === "signup" ? "bg-accent text-white" : "text-muted hover:text-ink"
          }`}
        >
          注册
        </button>
      </div>

      <form onSubmit={submit} className="mt-7 space-y-4">
        <label className="block">
          <span className="text-xs text-muted">邮箱</span>
          <input
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            placeholder="you@example.com"
            className="mt-1.5 w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink outline-none transition placeholder:text-muted/60 focus:border-accent/60"
          />
        </label>

        <label className="block">
          <span className="text-xs text-muted">密码</span>
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            placeholder={mode === "signin" ? "输入密码" : "至少 6 位"}
            className="mt-1.5 w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink outline-none transition placeholder:text-muted/60 focus:border-accent/60"
          />
        </label>

        {error ? <p className="text-sm text-accent-deep">{error}</p> : null}
        {notice ? <p className="text-sm text-leaf">{notice}</p> : null}

        <button
          type="submit"
          disabled={busy || !email || password.length < 6}
          className="w-full rounded-full bg-accent px-4 py-3.5 text-sm font-medium text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "稍等一下…" : mode === "signin" ? "登录" : "创建账号"}
        </button>
      </form>

      <p className="mt-6 text-xs leading-6 text-muted">
        继续即表示你理解：Everpaw 记录的是主人描述的生活观察，健康相关内容不构成诊断或医疗建议。
      </p>
      <p className="mt-6 text-xs text-muted">
        <Link href="/" className="underline decoration-line underline-offset-4 hover:text-ink">
          回到首页
        </Link>
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="px-5 py-24 text-sm text-muted">正在打开页面…</div>}>
      <LoginForm />
    </Suspense>
  );
}
