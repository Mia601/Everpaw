import "server-only";

import { getVisualConfig, type VisualConfig } from "./env";
import { aliyunAdapter } from "./provider-aliyun";

export class VisualUnavailableError extends Error {
  code = "VISUAL_UNAVAILABLE";
  constructor(message = "Portrait generation isn't available yet") {
    super(message);
    this.name = "VisualUnavailableError";
  }
}

export class VisualRequestError extends Error {
  code = "VISUAL_PROVIDER_ERROR";
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "VisualRequestError";
    this.status = status;
  }
}

/** 供应商无关的任务状态；只映射为本地状态机接受的取值 */
export type RemoteStatus = "queued" | "processing" | "succeeded" | "failed";

export type SubmitInput = {
  /** 源照片 Base64 Data URL（data:image/...;base64,xxx），避免签名 URL 过期 */
  imageDataUrl: string;
  prompt: string;
  negativePrompt?: string;
  config: VisualConfig;
};

export type SubmitResult = {
  externalJobId: string;
  raw: unknown;
};

export type PollResult = {
  status: RemoteStatus;
  /** 成功时的临时视频 URL（会被立即下载到私有 Storage，绝不入库） */
  outputUrl: string | null;
  errorCode: string | null;
  raw: unknown;
};

/**
 * 供应商适配器接口：submit / poll / cancel。
 * 只在服务端使用；业务代码只依赖这个接口，不直接拼供应商请求。
 */
export type VisualAdapter = {
  readonly name: string;
  submit(input: SubmitInput): Promise<SubmitResult>;
  poll(externalJobId: string, config: VisualConfig): Promise<PollResult>;
  cancel(externalJobId: string, config: VisualConfig): Promise<void>;
};

/** 当前供应商适配器。未配置真实 Key 时返回 null——调用方必须显式禁用入口。 */
export function getVisualAdapter(): VisualAdapter | null {
  const config = getVisualConfig();
  if (!config) return null;
  // 导入实现模块本身不发起任何请求；只有调用 submit/poll 才联网。
  if (config.provider === "aliyun") return aliyunAdapter;
  return null;
}
