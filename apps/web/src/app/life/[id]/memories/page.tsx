import { permanentRedirect } from "next/navigation";

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * 时间线页面已统一为 /life/[id]/timeline。
 * 保留旧链接的 308 永久重定向，并原样透传筛选参数（kind / from / to / query / cursor）。
 */
export default async function LegacyMemoriesRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (Array.isArray(value)) value.forEach((item) => query.append(key, item));
    else if (typeof value === "string") query.set(key, value);
  }
  const suffix = query.toString();
  permanentRedirect(`/life/${id}/timeline${suffix ? `?${suffix}` : ""}`);
}
