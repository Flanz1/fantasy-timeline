import { defineConfig, devices } from "@playwright/test";

// The browser check (e2e/): the built demo page (VITE_API unset, so no backend) in headless Chromium, reading and
// edit mode. CI runs it in the e2e job of .github/workflows/ci.yml; locally `npm run test:e2e` builds and serves it.
const PORT = 4173;
// Node global; the repo has no @types/node, and this is the only Node-side file that needs it.
declare const process: { env: Record<string, string | undefined> };

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${PORT}/`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    // A fresh build each run, so the check always sees the current code; VITE_API is cleared so it is the demo.
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    env: { VITE_API: "" },
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
