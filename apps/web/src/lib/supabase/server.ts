import "server-only";

import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

import { getPublicSupabaseConfig } from "@everpaw/shared/lib/supabase/env";

/**
 * 中文站/英文站的登录态都由前端自己持有（Cookie 中的 Supabase 会话）。
 * 业务数据一律走独立 API，这里只负责「当前访客是谁」和「拿 access token 去调 API」。
 */
export async function createSupabaseServerClient() {
  // 先读 Cookie：即使 Supabase 尚未配置，页面也必须按「随登录态变化」渲染。
  const cookieStore = await cookies();

  const config = getPublicSupabaseConfig();
  if (!config) return null;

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

/** 供服务端组件携带身份调用独立 API。 */
export async function getAccessToken() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}