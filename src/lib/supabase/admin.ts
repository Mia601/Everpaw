import "server-only";

import { createClient } from "@supabase/supabase-js";

import { getServiceSupabaseConfig } from "@/lib/supabase/env";

/**
 * service_role 客户端：仅允许在服务端路由中使用。
 * 所有由模型产出的数据都必须先经过 Schema 校验，再由这里写入数据库。
 */
export function createSupabaseServiceClient() {
  const config = getServiceSupabaseConfig();
  if (!config) {
    throw new Error(
      "Supabase 服务端未配置：请设置 NEXT_PUBLIC_SUPABASE_URL 与 SUPABASE_SERVICE_ROLE_KEY。",
    );
  }

  return createClient(config.url, config.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
