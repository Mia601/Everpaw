import type { MetadataRoute } from "next";

import { getApiBaseUrl } from "@/lib/api-config";
import { SITE_URL } from "@/lib/site-url";

/** Public lives change independently of deploys; refresh the index hourly. */
export const revalidate = 3600;

/** Hard cap on pagination so a broken cursor can never loop forever. */
const MAX_PAGES = 20;

type PublicLife = { id: string; updated_at: string };
type DiscoverPage = {
  ok?: boolean;
  lives?: PublicLife[];
  nextCursor?: string | null;
};

const STATIC_ROUTES: MetadataRoute.Sitemap = [
  { url: SITE_URL, changeFrequency: "weekly", priority: 1 },
  { url: `${SITE_URL}/discover`, changeFrequency: "daily", priority: 0.9 },
];

/**
 * Only owner-published lives belong in a search-engine index.
 * `/api/discover` already filters to visibility=public AND status=active,
 * so we never have to make a visibility decision here.
 *
 * Any failure degrades to the static routes (plus whatever was collected),
 * rather than breaking the build or serving a 500 to crawlers.
 */
async function getPublicLives(): Promise<PublicLife[]> {
  const base = getApiBaseUrl();
  const lives: PublicLife[] = [];
  const seen = new Set<string>();
  let cursor = "";

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = new URL(`${base}/api/discover`);
    if (cursor) url.searchParams.set("cursor", cursor);

    const response = await fetch(url, { next: { revalidate } });
    if (!response.ok) break;

    const json = (await response.json().catch(() => null)) as DiscoverPage | null;
    if (!json?.ok || !Array.isArray(json.lives)) break;

    for (const life of json.lives) {
      if (!life?.id || seen.has(life.id)) continue;
      seen.add(life.id);
      lives.push(life);
    }

    if (!json.nextCursor || json.nextCursor === cursor) break;
    cursor = json.nextCursor;
  }

  return lives;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  let publicLives: PublicLife[] = [];
  try {
    publicLives = await getPublicLives();
  } catch (error) {
    console.warn(
      "[sitemap] public lives unavailable, serving static routes only:",
      error instanceof Error ? error.message : String(error),
    );
  }

  const lifeRoutes: MetadataRoute.Sitemap = publicLives.map((life) => ({
    url: `${SITE_URL}/life/${life.id}`,
    lastModified: life.updated_at,
    changeFrequency: "weekly",
    priority: 0.6,
  }));

  return [...STATIC_ROUTES, ...lifeRoutes];
}
