import "server-only";

import type { PollResult, SubmitInput, SubmitResult, VisualAdapter } from "./adapter";
import { VisualRequestError } from "./adapter";
import type { VisualConfig } from "./env";

const TASK_PATH = "/api/v1/services/aigc/video-generation/video-synthesis";
const TASK_QUERY_PATH = "/api/v1/tasks";

/** 从适配器自己的配置里取 Key，绝不读 NEXT_PUBLIC_*，也不接受外部注入的密钥。 */
function authHeaders(config: VisualConfig): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${config.apiKey}`,
    "X-DashScope-Async": "enable",
  };
}

async function parseJson(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new VisualRequestError("The provider returned an unreadable response", response.status);
  }
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value;
  }
  return null;
}

/**
 * 阿里云百炼（新加坡国际站）wan2.6-i2v-flash 图片转视频适配器。
 * 异步：submit 返回 task_id → poll 查询状态 → 成功后返回临时 URL（调用方立即转存私有 Storage）。
 * 本实现只在 getVisualAdapter() 确认真实 Key 后才会被返回；不含任何 Mock / 假结果。
 */
export const aliyunAdapter: VisualAdapter = {
  name: "aliyun",

  async submit(input: SubmitInput): Promise<SubmitResult> {
    const { config } = input;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      const response = await fetch(`${config.baseUrl}${TASK_PATH}`, {
        method: "POST",
        headers: authHeaders(config),
        signal: controller.signal,
        body: JSON.stringify({
          model: config.model,
          input: {
            img_url: input.imageDataUrl,
            prompt: input.prompt,
            ...(input.negativePrompt ? { negative_prompt: input.negativePrompt } : {}),
          },
          parameters: {
            resolution: config.resolution,
            duration: Math.round(config.durationSeconds),
            audio: config.audio,
          },
        }),
      });
      const payload = await parseJson(response);
      if (!response.ok) {
        const code = firstString(payload.code, payload.Code) ?? String(response.status);
        const message = firstString(payload.message, payload.Message) ?? "The provider rejected the request";
        throw new VisualRequestError(`${code}: ${message}`, response.status);
      }
      const taskId = firstString(
        (payload.output as Record<string, unknown> | undefined)?.task_id,
        payload.task_id,
      );
      if (!taskId) {
        throw new VisualRequestError("The provider didn't return a task id");
      }
      return { externalJobId: taskId, raw: payload };
    } catch (error) {
      if (error instanceof VisualRequestError) throw error;
      throw new VisualRequestError(
        error instanceof Error ? error.message : "Couldn't reach the provider",
      );
    } finally {
      clearTimeout(timer);
    }
  },

  async poll(externalJobId: string, config: VisualConfig): Promise<PollResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      const response = await fetch(
        `${config.baseUrl}${TASK_QUERY_PATH}/${encodeURIComponent(externalJobId)}`,
        { headers: authHeaders(config), signal: controller.signal },
      );
      const payload = await parseJson(response);
      if (!response.ok) {
        const code = firstString(payload.code, payload.Code) ?? String(response.status);
        throw new VisualRequestError(`${code}: provider status check failed`, response.status);
      }

      const output = (payload.output as Record<string, unknown> | undefined) ?? {};
      const rawStatus = firstString(
        output.task_status,
        output.status,
        (payload as Record<string, unknown>).task_status,
      )?.toUpperCase();

      const videoUrl = firstString(output.video_url, output.url);
      const errorCode = firstString(output.error_code, output.error_message, payload.message);

      let status: PollResult["status"];
      if (rawStatus === "SUCCEEDED" || videoUrl) status = "succeeded";
      else if (rawStatus === "FAILED") status = "failed";
      else if (rawStatus === "CANCELED" || rawStatus === "CANCELLED") status = "failed";
      else status = "processing";

      if (status === "succeeded" && !videoUrl) {
        // 声明成功却没有 URL：视为异常，交给状态机按失败处理，绝不编造输出。
        return { status: "failed", outputUrl: null, errorCode: "MISSING_OUTPUT_URL", raw: payload };
      }

      return {
        status,
        outputUrl: status === "succeeded" ? videoUrl : null,
        errorCode: status === "failed" ? errorCode ?? "PROVIDER_FAILED" : null,
        raw: payload,
      };
    } catch (error) {
      if (error instanceof VisualRequestError) throw error;
      throw new VisualRequestError(
        error instanceof Error ? error.message : "Couldn't check the provider status",
      );
    } finally {
      clearTimeout(timer);
    }
  },

  async cancel(externalJobId: string, config: VisualConfig): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      await fetch(`${config.baseUrl}${TASK_QUERY_PATH}/${encodeURIComponent(externalJobId)}/cancel`, {
        method: "POST",
        headers: authHeaders(config),
        signal: controller.signal,
      });
      // 取消失败不影响本地状态推进，调用方忽略即可。
    } catch {
      // 同上：取消是尽力而为。
    } finally {
      clearTimeout(timer);
    }
  },
};
