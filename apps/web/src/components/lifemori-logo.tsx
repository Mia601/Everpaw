import Link from "next/link";

export function LifemoriLogo({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="group flex items-center gap-2.5" aria-label="Lifemori home">
      <svg viewBox="0 0 64 64" className="size-7 shrink-0" fill="none" aria-hidden="true">
        <path
          d="M45.5 15.91 A21 21 0 1 1 18.5 15.91"
          stroke="#F04438"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path
          d="M42.39 26 A12 12 0 0 1 21.61 38"
          stroke="#F04438"
          strokeWidth="4"
          strokeLinecap="round"
          opacity="0.55"
        />
        <circle cx="32" cy="32" r="5.5" fill="#F04438" />
      </svg>
      <span className="font-display text-xl tracking-tight text-ink transition group-hover:text-accent">
        Lifemori
      </span>
      {!compact && (
        <span className="hidden text-[10px] uppercase tracking-[0.18em] text-muted lg:inline">
          Every life has a story worth keeping
        </span>
      )}
    </Link>
  );
}
