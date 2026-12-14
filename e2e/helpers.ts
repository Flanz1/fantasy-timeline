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
  // Only the page under test is real: the wiki excerpt (the Quartz page) and the globe iframe get an empty answer,
  // so an outage elsewhere can't fail the check. Fulfilled, not aborted, so no network error reaches the console.
  await page.route((url) => url.hostname !== "127.0.0.1", (route) => route.fulfill({ status: 204, body: "" }));
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  await page.goto(path);
  // The timeline, or the Chronicle in its place (a phone opens on that): the canvas is there either way.
  await expect(page.locator("#stage canvas[role=application]")).toBeAttached();
  await expect(page.locator("#stage:visible, #chronicle:visible")).toBeVisible();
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
 * Every event and period drawn on the canvas and in sight, found by asking the view what is under each point (its
 * public hitTest), so the test doesn't depend on how lanes are laid out or how far they are scrolled. Only the lanes
 * are searched (the era strip and the axis are pinned over them), and an event is left out when something else lies
 * over the middle of it: a lane's heading, a "+N events" button, the embed's corner pill. With `clear`, so is one
 * within 40 px of the top or bottom of the lanes, where dragging it would scroll them. Widest first.
 */
export async function eventsOnScreen(page: Page, opts: { clear?: boolean } = {}): Promise<OnScreen[]> {
  const box = (await page.locator("#stage canvas[role=application]").boundingBox())!;
  const found = await page.evaluate(({ w, h, clear }) => {
    const view = window.__ft!.view;
    const r = view.canvas.getBoundingClientRect();
    const top = view.bodyTop + (clear ? 40 : 0);
    const bottom = h - (clear ? 40 : 0);
    const seen = new Map<string, { ys: number[]; xs: Map<number, number[]> }>();
    for (let y = top; y < bottom; y += 3) {
      for (let x = 0; x < w; x += 2) {
        const hit = view.hitTest(x, y);
        if (hit.type !== "event" || !hit.id) continue;
        const s = seen.get(hit.id) ?? { ys: [] as number[], xs: new Map<number, number[]>() };
        if (!s.xs.has(y)) s.ys.push(y);
        s.xs.set(y, [...(s.xs.get(y) ?? []), x]);
        seen.set(hit.id, s);
      }
    }
    return [...seen]
      .map(([id, s]) => {
        const y = s.ys[Math.floor(s.ys.length / 2)];
        const xs = s.xs.get(y)!;
        return { id, y, xa: Math.min(...xs), xb: Math.max(...xs) };
      })
      .filter((e) => document.elementFromPoint((e.xa + e.xb) / 2 + r.left, e.y + r.top) === view.canvas);
  }, { w: Math.floor(box.width), h: Math.floor(box.height), clear: !!opts.clear });
  return found
    .map((e) => ({ ...e, y: e.y + box.y, xa: e.xa + box.x, xb: e.xb + box.x }))
    .sort((a, b) => b.xb - b.xa - (a.xb - a.xa));
}

/**
 * A point on the canvas, in page pixels, with no event under it and nothing over it (a lane's heading, a "+N events"
 * button, the embed's pill): somewhere to start a drag that pans, or to double-click an empty lane. The search starts
 * at the bottom of the view, right of the middle, and `rightOf` moves the left edge (a fraction of the width). `track`
 * is the lane the point is in.
 */
export async function emptySpot(page: Page, rightOf = 0.5): Promise<{ x: number; y: number; track: string | null }> {
  const spot = await page.evaluate((from) => {
    const view = window.__ft!.view;
    const r = view.canvas.getBoundingClientRect();
    for (let y = r.height - 40; y > view.bodyTop + 30; y -= 4)
      for (let x = Math.round(r.width * from); x < r.width - 20; x += 8) {
        const hit = view.hitTest(x, y);
        if (hit.type === "lane" && document.elementFromPoint(x + r.left, y + r.top) === view.canvas) return { x: x + r.left, y: y + r.top, track: hit.track ?? null };
      }
    return null;
  }, rightOf);
  expect(spot, "an empty spot on the canvas").not.toBeNull();
  return spot!;
}

/** Where the view is: the first day in sight, the zoom (pixels per unit of the scale) and how far the lanes are scrolled. */
export function viewAt(page: Page): Promise<{ start: number; end: number; zoom: number; scrollY: number }> {
  return page.evaluate(() => {
    const view = window.__ft!.view;
    return { ...view.visibleDays(), zoom: view.ppu, scrollY: Math.round(view.scrollY) };
  });
}

/**
 * Accounts for every event the filter shows, at the zoom and window the page is at: each is drawn once, or behind
 * exactly one "+N events" button, or (a period) in its lane's "+N periods…" list, or in a collapsed lane; and every
 * button in sight says how many events it stands for. Returns what is wrong, in words (empty when nothing is).
 */
export function unaccounted(page: Page): Promise<{ shown: number; drawn: number; grouped: number; listed: number; collapsed: number; buttons: number; problems: string[] }> {
  return page.evaluate(() => {
    const view = window.__ft!.view;
    const shown = view.shownEvents();
    const problems: string[] = [];
    const n = { drawn: 0, group: 0, periods: 0, collapsed: 0 };
    const drawn = new Map<string, number>();
    for (const p of view.placed) drawn.set(p.r.ev.id, (drawn.get(p.r.ev.id) ?? 0) + 1);
    const { start, end } = view.visibleDays();
    const lists = new Map<string | null, Set<string>>();
    const listed = (track: string | null) => {
      let ids = lists.get(track);
      if (!ids) {
        const periods = view.periodsInView(track)?.periods ?? [];
        ids = new Set(periods.map((r) => r.ev.id));
        if (ids.size !== periods.length) problems.push(`the periods of ${track} are listed twice`);
        lists.set(track, ids);
      }
      return ids;
    };
    const groups = new Map<string, { hidden: string[]; labelled: string[] }>();
    const grouped: string[] = [];
    for (const e of shown) {
      const id = e.ev.id;
      const at = view.placementOf(id);
      if (!at) {
        problems.push(`${id} is nowhere`);
        continue;
      }
      n[at.type]++;
      if ((at.type === "drawn") !== drawn.has(id)) problems.push(`${id} is ${at.type} but ${drawn.has(id) ? "" : "not "}drawn`);
      if (at.type === "drawn" && drawn.get(id) !== 1) problems.push(`${id} is drawn ${drawn.get(id)} times`);
      if (at.type === "group") {
        const g = view.groupOf(id)!;
        grouped.push(id);
        groups.set(`${g.track}|${g.start}|${g.end}`, { hidden: g.hidden.map((r) => r.ev.id), labelled: g.labelled.map((r) => r.ev.id) });
        if (e.ev.end !== undefined || e.ev.ongoing) problems.push(`${id} is a period behind a "+N events" button`);
      }
      if (at.type === "periods" && e.start < end && e.end + 1 > start && !listed(at.track).has(id)) problems.push(`${id} is not in the list of periods of ${at.track}`);
      if (at.type === "collapsed" && !view.isCollapsed(at.track)) problems.push(`${id} is in a lane that is not collapsed`);
    }
    if (view.placed.length !== n.drawn) problems.push(`${view.placed.length} things are drawn, ${n.drawn} of them shown events`);
    const behind = new Map<string, number>();
    for (const g of groups.values()) {
      for (const id of g.hidden) behind.set(id, (behind.get(id) ?? 0) + 1);
      for (const id of g.labelled) if (!drawn.has(id)) problems.push(`${id} is called labelled but is not drawn`);
    }
    for (const id of grouped) if (behind.get(id) !== 1) problems.push(`${id} is behind ${behind.get(id) ?? 0} buttons`);
    if (behind.size !== grouped.length) problems.push(`${behind.size} events are behind buttons, ${grouped.length} are placed there`);

    // The buttons in sight: one for each group that reaches into the view, saying how many events it stands for.
    const off = view.u0 * view.ppu;
    let buttons = 0;
    for (const lane of view.lanes) {
      const els = [...document.querySelectorAll<HTMLElement>(".ft-lane")].find((el) => (el.getAttribute("aria-label") ?? "") === lane.name);
      const made = [...(els?.querySelectorAll<HTMLElement>(".ft-group") ?? [])];
      const want = lane.collapsed ? [] : lane.groups.filter((g) => Math.round(g.x - off) + g.w > 0 && Math.round(g.x - off) < view.w);
      if (made.length !== want.length) problems.push(`${lane.name} shows ${made.length} buttons for ${want.length} groups`);
      for (const g of want) {
        const b = made.find((el) => el.dataset.key?.startsWith(`${g.key}|`));
        const says = `+${g.hidden.length} ${g.hidden.length === 1 ? "event" : "events"}`;
        if (b?.textContent !== says) problems.push(`the button of ${g.key} says ${b?.textContent ?? "nothing"}, not ${says}`);
        else if (!b.getAttribute("aria-label")?.startsWith(`${g.hidden.length} more `)) problems.push(`the button of ${g.key} is named ${b.getAttribute("aria-label")}`);
        buttons++;
      }
    }
    return { shown: shown.length, drawn: n.drawn, grouped: n.group, listed: n.periods, collapsed: n.collapsed, buttons, problems };
  });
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
