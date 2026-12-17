import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site-url";

/**
 * Signed-in / stateful routes are excluded from crawling.
 * Authentication pages are intentionally NOT disallowed: crawlers must be
 * able to fetch them to see their `noindex` metadata (a disallowed URL can
 * still be indexed via external links, with no way to read the noindex tag).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/create",
        "/my-lives",
        "/settings",
        "/auth/",
        "/life/*/home",
        "/life/*/studio",
        "/life/*/portrait",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
