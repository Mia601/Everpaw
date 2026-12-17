import { describe, expect, it } from "vitest";

import { buildAuditEntry, normalizePath } from "../apps/api/src/lib/audit";

const PET_ID = "01d625b1-fc77-45e3-8305-30ceaa1dc59d";
const OTHER_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

describe("normalizePath", () => {
  it("keeps static segments untouched", () => {
    expect(normalizePath("/api/discover")).toBe("/api/discover");
    expect(normalizePath("/api/lives/:id/timeline")).toBe("/api/lives/:id/timeline");
  });

  it("masks UUID segments so business ids never reach logs", () => {
    expect(normalizePath(`/api/lives/${PET_ID}/timeline`)).toBe("/api/lives/:id/timeline");
    expect(normalizePath(`/api/lives/${PET_ID}/portrait/${OTHER_ID}`)).toBe(
      "/api/lives/:id/portrait/:id",
    );
  });

  it("strips query strings and fragments", () => {
    expect(normalizePath(`/api/lives/${PET_ID}/timeline?q=secret&from=2026-01-01#top`)).toBe(
      "/api/lives/:id/timeline",
    );
  });

  it("is case-insensitive for hex ids and handles empty input", () => {
    expect(normalizePath("/api/lives/AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE")).toBe(
      "/api/lives/:id",
    );
    expect(normalizePath("")).toBe("/");
  });
});

describe("buildAuditEntry", () => {
  const now = new Date("2026-12-17T02:00:00.000Z");

  it("emits a structured, normalized entry", () => {
    expect(
      buildAuditEntry({
        requestId: "req-1",
        method: "get",
        pathname: `/api/lives/${PET_ID}/timeline`,
        originAllowed: true,
        now,
      }),
    ).toEqual({
      event: "api.request",
      requestId: "req-1",
      method: "GET",
      path: "/api/lives/:id/timeline",
      originAllowed: true,
      preflight: false,
      at: now.toISOString(),
    });
  });

  it("flags preflight requests", () => {
    const entry = buildAuditEntry({
      requestId: "req-2",
      method: "OPTIONS",
      pathname: "/api/ai/status",
      originAllowed: false,
      preflight: true,
      now,
    });
    expect(entry.preflight).toBe(true);
    expect(entry.originAllowed).toBe(false);
  });

  it("never serializes secrets, query strings or raw ids", () => {
    const json = JSON.stringify(
      buildAuditEntry({
        requestId: "req-3",
        method: "POST",
        pathname: `/api/lives/${PET_ID}/timeline?q=private@example.com`,
        originAllowed: true,
        now,
      }),
    );
    expect(json).not.toContain("private@example.com");
    expect(json).not.toContain(PET_ID);
    expect(json).not.toContain("Authorization");
    expect(json).not.toContain("https://");
  });
});
