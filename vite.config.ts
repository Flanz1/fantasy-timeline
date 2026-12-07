import { defineConfig } from "vitest/config";

// A static demo: one page, no backend. `base: "./"` lets the built files be
// opened from any folder or subpath.
export default defineConfig({
  base: "./",
  build: { target: "es2022" },
  // tests/theme.test.ts reads the theme tokens out of the stylesheet itself.
  test: { css: true },
});
