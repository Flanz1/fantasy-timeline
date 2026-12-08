import { expect, type Page } from "@playwright/test";

/** What the page keeps in this browser for the demo (src/main.ts demoKey). */
export const DEMO_KEY = "fantasy-timeline:demo:inara";

/** An event as the canvas shows it: its id and where it is on the page, in CSS pixels. */
export interface OnScreen {
  id: string;
  y: number;
  xa: number;
  xb: number;
}

/**
 * Opens the page and fails the test on any uncaught error or console error. Every test gets a fresh browser
 * context, so nothing from an earlier test is in localStorage.
 */
export async function open(page: Page, path = "./"): Promise<string[]> {
  // Only the page under test is real: the wiki excerpt (Obsidian Publish) and the globe iframe get an empty answer,
  // so an outage elsewhere can't fail the check. Fulfilled, not aborted, so no network error reaches the console.
  await page.route((url) => url.hostname !== "127.0.0.1", (route) => route.fulfill({ status: 204, body: "" }));
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  await page.goto(path);
  await expect(page.locator("#stage canvas[role=application]")).toBeVisible();
  await expect(page.locator("#title")).not.toHaveText("");
  await settle(page);
  return errors;
}

/** Waits for two animation frames: long enough for a resize or repack of the canvas to have been drawn. */
export function frames(page: Page): Promise<void> {
  return page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

/** Waits until pan/zoom animations have finished, so positions on the canvas stay put. */
export async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__ft !== undefined);
  let last = "";
  await expect
    .poll(async () => {
      const now = JSON.stringify(await page.evaluate(() => window.__ft!.view.visibleDays()));
      const same = now === last;
      last = now;
      return same;
    }, { intervals: [150] })
    .toBe(true);
}

/**
 * Every event drawn on the canvas, found by asking the view what is under each point (its public hitTest), so the
 * test doesn't depend on how lanes are laid out. Widest first.
 */
export async function eventsOnScreen(page: Page): Promise<OnScreen[]> {
  const box = (await page.locator("#stage canvas[role=application]").boundingBox())!;
  const found = await page.evaluate(({ w, h }) => {
    const view = window.__ft!.view;
    const seen = new Map<string, { ys: number[]; xs: Map<number, number[]> }>();
    for (let y = 0; y < h; y += 3) {
      for (let x = 0; x < w; x += 2) {
        const hit = view.hitTest(x, y);
        if (hit.type !== "event" || !hit.id) continue;
        const s = seen.get(hit.id) ?? { ys: [] as number[], xs: new Map<number, number[]>() };
        if (!s.xs.has(y)) s.ys.push(y);
        s.xs.set(y, [...(s.xs.get(y) ?? []), x]);
        seen.set(hit.id, s);
      }
    }
    return [...seen].map(([id, s]) => {
      const y = s.ys[Math.floor(s.ys.length / 2)];
      const xs = s.xs.get(y)!;
      return { id, y, xa: Math.min(...xs), xb: Math.max(...xs) };
    });
  }, { w: Math.floor(box.width), h: Math.floor(box.height) });
  return found
    .map((e) => ({ ...e, y: e.y + box.y, xa: e.xa + box.x, xb: e.xb + box.x }))
    .sort((a, b) => b.xb - b.xa - (a.xb - a.xa));
}

/** The timeline as the page holds it now. */
export function currentDoc(page: Page) {
  return page.evaluate(() => window.__ft!.getDoc());
}

/** The copy saved in this browser, or null. */
export function savedDoc(page: Page) {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as { events: { id: string; name: string; start: unknown; end?: unknown }[] }) : null;
  }, DEMO_KEY);
}

/** A pointer drag with intermediate moves, the way a person drags (the view needs at least 4px to count it). */
export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}
