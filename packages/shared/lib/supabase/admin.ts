import "server-only";

import { createClient } from "@supabase/supabase-js";

import { getServiceSupabaseConfig } from "./env";

/**
 * service_role 客户端：仅允许在服务端路由中使用。
 * 所有由模型产出的数据都必须先经过 Schema 校验，再由这里写入数据库。
 */
export function createSupabaseServiceClient() {
  const config = getServiceSupabaseConfig();
  if (!config) {
    throw new Error(
      "Supabase server credentials are missing. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
    );
  }

  return createClient(config.url, config.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
