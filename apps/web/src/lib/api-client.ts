"use client";

import { getApiBaseUrl } from "@/lib/api-config";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/**
 * 浏览器侧调用独立 API：自动附带当前会话的 access token。
 * API 不读 Cookie，跨源请求靠 Bearer 头识别身份。
 */
export async function apiFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const { data } = await createSupabaseBrowserClient().auth.getSession();
  const token = data.session?.access_token;
  if (token) headers.set("Authorization", `Bearer ${token}`);

  return fetch(`${getApiBaseUrl()}${path}`, { ...init, headers });
}