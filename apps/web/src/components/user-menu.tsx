"use client";

import { LogOut, Settings } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export function UserMenu({ email }: { email: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    try {
      await createSupabaseBrowserClient().auth.signOut();
      router.replace("/");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-1">
      <span className="hidden max-w-40 truncate text-xs text-muted lg:inline">{email}</span>
      <Link
        href="/settings"
        aria-label="Settings"
        className="rounded-full p-2 text-muted transition hover:bg-accent-soft/60 hover:text-ink"
      >
        <Settings className="size-4" />
      </Link>
      <button
        type="button"
        onClick={signOut}
        disabled={busy}
        aria-label="Sign out"
        className="rounded-full p-2 text-muted transition hover:bg-accent-soft/60 hover:text-ink disabled:opacity-50"
      >
        <LogOut className="size-4" />
      </button>
    </div>
  );
}
