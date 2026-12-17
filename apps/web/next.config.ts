import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";
const isDev = process.env.NODE_ENV === "development";

function originOf(value: string | undefined, fallback: string) {
  try {
    return new URL(value?.trim() || fallback).origin;
  } catch {
    return fallback;
  }
}

// The browser talks to the independent API and Supabase directly; both must
// be in connect-src / img-src / media-src or the site breaks under a strict CSP.
// Mirror api-config.ts: dev falls back to the local API process, prod to the deployed one.
const apiOrigin = originOf(
  process.env.NEXT_PUBLIC_API_BASE_URL,
  isProd ? "https://lifemori-api.vercel.app" : "http://localhost:3001",
);
const supabaseOrigin = originOf(process.env.NEXT_PUBLIC_SUPABASE_URL, "");
const external = supabaseOrigin ? ` ${supabaseOrigin}` : "";

/**
 * Nonce-based CSP would force every page into dynamic rendering (and disable
 * ISR / CDN caching), which conflicts with the statically generated
 * sitemap.xml and robots.txt. This file-based CSP keeps static optimisation
 * while still blocking framing, object injection, base-uri hijacking and
 * off-origin data exfiltration.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob:${external}`,
  "font-src 'self'",
  `media-src 'self' blob:${external}`,
  `connect-src 'self' ${apiOrigin}${external}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isProd ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-XSS-Protection", value: "0" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  },
  ...(isProd
    ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@everpaw/shared"],
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
