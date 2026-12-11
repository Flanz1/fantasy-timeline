import { expect, test, type Page } from "@playwright/test";
import { open } from "./helpers";

// The top bar at phone width (375 px): the save chip keeps a compact icon and its role=status words for every state,
// Sample and Saving included, and nothing scrolls sideways. The demo build never saves to a server, so a slow save is
// shown through the page's test hook (window.__ft.showSaveState), which renders the chip exactly as a save does.

/** How far the page and the top bar overflow sideways, in px (0 when they fit). */
const overflow = (page: Page) =>
  page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>(".topbar")!;
    return { page: document.documentElement.scrollWidth - window.innerWidth, bar: bar.scrollWidth - bar.clientWidth };
  });

test.describe("at 375 px", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("the save chip shows a compact icon and keeps its status words, Sample and Saving included", async ({ page }) => {
    const errors = await open(page);
    const chip = page.locator("#save-chip");
    await expect(chip).toHaveAttribute("data-state", "sample");
    await expect(chip).toBeVisible();
    await expect(chip).toHaveRole("status");
    await expect(chip.locator("svg.narrow")).toBeVisible();
    await expect(chip).toHaveAccessibleName("Sample · your changes stay in this browser");
    await expect(chip.locator(".words")).toHaveText("Sample · your changes stay in this browser");

    // A slow save: Saving… stays on screen and in the status while the request is out.
    await page.evaluate(() => window.__ft!.showSaveState!("saving"));
    await expect(chip).toHaveAttribute("data-state", "saving");
    await expect(chip.locator("svg.narrow")).toBeVisible();
    await expect(chip).toHaveAccessibleName("Saving…");
    await expect(chip.locator(".words")).toHaveText("Saving…");
    await expect(chip).toHaveAttribute("title", "Saving…");
    const box = (await chip.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(24);
    expect(await overflow(page)).toEqual({ page: 0, bar: 0 });

    // Then saved: the tick, and the status says so.
    await page.evaluate(() => window.__ft!.showSaveState!("saved"));
    await expect(chip).toHaveAccessibleName("Saved in this browser");
    await expect(chip.locator(".words")).toHaveText("Saved in this browser");
    await expect(chip.locator("svg")).toBeVisible();
    expect(await overflow(page)).toEqual({ page: 0, bar: 0 });
    expect(errors).toEqual([]);
  });

  test("with less motion asked for, the Saving icon stays still", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const errors = await open(page);
    await page.evaluate(() => window.__ft!.showSaveState!("saving"));
    await expect(page.locator("#save-chip svg.narrow")).toBeVisible();
    expect(await page.locator("#save-chip svg.narrow").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
    expect(errors).toEqual([]);
  });
});

test("on a wide screen Sample and Saving stay words only", async ({ page }) => {
  const errors = await open(page);
  const chip = page.locator("#save-chip");
  await expect(chip.locator(".words")).toBeVisible();
  await expect(chip.locator("svg.narrow")).toBeHidden();
  await page.evaluate(() => window.__ft!.showSaveState!("saving"));
  await expect(chip.locator(".words")).toHaveText("Saving…");
  await expect(chip.locator("svg.narrow")).toBeHidden();
  // The icon turns while saving, unless the reader asks for less motion.
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await chip.locator("svg.narrow").evaluate((el) => getComputedStyle(el).animationName)).toBe("save-spin");
  expect(errors).toEqual([]);
});
