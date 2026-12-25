// scripts/playwright-version.mjs reads the one Playwright version package-lock.json installs. e2e.yml no longer needs it
// (it installs the browser with `npx playwright install`, which uses that same lockfile version); the script stays
// because it is a hand-kept copy of world-globe-embed's, which still builds a container image name from it.
import { describe, expect, it } from "vitest";
import { playwrightVersion } from "../scripts/playwright-version.mjs";
import lock from "../package-lock.json";
import pkg from "../package.json";
import e2e from "../.github/workflows/e2e.yml?raw";

const at = (versions: Record<string, string | undefined>) => ({
  packages: Object.fromEntries(Object.entries(versions).map(([name, version]) => [`node_modules/${name}`, version === undefined ? {} : { version }])),
});

describe("the e2e container's Playwright version", () => {
  it("is read from this repository's lockfile, and matches package.json", () => {
    const version = playwrightVersion(lock);
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect((pkg.devDependencies as Record<string, string>)["@playwright/test"]).toBe(version);
  });

  it("is one version for @playwright/test, playwright and playwright-core", () => {
    expect(playwrightVersion(at({ "@playwright/test": "1.2.3", playwright: "1.2.3", "playwright-core": "1.2.3" }))).toBe("1.2.3");
    expect(() => playwrightVersion(at({ "@playwright/test": "1.2.3", playwright: "1.2.4", "playwright-core": "1.2.3" }))).toThrow(/different/);
  });

  it("fails clearly when the lockfile has no version, or one without an image", () => {
    expect(() => playwrightVersion({})).toThrow(/no installed version for @playwright\/test, playwright, playwright-core/);
    expect(() => playwrightVersion(at({ "@playwright/test": undefined, playwright: "1.2.3", "playwright-core": "1.2.3" }))).toThrow(/@playwright\/test/);
    expect(() => playwrightVersion(at({ "@playwright/test": "1.2.3-beta", playwright: "1.2.3-beta", "playwright-core": "1.2.3-beta" }))).toThrow(/plain release/);
  });

  it("is no longer written in e2e.yml: the browser comes from `playwright install`, at the lockfile's version", () => {
    expect(e2e).toContain("run: npx playwright install --only-shell chromium");
    expect(e2e).not.toMatch(/mcr\.microsoft\.com\/playwright|container:|playwright:v\d/);
  });
});
