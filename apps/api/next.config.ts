import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

/** JSON-only service: no scripts to whitelist, but deny sniffing/framing and pin transport. */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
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
    return [{ source: "/api/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
