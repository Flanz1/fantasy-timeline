import { expect, test, type Page } from "@playwright/test";
import { emptySpot, open, settle } from "./helpers";

// Reduced motion (prefers-reduced-motion: reduce): the view jumps where it would ease (Fit everything, stepping to an
// event), and nothing animates; dragging still pans, because that is how the timeline is used, not decoration.

const days = (page: Page) => page.evaluate(() => window.__ft!.view.visibleDays());

/** Zooms in, then presses Fit everything and reads the window in the same task, before any animation frame runs. */
const fitAtOnce = async (page: Page) => {
  await page.locator("#zoom-in").click();
  await page.locator("#zoom-in").click();
  await settle(page);
  const zoomed = await days(page);
  const right = await page.evaluate(() => {
    document.getElementById("fit")!.click();
    return window.__ft!.view.visibleDays();
  });
  await settle(page);
  return { zoomed, right, settled: await days(page) };
};

test("with less motion asked for, Fit everything jumps instead of easing, and dragging still pans", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors = await open(page);
  const { zoomed, right, settled } = await fitAtOnce(page);
  expect(right).not.toEqual(zoomed);
  expect(right).toEqual(settled);

  // A drag across an empty stretch of a track moves the window, and leaves the tracks where they are.
  const from = await emptySpot(page, 0.55);
  const before = await days(page);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - 400, from.y, { steps: 5 });
  await page.mouse.up();
  await settle(page);
  expect((await days(page)).start).toBeGreaterThan(before.start);
  expect(await page.evaluate(() => window.__ft!.view.scrollY)).toBe(0);
  expect(errors).toEqual([]);
});

test("otherwise Fit everything eases there over a few frames", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = await open(page);
  const { right, settled } = await fitAtOnce(page);
  expect(right).not.toEqual(settled);
  expect(errors).toEqual([]);
});
