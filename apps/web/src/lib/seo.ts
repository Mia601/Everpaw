import type { Metadata } from "next";

/**
 * Signed-in and authentication pages must never enter a search index.
 * Kept separate from robots.txt disallow rules: a crawler has to fetch the
 * page to see `noindex`, so these routes stay crawlable on purpose.
 */
export const NO_INDEX: Metadata = {
  robots: { index: false, follow: false },
};
