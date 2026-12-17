import { defineConfig } from "vitest/config";

/**
 * Unit tests live in /tests so they are outside the Next.js apps' tsconfig
 * include globs and never affect app builds. They import pure modules by
 * relative path (no @/ aliases, no server-only code, no network).
 */
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
