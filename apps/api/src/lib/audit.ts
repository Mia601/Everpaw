/**
 * Request-level audit helpers — pure functions so they can be unit tested.
 *
 * Privacy contract for audit logs:
 *  - never log query strings, headers (Authorization), bodies or raw origins
 *  - normalize dynamic UUID segments to ":id" so pet/generation ids stay out of logs
 */
const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizePath(pathname: string): string {
  const clean = pathname.split("?")[0].split("#")[0];
  return (
    clean
      .split("/")
      .map((segment) => (UUID_SEGMENT.test(segment) ? ":id" : segment))
      .join("/") || "/"
  );
}

export type AuditEntry = {
  event: "api.request";
  requestId: string;
  method: string;
  path: string;
  originAllowed: boolean;
  preflight: boolean;
  at: string;
};

export function buildAuditEntry(input: {
  requestId: string;
  method: string;
  pathname: string;
  originAllowed: boolean;
  preflight?: boolean;
  now?: Date;
}): AuditEntry {
  return {
    event: "api.request",
    requestId: input.requestId,
    method: input.method.toUpperCase(),
    path: normalizePath(input.pathname),
    originAllowed: input.originAllowed,
    preflight: Boolean(input.preflight),
    at: (input.now ?? new Date()).toISOString(),
  };
}
