import type { Metadata } from "next";

import { SiteHeader } from "@/components/site-header";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Everpaw — Every Paw Has a Story.",
    template: "%s · Everpaw",
  },
  description:
    "用自然语言记录宠物的生活，由 AI 理解并守护一段连续的生命记忆。每一只小生命，都有自己的故事。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="min-h-dvh bg-background font-sans text-ink">
        <SiteHeader />
        <main>{children}</main>
        <footer className="mt-24 border-t border-line/70">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-10 text-sm text-muted sm:flex-row sm:items-end sm:justify-between sm:px-8">
            <div>
              <p className="font-display text-lg text-ink">Everpaw</p>
              <p className="mt-1">Every Paw Has a Story.</p>
            </div>
            <p className="max-w-sm leading-relaxed">
              主人负责生活，AI 负责记忆。健康相关内容只作记录，不构成诊断或用药建议。
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
