import { expect, test } from "@playwright/test";
import { eventsOnScreen, open, settle } from "./helpers";
import { wikiColours } from "./wiki-colours.mjs";

// Reading: what a visitor sees, with no backend and nothing saved in the browser.

test("the front page shows the timeline", async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator("#save-chip")).toHaveAttribute("data-state", "sample");
  await expect(page.locator("#edit")).toHaveText("Edit");
  await expect(page.locator("#edit-tools")).toBeHidden();
  await expect(page.locator("#signin")).toBeHidden();
  expect((await eventsOnScreen(page)).length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("the built site lists its timelines and serves each at /v/<id>/", async ({ page, request }) => {
  const index = await request.get("timelines/index.json");
  expect(index.ok()).toBe(true);
  const list = (await index.json()) as { id: string; title: string }[];
  expect(list.map((t) => t.id)).toContain("inara");
  const errors = await open(page, "v/inara/");
  await expect(page.locator("#title")).toHaveText(list.find((t) => t.id === "inara")!.title);
  expect(errors).toEqual([]);
});

test("clicking an event shows it in the info box", async ({ page }) => {
  const errors = await open(page);
  const [ev] = await eventsOnScreen(page);
  await page.mouse.click((ev.xa + ev.xb) / 2, ev.y);
  expect(await page.evaluate(() => window.__ft!.view.selection)).toEqual({ type: "event", id: ev.id });
  const name = await page.evaluate((id) => window.__ft!.getDoc().events.find((e) => e.id === id)!.name, ev.id);
  await expect(page.locator("#panel")).toContainText(name);
  await expect(page.locator("#panel form.inspector")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("] steps to the next event and Escape clears the selection", async ({ page }) => {
  const errors = await open(page);
  await page.locator("#stage canvas[role=application]").focus();
  await page.keyboard.press("]");
  const first = await page.evaluate(() => window.__ft!.view.selection);
  expect(first?.type).toBe("event");
  await page.keyboard.press("]");
  const second = await page.evaluate(() => window.__ft!.view.selection);
  expect(second?.type).toBe("event");
  expect(second?.id).not.toBe(first?.id);
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => window.__ft!.view.selection)).toBeNull();
  expect(errors).toEqual([]);
});

test("zoom and fit buttons change the visible span", async ({ page }) => {
  const errors = await open(page);
  const span = () => page.evaluate(() => {
    const d = window.__ft!.view.visibleDays();
    return d.end - d.start;
  });
  const before = await span();
  await page.locator("#zoom-in").click();
  await expect.poll(span).toBeLessThan(before);
  const zoomed = await span();
  await page.locator("#zoom-out").click();
  await expect.poll(span).toBeGreaterThan(zoomed);
  // Fit shows the whole timeline: once it has settled, the visible days cover the model's extent.
  await page.locator("#fit").click();
  await settle(page);
  const fitted = await page.evaluate(() => ({ shown: window.__ft!.view.visibleDays(), all: window.__ft!.view.resolved.extent }));
  expect(fitted.shown.start).toBeLessThanOrEqual(fitted.all.min);
  expect(fitted.shown.end).toBeGreaterThanOrEqual(fitted.all.max);
  expect(errors).toEqual([]);
});

// The embedded page's four base tokens come from src/css/wiki-theme.gen.css (generated from the wiki's theme), which
// tokens.css imports: the built page must still carry them, dark or light as the reader's system is set. The expected
// values are read from that file, so a bot pull request with the wiki's new colours passes too.
for (const scheme of ["dark", "light"] as const) {
  const colours = wikiColours[scheme];
  test(`embedded, the page takes the wiki's ${scheme} colours`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const errors = await open(page, "./?embed=1");
    const tokens = await page.evaluate(() => {
      const s = getComputedStyle(document.documentElement);
      return ["--wge-bg", "--wge-on", "--wge-accent", "--wge-on-accent"].map((n) => s.getPropertyValue(n).trim());
    });
    expect(tokens).toEqual(colours);
    expect(errors).toEqual([]);
  });
}
