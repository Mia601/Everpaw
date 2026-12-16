import "server-only";

import { createSupabaseServiceClient } from "../supabase/admin";
import { isVisualConfigured } from "./env";

export type PortraitUnavailable = {
  available: false;
  code: "VISUAL_UNAVAILABLE";
  message: string;
};

/**
 * 可用性门卫：Portrait 功能是「可选能力」，只有真实 Key + 已迁移的表同时到位才开放。
 * 任一缺失都返回明确的不可用结果，前端据此把入口置为「暂不可用」，绝不返回伪造的生成记录。
 */
export async function checkPortraitAvailability(): Promise<
  { available: true } | PortraitUnavailable
> {
  if (!isVisualConfigured()) {
    return {
      available: false,
      code: "VISUAL_UNAVAILABLE",
      message: "Portrait generation isn't available yet. Check back soon.",
    };
  }

  // 探测迁移是否已执行：表不存在时同样按不可用处理，而不是抛 500。
  const supabase = createSupabaseServiceClient();
  const { error } = await supabase
    .from("visual_generations")
    .select("id", { head: true, count: "exact" })
    .limit(1);
  if (error) {
    return {
      available: false,
      code: "VISUAL_UNAVAILABLE",
      message: "Portrait generation isn't available yet. Check back soon.",
    };
  }

  return { available: true };
}

export function unavailableResponse(): PortraitUnavailable {
  return {
    available: false,
    code: "VISUAL_UNAVAILABLE",
    message: "Portrait generation isn't available yet. Check back soon.",
  };
}
