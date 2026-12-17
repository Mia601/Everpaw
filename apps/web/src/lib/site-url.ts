/**
 * Canonical site origin shared by metadata, sitemap.xml and robots.txt.
 * Keep this in one place so crawlers never see conflicting hosts.
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "") || "https://lifemori.vercel.app"
);
