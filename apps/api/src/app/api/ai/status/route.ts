import { NextResponse } from "next/server";

import { getOffering, getSpec, resolveModelName, type AIProvider, type ModelRole } from "@everpaw/shared/lib/ai/models";
import { getAIConfig } from "@everpaw/shared/lib/ai/provider";

export const runtime = "nodejs";

function describeRole(role: ModelRole, provider: AIProvider | null) {
  const model = resolveModelName(role);
  const offering = provider ? getOffering(model, provider) : null;
  const spec = getSpec(model, provider ?? "custom");

  return {
    role,
    model,
    modelVersion: spec?.version ?? null,
    license: spec?.license ?? null,
    contextWindow: spec?.contextWindow ?? null,
    maxOutput: spec?.maxOutput ?? null,
    capabilities: spec?.capabilities ?? [],
    pricing: offering?.pricing ?? null,
    dataPolicy: offering?.dataPolicy ?? null,
    knownModel: Boolean(spec),
  };
}

/** 只读状态：当前网关解析出的模型、能力与价格，用于自检与评测报告 */
export async function GET() {
  const config = getAIConfig();

  return NextResponse.json({
    ok: true,
    configured: Boolean(config),
    provider: config?.provider ?? null,
    baseURLHost: config ? new URL(config.baseURL).host : null,
    timeoutMs: config?.timeoutMs ?? null,
    roles: [
      describeRole("understanding", config?.provider ?? null),
      describeRole("vision", config?.provider ?? null),
    ],
  });
}
