import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";

import { SiteHeader } from "@/components/site-header";
import { ToastProvider } from "@/components/toast-provider";
import { SITE_URL } from "@/lib/site-url";
import "./globals.css";

const dmSans = localFont({
  src: [
    { path: "../fonts/dm-sans-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/dm-sans-latin-500-normal.woff2", weight: "500", style: "normal" },
  ],
  display: "swap",
  variable: "--font-dm-sans",
});

const dmSerif = localFont({
  src: "../fonts/dm-serif-display-latin-400-normal.woff2",
  weight: "400",
  style: "normal",
  display: "swap",
  variable: "--font-dm-serif",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Lifemori — Every Life Has a Story Worth Keeping",
    template: "%s · Lifemori",
  },
  description:
    "Preserve your pet's memories, understand their journey, and bring their life story to life with AI-powered memory tools.",
  applicationName: "Lifemori",
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    siteName: "Lifemori",
    locale: "en_US",
    title: "Lifemori — Every Life Has a Story Worth Keeping",
    description:
      "Preserve your pet's memories, understand their journey, and bring their life story to life with AI-powered memory tools.",
    url: SITE_URL,
    // Social crawlers do not render SVG; ship a real 1200x630 PNG.
    images: [
      {
        url: "/brand/og-image.png",
        width: 1200,
        height: 630,
        type: "image/png",
        alt: "Lifemori — Every Life Has a Story Worth Keeping",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Lifemori — Every Life Has a Story Worth Keeping",
    description:
      "Preserve your pet's memories, understand their journey, and bring their life story to life with AI-powered memory tools.",
    images: ["/brand/og-image.png"],
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icon.svg",
    apple: "/apple-icon.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#F04438",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-US" className={`${dmSans.variable} ${dmSerif.variable}`}>
      <body className="min-h-dvh bg-background font-sans text-ink">
        <ToastProvider>
          <SiteHeader />
          <main>{children}</main>
          <footer className="mt-24 border-t border-line/70">
            <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-10 text-sm text-muted sm:flex-row sm:items-end sm:justify-between sm:px-8">
              <div>
                <p className="font-display text-lg text-ink">Lifemori</p>
                <p className="mt-1">Every Life Has a Story Worth Keeping.</p>
              </div>
              <p className="max-w-sm leading-relaxed">
                You live the life, Lifemori keeps the memory. Health notes are a record of your
                observations, never a diagnosis or medical advice.
              </p>
            </div>
          </footer>
        </ToastProvider>
      </body>
    </html>
  );
}
