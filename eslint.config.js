// The globe's eslint.config.js (world-globe-embed), less what only the globe has (its admin page, its tempDir() rule).
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default tseslint.config(
  // The Worker's schema validators are generated (scripts/build-worker-validators.mjs).
  { ignores: ["dist/", "node_modules/", ".wrangler/", "playwright-report/", "test-results/", "public/", "worker/src/generated/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "no-console": ["error", { allow: ["warn", "error", "log"] }],
    },
  },
  // Each runtime gets only its own globals, so a browser-only or Node-only name used in the wrong place is caught (in .js/.mjs
  // files: for TypeScript, typescript-eslint leaves undefined names to tsc). Tests, end-to-end tests and scripts span both
  // (Node, plus page.evaluate callbacks that run in the browser).
  { files: ["src/**"], languageOptions: { globals: globals.browser } },
  { files: ["worker/**"], languageOptions: { globals: globals.serviceworker } },
  { files: ["tests/**", "e2e/**", "scripts/**"], languageOptions: { globals: { ...globals.browser, ...globals.node } } },
  { files: ["*.js", "*.ts"], languageOptions: { globals: globals.node } },
);
