import "server-only";

import { createClient } from "@supabase/supabase-js";

import { getPublicSupabaseConfig } from "./env";

/**
 * 独立 API 的鉴权入口：只认 `Authorization: Bearer <supabase access token>`。
 * 各端（中文站 / 英文站，Web / 小程序）自己维护登录态，API 不读 Cookie、不刷新会话。
 */
export async function getUserFromRequest(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) return null;

  const config = getPublicSupabaseConfig();
  if (!config) return null;

  const client = createClient(config.url, config.anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}