import "server-only";

import { getApiBaseUrl } from "@/lib/api-config";
import { getAccessToken } from "@/lib/supabase/server";

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string };

/**
 * 服务端组件调用独立 API：把当前访客的 access token 转发过去。
 * 未登录时按匿名请求处理，由 API 决定能读到什么。
 */
export async function apiGet<T>(path: string): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { Accept: "application/json" };

  const token = await getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const response = await fetch(`${getApiBaseUrl()}${path}`, {
      headers,
      cache: "no-store",
    });
    const json = (await response.json().catch(() => null)) as
      | ({ ok?: boolean; error?: string } & Record<string, unknown>)
      | null;

    if (!response.ok || !json?.ok) {
      return {
        ok: false,
        status: response.status,
        error: json?.error ?? "Couldn't load the data",
      };
    }

    return { ok: true, data: json as T };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error instanceof Error ? error.message : "Couldn't load the data",
    };
  }
}