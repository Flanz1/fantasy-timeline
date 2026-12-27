import { expect, test } from "@playwright/test";
import { eventsOnScreen, open, settle } from "./helpers";
import { wikiColours } from "./wiki-colours.mjs";

// Reading: what a visitor sees, with no backend and nothing saved in the browser. The timeline's own controls (tracks,
// "+N events" lists, search, Jump to year, the embed's pill) are in timeline.spec.ts.

test("the front page shows the timeline", async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator("#save-chip")).toHaveAttribute("data-state", "sample");
  await expect(page.locator("#edit")).toHaveText("Edit");
  await expect(page.locator("#edit-tools")).toBeHidden();
  await expect(page.locator("#signin")).toBeHidden();
  // The details are closed until something is selected.
  await expect(page.locator("#dock")).toBeHidden();
  expect((await eventsOnScreen(page)).length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("the account menu starts on the first item in sight, and the arrow keys move through it", async ({ page }) => {
  const errors = await open(page);
  // The demo has no sign-in, so the menu's button is shown by hand. "People…" stays hidden, as for someone who may only edit.
  await page.evaluate(() => (document.getElementById("account")!.hidden = false));
  const signOut = page.locator("#signout");
  await page.locator("#account").click();
  await expect(page.locator("#people")).toBeHidden();
  await expect(signOut).toBeFocused();
  for (const key of ["ArrowDown", "ArrowUp", "Home", "End"]) {
    await page.keyboard.press(key);
    await expect(signOut).toBeFocused();
  }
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

test("the bundled sample is fetched only when there is no published timeline to show", async ({ page }) => {
  const samples: string[] = [];
  page.on("request", (r) => {
    if (/inara\.timeline.*\.js$/.test(r.url())) samples.push(r.url());
  });
  const errors = await open(page);
  expect(samples).toEqual([]);
  expect(errors).toEqual([]);
  // A missing timeline may log its 404, so the errors of this visit are not looked at.
  await open(page, "./?t=no-such-timeline");
  await expect(page.locator("#banner")).toContainText("no published timeline called “no-such-timeline”");
  expect(samples).toHaveLength(1);
  expect(await page.evaluate(() => window.__ft!.getDoc().events.length)).toBeGreaterThan(0);
});

test("clicking an event opens its details beside the timeline, and Close details closes them", async ({ page }) => {
  const errors = await open(page);
  const dock = page.locator("#dock");
  await expect(dock).toBeHidden();
  const [ev] = await eventsOnScreen(page);
  await page.mouse.click((ev.xa + ev.xb) / 2, ev.y);
  expect(await page.evaluate(() => window.__ft!.view.selection)).toEqual({ type: "event", id: ev.id });
  const name = await page.evaluate((id) => window.__ft!.getDoc().events.find((e) => e.id === id)!.name, ev.id);
  await expect(dock).toBeVisible();
  await expect(page.locator("#panel")).toContainText(name);
  await expect(page.locator("#panel form.inspector")).toHaveCount(0);
  // A sidebar: the timeline keeps its height and gives up 360 px of its width.
  const boxes = await page.evaluate(() => {
    const box = (id: string) => document.getElementById(id)!.getBoundingClientRect();
    return { stage: box("stage"), dock: box("dock"), width: window.innerWidth };
  });
  expect(boxes.dock.width).toBe(360);
  expect(boxes.dock.right).toBe(boxes.width);
  expect(boxes.stage.right).toBeLessThanOrEqual(boxes.dock.left + 0.5);
  expect(boxes.dock.top).toBe(boxes.stage.top);
  // Previous and Next step through the events from there.
  await page.locator("#details-next").click();
  const next = await page.evaluate(() => window.__ft!.view.selection);
  expect(next?.id).not.toBe(ev.id);
  await page.locator("#details-prev").click();
  expect(await page.evaluate(() => window.__ft!.view.selection)).toEqual({ type: "event", id: ev.id });
  await page.locator("#details-close").click();
  await expect(dock).toBeHidden();
  expect(await page.evaluate(() => window.__ft!.view.selection)).toBeNull();
  await expect(page.locator("#stage canvas[role=application]")).toBeFocused();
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
  await expect(page.locator("#dock")).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => window.__ft!.view.selection)).toBeNull();
  await expect(page.locator("#dock")).toBeHidden();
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
