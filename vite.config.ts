import { defineConfig } from "vitest/config";

// One static page. Built with VITE_API it signs in and saves through the timeline API (worker/); without it, it is
// the local demo. `base: "./"` lets the built files be opened from any folder or subpath.
export default defineConfig({
  base: "./",
  build: { target: "es2022" },
  // tests/theme.test.ts reads the theme tokens out of the stylesheet itself.
  // Only tests/: the browser check in e2e/ runs under Playwright (playwright.config.ts), not vitest.
  test: { css: true, include: ["tests/**/*.test.ts"] },
});
