import { defineConfig, devices } from "@playwright/test";

// The browser check (e2e/): the built demo page (VITE_API unset, so no backend) in headless Chromium, reading and
// edit mode. CI runs it in .github/workflows/e2e.yml (four shards, Chromium installed on the runner; ci.yml and deploy.yml call it); locally `npm run test:e2e` builds and serves it.
const PORT = 4173;
// Node global; the repo has no @types/node, and this is the only Node-side file that needs it.
declare const process: { env: Record<string, string | undefined> };

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // GitHub's runner has 4 cores. Playwright's own choice there is 2 workers; 3 finish sooner without slowing each other
  // down, and with 4 every test takes longer (measured in December 2026).
  workers: process.env.CI ? 3 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  // Recording a trace makes every test about half as slow again, so only CI's retry of a failed test is traced; the first
  // failure keeps its error and a screenshot. To trace a test locally: npx playwright test <file> --trace on
  use: { baseURL: `http://127.0.0.1:${PORT}/`, trace: "on-first-retry", screenshot: "only-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    // A fresh build each run, so the check always sees the current code; VITE_API is cleared so it is the demo. Types
    // are not this check's job (npm run check), so it bundles without the typecheck of `npm run build`.
    command: `npm run bundle && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    env: { VITE_API: "" },
    url: `http://127.0.0.1:${PORT}/`,
    // Never reuse a server already on the port: it could be serving an old build. --strictPort fails loudly instead.
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
