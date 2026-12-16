/**
 * 独立 API 的基地址：浏览器与服务端共用同一份配置。
 * 优先读 NEXT_PUBLIC_API_BASE_URL；未配置时按环境回落到默认值，
 * 保证本地双进程联调与线上部署都不依赖额外配置。
 */
const PRODUCTION_API_BASE_URL = "https://lifemori-api.vercel.app";
const LOCAL_API_BASE_URL = "http://localhost:3001";

export function getApiBaseUrl() {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");

  return process.env.NODE_ENV === "production" ? PRODUCTION_API_BASE_URL : LOCAL_API_BASE_URL;
}