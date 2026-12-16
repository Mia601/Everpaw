"use client";

import { Check, Link2 } from "lucide-react";
import { useState } from "react";

/** 分享公开主页：优先写剪贴板，不可用时退回手动复制 */
export function ShareButton({ name }: { name: string | null }) {
  const [copied, setCopied] = useState(false);

  async function share() {
    const url = window.location.href;

    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt(`Copy this link to share ${name ?? "their"} page`, url);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void share()}
      className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 px-4 py-2 text-xs text-ink-soft transition hover:border-accent/45 hover:text-ink"
    >
      {copied ? <Check className="size-3.5 text-leaf" /> : <Link2 className="size-3.5" />}
      {copied ? "Link copied" : "Share this page"}
    </button>
  );
}