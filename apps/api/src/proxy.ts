import { NextResponse, type NextRequest } from "next/server";

import { buildAuditEntry } from "@/lib/audit";

/**
 * 独立 API 的 CORS 出口。
 * 中文站（Trae）与英文站（Vercel）是不同源，浏览器请求必须显式放行；
 * 服务端到服务端的调用不带 Origin，直接放行。
 */
const DEFAULT_ALLOWED_ORIGINS = ["http://localhost:3000"];
const REQUEST_ID_HEADER = "x-request-id";

function allowedOrigins() {
  const configured = (process.env.EVERPAW_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  return configured.length > 0 ? configured : DEFAULT_ALLOWED_ORIGINS;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
};

export function proxy(request: NextRequest) {
  // Always mint the id server-side; a client-supplied x-request-id is never trusted.
  const requestId = crypto.randomUUID();
  const origin = request.headers.get("origin") ?? "";
  const isAllowed = origin !== "" && allowedOrigins().includes(origin);
  const isPreflight = request.method === "OPTIONS";

  const headers: Record<string, string> = { ...CORS_HEADERS, [REQUEST_ID_HEADER]: requestId };
  if (isAllowed) headers["Access-Control-Allow-Origin"] = origin;

  // One structured line per request; Vercel logs can be searched by requestId.
  console.log(
    JSON.stringify(
      buildAuditEntry({
        requestId,
        method: request.method,
        pathname: new URL(request.url).pathname,
        originAllowed: isAllowed,
        preflight: isPreflight,
      }),
    ),
  );

  if (isPreflight) {
    return new NextResponse(null, { status: 204, headers });
  }

  // Pass the trusted id downstream so route handlers can correlate their own logs.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(REQUEST_ID_HEADER, requestId);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  for (const [key, value] of Object.entries(headers)) {
    response.headers.set(key, value);
  }
  return response;
}

export const config = {
  matcher: "/api/:path*",
};
