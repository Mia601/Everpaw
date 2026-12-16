import type { Metadata } from "next";
import { Fraunces, Inter } from "next/font/google";

import { SiteHeader } from "@/components/site-header";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

const fraunces = Fraunces({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-fraunces",
});

export const metadata: Metadata = {
  title: {
    default: "Everpaw — Every Paw Has a Story.",
    template: "%s · Everpaw",
  },
  description:
    "Tell the story of your pet in your own words. Everpaw understands, remembers, and keeps a continuous life story for every paw.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-US" className={`${inter.variable} ${fraunces.variable}`}>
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
              You live the life, Everpaw keeps the memory. Health notes are a record of your
              observations, never a diagnosis or medical advice.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}