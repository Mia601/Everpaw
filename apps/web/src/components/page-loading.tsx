export function PageLoading({ label = "Opening this page…" }: { label?: string }) {
  return (
    <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
      <div className="animate-breathe h-3 w-24 rounded-full bg-line" />
      <div className="animate-breathe mt-6 h-10 w-2/3 rounded-2xl bg-line/70" />
      <div className="mt-4 h-4 w-1/2 rounded-full bg-line/60" />
      <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <div
            key={item}
            className="animate-breathe h-64 rounded-[24px] border border-line/70 bg-surface/70"
          />
        ))}
      </div>
      <p className="mt-10 text-xs text-muted">{label}</p>
    </div>
  );
}