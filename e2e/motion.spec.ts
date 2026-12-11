import { expect, test, type Page } from "@playwright/test";
import { open, settle } from "./helpers";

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

  // A drag across the canvas moves the window.
  const box = (await page.locator("#stage canvas[role=application]").boundingBox())!;
  const before = await days(page);
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.6, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, y, { steps: 5 });
  await page.mouse.up();
  await settle(page);
  expect((await days(page)).start).not.toBe(before.start);
  expect(errors).toEqual([]);
});

test("otherwise Fit everything eases there over a few frames", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = await open(page);
  const { right, settled } = await fitAtOnce(page);
  expect(right).not.toEqual(settled);
  expect(errors).toEqual([]);
});
