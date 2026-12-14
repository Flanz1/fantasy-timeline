import { expect, test, type Page } from "@playwright/test";
import { open, settle, viewAt } from "./helpers";

// The page at phone width (375 px) and on a tablet (768 px), by touch. The top bar: the save chip keeps a compact icon
// and its role=status words for every state, Sample and Saving included. The demo build never saves to a server, so a
// slow save is shown through the page's test hook (window.__ft.showSaveState), which renders the chip exactly as a
// save does. The timeline: nothing scrolls sideways, every track can be reached, and the list behind a "+N events"
// button and the details take turns as sheets under it.

/** How far the page, the top bar and the bars around the timeline overflow sideways, in px (0 when they fit). */
const overflow = (page: Page) =>
  page.evaluate(() => {
    const over = (el: Element) => el.scrollWidth - el.clientWidth;
    return { page: document.documentElement.scrollWidth - window.innerWidth, bar: over(document.querySelector(".topbar")!), bars: over(document.getElementById("bars")!) };
  });
const FITS = { page: 0, bar: 0, bars: 0 };

/**
 * The controls that reach past the edge of the screen (none, when they fit). At phone width the view bar scrolls
 * sideways inside itself, so its controls are looked at with the bar scrolled to each end in turn: every one of them
 * can be brought in.
 */
const cutOff = (page: Page) =>
  page.evaluate(() => {
    const out = (el: HTMLElement) => el.getBoundingClientRect().left < -0.5 || el.getBoundingClientRect().right > window.innerWidth + 0.5;
    const shown = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].filter((el) => el.getClientRects().length > 0);
    const bad = new Set(shown("#findbar button, #findbar input, .topbar button").filter(out));
    const bar = document.getElementById("viewbar")!;
    const controls = shown("#viewbar button, #viewbar input");
    const was = bar.scrollLeft;
    bar.scrollLeft = 0;
    const atStart = new Set(controls.filter(out));
    bar.scrollLeft = bar.scrollWidth;
    for (const el of controls) if (atStart.has(el) && out(el)) bad.add(el);
    bar.scrollLeft = was;
    return [...bad].map((el) => el.id || el.className);
  });

/** Scrolls the tracks all the way down, as a finger would, and says where the last track ends against the view. */
async function lastTrack(page: Page) {
  await page.evaluate(() => {
    const s = window.__ft!.view.scroller!;
    s.scrollTop = s.scrollHeight;
  });
  await expect.poll(() => page.evaluate(() => Math.round(window.__ft!.view.scrollY) === window.__ft!.view.maxScroll)).toBe(true);
  return page.evaluate(() => {
    const view = window.__ft!.view;
    const last = view.lanes[view.lanes.length - 1];
    const box = view.canvas.getBoundingClientRect();
    const head = [...document.querySelectorAll<HTMLElement>(".ft-lane")].at(-1)!.querySelector<HTMLElement>(".ft-toggle")!.getBoundingClientRect();
    return { scrolled: view.maxScroll, top: last.y - Math.round(view.scrollY), bottom: last.y + last.h - Math.round(view.scrollY), bodyTop: view.bodyTop, h: view.h, headTop: head.top - box.top, headBottom: head.bottom - box.top, lanes: view.lanes.length };
  });
}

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
    expect(await overflow(page)).toEqual(FITS);

    // Then saved: the tick, and the status says so.
    await page.evaluate(() => window.__ft!.showSaveState!("saved"));
    await expect(chip).toHaveAccessibleName("Saved in this browser");
    await expect(chip.locator(".words")).toHaveText("Saved in this browser");
    await expect(chip.locator("svg")).toBeVisible();
    expect(await overflow(page)).toEqual(FITS);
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

/** A phone opens on the Chronicle (e2e/chronicle.spec.ts); these are about the timeline, which a link can ask for. */
const TIMELINE = "./?view=timeline";

test.describe("the timeline on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

  test("nothing scrolls sideways, the view bar is under the timeline and every track can be reached", async ({ page }) => {
    const errors = await open(page, TIMELINE);
    expect(await page.evaluate(() => window.__ft!.view.coarse)).toBe(true);
    expect(await overflow(page)).toEqual(FITS);
    expect(await cutOff(page)).toEqual([]);
    await expect(page.locator("#dock")).toBeHidden();
    const at = await page.evaluate(() => {
      const box = (id: string) => document.getElementById(id)!.getBoundingClientRect();
      return { find: box("findbar").bottom, stageTop: box("stage").top, stageBottom: box("stage").bottom, view: box("viewbar").top, viewBottom: box("viewbar").bottom, height: window.innerHeight };
    });
    expect(at.find).toBeLessThanOrEqual(at.stageTop + 0.5);
    expect(at.view).toBeGreaterThanOrEqual(at.stageBottom - 0.5);
    expect(at.viewBottom).toBeLessThanOrEqual(at.height + 0.5);
    // A finger finds every control: 44 px at least, the lanes' own controls included.
    // The pills on a track are no taller than their row; the area that takes the finger (their ::after) is.
    for (const sel of ["#filter", "#about", "#zoom-in", "#zoom-out", "#fit", "#log", "#jump-go", ".ft-toggle", ".ft-group", ".ft-chip:not([hidden])", ".ft-rows:not([hidden])"]) {
      const height = await page.locator(sel).first().evaluate((el) => Math.max(el.getBoundingClientRect().height, parseFloat(getComputedStyle(el, "::after").height) || 0));
      expect(height, sel).toBeGreaterThanOrEqual(44);
    }
    // Events keep their names at this width.
    expect(await page.evaluate(() => window.__ft!.view.placed.filter((p) => !p.period && p.label.length > 3).length)).toBeGreaterThan(10);

    const last = await lastTrack(page);
    expect(last.lanes).toBeGreaterThan(1);
    expect(last.scrolled).toBeGreaterThan(0);
    expect(last.bottom).toBeLessThanOrEqual(last.h);
    expect(last.headTop).toBeGreaterThanOrEqual(last.bodyTop);
    expect(last.headBottom).toBeLessThanOrEqual(last.h);
    expect(await overflow(page)).toEqual(FITS);
    expect(errors).toEqual([]);
  });

  test("a group's list is a sheet; choosing from it opens the details as a sheet, with the way back to the list", async ({ page }) => {
    const errors = await open(page, TIMELINE);
    // A button wholly in sight that stands for a few events, so its group is still there once one of them is drawn.
    const key = await page.evaluate(() => {
      const view = window.__ft!.view;
      const box = view.canvas.getBoundingClientRect();
      for (const b of document.querySelectorAll<HTMLElement>(".ft-group")) {
        const r = b.getBoundingClientRect();
        const n = Number(/\d+/.exec(b.textContent ?? "")?.[0]);
        if (n >= 3 && r.left >= 8 && r.right <= box.right - 8 && r.top >= box.top + view.bodyTop && r.bottom <= box.bottom) return b.dataset.key!.split("|").slice(0, 2).join("|");
      }
      return null;
    });
    expect(key, "a “+N events” button in sight").not.toBeNull();
    const button = page.locator(`.ft-group[data-key^="${key}|"]`);
    const before = await viewAt(page);
    await button.tap();
    const list = page.locator("#list-panel");
    await expect(list).toBeVisible();
    // A sheet along the bottom, as wide as the screen.
    const sheet = (await list.boundingBox())!;
    expect(sheet.x).toBe(0);
    expect(sheet.width).toBe(375);
    expect(Math.round(sheet.y + sheet.height)).toBe(812);
    expect((await list.locator(".lrow").first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const row = list.locator(".lrow").first();
    const id = (await row.getAttribute("data-id"))!;
    const name = (await row.locator(".lname").textContent())!;
    await row.tap();

    // The list makes way for the details: a sheet under the timeline, which keeps its place in time.
    await expect(list).toBeHidden();
    const dock = page.locator("#dock");
    await expect(dock).toBeVisible();
    await expect(page.locator("#panel")).toContainText(name);
    expect(await page.evaluate(() => window.__ft!.view.selection)).toEqual({ type: "event", id });
    await settle(page);
    const boxes = await page.evaluate(() => {
      const box = (i: string) => document.getElementById(i)!.getBoundingClientRect();
      return { stageBottom: box("stage").bottom, stageHeight: box("stage").height, dockTop: box("dock").top, dockWidth: box("dock").width };
    });
    expect(boxes.dockTop).toBeGreaterThanOrEqual(boxes.stageBottom - 0.5);
    expect(boxes.dockWidth).toBe(375);
    expect(boxes.stageHeight).toBeGreaterThan(200);
    expect(await overflow(page)).toEqual(FITS);
    expect((await viewAt(page)).zoom).toBeCloseTo(before.zoom, 6);
    expect(await page.evaluate((i) => window.__ft!.view.placementOf(i)?.type, id)).toBe("drawn");

    // Back to the list it came from, with the chosen event marked in it.
    const back = page.locator("#details-back");
    await expect(back).toBeVisible();
    await expect(back).toHaveText(/, \d+ events$/);
    await expect(back).toHaveAccessibleName(/^Back to the list: /);
    expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await back.tap();
    await expect(list).toBeVisible();
    await expect(list.locator('.lrow[aria-current="true"]')).toHaveAttribute("data-id", id);
    await expect(list.locator(".lrow")).not.toHaveCount(0);
    await list.getByRole("button", { name: "Close" }).tap();
    await expect(list).toBeHidden();
    await expect(dock).toBeVisible();

    // Close details: the timeline has the screen again.
    await page.locator("#details-close").tap();
    await expect(dock).toBeHidden();
    expect(await page.evaluate(() => window.__ft!.view.selection)).toBeNull();
    await expect(back).toBeHidden();
    expect(await overflow(page)).toEqual(FITS);
    expect(errors).toEqual([]);
  });
});

test.describe("the timeline on a tablet", () => {
  test.use({ viewport: { width: 768, height: 1024 }, isMobile: true, hasTouch: true });

  test("nothing scrolls sideways, every track can be reached, and the details are a sidebar", async ({ page }) => {
    const errors = await open(page);
    expect(await overflow(page)).toEqual(FITS);
    expect(await cutOff(page)).toEqual([]);
    const last = await lastTrack(page);
    expect(last.bottom).toBeLessThanOrEqual(last.h);
    expect(last.headTop).toBeGreaterThanOrEqual(last.bodyTop);

    await page.locator("#stage canvas[role=application]").press("]");
    await expect(page.locator("#dock")).toBeVisible();
    await settle(page);
    const boxes = await page.evaluate(() => {
      const box = (i: string) => document.getElementById(i)!.getBoundingClientRect();
      return { stageRight: box("stage").right, dockLeft: box("dock").left, dockRight: box("dock").right, dockWidth: box("dock").width };
    });
    expect(boxes.dockLeft).toBeGreaterThanOrEqual(boxes.stageRight - 0.5);
    expect(boxes.dockRight).toBe(768);
    expect(boxes.dockWidth).toBe(320);
    expect(await overflow(page)).toEqual(FITS);
    expect(await cutOff(page)).toEqual([]);
    expect(errors).toEqual([]);
  });
});
