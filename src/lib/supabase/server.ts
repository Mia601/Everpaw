import "server-only";

import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

import { getPublicSupabaseConfig, getServiceSupabaseConfig } from "@/lib/supabase/env";

/** 读取当前请求登录态（基于 Cookie 的 Supabase 会话）。 */
export async function createSupabaseServerClient() {
  const config = getPublicSupabaseConfig();
  if (!config) return null;

  const cookieStore = await cookies();

  return createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // 在 Server Component 中无法写 Cookie，交给浏览器端刷新
        }
      },
    },
  });
}

export async function getCurrentUser() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

/** 校验请求携带的 access token（API 场景，避免仅依赖 Cookie）。 */
export async function getUserFromRequest(request: Request) {
  const authHeader = request.headers.get("authorization");
  const config = getPublicSupabaseConfig();

  if (authHeader?.startsWith("Bearer ") && config) {
    const token = authHeader.slice("Bearer ".length);
    const client = createClient(config.url, config.anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data, error } = await client.auth.getUser(token);
    if (!error && data.user) return data.user;
  }

  return getCurrentUser();
}

export function isServiceConfigured() {
  return getServiceSupabaseConfig() !== null;
}
