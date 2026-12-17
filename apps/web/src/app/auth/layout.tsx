import type { Metadata } from "next";

import { NO_INDEX } from "@/lib/seo";

/** Email-verification and password-reset result pages are not indexable. */
export const metadata: Metadata = NO_INDEX;

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return children;
}
