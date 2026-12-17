/** Skeleton 原语：统一的呼吸式占位块，遵循 V2 暖色 token。 */
export function Skeleton({
  className = "",
  circle = false,
  style,
}: {
  className?: string;
  circle?: boolean;
  style?: React.CSSProperties;
}) {
  return (
    <span
      aria-hidden="true"
      style={style}
      className={`animate-breathe block bg-line/70 ${circle ? "rounded-full" : "rounded-lg"} ${className}`}
    />
  );
}

/**
 * 页内 Suspense fallback：小块文字占位。
 * Skeleton 本身 aria-hidden，因此用 role=status + sr-only 文案保留可读状态。
 */
export function InlineSkeleton({
  label = "Loading…",
  lines = 3,
}: {
  label?: string;
  lines?: number;
}) {
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
      <span className="sr-only">{label}</span>
      <div className="space-y-3">
        {Array.from({ length: lines }, (_, index) => (
          <Skeleton key={index} className={index === lines - 1 ? "h-4 w-2/3" : "h-4 w-full"} />
        ))}
      </div>
    </div>
  );
}

/** 与 DiscoverCard 网格同布局的页内骨架，避免列表流式到达时跳版。 */
export function CardGridSkeleton({
  count = 6,
  label = "Loading stories…",
}: {
  count?: number;
  label?: string;
}) {
  return (
    <div role="status" aria-live="polite" className="mt-10">
      <span className="sr-only">{label}</span>
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: count }, (_, index) => (
          <li key={index} className="overflow-hidden rounded-[24px] border border-line/80 bg-surface">
            <Skeleton className="aspect-[4/3] w-full" />
            <div className="space-y-3 px-5 py-5">
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-3 w-full" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Variant = "default" | "editor" | "profile" | "chart" | "form";

/**
 * 路由级骨架屏。variant 按页面真实布局选，避免加载态与内容态布局跳变。
 * - default：标题 + 三卡网格（discover / my-lives / settings）
 * - profile：生命主页（封面 + 侧栏信息）
 * - editor：Studio 对话区（消息列 + 底部输入）
 * - chart：Evolution 图表 / Portrait 列表
 * - form：登录 / 注册 / 建档表单
 */
export function PageLoading({
  label = "Opening this page…",
  variant = "default",
}: {
  label?: string;
  variant?: Variant;
}) {
  if (variant === "profile") {
    return (
      <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
        <Skeleton className="h-4 w-28" />
        <div className="mt-6 grid gap-8 lg:grid-cols-[1.3fr_0.7fr]">
          <div>
            <Skeleton className="h-64 w-full rounded-[24px] sm:h-80" />
            <Skeleton className="mt-6 h-5 w-2/3" />
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-40 rounded-[20px]" />
              <Skeleton className="h-40 rounded-[20px]" />
            </div>
          </div>
          <div className="space-y-4">
            <Skeleton className="h-40 w-full rounded-2xl" />
            <Skeleton className="h-56 w-full rounded-2xl" />
          </div>
        </div>
        <p className="mt-10 text-xs text-muted">{label}</p>
      </div>
    );
  }

  if (variant === "editor") {
    return (
      <div className="mx-auto flex h-[calc(100dvh-9rem)] max-w-3xl flex-col px-5 py-10 sm:px-8">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="mt-4 h-9 w-2/3" />
        <div className="mt-10 flex-1 space-y-5">
          <Skeleton className="h-20 w-4/5 rounded-2xl" />
          <Skeleton className="ml-auto h-16 w-3/5 rounded-2xl" />
          <Skeleton className="h-24 w-4/5 rounded-2xl" />
        </div>
        <Skeleton className="mt-6 h-14 w-full rounded-2xl" />
        <p className="mt-3 text-center text-xs text-muted">{label}</p>
      </div>
    );
  }

  if (variant === "chart") {
    return (
      <div className="mx-auto max-w-4xl px-5 py-16 sm:px-8">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="mt-4 h-10 w-2/3" />
        <Skeleton className="mt-3 h-4 w-1/2" />
        <div className="mt-10 rounded-[24px] border border-line/70 bg-surface/70 p-6">
          <Skeleton className="h-5 w-1/3" />
          <div className="mt-8 flex h-48 items-end gap-3">
            {[40, 65, 50, 80, 70, 90, 60].map((height, index) => (
              <Skeleton key={index} className="flex-1" style={{ height: `${height}%` }} />
            ))}
          </div>
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-44 rounded-[20px]" />
          <Skeleton className="h-44 rounded-[20px]" />
        </div>
        <p className="mt-10 text-xs text-muted">{label}</p>
      </div>
    );
  }

  if (variant === "form") {
    return (
      <div className="mx-auto max-w-xl px-5 py-20 sm:px-8">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="mt-5 h-10 w-3/4" />
        <Skeleton className="mt-3 h-4 w-full" />
        <Skeleton className="mt-2 h-4 w-2/3" />
        <div className="mt-10 space-y-6 rounded-[24px] border border-line/70 bg-surface/70 p-6">
          <div>
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-3 h-11 w-full rounded-xl" />
          </div>
          <div>
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-3 h-11 w-full rounded-xl" />
          </div>
          <Skeleton className="h-11 w-full rounded-full" />
        </div>
        <p className="mt-8 text-xs text-muted">{label}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-6 h-10 w-2/3" />
      <Skeleton className="mt-4 h-4 w-1/2" />
      <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <Skeleton key={item} className="h-64 rounded-[24px]" />
        ))}
      </div>
      <p className="mt-10 text-xs text-muted">{label}</p>
    </div>
  );
}
