import type { Metadata } from "next";

import { NO_INDEX } from "@/lib/seo";

export const metadata: Metadata = NO_INDEX;

export default function SignupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
